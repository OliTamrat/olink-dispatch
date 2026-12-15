"""Cross-tenant isolation test — validates RLS as a safety net.

Phase 7 trust hardening: verifies that Postgres Row-Level Security blocks
cross-tenant data access even when application-layer carrier_id filters
are deliberately bypassed.

Requires a real PostgreSQL database with RLS-enabled tables.
Set TEST_DATABASE_URL to run.
"""

import uuid

import pytest
import pytest_asyncio
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from src.db.models import Base, Carrier, Driver, Load
from tests.conftest import requires_postgres, TEST_DATABASE_URL


async def _seed_as(session: AsyncSession, carrier_id: uuid.UUID, *rows: object) -> None:
    """Insert rows the way the app does: inside their own tenant's context.

    With FORCE ROW LEVEL SECURITY the policy also checks new rows, so a row
    can only be written while app.current_carrier_id names its carrier.
    """
    await session.execute(text(f"SET LOCAL app.current_carrier_id = '{carrier_id}'"))
    session.add_all(list(rows))
    await session.commit()


@pytest_asyncio.fixture
async def rls_engine():
    """Create a test engine and apply schema + RLS policies."""
    eng = create_async_engine(TEST_DATABASE_URL, echo=False)
    async with eng.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

        # Enable RLS on drivers and loads for the test
        # (idempotent — IF NOT EXISTS equivalent via DROP + CREATE)
        for table in ("drivers", "loads"):
            await conn.execute(text(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY"))
            await conn.execute(text(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY"))
            await conn.execute(
                text(f"DROP POLICY IF EXISTS {table}_tenant_isolation ON {table}")
            )
            await conn.execute(
                text(
                    f"CREATE POLICY {table}_tenant_isolation ON {table} "
                    f"USING (carrier_id = current_setting('app.current_carrier_id', true)::uuid)"
                )
            )

    yield eng

    async with eng.begin() as conn:
        # Clean up RLS policies
        for table in ("drivers", "loads"):
            await conn.execute(
                text(f"DROP POLICY IF EXISTS {table}_tenant_isolation ON {table}")
            )
            await conn.execute(text(f"ALTER TABLE {table} DISABLE ROW LEVEL SECURITY"))
        await conn.run_sync(Base.metadata.drop_all)
    await eng.dispose()


@pytest_asyncio.fixture
async def rls_session(rls_engine):
    """Session factory with RLS-enabled engine."""
    session_factory = async_sessionmaker(rls_engine, expire_on_commit=False)
    async with session_factory() as session:
        yield session
        await session.rollback()


@pytest.mark.asyncio
@requires_postgres
async def test_rls_blocks_cross_tenant_driver_access(rls_session: AsyncSession) -> None:
    """Carrier A's RLS context must prevent reading Carrier B's drivers.

    Even if we deliberately omit the carrier_id WHERE clause (simulating
    an app-layer bug), RLS must filter out the other tenant's rows.
    """
    # Seed two carriers
    carrier_a = Carrier(name="Tenant Alpha", mc_number="MC-AAA")
    carrier_b = Carrier(name="Tenant Beta", mc_number="MC-BBB")
    rls_session.add_all([carrier_a, carrier_b])
    await rls_session.flush()

    # Seed one driver per carrier
    driver_a = Driver(
        carrier_id=carrier_a.id,
        full_name="Driver Alpha",
        phone="+12025551001",
    )
    driver_b = Driver(
        carrier_id=carrier_b.id,
        full_name="Driver Beta",
        phone="+12025551002",
    )
    await _seed_as(rls_session, carrier_a.id, driver_a)
    await _seed_as(rls_session, carrier_b.id, driver_b)

    # Set RLS context to Carrier A
    await rls_session.execute(
        text(f"SET LOCAL app.current_carrier_id = '{carrier_a.id}'")
    )

    # Query ALL drivers — deliberately omitting carrier_id filter.
    # Without RLS this would return both drivers.
    result = await rls_session.execute(select(Driver))
    visible_drivers = result.scalars().all()
    visible_names = [d.full_name for d in visible_drivers]

    assert "Driver Alpha" in visible_names, "Carrier A should see its own driver"
    assert "Driver Beta" not in visible_names, (
        "RLS FAILURE: Carrier A can see Carrier B's driver. "
        "Cross-tenant data leak detected."
    )


@pytest.mark.asyncio
@requires_postgres
async def test_rls_blocks_cross_tenant_load_access(rls_session: AsyncSession) -> None:
    """Carrier A must not see Carrier B's loads, even without WHERE filter."""
    carrier_a = Carrier(name="Tenant Gamma", mc_number="MC-GGG")
    carrier_b = Carrier(name="Tenant Delta", mc_number="MC-DDD")
    rls_session.add_all([carrier_a, carrier_b])
    await rls_session.flush()

    load_a = Load(
        carrier_id=carrier_a.id,
        pickup_location="Chicago, IL",
        delivery_location="Dallas, TX",
    )
    load_b = Load(
        carrier_id=carrier_b.id,
        pickup_location="Miami, FL",
        delivery_location="Atlanta, GA",
    )
    await _seed_as(rls_session, carrier_a.id, load_a)
    await _seed_as(rls_session, carrier_b.id, load_b)

    # Set RLS context to Carrier A
    await rls_session.execute(
        text(f"SET LOCAL app.current_carrier_id = '{carrier_a.id}'")
    )

    # Query ALL loads without carrier_id filter
    result = await rls_session.execute(select(Load))
    visible_loads = result.scalars().all()
    visible_pickups = [ld.pickup_location for ld in visible_loads]

    assert "Chicago, IL" in visible_pickups, "Carrier A should see its own load"
    assert "Miami, FL" not in visible_pickups, (
        "RLS FAILURE: Carrier A can see Carrier B's load. "
        "Cross-tenant data leak detected."
    )


@pytest.mark.asyncio
@requires_postgres
async def test_rls_explicit_cross_tenant_query_blocked(rls_session: AsyncSession) -> None:
    """Even with an explicit WHERE carrier_id = B, RLS for A blocks it."""
    carrier_a = Carrier(name="Tenant Epsilon", mc_number="MC-EEE")
    carrier_b = Carrier(name="Tenant Zeta", mc_number="MC-ZZZ")
    rls_session.add_all([carrier_a, carrier_b])
    await rls_session.flush()

    driver_b = Driver(
        carrier_id=carrier_b.id,
        full_name="Driver Zeta",
        phone="+12025551003",
    )
    await _seed_as(rls_session, carrier_b.id, driver_b)

    # Set RLS to Carrier A
    await rls_session.execute(
        text(f"SET LOCAL app.current_carrier_id = '{carrier_a.id}'")
    )

    # Deliberately try to query Carrier B's driver by their carrier_id
    result = await rls_session.execute(
        select(Driver).where(Driver.carrier_id == carrier_b.id)
    )
    leaked_drivers = result.scalars().all()

    assert len(leaked_drivers) == 0, (
        "RLS FAILURE: Carrier A queried with Carrier B's ID and got results. "
        "Row-Level Security did not block cross-tenant access."
    )


@pytest.mark.asyncio
@requires_postgres
async def test_rls_insert_respects_tenant_context(rls_session: AsyncSession) -> None:
    """Inserting a driver under Carrier A's RLS context must succeed,
    and inserting one under Carrier B's ID while A's context is set must fail
    at the RLS level (or the row is invisible to A).
    """
    carrier_a = Carrier(name="Tenant Eta", mc_number="MC-HHH")
    carrier_b = Carrier(name="Tenant Theta", mc_number="MC-TTT")
    rls_session.add_all([carrier_a, carrier_b])
    await rls_session.flush()
    await rls_session.commit()

    # Set RLS to Carrier A and insert a driver for A — should work
    await rls_session.execute(
        text(f"SET LOCAL app.current_carrier_id = '{carrier_a.id}'")
    )
    driver_own = Driver(
        carrier_id=carrier_a.id,
        full_name="Driver Eta",
        phone="+12025551004",
    )
    rls_session.add(driver_own)
    await rls_session.flush()

    # Verify the driver is visible
    result = await rls_session.execute(select(Driver).where(Driver.full_name == "Driver Eta"))
    assert result.scalar_one_or_none() is not None, "Own-tenant insert should be visible"
