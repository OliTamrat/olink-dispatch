"""Driver pay types: per mile, percent of the load, and a weekly salary.

The arithmetic tests are pure and run in CI. The flow tests drive the real
routes against Postgres and skip unless TEST_DATABASE_URL is set. Every name,
phone and number here is made up.

A pay statement decides what a real person is paid, so these guard that a
dispatch-fee driver's statement is exactly as before, that a company driver is
paid their own rate and never a guessed one, and that fuel comes out of pay
only where the owner says so.
"""

import uuid
from collections.abc import Iterator
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.jwt import create_access_token, hash_password
from src.db.models import (
    Carrier,
    Driver,
    FuelTransaction,
    Load,
    RecurringDeduction,
    Truck,
    User,
    UserRole,
)
from src.middleware import ratelimit
from src.services.driver_pay import PayLoad, pay_summary, summarize_week
from src.services.owner_profit import ProfitLoad, SalaryRow, build_report
from src.services.settlement import (
    build_breakdown,
    fuel_comes_from_pay,
    load_pay,
    pay_label,
)
from tests.conftest import requires_postgres

# --------------------------------------------------------------------------- #
# Pure                                                                         #
# --------------------------------------------------------------------------- #

LOADS = [(2000.0, 500), (1000.0, 250)]
RECURRING = [{"id": "r1", "label": "Escrow", "amount": 50.0}]


def test_dispatch_fee_driver_is_unchanged() -> None:
    before = build_breakdown(
        gross=3000.0,
        commission_rate=Decimal("10"),
        fuel_total=400.0,
        fuel_count=1,
        fuel_gallons=100.0,
        recurring=RECURRING,
    )
    after = build_breakdown(
        gross=3000.0,
        commission_rate=Decimal("10"),
        fuel_total=400.0,
        fuel_count=1,
        fuel_gallons=100.0,
        recurring=RECURRING,
        pay_type="dispatch_fee",
        loads=LOADS,
    )
    assert before.net_pay == after.net_pay == 3000 - 300 - 400 - 50
    assert [d["id"] for d in after.deductions] == ["dispatch_fee", "fuel_actual", "r1"]
    assert after.pay == 3000.0


def test_percent_pays_a_share_of_each_load_and_the_carrier_pays_fuel() -> None:
    b = build_breakdown(
        gross=3000.0,
        commission_rate=Decimal("10"),  # ignored: not a dispatch-fee driver
        fuel_total=400.0,
        fuel_count=1,
        fuel_gallons=100.0,
        recurring=RECURRING,
        pay_type="percent",
        pay_rate=Decimal("28"),
        loads=LOADS,
    )
    assert b.pay == 840.0  # 28% of 2000 + 28% of 1000
    assert b.dispatch_fee == 0.0
    assert not b.fuel_deducted
    assert [d["id"] for d in b.deductions] == ["r1"]
    assert b.net_pay == 840.0 - 50.0


def test_per_mile_pays_loaded_miles_and_flags_loads_with_no_miles() -> None:
    b = build_breakdown(
        gross=3500.0,
        commission_rate=None,
        pay_type="per_mile",
        pay_rate=Decimal("0.65"),
        loads=[*LOADS, (500.0, None)],
    )
    assert b.pay == 487.5  # 750 miles at $0.65
    assert any("1 load(s) have no miles" in w for w in b.warnings)
    assert not any("no fee was applied" in w for w in b.warnings)


def test_salary_is_the_week_and_is_prorated_for_other_periods() -> None:
    week = build_breakdown(
        gross=0.0, commission_rate=None, pay_type="salary", pay_rate=Decimal("1400"), loads=[]
    )
    assert week.pay == 1400.0
    two_weeks = build_breakdown(
        gross=0.0,
        commission_rate=None,
        pay_type="salary",
        pay_rate=Decimal("1400"),
        loads=[],
        period_days=14,
    )
    assert two_weeks.pay == 2800.0
    three_days = build_breakdown(
        gross=0.0,
        commission_rate=None,
        pay_type="salary",
        pay_rate=Decimal("1400"),
        loads=[],
        period_days=3,
    )
    assert three_days.pay == 600.0


def test_missing_pay_rate_pays_nothing_and_warns() -> None:
    b = build_breakdown(
        gross=3000.0, commission_rate=Decimal("10"), pay_type="percent", pay_rate=None, loads=LOADS
    )
    assert b.pay == 0.0
    assert b.net_pay == 0.0
    assert any("No pay rate is set" in w for w in b.warnings)


def test_owner_can_choose_who_pays_fuel() -> None:
    assert fuel_comes_from_pay("dispatch_fee", None)
    assert not fuel_comes_from_pay("percent", None)
    assert fuel_comes_from_pay("percent", True)
    assert not fuel_comes_from_pay("dispatch_fee", False)
    leased = build_breakdown(
        gross=3000.0,
        commission_rate=None,
        fuel_total=400.0,
        fuel_count=1,
        fuel_gallons=100.0,
        pay_type="percent",
        pay_rate=Decimal("88"),
        loads=LOADS,
        fuel_from_pay=True,
    )
    assert leased.net_pay == 2640.0 - 400.0
    no_fuel_fee_driver = build_breakdown(
        gross=3000.0,
        commission_rate=Decimal("10"),
        fuel_total=400.0,
        fuel_count=1,
        fuel_gallons=100.0,
        fuel_from_pay=False,
    )
    assert no_fuel_fee_driver.net_pay == 3000.0 - 300.0
    assert not any(d["id"] == "fuel_actual" for d in no_fuel_fee_driver.deductions)


def test_load_pay_and_labels() -> None:
    assert load_pay("dispatch_fee", None, 2000.0, 500) == 2000.0
    assert load_pay("percent", Decimal("25"), 2001.0, 500) == 500.25
    assert load_pay("per_mile", Decimal("0.6"), 2000.0, 512) == 307.2
    assert load_pay("salary", Decimal("1200"), 2000.0, 500) == 0.0
    assert pay_label("percent", Decimal("28")) == "28% of load pay"
    assert pay_label("per_mile", Decimal("0.65")) == "$0.65 a mile"
    assert pay_label("salary", Decimal("1250")) == "$1,250.00 a week"
    assert pay_label("dispatch_fee", Decimal("9")) is None


def _pay_load(rate: float, miles: int | None) -> PayLoad:
    return PayLoad(
        id=str(uuid.uuid4()),
        load_number=None,
        pickup_location="A",
        delivery_location="B",
        pickup_time=datetime(2026, 10, 6, 8),
        delivery_time=None,
        rate=rate,
        miles=miles,
        status="delivered",
    )


def test_driver_pay_tab_shows_a_company_drivers_own_pay() -> None:
    loads = [_pay_load(2000.0, 500), _pay_load(1000.0, 250)]
    w = summarize_week(
        loads=loads,
        fuel_amounts=[(300.0, 80.0)],
        commission_rate=None,
        recurring=[],
        pay_type="per_mile",
        pay_rate=Decimal("0.70"),
    )
    assert w["gross"] == 525.0
    assert w["fuel"] == 0.0  # the carrier paid it
    assert w["net"] == 525.0
    summary = pay_summary(
        today=datetime(2026, 10, 7).date(), this_week=w, last_week=w, loads=loads
    )
    assert summary["fee_rate_missing"] is False  # not a dispatch-fee driver
    assert summary["pay_rate_missing"] is False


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


def test_profit_uses_each_drivers_pay_type() -> None:
    r = build_report(
        loads=[
            _pl(id="pct", pay_type="percent", pay_rate=30.0),
            _pl(id="mile", pay_type="per_mile", pay_rate=0.6),
            _pl(id="sal", pay_type="salary", pay_rate=1500.0, driver_id="d2"),
            _pl(id="none", pay_type="percent", pay_rate=None, driver_name="Pat Test"),
        ],
        weekly_deductions={},
        costs=[],
        fuel_by_truck={},
        trucks={},
        salaries=[SalaryRow("d2", "Lee Test", "t1", 1500.0)],
        fuel_cost_by_truck={"t1": 350.0},
    )
    rows = {x["id"]: x for x in r["loads"]}
    assert rows["pct"]["driver_pay"] == 600.0
    assert rows["mile"]["driver_pay"] == 300.0
    assert rows["sal"]["driver_pay"] == 0.0  # salary comes off at the truck level
    assert rows["none"]["driver_pay"] == 0.0
    t = r["totals"]
    assert t["salaries"] == 1500.0
    assert t["fuel_cost"] == 350.0
    revenue = 8000.0
    assert t["profit"] == revenue - 600.0 - 300.0 - 1500.0 - 350.0
    codes = {w["code"]: w for w in r["warnings"]}
    assert codes["no_pay_rate"]["drivers"] == ["Pat Test"]
    assert "no_fee_rate" not in codes


# --------------------------------------------------------------------------- #
# Flow (Postgres)                                                              #
# --------------------------------------------------------------------------- #


@pytest.fixture(autouse=True)
def _reset_rate_limits() -> Iterator[None]:
    ratelimit._BUCKETS.clear()
    yield
    ratelimit._BUCKETS.clear()


async def _carrier(db: AsyncSession) -> tuple[Carrier, dict[str, User]]:
    carrier = Carrier(name="Pay Types Test Carrier")
    db.add(carrier)
    await db.flush()
    users: dict[str, User] = {}
    for role in ("owner", "driver_manager"):
        u = User(
            email=f"{role}-{uuid.uuid4().hex[:8]}@example.com",
            full_name=f"Test {role}",
            hashed_password=hash_password("testpass1"),
        )
        db.add(u)
        await db.flush()
        db.add(UserRole(user_id=u.id, carrier_id=carrier.id, role=role))
        users[role] = u
    await db.commit()
    return carrier, users


def _phone() -> str:
    return f"+1555{uuid.uuid4().int % 10**7:07d}"


def _h(user: User, carrier: Carrier, role: str) -> dict[str, str]:
    token = create_access_token(user_id=user.id, carrier_id=carrier.id, role=role)
    return {"Authorization": f"Bearer {token}"}


@requires_postgres
async def test_owner_sets_pay_type_and_driver_manager_cannot(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    carrier, users = await _carrier(db_session)
    oh = _h(users["owner"], carrier, "owner")
    mh = _h(users["driver_manager"], carrier, "driver_manager")

    r = await client.post(
        "/operator/drivers",
        json={"full_name": "Lee Test", "phone": _phone(), "pay_type": "per_mile"},
        headers=mh,
    )
    assert r.status_code == 403

    r = await client.post(
        "/operator/drivers",
        json={
            "full_name": "Lee Test",
            "phone": _phone(),
            "pay_type": "per_mile",
            "pay_rate": 0.65,
        },
        headers=oh,
    )
    assert r.status_code == 201, r.text
    d = r.json()
    assert d["pay_type"] == "per_mile"
    assert d["pay_rate"] == 0.65
    assert d["fuel_from_pay"] is None
    driver_id = d["id"]

    bad = await client.patch(
        f"/operator/drivers/{driver_id}", json={"pay_rate": 65}, headers=oh
    )
    assert bad.status_code == 400  # $65 a mile is a slip of the keyboard
    hourly = await client.patch(
        f"/operator/drivers/{driver_id}", json={"pay_type": "hourly"}, headers=oh
    )
    assert hourly.status_code == 400
    assert (
        await client.patch(f"/operator/drivers/{driver_id}", json={"pay_rate": 0.7}, headers=mh)
    ).status_code == 403

    # A new pay type drops the old rate: 0.65 a mile is not 0.65 percent.
    r = await client.patch(
        f"/operator/drivers/{driver_id}", json={"pay_type": "percent"}, headers=oh
    )
    assert r.status_code == 200, r.text
    assert r.json()["pay_type"] == "percent"
    assert r.json()["pay_rate"] is None

    r = await client.patch(
        f"/operator/drivers/{driver_id}",
        json={"pay_type": "salary", "pay_rate": 1400, "fuel_from_pay": False},
        headers=oh,
    )
    assert r.status_code == 200, r.text
    assert (r.json()["pay_type"], r.json()["pay_rate"], r.json()["fuel_from_pay"]) == (
        "salary",
        1400.0,
        False,
    )


@requires_postgres
async def test_pay_statement_and_profit_for_company_drivers(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    carrier, users = await _carrier(db_session)
    oh = _h(users["owner"], carrier, "owner")
    truck = Truck(carrier_id=carrier.id, unit_number="201")
    mile = Driver(
        carrier_id=carrier.id,
        full_name="Mile Test",
        phone=_phone(),
        pay_type="per_mile",
        pay_rate=Decimal("0.60"),
    )
    salary = Driver(
        carrier_id=carrier.id,
        full_name="Salary Test",
        phone=_phone(),
        pay_type="salary",
        pay_rate=Decimal("1400"),
    )
    db_session.add_all([truck, mile, salary])
    await db_session.flush()
    # Both drivers were on the books well before the week.
    for d in (mile, salary):
        d.created_at = datetime(2026, 1, 1)
    monday = datetime(2026, 3, 2, 8)
    for n, (driver, rate, miles) in enumerate(
        [(mile, 2000, 500), (mile, 1000, None), (salary, 1500, 400)], start=1
    ):
        db_session.add(
            Load(
                carrier_id=carrier.id,
                load_number=f"PT-{n}",
                status="delivered",
                rate=Decimal(rate),
                miles=miles,
                assigned_driver_id=driver.id,
                assigned_truck_id=truck.id,
                pickup_location="Baltimore, MD",
                delivery_location="Columbus, OH",
                pickup_time=monday + timedelta(days=n),
            )
        )
    db_session.add(
        FuelTransaction(
            carrier_id=carrier.id,
            truck_id=truck.id,
            driver_id=mile.id,
            amount=Decimal("300"),
            gallons=Decimal("80"),
            fleet_card=True,
            transacted_at=monday + timedelta(hours=3),
        )
    )
    db_session.add(
        RecurringDeduction(carrier_id=carrier.id, label="Escrow", amount=Decimal("25"))
    )
    await db_session.commit()

    r = await client.get(
        "/operator/settlements/suggest",
        params={
            "driver_id": str(mile.id),
            "period_start": "2026-03-02",
            "period_end": "2026-03-08",
        },
        headers=oh,
    )
    assert r.status_code == 200, r.text
    s = r.json()
    assert sorted(ln["amount"] for ln in s["loads"]) == [0.0, 300.0]
    assert any("(500 mi)" in ln["route"] for ln in s["loads"])
    assert s["gross_pay"] == 300.0
    assert s["pay_type"] == "per_mile"
    assert s["pay_label"] == "$0.60 a mile"
    assert s["load_gross"] == 3000.0
    assert s["fuel_deducted"] is False
    assert [d["label"] for d in s["deductions"]] == ["Escrow"]
    assert s["net_pay"] == 275.0
    assert any("no miles" in w for w in s["warnings"])

    r = await client.get(
        "/operator/settlements/suggest",
        params={
            "driver_id": str(salary.id),
            "period_start": "2026-03-02",
            "period_end": "2026-03-08",
        },
        headers=oh,
    )
    assert r.status_code == 200, r.text
    s = r.json()
    assert s["loads"][0]["route"] == "Salary, $1,400.00 a week"
    assert sorted(ln["amount"] for ln in s["loads"]) == [0.0, 1400.0]
    assert s["gross_pay"] == 1400.0
    assert s["net_pay"] == 1375.0

    r = await client.get("/operator/profit?start=2026-03-02&end=2026-03-08", headers=oh)
    assert r.status_code == 200, r.text
    rep = r.json()
    rows = {x["load_number"]: x for x in rep["loads"]}
    assert rows["PT-1"]["driver_pay"] == 300.0
    assert rows["PT-2"]["driver_pay"] == 0.0
    assert rows["PT-3"]["driver_pay"] == 0.0
    t = rep["totals"]
    assert t["salaries"] == 1400.0
    assert t["fuel_cost"] == 300.0  # the carrier paid the per-mile driver's fuel
    assert t["fuel"] == 0.0
    # Revenue 4500, per-mile pay 300, salary 1400, fuel 300, deductions 25 a week
    # taken back from each driver (shared over their loads).
    assert t["deductions"] == 50.0
    assert t["profit"] == pytest.approx(4500 - 300 - 1400 - 300 + 50)
