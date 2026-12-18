"""Masked tax IDs: only the type and last four digits can ever be stored."""

import uuid
from collections.abc import Iterator
from datetime import datetime

import pytest
from httpx import AsyncClient
from pydantic import ValidationError
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.jwt import create_access_token, hash_password
from src.db.models import AuditLog, Carrier, Driver, DriverSettlement, User, UserRole
from src.middleware import ratelimit
from src.services.tax_id import TaxId, masked
from tests.conftest import requires_postgres


def test_masked_formats() -> None:
    assert masked("ssn", "1234") == "SSN xxx-xx-1234"
    assert masked("ein", "9876") == "EIN xx-xxx9876"
    assert masked(None, "1234") is None
    assert masked("ssn", None) is None


@pytest.mark.parametrize("bad", ["123", "12345", "12a4", "123-45-6789", "123456789"])
def test_only_four_digits_are_accepted(bad: str) -> None:
    with pytest.raises(ValidationError):
        TaxId(tax_id_type="ssn", tax_id_last4=bad)


@pytest.fixture(autouse=True)
def _reset_rate_limits() -> Iterator[None]:
    ratelimit._BUCKETS.clear()
    yield
    ratelimit._BUCKETS.clear()


async def _setup(db: AsyncSession) -> tuple[Carrier, User, Driver]:
    carrier = Carrier(
        name="Nehim Trucking",
        address="12215 Braxfield Ct #6, Rockville, MD 20852",
        contact_phone="+12029458518",
        contact_email="nehmtrucking@gmail.com",
        mc_number="MC-1219813",
        dot_number="3596118",
    )
    db.add(carrier)
    await db.flush()
    owner = User(
        email=f"o-{uuid.uuid4().hex[:6]}@example.com",
        full_name="Owner",
        hashed_password=hash_password("password1"),
    )
    db.add(owner)
    await db.flush()
    db.add(UserRole(user_id=owner.id, carrier_id=carrier.id, role="owner"))
    driver = Driver(carrier_id=carrier.id, full_name="Mesfin Tebbeno", phone="+17173303104")
    db.add(driver)
    await db.commit()
    return carrier, owner, driver


def _h(sub: uuid.UUID, carrier: Carrier, role: str = "owner") -> dict[str, str]:
    token = create_access_token(user_id=sub, carrier_id=carrier.id, role=role)
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
@requires_postgres
async def test_driver_tax_id_reaches_settlements_and_driver_app(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    carrier, owner, driver = await _setup(db_session)
    h = _h(owner.id, carrier)

    full = await client.patch(
        f"/operator/drivers/{driver.id}/tax-id",
        json={"tax_id_type": "ssn", "tax_id_last4": "123456789"},
        headers=h,
    )
    assert full.status_code == 422
    half = await client.patch(
        f"/operator/drivers/{driver.id}/tax-id", json={"tax_id_type": "ssn"}, headers=h
    )
    assert half.status_code == 400
    ok = await client.patch(
        f"/operator/drivers/{driver.id}/tax-id",
        json={"tax_id_type": "ssn", "tax_id_last4": "4321"},
        headers=h,
    )
    assert ok.status_code == 200 and ok.json()["tax_id_masked"] == "SSN xxx-xx-4321"

    # The digits never land in the audit log.
    meta = (
        await db_session.execute(
            select(AuditLog.log_metadata).where(AuditLog.action == "driver_tax_id_set")
        )
    ).scalar_one()
    assert "4321" not in str(meta)

    drivers = (await client.get("/operator/drivers", headers=h)).json()
    assert drivers[0]["tax_id_last4"] == "4321"

    s = DriverSettlement(
        carrier_id=carrier.id,
        driver_id=driver.id,
        driver_name=driver.full_name,
        period_start=datetime(2026, 9, 21),
        period_end=datetime(2026, 9, 27),
        loads=[],
        deductions=[],
        gross_pay=0,
        net_pay=0,
    )
    db_session.add(s)
    await db_session.commit()
    listed = (await client.get("/operator/settlements", headers=h)).json()
    assert listed[0]["driver_tax_id_masked"] == "SSN xxx-xx-4321"

    dh = _h(driver.id, carrier, role="driver")
    me = (await client.get("/driver/me", headers=dh)).json()
    assert me["tax_id_masked"] == "SSN xxx-xx-4321"
    company = (await client.get("/driver/carrier", headers=dh)).json()
    assert company == {
        "name": "Nehim Trucking",
        "address": "12215 Braxfield Ct #6, Rockville, MD 20852",
        "phone": "+12029458518",
        "email": "nehmtrucking@gmail.com",
        "mc_number": "MC-1219813",
        "dot_number": "3596118",
        "logo_url": None,
        "brand_color": None,
    }

    cleared = await client.patch(
        f"/operator/drivers/{driver.id}/tax-id",
        json={"tax_id_type": None, "tax_id_last4": None},
        headers=h,
    )
    assert cleared.json()["tax_id_masked"] is None


@pytest.mark.asyncio
@requires_postgres
async def test_staff_pay_setup_tax_id_prints_masked(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    carrier, owner, _ = await _setup(db_session)
    oli = User(email="sifanbone@gmail.com", full_name="Oli T. Oli", hashed_password="x")
    db_session.add(oli)
    await db_session.flush()
    db_session.add(UserRole(user_id=oli.id, carrier_id=carrier.id, role="dispatcher"))
    await db_session.commit()
    h = _h(owner.id, carrier)

    bad = await client.put(
        f"/operator/staff-pay/profiles/{oli.id}",
        json={"weekly_salary": 200, "tax_id_type": "ssn", "tax_id_last4": "12-34"},
        headers=h,
    )
    assert bad.status_code == 422
    r = await client.put(
        f"/operator/staff-pay/profiles/{oli.id}",
        json={"weekly_salary": 200, "tax_id_type": "ssn", "tax_id_last4": "4321"},
        headers=h,
    )
    assert r.status_code == 200 and r.json()["tax_id_last4"] == "4321"
    stub = await client.post(
        "/operator/staff-pay/stubs",
        json={
            "user_id": str(oli.id),
            "period_start": "2026-09-21",
            "period_end": "2026-09-27",
            "lines": [{"kind": "salary", "amount": 230}],
        },
        headers=h,
    )
    assert stub.json()["tax_id_masked"] == "SSN xxx-xx-4321"


@pytest.mark.asyncio
@requires_postgres
async def test_database_refuses_more_than_four_digits(db_session: AsyncSession) -> None:
    carrier, _, driver = await _setup(db_session)
    # The ORM create_all path has no CHECK constraints, so add the migration's rule here.
    await db_session.execute(
        text(
            "ALTER TABLE drivers ADD CONSTRAINT ck_drivers_tax_id_last4 "
            "CHECK (tax_id_last4 IS NULL OR tax_id_last4 ~ '^[0-9]{4}$')"
        )
    )
    await db_session.commit()
    driver.tax_id_last4 = "123456789"
    with pytest.raises(IntegrityError):
        await db_session.commit()
