"""The settlement builder only lists loads the driver hauled.

Runs against Postgres and skips unless TEST_DATABASE_URL is set. Every name,
phone and number here is made up.
"""

import uuid
from collections.abc import Iterator
from datetime import datetime

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.jwt import create_access_token, hash_password
from src.db.models import Carrier, Driver, Load, User, UserRole
from src.middleware import ratelimit
from tests.conftest import requires_postgres


@pytest.fixture(autouse=True)
def _reset_rate_limits() -> Iterator[None]:
    ratelimit._BUCKETS.clear()
    yield
    ratelimit._BUCKETS.clear()


@requires_postgres
async def test_suggest_leaves_out_cancelled_loads(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    carrier = Carrier(name="Pay Test Carrier")
    db_session.add(carrier)
    await db_session.flush()
    owner = User(
        email=f"owner-{uuid.uuid4().hex[:8]}@example.com",
        full_name="Test Owner",
        hashed_password=hash_password("testpass1"),
    )
    driver = Driver(carrier_id=carrier.id, full_name="Test Driver", phone="+15550100199")
    db_session.add_all([owner, driver])
    await db_session.flush()
    db_session.add(UserRole(user_id=owner.id, carrier_id=carrier.id, role="owner"))
    for n, (status, rate) in enumerate(
        [("delivered", 1200), ("cancelled", 900), ("in_transit", 700)], start=1
    ):
        db_session.add(
            Load(
                carrier_id=carrier.id,
                load_number=f"PAY-{n}",
                status=status,
                rate=rate,
                assigned_driver_id=driver.id,
                pickup_location="Baltimore, MD",
                delivery_location="Columbus, OH",
                pickup_time=datetime(2026, 5, 18 + n, 9, 0),
            )
        )
    await db_session.commit()

    token = create_access_token(user_id=owner.id, carrier_id=carrier.id, role="owner")
    r = await client.get(
        "/operator/settlements/suggest",
        params={
            "driver_id": str(driver.id),
            "period_start": "2026-05-18",
            "period_end": "2026-05-31",
        },
        headers={"Authorization": f"Bearer {token}"},
    )
    assert r.status_code == 200, r.text
    amounts = sorted(line["amount"] for line in r.json()["loads"])
    assert amounts == [700.0, 1200.0]
