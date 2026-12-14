"""Owner tools: profit, truck costs, the service log and renewal dates.

The pure tests run in CI. The flow tests drive the real routes against
Postgres and skip unless TEST_DATABASE_URL is set. Every name and number here
is made up.
"""

import uuid
from collections.abc import Iterator
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.jwt import create_access_token, hash_password
from src.db.models import (
    AuditLog,
    Carrier,
    DeviceToken,
    Driver,
    FuelTransaction,
    Invoice,
    Load,
    RecurringDeduction,
    Truck,
    User,
    UserRole,
)
from src.middleware import ratelimit
from src.services import daily_jobs
from src.services.owner_profit import CostRow, ProfitLoad, build_report, cost_in_period
from src.services.renewals import due_for_reminder, reminder_text, state_for
from src.utils.time import local_today
from tests.conftest import requires_postgres

# --------------------------------------------------------------------------- #
# Pure                                                                         #
# --------------------------------------------------------------------------- #


def test_one_off_cost_counts_only_on_its_day() -> None:
    kw = {"amount": 450.0, "repeats": "once", "ends_on": None}
    assert (
        cost_in_period(
            **kw, starts_on=date(2026, 3, 5), start=date(2026, 3, 1), end=date(2026, 3, 31)
        )
        == 450.0
    )
    assert (
        cost_in_period(
            **kw, starts_on=date(2026, 2, 28), start=date(2026, 3, 1), end=date(2026, 3, 31)
        )
        == 0.0
    )


def test_monthly_cost_is_spread_over_days() -> None:
    # A year of a monthly cost is twelve payments.
    year = cost_in_period(
        amount=1000.0,
        repeats="monthly",
        starts_on=date(2025, 1, 1),
        ends_on=None,
        start=date(2026, 1, 1),
        end=date(2026, 12, 31),
    )
    assert year == 12000.0
    # It doesn't count before it starts or after it ends.
    assert (
        cost_in_period(
            amount=1000.0,
            repeats="monthly",
            starts_on=date(2026, 7, 1),
            ends_on=date(2026, 7, 31),
            start=date(2026, 1, 1),
            end=date(2026, 6, 30),
        )
        == 0.0
    )


def test_weekly_cost_for_one_week() -> None:
    assert (
        cost_in_period(
            amount=210.0,
            repeats="weekly",
            starts_on=date(2026, 1, 1),
            ends_on=None,
            start=date(2026, 3, 2),
            end=date(2026, 3, 8),
        )
        == 210.0
    )


def _pl(**kw: Any) -> ProfitLoad:
    base: dict[str, Any] = {
        "id": uuid.uuid4().hex,
        "load_number": "L1",
        "pickup_location": "A",
        "delivery_location": "B",
        "pickup_time": datetime(2026, 3, 3, 8),
        "status": "delivered",
        "truck_id": "t1",
        "truck_unit": "101",
        "driver_id": "d1",
        "driver_name": "Sam Test",
        "miles": 500,
        "linehaul": 2000.0,
    }
    base.update(kw)
    return ProfitLoad(**base)


def test_load_profit_follows_the_pay_statement_rule() -> None:
    r = build_report(
        loads=[_pl(fee_rate=10.0, extras=150.0, factoring=40.0, load_costs=25.0)],
        weekly_deductions={"d1": 100.0},
        costs=[],
        fuel_by_truck={},
        trucks={},
    )
    row = r["loads"][0]
    assert row["revenue"] == 2150.0  # load pay + detention
    assert row["driver_pay"] == 1800.0  # load pay minus a 10% dispatch fee
    assert row["deductions"] == 100.0  # the week's deductions, one load that week
    # 2150 - 1800 + 100 - 40 - 25
    assert row["profit"] == 385.0
    assert row["profit_per_mile"] == 0.77


def test_weekly_deductions_are_shared_across_the_weeks_loads() -> None:
    loads = [
        _pl(id="a", fee_rate=10.0, pickup_time=datetime(2026, 3, 2, 8)),
        _pl(id="b", fee_rate=10.0, pickup_time=datetime(2026, 3, 4, 8)),
        # Same week, just outside the period: it shares the deductions but isn't reported.
        _pl(id="c", fee_rate=10.0, pickup_time=datetime(2026, 3, 6, 8), in_period=False),
    ]
    r = build_report(
        loads=loads, weekly_deductions={"d1": 90.0}, costs=[], fuel_by_truck={}, trucks={}
    )
    assert [x["deductions"] for x in r["loads"]] == [30.0, 30.0]
    assert r["totals"]["loads"] == 2


def test_truck_costs_come_off_at_truck_level_and_fuel_is_shown_not_subtracted() -> None:
    r = build_report(
        loads=[_pl(fee_rate=10.0)],
        weekly_deductions={},
        costs=[CostRow("t1", "truck_payment", 500.0), CostRow(None, "insurance", 300.0)],
        fuel_by_truck={"t1": 700.0},
        trucks={"t1": "101"},
    )
    truck = next(x for x in r["by_truck"] if x["truck_id"] == "t1")
    fleet = next(x for x in r["by_truck"] if x["truck_id"] is None)
    assert truck["profit"] == 200.0 - 500.0
    assert truck["fuel"] == 700.0
    assert fleet["truck_costs"] == 300.0
    assert r["totals"]["profit"] == 200.0 - 800.0
    assert r["by_truck"][-1]["truck_id"] is None  # fleet-wide row last


def test_cancelled_load_counts_only_its_fee_and_no_rate_is_flagged() -> None:
    r = build_report(
        loads=[
            _pl(id="x", status="cancelled", linehaul=0.0, tonu=250.0, miles=None),
            _pl(id="y", fee_rate=None, driver_name="Pat Test"),
            _pl(id="z", status="booked"),  # not hauled yet
        ],
        weekly_deductions={},
        costs=[],
        fuel_by_truck={},
        trucks={},
    )
    by_id = {x["id"]: x for x in r["loads"]}
    assert set(by_id) == {"x", "y"}
    assert by_id["x"]["profit"] == 250.0
    assert by_id["y"]["profit"] == 0.0  # no dispatch fee on file, as on the statement
    codes = {w["code"]: w for w in r["warnings"]}
    assert codes["no_fee_rate"]["drivers"] == ["Pat Test"]


def test_renewal_states_and_reminder_days() -> None:
    assert state_for(None) == "missing"
    assert state_for(-1) == "overdue"
    assert state_for(30) == "soon"
    assert state_for(31) == "later"
    assert [d for d in range(-15, 32) if due_for_reminder(d)] == [-14, -7, 0, 1, 7, 14, 30]
    assert not due_for_reminder(None)


def test_reminder_text_is_short_and_plain() -> None:
    items = [
        {"kind": "cdl", "subject": "Sam Test", "days_left": 7},
        {"kind": "insurance", "subject": "Test Carrier", "days_left": -7},
        {"kind": "registration_truck", "subject": "101", "days_left": 30},
    ]
    title, body = reminder_text(items)
    assert title == "Renewals need you"
    assert body == (
        "Insurance for Test Carrier overdue by 7 days. CDL for Sam Test due in 7 days, and 1 more."
    )
    assert reminder_text([items[0]])[0] == "Renewal coming up"


# --------------------------------------------------------------------------- #
# Flow (Postgres)                                                              #
# --------------------------------------------------------------------------- #


@pytest.fixture(autouse=True)
def _reset_rate_limits() -> Iterator[None]:
    ratelimit._BUCKETS.clear()
    yield
    ratelimit._BUCKETS.clear()


async def _carrier(db: AsyncSession, name: str) -> tuple[Carrier, User]:
    carrier = Carrier(name=name)
    db.add(carrier)
    await db.flush()
    owner = await _user(db, carrier, "owner")
    return carrier, owner


async def _user(db: AsyncSession, carrier: Carrier, role: str) -> User:
    user = User(
        email=f"{role}-{uuid.uuid4().hex[:8]}@example.com",
        full_name=f"Test {role}",
        hashed_password=hash_password("testpass1"),
    )
    db.add(user)
    await db.flush()
    db.add(UserRole(user_id=user.id, carrier_id=carrier.id, role=role))
    await db.commit()
    return user


def _h(user: User, carrier: Carrier, role: str = "owner") -> dict[str, str]:
    token = create_access_token(user_id=user.id, carrier_id=carrier.id, role=role)
    return {"Authorization": f"Bearer {token}"}


async def _fleet(db: AsyncSession, carrier: Carrier) -> tuple[Driver, Truck]:
    driver = Driver(
        carrier_id=carrier.id,
        full_name="Sam Test",
        phone=f"+1555{uuid.uuid4().int % 10**7:07d}",
        commission_rate=Decimal("10"),
    )
    truck = Truck(carrier_id=carrier.id, unit_number="101")
    db.add_all([driver, truck])
    await db.commit()
    return driver, truck


@requires_postgres
async def test_costs_and_service_log_flow(client: AsyncClient, db_session: AsyncSession) -> None:
    carrier, owner = await _carrier(db_session, "Owner A")
    _, truck = await _fleet(db_session, carrier)
    h = _h(owner, carrier)

    r = await client.post(
        "/operator/truck-costs",
        json={
            "category": "truck_payment",
            "amount": "1500",
            "repeats": "monthly",
            "starts_on": "2026-01-01",
            "truck_id": str(truck.id),
            "vendor": "Example Lender",
        },
        headers=h,
    )
    assert r.status_code == 201, r.text
    cost = r.json()
    assert cost["truck_unit"] == "101" and cost["amount"] == 1500.0

    # A one-off cost can't run weekly and a cost must be more than zero.
    bad = await client.post(
        "/operator/truck-costs",
        json={
            "category": "tolls",
            "amount": "0",
            "starts_on": "2026-03-01",
        },
        headers=h,
    )
    assert bad.status_code == 400

    r = await client.get("/operator/truck-costs?start=2026-03-01&end=2026-03-31", headers=h)
    assert r.status_code == 200
    body = r.json()
    assert len(body["costs"]) == 1
    assert body["costs"][0]["in_period"] == pytest.approx(1528.77, abs=0.01)

    r = await client.patch(f"/operator/truck-costs/{cost['id']}", json={"amount": 1600}, headers=h)
    assert r.status_code == 200 and r.json()["amount"] == 1600.0

    r = await client.post(
        "/operator/maintenance",
        json={
            "service": "oil_change",
            "performed_on": "2026-03-04",
            "truck_id": str(truck.id),
            "odometer_miles": 120000,
            "cost": "320.50",
            "next_due_on": "2026-06-04",
            "next_due_miles": 135000,
        },
        headers=h,
    )
    assert r.status_code == 201, r.text
    rec = r.json()
    assert rec["truck_unit"] == "101" and rec["cost"] == 320.5

    # Next service before this one, or neither truck nor trailer, is refused.
    r = await client.post(
        "/operator/maintenance",
        json={
            "service": "tires",
            "performed_on": "2026-03-04",
            "truck_id": str(truck.id),
            "next_due_on": "2026-01-01",
        },
        headers=h,
    )
    assert r.status_code == 400
    r = await client.post(
        "/operator/maintenance",
        json={
            "service": "tires",
            "performed_on": "2026-03-04",
        },
        headers=h,
    )
    assert r.status_code == 400

    r = await client.get(f"/operator/maintenance?truck_id={truck.id}", headers=h)
    assert [x["id"] for x in r.json()["records"]] == [rec["id"]]

    assert (await client.delete(f"/operator/maintenance/{rec['id']}", headers=h)).status_code == 200
    assert (
        await client.delete(f"/operator/truck-costs/{cost['id']}", headers=h)
    ).status_code == 200

    actions = set(
        (await db_session.execute(select(AuditLog.action).where(AuditLog.carrier_id == carrier.id)))
        .scalars()
        .all()
    )
    assert {
        "truck_cost_created",
        "truck_cost_updated",
        "truck_cost_deleted",
        "maintenance_created",
        "maintenance_deleted",
    } <= actions


@requires_postgres
async def test_who_can_see_the_books(client: AsyncClient, db_session: AsyncSession) -> None:
    carrier, _ = await _carrier(db_session, "Owner B")
    _, truck = await _fleet(db_session, carrier)
    dispatcher = await _user(db_session, carrier, "dispatcher")
    accountant = await _user(db_session, carrier, "accountant")
    dm = await _user(db_session, carrier, "driver_manager")
    hd = _h(dispatcher, carrier, "dispatcher")

    assert (await client.get("/operator/profit", headers=hd)).status_code == 403
    assert (await client.get("/operator/truck-costs", headers=hd)).status_code == 403
    assert (
        await client.post(
            "/operator/truck-costs",
            json={
                "category": "tolls",
                "amount": 20,
                "starts_on": "2026-03-01",
            },
            headers=hd,
        )
    ).status_code == 403
    assert (
        await client.get("/operator/profit", headers=_h(accountant, carrier, "accountant"))
    ).status_code == 200

    # Fleet upkeep is open to the people who keep the trucks running.
    r = await client.post(
        "/operator/maintenance",
        json={
            "service": "brakes",
            "performed_on": "2026-03-04",
            "truck_id": str(truck.id),
        },
        headers=_h(dm, carrier, "driver_manager"),
    )
    assert r.status_code == 201
    assert (await client.get("/operator/renewals", headers=hd)).status_code == 200


@requires_postgres
async def test_another_carrier_cannot_touch_costs(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    carrier, owner = await _carrier(db_session, "Owner C")
    other, other_owner = await _carrier(db_session, "Owner C2")
    _, truck = await _fleet(db_session, carrier)
    r = await client.post(
        "/operator/truck-costs",
        json={
            "category": "repair",
            "amount": 900,
            "starts_on": "2026-03-01",
            "truck_id": str(truck.id),
        },
        headers=_h(owner, carrier),
    )
    cost_id = r.json()["id"]
    ho = _h(other_owner, other)
    assert (
        await client.patch(f"/operator/truck-costs/{cost_id}", json={"amount": 1}, headers=ho)
    ).status_code == 404
    assert (await client.delete(f"/operator/truck-costs/{cost_id}", headers=ho)).status_code == 404
    # Nor put a cost on someone else's truck.
    assert (
        await client.post(
            "/operator/truck-costs",
            json={
                "category": "repair",
                "amount": 900,
                "starts_on": "2026-03-01",
                "truck_id": str(truck.id),
            },
            headers=ho,
        )
    ).status_code == 404
    assert (await client.get("/operator/truck-costs", headers=ho)).json()["costs"] == []


@requires_postgres
async def test_profit_report_end_to_end(client: AsyncClient, db_session: AsyncSession) -> None:
    carrier, owner = await _carrier(db_session, "Owner D")
    driver, truck = await _fleet(db_session, carrier)
    h = _h(owner, carrier)
    week = datetime(2026, 3, 2, 8)  # a Monday
    load = Load(
        carrier_id=carrier.id,
        load_number="P-1",
        pickup_location="Baltimore, MD",
        delivery_location="Columbus, OH",
        pickup_time=week,
        rate=Decimal("2000"),
        miles=500,
        status="delivered",
        assigned_driver_id=driver.id,
        assigned_truck_id=truck.id,
        detention_amount=Decimal("100"),
    )
    other_load = Load(
        carrier_id=carrier.id,
        load_number="P-2",
        pickup_location="X",
        delivery_location="Y",
        pickup_time=week + timedelta(days=2),
        rate=Decimal("1000"),
        miles=250,
        status="in_transit",
        assigned_driver_id=driver.id,
        assigned_truck_id=truck.id,
    )
    not_hauled = Load(
        carrier_id=carrier.id,
        pickup_location="X",
        delivery_location="Y",
        pickup_time=week,
        rate=Decimal("9999"),
        status="booked",
    )
    db_session.add_all([load, other_load, not_hauled])
    await db_session.flush()
    db_session.add(
        Invoice(
            carrier_id=carrier.id,
            load_id=load.id,
            amount=Decimal("2000"),
            detention_amount=Decimal("100"),
            total_amount=Decimal("2100"),
            factoring_fee_pct=Decimal("3"),
            status="factored",
        )
    )
    db_session.add(
        RecurringDeduction(carrier_id=carrier.id, label="Trailer rent", amount=Decimal("200"))
    )
    db_session.add(
        FuelTransaction(
            carrier_id=carrier.id,
            truck_id=truck.id,
            driver_id=driver.id,
            amount=Decimal("600"),
            fleet_card=True,
            transacted_at=week + timedelta(hours=5),
        )
    )
    await db_session.commit()
    await client.post(
        "/operator/truck-costs",
        json={
            "category": "tolls",
            "amount": 40,
            "starts_on": "2026-03-02",
            "load_id": str(load.id),
        },
        headers=h,
    )
    await client.post(
        "/operator/truck-costs",
        json={
            "category": "insurance",
            "amount": 700,
            "starts_on": "2026-03-03",
            "truck_id": str(truck.id),
        },
        headers=h,
    )

    r = await client.get("/operator/profit?start=2026-03-02&end=2026-03-08", headers=h)
    assert r.status_code == 200, r.text
    rep = r.json()
    rows = {x["load_number"]: x for x in rep["loads"]}
    assert set(rows) == {"P-1", "P-2"}
    p1 = rows["P-1"]
    assert p1["revenue"] == 2100.0
    assert p1["driver_pay"] == 1800.0
    assert p1["deductions"] == 100.0  # $200 a week over two loads
    assert p1["factoring"] == 63.0  # 3% of 2100
    assert p1["load_costs"] == 40.0
    assert p1["profit"] == 2100.0 - 1800.0 + 100.0 - 63.0 - 40.0
    assert p1["truck_unit"] == "101"
    t = rep["totals"]
    assert t["truck_costs"] == 700.0
    assert t["fuel"] == 600.0
    assert t["profit"] == pytest.approx(297.0 + (1000 - 900 + 100) - 700.0)
    assert rep["period"] == {"start": "2026-03-02", "end": "2026-03-08"}

    assert (
        await client.get("/operator/profit?start=2026-03-08&end=2026-03-01", headers=h)
    ).status_code == 400


@requires_postgres
async def test_renewals_and_daily_push(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    carrier, owner = await _carrier(db_session, "Owner E")
    driver, truck = await _fleet(db_session, carrier)
    today = local_today(carrier.timezone)
    driver.cdl_expiry = today + timedelta(days=7)
    truck.registration_expiry = today - timedelta(days=3)
    db_session.add(
        DeviceToken(
            carrier_id=carrier.id,
            user_id=owner.id,
            token="ExponentPushToken[test-owner-e]",
            role="operator",
            platform="ios",
        )
    )
    await db_session.commit()
    h = _h(owner, carrier)

    r = await client.patch(
        "/operator/carrier/insurance",
        json={"insurance_expiry": (today + timedelta(days=90)).isoformat()},
        headers=h,
    )
    assert r.status_code == 200

    r = await client.get("/operator/renewals", headers=h)
    body = r.json()
    states = {(i["kind"], i["state"]) for i in body["items"]}
    assert ("registration_truck", "overdue") in states
    assert ("cdl", "soon") in states
    assert ("medical_card", "missing") in states
    assert ("insurance", "later") in states
    assert body["items"][0]["kind"] == "registration_truck"  # overdue first
    assert body["counts"]["overdue"] == 1

    pushes: list[tuple[str, str]] = []

    async def fake_notify(db: Any, cid: Any, title: str, msg: str, **kw: Any) -> None:
        assert kw.get("operator") is True and cid == carrier.id
        pushes.append((title, msg))

    monkeypatch.setattr("src.integrations.push.notify_devices", fake_notify)
    result = await daily_jobs.run_renewal_reminders_once(db_session, source="test")
    assert result == {
        "carriers": 1,
        "items": 1,
    }  # the CDL a week out; 3 days overdue isn't a reminder day
    assert pushes == [("Renewal coming up", "CDL for Sam Test due in 7 days.")]
    # Once per day.
    assert await daily_jobs.run_renewal_reminders_once(db_session, source="test") is None
