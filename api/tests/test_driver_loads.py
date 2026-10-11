"""Driver Loads tab: GET /driver/loads/active."""

import uuid
from collections.abc import Iterator
from datetime import datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.jwt import create_access_token
from src.db.models import Carrier, Driver, Load
from src.middleware import ratelimit
from tests.conftest import requires_postgres


@pytest.fixture(autouse=True)
def _reset_rate_limits() -> Iterator[None]:
    ratelimit._BUCKETS.clear()
    yield
    ratelimit._BUCKETS.clear()


def _h(driver: Driver) -> dict[str, str]:
    token = create_access_token(user_id=driver.id, carrier_id=driver.carrier_id, role="driver")
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
@requires_postgres
async def test_active_loads_are_this_drivers_unfinished_loads_soonest_first(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    a = Carrier(name="Carrier A")
    b = Carrier(name="Carrier B")
    db_session.add_all([a, b])
    await db_session.flush()
    me = Driver(carrier_id=a.id, full_name="Ayele Bekele", phone="+14105550101")
    other = Driver(carrier_id=a.id, full_name="Other Driver", phone="+14105550102")
    db_session.add_all([me, other])
    await db_session.flush()

    t0 = datetime(2026, 10, 13, 8, 0)
    db_session.add_all([
        Load(carrier_id=a.id, assigned_driver_id=me.id, load_number="LATER", status="dispatched",
             pickup_time=t0 + timedelta(days=2)),
        Load(carrier_id=a.id, assigned_driver_id=me.id, load_number="NOW", status="in_transit",
             pickup_time=t0),
        Load(carrier_id=a.id, assigned_driver_id=me.id, load_number="NEXT", status="dispatched",
             pickup_time=t0 + timedelta(days=1)),
        Load(carrier_id=a.id, assigned_driver_id=me.id, load_number="NODATE", status="dispatched"),
        Load(carrier_id=a.id, assigned_driver_id=me.id, load_number="DONE", status="delivered",
             pickup_time=t0 - timedelta(days=1)),
        Load(carrier_id=a.id, assigned_driver_id=me.id, load_number="OFFER", status="offered"),
        Load(carrier_id=a.id, assigned_driver_id=other.id, load_number="THEIRS",
             status="dispatched"),
        # Same driver id stamped under another carrier must never show up.
        Load(carrier_id=b.id, assigned_driver_id=me.id, load_number="LEAK", status="dispatched"),
    ])
    await db_session.commit()

    r = await client.get("/driver/loads/active", headers=_h(me))
    assert r.status_code == 200
    assert [ld["load_number"] for ld in r.json()] == ["NOW", "NEXT", "LATER", "NODATE"]


@pytest.mark.asyncio
@requires_postgres
async def test_active_loads_require_a_driver_token(client: AsyncClient) -> None:
    r = await client.get("/driver/loads/active")
    assert r.status_code in (401, 403)
    owner = create_access_token(user_id=uuid.uuid4(), carrier_id=uuid.uuid4(), role="owner")
    r = await client.get("/driver/loads/active", headers={"Authorization": f"Bearer {owner}"})
    assert r.status_code == 401
