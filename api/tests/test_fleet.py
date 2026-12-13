"""Fleet management: add, edit, remove and restore drivers, trucks and trailers.

The validation tests are pure and run in CI. The flow tests drive the real
routes against Postgres and skip unless TEST_DATABASE_URL is set. Every name,
phone and VIN here is made up.
"""

import uuid
from collections.abc import Iterator

import pytest
from fastapi import HTTPException
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.jwt import create_access_token, hash_password
from src.db.models import AuditLog, Carrier, DeviceToken, Driver, Load, User, UserRole
from src.middleware import ratelimit
from src.routes.fleet_api import normalize_us_phone
from tests.conftest import requires_postgres

# 555-01xx numbers are reserved for fiction.
PHONE_A = "(202) 555-0101"
PHONE_B = "202-555-0102"
VIN = "1FUJGLDR5CLBP8834"


# --------------------------------------------------------------------------- #
# Pure                                                                         #
# --------------------------------------------------------------------------- #


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("2025550101", "+12025550101"),
        ("(202) 555-0101", "+12025550101"),
        ("+1 202 555 0101", "+12025550101"),
        ("1-202-555-0101", "+12025550101"),
    ],
)
def test_phone_normalizes_to_e164(raw: str, expected: str) -> None:
    assert normalize_us_phone(raw) == expected


@pytest.mark.parametrize("bad", ["", "555-0101", "+44 20 7946 0958", "0025550101"])
def test_bad_phone_is_refused(bad: str) -> None:
    with pytest.raises(HTTPException) as err:
        normalize_us_phone(bad)
    assert err.value.status_code == 400


# --------------------------------------------------------------------------- #
# Flow (Postgres)                                                              #
# --------------------------------------------------------------------------- #


@pytest.fixture(autouse=True)
def _reset_rate_limits() -> Iterator[None]:
    ratelimit._BUCKETS.clear()
    yield
    ratelimit._BUCKETS.clear()


async def _carrier_with(db: AsyncSession, name: str, role: str = "owner") -> tuple[Carrier, User]:
    carrier = Carrier(name=name)
    db.add(carrier)
    await db.flush()
    user = User(
        email=f"{role}-{uuid.uuid4().hex[:8]}@example.com",
        full_name=f"{name} {role}",
        hashed_password=hash_password("testpass1"),
    )
    db.add(user)
    await db.flush()
    db.add(UserRole(user_id=user.id, carrier_id=carrier.id, role=role))
    await db.commit()
    return carrier, user


async def _add_user(db: AsyncSession, carrier: Carrier, role: str) -> User:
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


def _auth(user: User, carrier: Carrier) -> dict[str, str]:
    token = create_access_token(user_id=user.id, carrier_id=carrier.id, role="owner")
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
@requires_postgres
async def test_driver_add_edit_remove_restore(client: AsyncClient, db_session: AsyncSession) -> None:
    carrier, owner = await _carrier_with(db_session, "Fleet Test A")
    h = _auth(owner, carrier)

    # Add, with validation.
    bad = await client.post("/operator/drivers", json={"full_name": "  ", "phone": PHONE_A}, headers=h)
    assert bad.status_code == 400
    bad_phone = await client.post(
        "/operator/drivers", json={"full_name": "Test Driver", "phone": "12345"}, headers=h
    )
    assert bad_phone.status_code == 400

    resp = await client.post(
        "/operator/drivers",
        json={
            "full_name": "Test Driver One",
            "phone": PHONE_A,
            "email": "Driver.One@Example.com",
            "cdl_state": "md",
            "cdl_expiry": "2028-04-30",
            "medical_card_expiry": "2027-01-15",
            "preferred_language": "es",
            "commission_rate": 25,
        },
        headers=h,
    )
    assert resp.status_code == 201, resp.text
    d = resp.json()
    assert d["phone"] == "+12025550101"
    assert d["email"] == "driver.one@example.com"
    assert d["cdl_state"] == "MD"
    assert d["medical_card_expiry"] == "2027-01-15"
    assert d["status"] == "available"
    assert d["invite"] == "not_sent"
    driver_id = d["id"]

    # The same phone can't belong to two active drivers, even at another carrier.
    dup = await client.post(
        "/operator/drivers", json={"full_name": "Someone Else", "phone": "2025550101"}, headers=h
    )
    assert dup.status_code == 409
    other, other_owner = await _carrier_with(db_session, "Fleet Test B")
    cross = await client.post(
        "/operator/drivers",
        json={"full_name": "Someone Else", "phone": PHONE_A},
        headers=_auth(other_owner, other),
    )
    assert cross.status_code == 409
    # …and the other carrier can't see, edit or remove this one.
    assert (
        await client.patch(
            f"/operator/drivers/{driver_id}",
            json={"full_name": "Hijack"},
            headers=_auth(other_owner, other),
        )
    ).status_code == 404
    assert (
        await client.delete(f"/operator/drivers/{driver_id}", headers=_auth(other_owner, other))
    ).status_code == 404

    # Edit: only the fields sent change; null clears an optional one.
    edited = await client.patch(
        f"/operator/drivers/{driver_id}",
        json={"full_name": "Test Driver Uno", "email": None, "notes": "Prefers night runs"},
        headers=h,
    )
    assert edited.status_code == 200, edited.text
    e = edited.json()
    assert e["full_name"] == "Test Driver Uno"
    assert e["email"] is None
    assert e["notes"] == "Prefers night runs"
    assert e["cdl_state"] == "MD"

    # A driver manager can edit a driver but not their pay.
    manager = await _add_user(db_session, carrier, "driver_manager")
    mh = _auth(manager, carrier)
    assert (
        await client.patch(f"/operator/drivers/{driver_id}", json={"commission_rate": 30}, headers=mh)
    ).status_code == 403
    assert (
        await client.patch(f"/operator/drivers/{driver_id}", json={"cdl_number": "X123"}, headers=mh)
    ).status_code == 200
    # Read-only staff can't change drivers at all.
    viewer = await _add_user(db_session, carrier, "read_only")
    assert (
        await client.post(
            "/operator/drivers",
            json={"full_name": "Nope", "phone": PHONE_B},
            headers=_auth(viewer, carrier),
        )
    ).status_code == 403

    # Removal is refused while the driver is on a moving load.
    load = Load(
        carrier_id=carrier.id,
        load_number="TEST-1",
        status="in_transit",
        assigned_driver_id=uuid.UUID(driver_id),
    )
    db_session.add(load)
    db_session.add(
        DeviceToken(
            carrier_id=carrier.id,
            driver_id=uuid.UUID(driver_id),
            token="ExponentPushToken[test-fleet]",
            role="driver",
        )
    )
    await db_session.commit()
    blocked = await client.delete(f"/operator/drivers/{driver_id}", headers=h)
    assert blocked.status_code == 409
    assert "TEST-1" in blocked.json()["detail"]

    load.status = "delivered"
    await db_session.commit()
    removed = await client.delete(f"/operator/drivers/{driver_id}", headers=h)
    assert removed.status_code == 200, removed.text
    assert removed.json()["archived_at"] is not None
    assert removed.json()["status"] == "off_duty"

    # Past load still points at the driver; push tokens are gone.
    await db_session.refresh(load)
    assert str(load.assigned_driver_id) == driver_id
    tokens = (
        await db_session.execute(
            select(DeviceToken).where(DeviceToken.driver_id == uuid.UUID(driver_id))
        )
    ).scalars().all()
    assert tokens == []

    # Gone from the default list, present with include_archived.
    listed = await client.get("/operator/drivers", headers=h)
    assert driver_id not in {x["id"] for x in listed.json()}
    with_removed = await client.get("/operator/drivers?include_archived=true", headers=h)
    assert driver_id in {x["id"] for x in with_removed.json()}

    # A removed driver can't be put on a load.
    load2 = Load(carrier_id=carrier.id, load_number="TEST-2", status="booked")
    db_session.add(load2)
    await db_session.commit()
    assign = await client.patch(
        f"/operator/loads/{load2.id}/assign", json={"driver_id": driver_id}, headers=h
    )
    assert assign.status_code == 400

    # Their phone is free again for a new driver; then restoring the old one is refused.
    reuse = await client.post(
        "/operator/drivers", json={"full_name": "New Driver", "phone": PHONE_A}, headers=h
    )
    assert reuse.status_code == 201
    refused = await client.post(f"/operator/drivers/{driver_id}/restore", headers=h)
    assert refused.status_code == 409
    await client.delete(f"/operator/drivers/{reuse.json()['id']}", headers=h)
    restored = await client.post(f"/operator/drivers/{driver_id}/restore", headers=h)
    assert restored.status_code == 200
    assert restored.json()["archived_at"] is None
    assert restored.json()["status"] == "available"

    actions = (
        await db_session.execute(
            select(AuditLog.action).where(
                AuditLog.carrier_id == carrier.id, AuditLog.entity_id == driver_id
            )
        )
    ).scalars().all()
    assert {"driver_created", "driver_updated", "driver_archived", "driver_restored"} <= set(actions)


@pytest.mark.asyncio
@requires_postgres
async def test_removed_driver_is_signed_out(client: AsyncClient, db_session: AsyncSession) -> None:
    carrier, owner = await _carrier_with(db_session, "Fleet Test C")
    driver = Driver(carrier_id=carrier.id, full_name="Test Driver Two", phone="+12025550103")
    db_session.add(driver)
    await db_session.commit()
    token = create_access_token(user_id=driver.id, carrier_id=carrier.id, role="driver")
    dh = {"Authorization": f"Bearer {token}"}

    assert (await client.get("/driver/me", headers=dh)).status_code == 200
    await client.delete(f"/operator/drivers/{driver.id}", headers=_auth(owner, carrier))
    assert (await client.get("/driver/me", headers=dh)).status_code == 401
    assert (await client.post("/driver/auth/refresh", headers=dh)).status_code == 401


@pytest.mark.asyncio
@requires_postgres
async def test_trucks_and_trailers(client: AsyncClient, db_session: AsyncSession) -> None:
    carrier, owner = await _carrier_with(db_session, "Fleet Test D")
    h = _auth(owner, carrier)
    drv = await client.post(
        "/operator/drivers", json={"full_name": "Test Driver Three", "phone": "2025550104"}, headers=h
    )
    driver_id = drv.json()["id"]

    bad_vin = await client.post(
        "/operator/trucks", json={"unit_number": "101", "vin": "SHORT"}, headers=h
    )
    assert bad_vin.status_code == 400
    t = await client.post(
        "/operator/trucks",
        json={
            "unit_number": "101",
            "vin": VIN.lower(),
            "plate_state": "va",
            "year": 2022,
            "make": "Freightliner",
            "current_driver_id": driver_id,
            "registration_expiry": "2027-06-30",
        },
        headers=h,
    )
    assert t.status_code == 201, t.text
    truck = t.json()
    assert truck["vin"] == VIN
    assert truck["plate_state"] == "VA"
    assert truck["current_driver_name"] == "Test Driver Three"

    assert (
        await client.post("/operator/trucks", json={"unit_number": " 101 "}, headers=h)
    ).status_code == 409

    # Moving the driver to a second truck unhooks them from the first.
    t2 = await client.post(
        "/operator/trucks", json={"unit_number": "102", "current_driver_id": driver_id}, headers=h
    )
    assert t2.status_code == 201
    trucks = {x["unit_number"]: x for x in (await client.get("/operator/trucks", headers=h)).json()}
    assert trucks["101"]["current_driver_id"] is None
    assert trucks["102"]["current_driver_id"] == driver_id

    # Trailers: add, hook to a truck, edit, remove.
    tr = await client.post(
        "/operator/trailers",
        json={
            "unit_number": "T-7",
            "trailer_type": "reefer",
            "length_ft": 53,
            "current_truck_id": truck["id"],
        },
        headers=h,
    )
    assert tr.status_code == 201, tr.text
    trailer = tr.json()
    assert trailer["current_truck_unit"] == "101"
    assert (
        await client.post(
            "/operator/trailers", json={"unit_number": "T-8", "trailer_type": "boat"}, headers=h
        )
    ).status_code == 400
    patched = await client.patch(
        f"/operator/trailers/{trailer['id']}", json={"length_ft": 48}, headers=h
    )
    assert patched.json()["length_ft"] == 48

    # Removing a truck unhooks its trailer and driver; it leaves the list.
    gone = await client.delete(f"/operator/trucks/{truck['id']}", headers=h)
    assert gone.status_code == 200 and gone.json()["archived_at"]
    trailers = (await client.get("/operator/trailers", headers=h)).json()
    assert trailers[0]["current_truck_id"] is None
    units = {x["unit_number"] for x in (await client.get("/operator/trucks", headers=h)).json()}
    assert units == {"102"}

    # A truck on a moving load can't be removed.
    db_session.add(
        Load(
            carrier_id=carrier.id,
            load_number="TEST-3",
            status="dispatched",
            assigned_truck_id=uuid.UUID(t2.json()["id"]),
        )
    )
    await db_session.commit()
    assert (await client.delete(f"/operator/trucks/{t2.json()['id']}", headers=h)).status_code == 409

    # Restore, and the unit number check on restore.
    assert (
        await client.post(f"/operator/trucks/{truck['id']}/restore", headers=h)
    ).json()["archived_at"] is None
    rm = await client.delete(f"/operator/trailers/{trailer['id']}", headers=h)
    assert rm.json()["archived_at"]
    assert (await client.get("/operator/trailers", headers=h)).json() == []
    assert len((await client.get("/operator/trailers?include_archived=true", headers=h)).json()) == 1
