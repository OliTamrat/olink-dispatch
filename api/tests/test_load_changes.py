"""Changing a load after booking: edit, cancel, reopen, status, stops, detention, lumper.

The pure tests run in CI. The flow tests drive the real routes against
Postgres and skip unless TEST_DATABASE_URL is set. Every name and phone here
is made up.
"""

import uuid
from collections.abc import Iterator
from datetime import datetime, timedelta
from decimal import Decimal

import pytest
from fastapi import HTTPException
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.jwt import create_access_token, hash_password
from src.db.models import AuditLog, Carrier, Driver, Invoice, Load, LoadStop, User, UserRole
from src.middleware import ratelimit
from src.routes.load_changes_api import (
    charges_out,
    deliveries_left,
    detention_summary,
    parse_money,
    parse_moment,
    parse_wall_time,
)
from tests.conftest import requires_postgres

# --------------------------------------------------------------------------- #
# Pure                                                                         #
# --------------------------------------------------------------------------- #

T0 = datetime(2027, 1, 15, 8, 0)


def _stop(seq: int, kind: str, arrived: datetime | None, departed: datetime | None) -> LoadStop:
    return LoadStop(
        id=uuid.uuid4(), carrier_id=uuid.uuid4(), load_id=uuid.uuid4(), seq=seq, kind=kind,
        location=f"Stop {seq}", arrived_at=arrived, departed_at=departed,
    )


def test_detention_counts_hours_past_free_time_at_each_stop() -> None:
    load = Load(rate=Decimal("2000"), detention_rate=Decimal("50"), status="delivered")
    stops = [
        _stop(0, "pickup", T0, T0 + timedelta(hours=5)),               # 3 billable
        _stop(1, "delivery", T0 + timedelta(hours=9), T0 + timedelta(hours=10, minutes=30)),  # 0
        _stop(2, "delivery", T0 + timedelta(hours=12), None),          # still there
    ]
    d = detention_summary(load, stops)
    assert d["free_hours"] == 2.0
    assert d["free_hours_default"] is True
    assert d["billable_hours"] == 3.0
    assert d["computed_amount"] == 150.0
    assert d["amount"] == 150.0
    assert d["typed_in"] is False
    assert [p["seq"] for p in d["per_stop"]] == [0, 1]


def test_typed_detention_total_wins_and_custom_free_time() -> None:
    load = Load(detention_rate=Decimal("60"), detention_free_hours=Decimal("1"),
                detention_amount=Decimal("75"), status="delivered")
    d = detention_summary(load, [_stop(0, "pickup", T0, T0 + timedelta(hours=4))])
    assert d["computed_amount"] == 180.0
    assert d["amount"] == 75.0
    assert d["typed_in"] is True


def test_no_rate_means_no_detention_amount() -> None:
    load = Load(status="delivered")
    d = detention_summary(load, [_stop(0, "pickup", T0, T0 + timedelta(hours=6))])
    assert d["billable_hours"] == 4.0
    assert d["computed_amount"] is None
    assert d["amount"] is None


def test_lumper_is_billed_back_only_when_our_side_paid_it() -> None:
    load = Load(rate=Decimal("1000"), lumper_amount=Decimal("120"), lumper_paid_by="driver",
                status="delivered")
    assert charges_out(load, [])["total_billable"] == 1120.0
    load.lumper_paid_by = "broker"
    assert charges_out(load, [])["total_billable"] == 1000.0


def test_cancelled_load_bills_only_the_truck_order_not_used_fee() -> None:
    load = Load(rate=Decimal("1000"), tonu_amount=Decimal("150"), status="cancelled")
    assert charges_out(load, [])["total_billable"] == 150.0


def test_deliveries_left_counts_drops_not_yet_left() -> None:
    stops = [
        _stop(0, "pickup", T0, T0),
        _stop(1, "delivery", T0, T0 + timedelta(hours=1)),
        _stop(2, "delivery", None, None),
    ]
    assert deliveries_left(stops) == 1


def test_moment_converts_offsets_to_utc_and_wall_time_keeps_the_clock() -> None:
    assert parse_moment("2027-01-15T08:00:00-05:00", "x") == datetime(2027, 1, 15, 13, 0)
    assert parse_moment("2027-01-15T13:00:00Z", "x") == datetime(2027, 1, 15, 13, 0)
    assert parse_moment("2027-01-15T13:00", "x") == datetime(2027, 1, 15, 13, 0)
    assert parse_wall_time("2027-01-15T08:00:00-05:00", "x") == datetime(2027, 1, 15, 8, 0)
    assert parse_moment("", "x") is None
    with pytest.raises(HTTPException):
        parse_moment("tomorrow", "x")


@pytest.mark.parametrize("bad", ["-1", "abc", "100001"])
def test_bad_money_is_refused(bad: str) -> None:
    with pytest.raises(HTTPException) as err:
        parse_money(bad, "Rate")
    assert err.value.status_code == 400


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


def _h(user: User, carrier: Carrier) -> dict[str, str]:
    token = create_access_token(user_id=user.id, carrier_id=carrier.id, role="owner")
    return {"Authorization": f"Bearer {token}"}


def _dh(driver: Driver) -> dict[str, str]:
    token = create_access_token(user_id=driver.id, carrier_id=driver.carrier_id, role="driver")
    return {"Authorization": f"Bearer {token}"}


async def _new_load(client: AsyncClient, h: dict[str, str], **extra: object) -> dict:
    body = {
        "load_number": "T-100",
        "pickup_location": "Baltimore, MD",
        "pickup_time": "2027-01-15T08:00",
        "delivery_location": "Columbus, OH",
        "delivery_time": "2027-01-16T14:00",
        "rate": 2100,
        **extra,
    }
    resp = await client.post("/operator/loads", json=body, headers=h)
    assert resp.status_code == 200, resp.text
    return resp.json()


@pytest.mark.asyncio
@requires_postgres
async def test_edit_load_changes_only_sent_fields_and_is_audited(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    carrier, owner = await _carrier(db_session, "Load Edit A")
    h = _h(owner, carrier)
    load = await _new_load(client, h)

    detail = (await client.get(f"/operator/loads/{load['id']}", headers=h)).json()
    assert [s["id"] for s in detail["stops"]] == ["derived-0", "derived-1"]
    assert detail["charges"]["total_billable"] == 2100.0

    r = await client.patch(
        f"/operator/loads/{load['id']}",
        json={"rate": "2350.50", "delivery_location": "Dayton, OH", "commodity": None},
        headers=h,
    )
    assert r.status_code == 200, r.text
    e = r.json()
    assert e["rate"] == 2350.5
    assert e["delivery_location"] == "Dayton, OH"
    assert e["pickup_location"] == "Baltimore, MD"

    assert (await client.patch(f"/operator/loads/{load['id']}", json={"pickup_location": " "},
                               headers=h)).status_code == 400
    assert (await client.patch(f"/operator/loads/{load['id']}", json={"rate": -5},
                               headers=h)).status_code == 400
    assert (await client.patch(f"/operator/loads/{load['id']}", json={"equipment_type": "boat"},
                               headers=h)).status_code == 400

    audit = (await db_session.execute(
        select(AuditLog).where(AuditLog.entity_id == load["id"], AuditLog.action == "load_edited")
    )).scalars().all()
    assert len(audit) == 1
    assert audit[0].log_metadata["changes"]["rate"] == [2100.0, 2350.5]

    # Another carrier can't see or change it.
    other, other_owner = await _carrier(db_session, "Load Edit B")
    oh = _h(other_owner, other)
    assert (await client.get(f"/operator/loads/{load['id']}", headers=oh)).status_code == 404
    assert (await client.patch(f"/operator/loads/{load['id']}", json={"rate": 1},
                               headers=oh)).status_code == 404
    assert (await client.post(f"/operator/loads/{load['id']}/cancel", json={"reason": "nope"},
                              headers=oh)).status_code == 404
    assert (await client.get("/operator/loads/not-a-uuid", headers=h)).status_code == 404


@pytest.mark.asyncio
@requires_postgres
async def test_stops_replace_sync_ends_and_keep_recorded_times(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    carrier, owner = await _carrier(db_session, "Load Stops A")
    h = _h(owner, carrier)
    load = await _new_load(client, h)
    url = f"/operator/loads/{load['id']}/stops"

    bad_order = await client.put(url, json={"stops": [
        {"kind": "delivery", "location": "A"}, {"kind": "pickup", "location": "B"}]}, headers=h)
    assert bad_order.status_code == 400
    bad_window = await client.put(url, json={"stops": [
        {"kind": "pickup", "location": "A", "appt_start": "2027-01-15T10:00",
         "appt_end": "2027-01-15T09:00"},
        {"kind": "delivery", "location": "B"}]}, headers=h)
    assert bad_window.status_code == 400

    r = await client.put(url, json={"stops": [
        {"kind": "pickup", "location": "Baltimore, MD", "appt_start": "2027-01-15T08:00",
         "reference": "PU-1"},
        {"kind": "pickup", "location": "York, PA", "appt_start": "2027-01-15T11:00"},
        {"kind": "delivery", "location": "Pittsburgh, PA", "appt_start": "2027-01-16T07:00"},
        {"kind": "delivery", "location": "Columbus, OH", "appt_start": "2027-01-16T14:00",
         "reference": "DEL-9"},
    ]}, headers=h)
    assert r.status_code == 200, r.text
    d = r.json()
    assert [s["location"] for s in d["stops"]] == [
        "Baltimore, MD", "York, PA", "Pittsburgh, PA", "Columbus, OH"]
    assert d["pickup_location"] == "Baltimore, MD"
    assert d["delivery_location"] == "Columbus, OH"
    assert d["delivery_number"] == "DEL-9"
    first_id = d["stops"][0]["id"]

    # Record times at the first pickup: 4h on site.
    t = await client.patch(f"{url}/{first_id}", json={
        "arrived_at": "2026-12-01T13:00:00Z", "departed_at": "2026-12-01T17:00:00Z"}, headers=h)
    assert t.status_code == 200, t.text
    assert t.json()["charges"]["detention"]["billable_hours"] == 2.0
    backwards = await client.patch(f"{url}/{first_id}", json={
        "arrived_at": "2026-12-01T13:00:00Z", "departed_at": "2026-12-01T12:00:00Z"}, headers=h)
    assert backwards.status_code == 400
    future = await client.patch(f"{url}/{first_id}", json={
        "arrived_at": (datetime.now() + timedelta(days=2)).isoformat()}, headers=h)
    assert future.status_code == 400

    # Drop York and reorder; Baltimore keeps its recorded times.
    stops = t.json()["stops"]
    r2 = await client.put(url, json={"stops": [
        {"id": stops[0]["id"], "kind": "pickup", "location": "Baltimore, MD"},
        {"id": stops[3]["id"], "kind": "delivery", "location": "Columbus, OH"},
        {"id": stops[2]["id"], "kind": "delivery", "location": "Pittsburgh, PA"},
    ]}, headers=h)
    assert r2.status_code == 200, r2.text
    d2 = r2.json()
    assert [s["location"] for s in d2["stops"]] == ["Baltimore, MD", "Columbus, OH", "Pittsburgh, PA"]
    assert d2["stops"][0]["arrived_at"] == "2026-12-01T13:00:00"
    assert d2["delivery_location"] == "Pittsburgh, PA"
    rows = (await db_session.execute(
        select(LoadStop).where(LoadStop.load_id == uuid.UUID(load["id"]))
    )).scalars().all()
    assert len(rows) == 3


@pytest.mark.asyncio
@requires_postgres
async def test_derived_stop_times_write_the_two_stops(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    carrier, owner = await _carrier(db_session, "Load Derived A")
    h = _h(owner, carrier)
    load = await _new_load(client, h)
    r = await client.patch(f"/operator/loads/{load['id']}/stops/derived-1",
                           json={"arrived_at": "2026-12-02T19:00:00Z"}, headers=h)
    assert r.status_code == 200, r.text
    stops = r.json()["stops"]
    assert [s["derived"] for s in stops] == [False, False]
    assert stops[1]["arrived_at"] == "2026-12-02T19:00:00"
    # A stale derived id after that is refused rather than writing twice.
    again = await client.patch(f"/operator/loads/{load['id']}/stops/derived-0",
                               json={"arrived_at": "2026-12-01T13:00:00Z"}, headers=h)
    assert again.status_code == 409


@pytest.mark.asyncio
@requires_postgres
async def test_charges_and_permissions(client: AsyncClient, db_session: AsyncSession) -> None:
    carrier, owner = await _carrier(db_session, "Load Charges A")
    h = _h(owner, carrier)
    load = await _new_load(client, h)
    url = f"/operator/loads/{load['id']}/charges"

    no_payer = await client.put(url, json={"lumper_amount": 120}, headers=h)
    assert no_payer.status_code == 400
    r = await client.put(url, json={"detention_rate": 50, "detention_free_hours": 3,
                                    "lumper_amount": 120, "lumper_paid_by": "driver"}, headers=h)
    assert r.status_code == 200, r.text
    c = r.json()["charges"]
    assert c["detention"]["free_hours"] == 3.0
    assert c["lumper_billable"] == 120.0
    assert c["total_billable"] == 2220.0
    tonu_live = await client.put(url, json={"tonu_amount": 100}, headers=h)
    assert tonu_live.status_code == 400

    accountant = await _user(db_session, carrier, "accountant")
    ah = _h(accountant, carrier)
    assert (await client.put(url, json={"detention_amount": 90}, headers=ah)).status_code == 200
    assert (await client.patch(f"/operator/loads/{load['id']}", json={"rate": 1},
                               headers=ah)).status_code == 403
    assert (await client.post(f"/operator/loads/{load['id']}/cancel", json={"reason": "test"},
                              headers=ah)).status_code == 403

    dm = await _user(db_session, carrier, "driver_manager")
    dmh = _h(dm, carrier)
    assert (await client.put(url, json={"detention_amount": 1}, headers=dmh)).status_code == 403
    assert (await client.patch(f"/operator/loads/{load['id']}/stops/derived-0",
                               json={"arrived_at": "2026-12-01T13:00:00Z"},
                               headers=dmh)).status_code == 200

    ro = await _user(db_session, carrier, "read_only")
    assert (await client.post(f"/operator/loads/{load['id']}/status", json={"status": "booked"},
                              headers=_h(ro, carrier))).status_code == 403


@pytest.mark.asyncio
@requires_postgres
async def test_cancel_reopen_and_status(client: AsyncClient, db_session: AsyncSession) -> None:
    carrier, owner = await _carrier(db_session, "Load Cancel A")
    h = _h(owner, carrier)
    driver = Driver(carrier_id=carrier.id, full_name="Test Driver Two", phone="+12025550111")
    db_session.add(driver)
    await db_session.commit()
    load = await _new_load(client, h, driver_id=str(driver.id))
    lid = load["id"]
    assert load["status"] == "dispatched"

    # Status: moving forward records the time at the stop.
    s = await client.post(f"/operator/loads/{lid}/status", json={"status": "at_pickup"}, headers=h)
    assert s.status_code == 200, s.text
    assert s.json()["stops"][0]["arrived_at"] is not None
    assert (await client.post(f"/operator/loads/{lid}/status", json={"status": "cancelled"},
                              headers=h)).status_code == 400
    assert (await client.post(f"/operator/loads/{lid}/status", json={"status": "lost"},
                              headers=h)).status_code == 400

    # Cancel needs a reason; a sent invoice blocks it.
    assert (await client.post(f"/operator/loads/{lid}/cancel", json={"reason": " "},
                              headers=h)).status_code == 400
    inv = Invoice(carrier_id=carrier.id, load_id=uuid.UUID(lid), amount=Decimal("2100"),
                  status="submitted")
    db_session.add(inv)
    await db_session.commit()
    blocked = await client.post(f"/operator/loads/{lid}/cancel", json={"reason": "Broker cancelled"},
                                headers=h)
    assert blocked.status_code == 409
    inv.status = "void"
    await db_session.commit()

    c = await client.post(f"/operator/loads/{lid}/cancel",
                          json={"reason": "Broker cancelled", "tonu_amount": 150}, headers=h)
    assert c.status_code == 200, c.text
    cj = c.json()
    assert cj["status"] == "cancelled"
    assert cj["cancel_reason"] == "Broker cancelled"
    assert cj["charges"]["total_billable"] == 150.0
    assert (await client.patch(f"/operator/loads/{lid}", json={"rate": 1},
                               headers=h)).status_code == 409
    assert (await client.post(f"/operator/loads/{lid}/cancel", json={"reason": "again"},
                              headers=h)).status_code == 409

    # The driver no longer sees it as active.
    active = (await client.get("/driver/loads/active", headers=_dh(driver))).json()
    assert all(x["id"] != lid for x in active)

    re = await client.post(f"/operator/loads/{lid}/reopen", headers=h)
    assert re.status_code == 200, re.text
    rj = re.json()
    assert rj["status"] == "dispatched"
    assert rj["cancel_reason"] is None
    assert rj["charges"]["tonu_amount"] is None

    # A delivered load can't be cancelled.
    await client.post(f"/operator/loads/{lid}/status", json={"status": "delivered"}, headers=h)
    assert (await client.post(f"/operator/loads/{lid}/cancel", json={"reason": "late"},
                              headers=h)).status_code == 409

    actions = {a.action for a in (await db_session.execute(
        select(AuditLog).where(AuditLog.entity_id == lid))).scalars().all()}
    assert {"load_cancelled", "load_reopened", "load_status_set"} <= actions


@pytest.mark.asyncio
@requires_postgres
async def test_driver_taps_on_a_two_drop_load(client: AsyncClient, db_session: AsyncSession) -> None:
    carrier, owner = await _carrier(db_session, "Load Taps A")
    h = _h(owner, carrier)
    driver = Driver(carrier_id=carrier.id, full_name="Test Driver Three", phone="+12025550112")
    db_session.add(driver)
    await db_session.commit()
    load = await _new_load(client, h, driver_id=str(driver.id))
    lid = load["id"]
    await client.put(f"/operator/loads/{lid}/stops", json={"stops": [
        {"kind": "pickup", "location": "Baltimore, MD"},
        {"kind": "delivery", "location": "Pittsburgh, PA"},
        {"kind": "delivery", "location": "Columbus, OH"},
    ]}, headers=h)
    dh = _dh(driver)

    current = (await client.get("/driver/load", headers=dh)).json()["load"]
    assert [s["location"] for s in current["stops"]] == [
        "Baltimore, MD", "Pittsburgh, PA", "Columbus, OH"]
    assert "charges" not in current

    async def tap(status: str) -> dict:
        r = await client.post("/driver/load/status", json={"driver_status": status}, headers=dh)
        assert r.status_code == 200, r.text
        return r.json()

    await tap("at_pickup")
    await tap("loaded")
    await tap("at_delivery")
    first_drop = await tap("empty")
    # More drops to go: back on the road, not delivered.
    assert first_drop["load_status"] == "in_transit"
    nxt = (await client.get("/driver/load/next-stop", headers=dh)).json()
    assert nxt["address"] == "Columbus, OH"
    assert nxt["stop"] == "delivery"
    await tap("at_delivery")
    last = await tap("empty")
    assert last["load_status"] == "delivered"

    detail = (await client.get(f"/operator/loads/{lid}", headers=h)).json()
    assert all(s["arrived_at"] and s["departed_at"] for s in detail["stops"])
