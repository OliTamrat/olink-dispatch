"""Office-staff pay: stub math, access rules, and the setup → preview → stub flow.

Math and policy tests are pure and run in CI; flow tests need TEST_DATABASE_URL.
"""

import uuid
from collections.abc import Iterator
from datetime import date, datetime
from decimal import Decimal

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.jwt import create_access_token, hash_password
from src.auth.roles import OFFICE_ROLES, allowed_roles
from src.db.models import AuditLog, Carrier, Driver, Load, User, UserRole
from src.middleware import ratelimit
from src.services.staff_pay import StubError, normalize_lines, salary_for_period, totals
from tests.conftest import requires_postgres

# --------------------------------------------------------------------------- #
# Math                                                                         #
# --------------------------------------------------------------------------- #


def test_server_derives_hourly_and_commission_amounts() -> None:
    lines = normalize_lines(
        [
            {"kind": "hourly", "quantity": "12.5", "rate": "20", "amount": 999},
            {"kind": "commission", "quantity": 4210.00, "rate": 5, "amount": 1},
            {"kind": "salary", "amount": 500},
            {"kind": "deduction", "label": "Advance", "amount": 100},
        ]
    )
    assert [ln["amount"] for ln in lines] == [250.0, 210.5, 500.0, 100.0]
    assert totals(lines) == (Decimal("960.50"), Decimal("100.00"), Decimal("860.50"))


def test_rounding_is_half_up_to_the_cent() -> None:
    [line] = normalize_lines([{"kind": "commission", "quantity": "1234.50", "rate": "7.5"}])
    assert line["amount"] == 92.59  # 92.5875


@pytest.mark.parametrize(
    "bad",
    [
        [],
        [{"kind": "tips", "amount": 1}],
        [{"kind": "bonus", "amount": -5}],
        [{"kind": "hourly", "rate": 20}],
        [{"kind": "commission", "quantity": 100, "rate": 101}],
        [{"kind": "bonus", "amount": "abc"}],
        [{"kind": "bonus", "amount": 10}, {"kind": "deduction", "amount": 11}],
    ],
)
def test_bad_stubs_are_refused(bad: list[dict[str, object]]) -> None:
    with pytest.raises(StubError):
        totals(normalize_lines(bad))


def test_salary_is_prorated_only_for_non_week_periods() -> None:
    weekly = Decimal("700")
    assert salary_for_period(weekly, date(2026, 9, 21), date(2026, 9, 27)) == Decimal("700.00")
    assert salary_for_period(weekly, date(2026, 9, 21), date(2026, 9, 23)) == Decimal("300.00")
    assert salary_for_period(weekly, date(2026, 9, 1), date(2026, 9, 14)) == Decimal("1400.00")


# --------------------------------------------------------------------------- #
# Access                                                                       #
# --------------------------------------------------------------------------- #


def test_colleagues_pay_is_readable_only_by_owner_and_accountant() -> None:
    for path in (
        "/operator/staff-pay/profiles",
        "/operator/staff-pay/stubs",
        "/operator/staff-pay/preview",
    ):
        assert allowed_roles("GET", path) == {"owner", "accountant"}, path
    assert allowed_roles("GET", "/operator/staff-pay/me") == OFFICE_ROLES
    assert allowed_roles("POST", "/operator/staff-pay/stubs") == {"owner", "accountant"}


# --------------------------------------------------------------------------- #
# Flow (Postgres)                                                              #
# --------------------------------------------------------------------------- #

WEEK = {"period_start": "2026-09-21", "period_end": "2026-09-27"}


@pytest.fixture(autouse=True)
def _reset_rate_limits() -> Iterator[None]:
    ratelimit._BUCKETS.clear()
    yield
    ratelimit._BUCKETS.clear()


async def _user(db: AsyncSession, carrier: Carrier, role: str, name: str) -> User:
    user = User(
        email=f"{name.lower()}-{uuid.uuid4().hex[:6]}@example.com",
        full_name=name,
        hashed_password=hash_password("password1"),
    )
    db.add(user)
    await db.flush()
    db.add(UserRole(user_id=user.id, carrier_id=carrier.id, role=role))
    await db.commit()
    return user


def _h(user: User, carrier: Carrier) -> dict[str, str]:
    token = create_access_token(user_id=user.id, carrier_id=carrier.id, role="x")
    return {"Authorization": f"Bearer {token}"}


async def _load(
    db: AsyncSession, carrier: Carrier, rate: str, delivered: datetime, status: str = "booked"
) -> Load:
    load = Load(
        carrier_id=carrier.id,
        rate=Decimal(rate),
        delivery_time=delivered,
        pickup_location="Dallas, TX",
        delivery_location="Atlanta, GA",
        status=status,
    )
    db.add(load)
    await db.commit()
    return load


@pytest.mark.asyncio
@requires_postgres
async def test_dispatcher_commission_setup_stub_and_privacy(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    carrier = Carrier(name="Nehim Test")
    db_session.add(carrier)
    await db_session.flush()
    owner = await _user(db_session, carrier, "owner", "Ayele")
    maria = await _user(db_session, carrier, "dispatcher", "Maria")
    driver = Driver(carrier_id=carrier.id, full_name="Marcus", phone="+12025550101")
    db_session.add(driver)
    await db_session.commit()

    # Maria dispatches two loads this week; one load she doesn't touch; one outside the week.
    in_week = [
        await _load(db_session, carrier, "2000.00", datetime(2026, 9, 23, 10)),
        await _load(db_session, carrier, "2210.00", datetime(2026, 9, 27, 18)),
    ]
    other = await _load(db_session, carrier, "5000.00", datetime(2026, 9, 24, 9))
    late = await _load(db_session, carrier, "9000.00", datetime(2026, 9, 28, 1))
    for ld in [*in_week, late]:
        r = await client.patch(
            f"/operator/loads/{ld.id}/assign",
            json={"driver_id": str(driver.id)},
            headers=_h(maria, carrier),
        )
        assert r.status_code == 200, r.text
    await client.patch(
        f"/operator/loads/{other.id}/assign",
        json={"driver_id": str(driver.id)},
        headers=_h(owner, carrier),
    )
    stamped = (await db_session.execute(select(Load.id, Load.dispatched_by_user_id))).all()
    assert dict(stamped)[in_week[0].id] == maria.id and dict(stamped)[other.id] == owner.id

    # Owner sets Maria's pay: $500/week + $20/hr + 5% of her loads, 1099.
    setup = await client.put(
        f"/operator/staff-pay/profiles/{maria.id}",
        json={"weekly_salary": 500, "hourly_rate": 20, "commission_pct": 5},
        headers=_h(owner, carrier),
    )
    assert setup.status_code == 200, setup.text
    assert setup.json()["worker_type"] == "1099"

    preview = await client.get(
        "/operator/staff-pay/preview",
        params={"user_id": str(maria.id), **WEEK},
        headers=_h(owner, carrier),
    )
    assert preview.status_code == 200, preview.text
    lines = preview.json()["lines"]
    commission = next(ln for ln in lines if ln["kind"] == "commission")
    assert commission["quantity"] == 4210.0 and commission["amount"] == 210.5
    assert sorted(commission["load_ids"]) == sorted(str(ld.id) for ld in in_week)
    assert next(ln for ln in lines if ln["kind"] == "salary")["amount"] == 500.0

    # Fill in 10 hours and a $50 bonus; send a wrong client total to prove the server recomputes.
    for ln in lines:
        if ln["kind"] == "hourly":
            ln["quantity"], ln["amount"] = 10, 1
    lines.append({"kind": "bonus", "label": "Great week", "amount": 50})
    stub = await client.post(
        "/operator/staff-pay/stubs",
        json={"user_id": str(maria.id), **WEEK, "lines": lines},
        headers=_h(owner, carrier),
    )
    assert stub.status_code == 201, stub.text
    body = stub.json()
    assert (body["gross_pay"], body["net_pay"], body["status"]) == (960.5, 960.5, "draft")

    # Maria can't see colleagues' pay, and drafts aren't in her own list yet.
    assert (
        await client.get("/operator/staff-pay/stubs", headers=_h(maria, carrier))
    ).status_code == 403
    assert (
        await client.get("/operator/staff-pay/profiles", headers=_h(maria, carrier))
    ).status_code == 403
    assert (await client.get("/operator/staff-pay/me", headers=_h(maria, carrier))).json()[
        "stubs"
    ] == []

    stub_id = body["id"]
    fin = await client.put(
        f"/operator/staff-pay/stubs/{stub_id}",
        json={"status": "finalized"},
        headers=_h(owner, carrier),
    )
    assert fin.status_code == 200
    edit_final = await client.put(
        f"/operator/staff-pay/stubs/{stub_id}",
        json={"lines": [{"kind": "bonus", "amount": 1}]},
        headers=_h(owner, carrier),
    )
    assert edit_final.status_code == 409
    paid = await client.put(
        f"/operator/staff-pay/stubs/{stub_id}", json={"status": "paid"}, headers=_h(owner, carrier)
    )
    assert paid.status_code == 200 and paid.json()["paid_at"]
    locked = await client.put(
        f"/operator/staff-pay/stubs/{stub_id}", json={"status": "draft"}, headers=_h(owner, carrier)
    )
    assert locked.status_code == 409
    assert (
        await client.delete(f"/operator/staff-pay/stubs/{stub_id}", headers=_h(owner, carrier))
    ).status_code == 409

    mine = (await client.get("/operator/staff-pay/me", headers=_h(maria, carrier))).json()
    assert [s["id"] for s in mine["stubs"]] == [stub_id]
    profiles = (await client.get("/operator/staff-pay/profiles", headers=_h(owner, carrier))).json()
    assert next(p for p in profiles if p["user_id"] == str(maria.id))["ytd_paid"] == 960.5

    actions = set((await db_session.execute(select(AuditLog.action))).scalars().all())
    assert {"staff_pay_profile_set", "staff_pay_stub_created", "staff_pay_stub_updated"} <= actions


@pytest.mark.asyncio
@requires_postgres
async def test_all_loads_scope_and_self_pay_guard(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    carrier = Carrier(name="Scope Co")
    db_session.add(carrier)
    await db_session.flush()
    owner = await _user(db_session, carrier, "owner", "Owner")
    acct = await _user(db_session, carrier, "accountant", "Acct")
    disp = await _user(db_session, carrier, "dispatcher", "Disp")
    # Unstamped historical loads count under all_loads; cancelled and offered never count.
    await _load(db_session, carrier, "1000.00", datetime(2026, 9, 22))
    await _load(db_session, carrier, "3000.00", datetime(2026, 9, 22), status="cancelled")
    await _load(db_session, carrier, "3000.00", datetime(2026, 9, 22), status="offered")

    r = await client.put(
        f"/operator/staff-pay/profiles/{disp.id}",
        json={"commission_pct": 10, "commission_scope": "all_loads"},
        headers=_h(acct, carrier),
    )
    assert r.status_code == 200, r.text
    prev = await client.get(
        "/operator/staff-pay/preview",
        params={"user_id": str(disp.id), **WEEK},
        headers=_h(acct, carrier),
    )
    [line] = prev.json()["lines"]
    assert (line["quantity"], line["amount"]) == (1000.0, 100.0)

    # The accountant can't set or pay themselves; the owner can set the accountant's pay.
    own = await client.put(
        f"/operator/staff-pay/profiles/{acct.id}",
        json={"weekly_salary": 9999},
        headers=_h(acct, carrier),
    )
    assert own.status_code == 403
    own_stub = await client.post(
        "/operator/staff-pay/stubs",
        json={"user_id": str(acct.id), **WEEK, "lines": [{"kind": "bonus", "amount": 1}]},
        headers=_h(acct, carrier),
    )
    assert own_stub.status_code == 403
    by_owner = await client.put(
        f"/operator/staff-pay/profiles/{acct.id}",
        json={"weekly_salary": 800},
        headers=_h(owner, carrier),
    )
    assert by_owner.status_code == 200

    empty = await client.put(
        f"/operator/staff-pay/profiles/{disp.id}", json={}, headers=_h(owner, carrier)
    )
    assert empty.status_code == 400
    long_period = await client.get(
        "/operator/staff-pay/preview",
        params={"user_id": str(disp.id), "period_start": "2026-08-01", "period_end": "2026-09-27"},
        headers=_h(owner, carrier),
    )
    assert long_period.status_code == 400


@pytest.mark.asyncio
@requires_postgres
async def test_other_carriers_pay_is_out_of_reach(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    a = Carrier(name="A")
    b = Carrier(name="B")
    db_session.add_all([a, b])
    await db_session.flush()
    owner_a = await _user(db_session, a, "owner", "OwnerA")
    disp_a = await _user(db_session, a, "dispatcher", "DispA")
    owner_b = await _user(db_session, b, "owner", "OwnerB")

    await client.put(
        f"/operator/staff-pay/profiles/{disp_a.id}",
        json={"weekly_salary": 500},
        headers=_h(owner_a, a),
    )
    stub = await client.post(
        "/operator/staff-pay/stubs",
        json={"user_id": str(disp_a.id), **WEEK, "lines": [{"kind": "salary", "amount": 500}]},
        headers=_h(owner_a, a),
    )
    stub_id = stub.json()["id"]

    b_h = _h(owner_b, b)
    assert (
        await client.put(
            f"/operator/staff-pay/profiles/{disp_a.id}", json={"weekly_salary": 1}, headers=b_h
        )
    ).status_code == 404
    assert (
        await client.get(
            "/operator/staff-pay/preview", params={"user_id": str(disp_a.id), **WEEK}, headers=b_h
        )
    ).status_code == 404
    assert (
        await client.put(
            f"/operator/staff-pay/stubs/{stub_id}", json={"status": "paid"}, headers=b_h
        )
    ).status_code == 404
    assert (await client.get("/operator/staff-pay/stubs", headers=b_h)).json() == []
    assert [
        p["user_id"] for p in (await client.get("/operator/staff-pay/profiles", headers=b_h)).json()
    ] == [str(owner_b.id)]


@pytest.mark.asyncio
@requires_postgres
async def test_stub_shows_position_and_running_paid_this_year(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    carrier = Carrier(name="Nehim Trucking")
    db_session.add(carrier)
    await db_session.flush()
    owner = await _user(db_session, carrier, "owner", "Owner")
    oli = await _user(db_session, carrier, "dispatcher", "Oli")
    h = _h(owner, carrier)
    await client.put(
        f"/operator/staff-pay/profiles/{oli.id}", json={"weekly_salary": 200}, headers=h
    )

    ids = []
    for start, end, amount in [
        ("2026-09-14", "2026-09-20", 200),
        ("2026-09-21", "2026-09-27", 230),
    ]:
        r = await client.post(
            "/operator/staff-pay/stubs",
            json={
                "user_id": str(oli.id),
                "period_start": start,
                "period_end": end,
                "lines": [{"kind": "salary", "amount": amount}],
                "status": "finalized",
            },
            headers=h,
        )
        assert r.json()["position"] == "Dispatcher"
        ids.append(r.json()["id"])

    # Nothing paid yet → 0 on both.
    stubs = {s["id"]: s for s in (await client.get("/operator/staff-pay/stubs", headers=h)).json()}
    assert [stubs[i]["ytd_paid_to_date"] for i in ids] == [0.0, 0.0]

    for i in ids:
        await client.put(f"/operator/staff-pay/stubs/{i}", json={"status": "paid"}, headers=h)
    stubs = {s["id"]: s for s in (await client.get("/operator/staff-pay/stubs", headers=h)).json()}
    # Each stub shows the total paid up to its own week, not today's total.
    assert [stubs[i]["ytd_paid_to_date"] for i in ids] == [200.0, 430.0]

    # A later promotion doesn't rewrite what the old stubs say.
    await client.patch(f"/operator/team/members/{oli.id}", json={"role": "accountant"}, headers=h)
    mine = (await client.get("/operator/staff-pay/me", headers=_h(oli, carrier))).json()
    assert {s["position"] for s in mine["stubs"]} == {"Dispatcher"}
    assert mine["ytd_paid"] == 430.0
