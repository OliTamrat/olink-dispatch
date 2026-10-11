"""A driver token that no longer matches a driver is a dead session (401),
so the app sends the driver to sign in instead of showing empty screens."""

import uuid
from collections.abc import Iterator

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.jwt import create_access_token
from src.db.models import Carrier, Driver
from src.middleware import ratelimit
from tests.conftest import requires_postgres


@pytest.fixture(autouse=True)
def _reset_rate_limits() -> Iterator[None]:
    ratelimit._BUCKETS.clear()
    yield
    ratelimit._BUCKETS.clear()


def _h(driver_id: uuid.UUID, carrier_id: uuid.UUID) -> dict[str, str]:
    t = create_access_token(user_id=driver_id, carrier_id=carrier_id, role="driver")
    return {"Authorization": f"Bearer {t}"}


@pytest.mark.asyncio
@requires_postgres
async def test_token_for_a_driver_that_no_longer_exists_is_401(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    carrier = Carrier(name="Nehm Trucking")
    db_session.add(carrier)
    await db_session.commit()
    h = _h(uuid.uuid4(), carrier.id)
    for path in ("/driver/me", "/driver/load", "/driver/settlements"):
        r = await client.get(path, headers=h)
        assert r.status_code == 401, path
    r = await client.post("/driver/status", json={"status": "off_duty"}, headers=h)
    assert r.status_code == 401


@pytest.mark.asyncio
@requires_postgres
async def test_token_with_another_carrier_is_401_and_a_good_one_works(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    a, b = Carrier(name="A"), Carrier(name="B")
    db_session.add_all([a, b])
    await db_session.flush()
    d = Driver(carrier_id=a.id, full_name="Ayele Bekele", phone="+14105550199")
    db_session.add(d)
    await db_session.commit()

    assert (await client.get("/driver/me", headers=_h(d.id, b.id))).status_code == 401
    ok = await client.post("/driver/status", json={"status": "off_duty"}, headers=_h(d.id, a.id))
    assert ok.status_code == 200
    assert ok.json()["status"] == "off_duty"
