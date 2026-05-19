"""Integration test: every query touching tenant data must filter by carrier_id.

This test seeds two carriers (A and B), creates data under each,
and asserts that queries for carrier A never return carrier B's data.
"""

import uuid

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from src.db.models import Carrier, Driver
from src.tools.driver import find_available_drivers, get_driver_info
from tests.conftest import requires_postgres


@pytest.mark.asyncio
@requires_postgres
async def test_driver_query_is_scoped_to_carrier(db_session: AsyncSession) -> None:
    carrier_a = Carrier(name="Carrier A", mc_number="MC-111")
    carrier_b = Carrier(name="Carrier B", mc_number="MC-222")
    db_session.add_all([carrier_a, carrier_b])
    await db_session.flush()

    driver_a = Driver(carrier_id=carrier_a.id, full_name="Abebe Girma", phone="+12025550001")
    driver_b = Driver(carrier_id=carrier_b.id, full_name="Kebede Lema", phone="+12025550002")
    db_session.add_all([driver_a, driver_b])
    await db_session.commit()

    # Query carrier A's drivers — must not see carrier B's driver
    drivers = await find_available_drivers(db_session, str(carrier_a.id))
    names = [d["full_name"] for d in drivers]
    assert "Abebe Girma" in names
    assert "Kebede Lema" not in names, "Carrier B's driver leaked into Carrier A's results"

    # Query by name — must scope to carrier
    info = await get_driver_info(db_session, str(carrier_a.id), name="Kebede")
    assert info == {}, "Cross-carrier driver info leaked"
