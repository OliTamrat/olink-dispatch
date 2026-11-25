"""App Store review demo: re-running the seed brings it back to today."""

from datetime import timedelta
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.db.models import (
    ApprovalQueue,
    Carrier,
    Driver,
    DriverSettlement,
    EmailThread,
    FuelTransaction,
    Load,
)
from src.routes.cron_api import (
    REVIEW_DRIVER_NAME,
    REVIEW_OPERATOR_EMAIL,
    REVIEW_PHONE,
    _seed_review_tenant,
)
from src.services.daily_jobs import run_review_demo_refresh_once
from src.utils.time import utcnow
from tests.conftest import requires_postgres

OLD = timedelta(days=80)


def _near(actual, expected, slack=timedelta(minutes=5)) -> bool:
    return abs(actual - expected) <= slack


async def _count(db: AsyncSession, model) -> int:
    return (await db.execute(select(func.count()).select_from(model))).scalar_one()


@requires_postgres
async def test_rerun_moves_dates_to_today_and_resets_reviewer_changes(
    db_session: AsyncSession,
) -> None:
    db = db_session
    first = await _seed_review_tenant(db)
    carrier_id = first["carrier_id"]
    counts = {m: await _count(db, m) for m in (Load, FuelTransaction, DriverSettlement,
                                                EmailThread, ApprovalQueue)}

    # Age the demo by 80 days and make the changes a reviewer might make.
    driver = (await db.execute(select(Driver).where(Driver.phone == REVIEW_PHONE))).scalar_one()
    driver.full_name = "App Review"
    for load in (await db.execute(select(Load))).scalars():
        load.pickup_time -= OLD
        load.delivery_time -= OLD
        load.status = "delivered"
    for fill in (await db.execute(select(FuelTransaction))).scalars():
        fill.transacted_at -= OLD
    for row in (await db.execute(select(DriverSettlement))).scalars():
        row.period_start -= OLD
        row.period_end -= OLD
        row.driver_name = "App Review"
    for thread in (await db.execute(select(EmailThread))).scalars():
        thread.last_message_at -= OLD
        thread.created_at -= OLD
        thread.status = "approved"
    for approval in (await db.execute(select(ApprovalQueue))).scalars():
        approval.created_at -= OLD
        approval.decision = "approve"
        approval.decided_at = utcnow()
    await db.commit()

    second = await _seed_review_tenant(db)
    now = utcnow()
    db.expire_all()

    assert second["carrier_id"] == carrier_id
    assert second["created"] == []
    assert len(second["refreshed"]) == 13  # 5 loads, 2 settlements, 4 fuel, 2 threads
    for model, n in counts.items():
        assert await _count(db, model) == n, model.__name__

    driver = (await db.execute(select(Driver).where(Driver.phone == REVIEW_PHONE))).scalar_one()
    assert driver.full_name == REVIEW_DRIVER_NAME == "Jordan Hale"

    loads = {row.load_number: row for row in (await db.execute(select(Load))).scalars()}
    assert loads["REV-1001"].status == "in_transit"
    assert _near(loads["REV-1001"].delivery_time, now + timedelta(days=1))
    assert loads["REV-0994"].status == "delivered"
    assert _near(loads["REV-0994"].delivery_time, now - timedelta(days=8))
    assert loads["REV-1002"].status == "offered"
    assert loads["REV-1002"].assigned_driver_id is None
    assert _near(loads["REV-1002"].pickup_time, now + timedelta(days=2))

    fill = (await db.execute(
        select(FuelTransaction).where(FuelTransaction.external_txn_id == "REV-FUEL-01")
    )).scalar_one()
    assert _near(fill.transacted_at, now - timedelta(days=2))

    pay = (await db.execute(
        select(DriverSettlement).where(DriverSettlement.notes == "Demo pay statement 1")
    )).scalar_one()
    assert pay.driver_name == "Jordan Hale"
    assert _near(pay.period_end, now - timedelta(days=8))
    assert pay.loads[0]["delDate"] == (now - timedelta(days=8)).date().isoformat()

    offer = (await db.execute(
        select(EmailThread).where(EmailThread.provider_thread_id == "REV-THREAD-01")
    )).scalar_one()
    assert offer.status == "awaiting_approval"
    assert _near(offer.last_message_at, now - timedelta(hours=3))
    # The inbox shows "3h ago" from created_at, not "81d ago".
    assert _near(offer.created_at, now - timedelta(hours=3))
    approval = (await db.execute(select(ApprovalQueue))).scalar_one()
    assert approval.decision is None and approval.decided_at is None
    assert _near(approval.created_at, now - timedelta(hours=3))


@requires_postgres
async def test_rerun_never_touches_another_carrier(db_session: AsyncSession) -> None:
    db = db_session
    other = Carrier(name="Real Trucking", contact_email="ops@real.example",
                    subscription_tier="trial", subscription_status="active")
    db.add(other)
    await db.flush()
    other_id = other.id
    long_ago = utcnow() - OLD
    db.add(Load(carrier_id=other_id, load_number="REV-1001", status="delivered",
                broker_name="Real Broker", pickup_location="A", delivery_location="B",
                pickup_time=long_ago, delivery_time=long_ago, rate=Decimal("100.00")))
    await db.commit()

    await _seed_review_tenant(db)
    await _seed_review_tenant(db)
    db.expire_all()

    theirs = (await db.execute(
        select(Load).where(Load.carrier_id == other_id)
    )).scalar_one()
    assert theirs.status == "delivered"
    assert theirs.delivery_time == long_ago


@requires_postgres
async def test_daily_refresh_needs_the_demo_carrier_and_runs_once(
    db_session: AsyncSession,
) -> None:
    db = db_session
    assert await run_review_demo_refresh_once(db, source="test") is None
    assert (await db.execute(
        select(Carrier).where(Carrier.contact_email == REVIEW_OPERATOR_EMAIL)
    )).first() is None

    await _seed_review_tenant(db)
    result = await run_review_demo_refresh_once(db, source="test")
    assert result is not None and result["created"] == []
    assert await run_review_demo_refresh_once(db, source="test") is None
