"""One-off: refresh the App Store review demo on production (demo carrier only).

Refuses to run unless the review carrier and the review driver both sit on the
"Olink Demo Freight" carrier. Prints only counts, names and dates.
"""
import asyncio
import sys

from datetime import timedelta

from sqlalchemy import func, select

from src.db.models import (
    ApprovalQueue, Carrier, Driver, DriverCurrentLocation, EmailThread, FuelTransaction, Load, LoadDocument,
)
from src.utils.time import utcnow
from src.db.session import AsyncSessionLocal, engine
from src.routes.cron_api import (
    REVIEW_CARRIER_NAME,
    REVIEW_OPERATOR_EMAIL,
    REVIEW_PHONE,
    _seed_review_tenant,
)


async def other_carriers(db, demo_id):
    """Per other carrier: name, load count, newest load update, thread count."""
    rows = (await db.execute(
        select(Carrier.name,
               select(func.count()).select_from(Load).where(Load.carrier_id == Carrier.id).scalar_subquery(),
               select(func.max(Load.updated_at)).where(Load.carrier_id == Carrier.id).scalar_subquery(),
               select(func.count()).select_from(EmailThread).where(EmailThread.carrier_id == Carrier.id).scalar_subquery())
        .where(Carrier.id != demo_id).order_by(Carrier.name)
    )).all()
    return [(n, c, str(u)[:19], t) for n, c, u, t in rows]


async def demo_state(db, demo_id, when):
    """Demo loads' status, documents added to them, and fuel entries not from the seed."""
    loads = (await db.execute(
        select(Load).where(Load.carrier_id == demo_id).order_by(Load.load_number)
    )).scalars().all()
    print(f"demo loads {when}:", [(l.load_number, l.status, l.assigned_driver_id is not None) for l in loads])
    docs = (await db.execute(
        select(Load.load_number, LoadDocument.content_type, LoadDocument.created_at)
        .join(Load, Load.id == LoadDocument.load_id).where(Load.carrier_id == demo_id)
    )).all()
    print(f"demo load documents {when}:", [(n, c, f"{t:%b %d %H:%M}") for n, c, t in docs])
    fuel = (await db.execute(
        select(func.count()).select_from(FuelTransaction).where(
            FuelTransaction.carrier_id == demo_id,
            (FuelTransaction.external_txn_id.is_(None)) | (~FuelTransaction.external_txn_id.like("REV-FUEL-%")),
        )
    )).scalar_one()
    print(f"demo fuel entries not from the seed {when}:", fuel)


async def main() -> int:
    async with AsyncSessionLocal() as db:
        carrier = (await db.execute(
            select(Carrier).where(Carrier.contact_email == REVIEW_OPERATOR_EMAIL)
        )).scalar_one_or_none()
        driver = (await db.execute(
            select(Driver).where(Driver.phone == REVIEW_PHONE)
        )).scalar_one_or_none()
        if not carrier or carrier.name != REVIEW_CARRIER_NAME:
            print("ABORT: demo carrier not found by its review address and name")
            return 1
        if not driver or driver.carrier_id != carrier.id:
            print("ABORT: review driver is not on the demo carrier")
            return 1
        carrier_id = carrier.id
        print(f"demo carrier: {carrier.name}; driver before: {driver.full_name}")
        before = await other_carriers(db, carrier_id)
        print("other carriers before:", before)
        await demo_state(db, carrier_id, "before")

        result = await _seed_review_tenant(db)
        print("created:", result["created"])
        print("refreshed:", result["refreshed"])

        # For Oli's walkthrough recording: two loads Jordan can pick up and
        # deliver on camera. Both are existing demo loads, so the next refresh
        # (manual or the daily one) puts them back to in transit and offered.
        now = utcnow()
        loads = {l.load_number: l for l in (await db.execute(
            select(Load).where(Load.carrier_id == carrier_id,
                               Load.load_number.in_(["REV-1001", "REV-1002"]))
        )).scalars()}
        first, second = loads["REV-1001"], loads["REV-1002"]
        truck_id = first.assigned_truck_id
        first.status = "dispatched"
        first.assigned_driver_id = driver.id
        first.pickup_time = now + timedelta(hours=2)
        first.delivery_time = now + timedelta(days=1)
        first.updated_at = now  # the app acts on the most recently updated active load
        second.status = "dispatched"
        second.assigned_driver_id = driver.id
        second.assigned_truck_id = truck_id
        second.pickup_time = now + timedelta(days=1, hours=2)
        second.delivery_time = now + timedelta(days=2)
        second.updated_at = now - timedelta(minutes=5)
        location = (await db.execute(
            select(DriverCurrentLocation).where(DriverCurrentLocation.driver_id == driver.id)
        )).scalar_one_or_none()
        if location:
            location.load_status = "empty"
        await db.commit()
        print("set REV-1001 and REV-1002 to dispatched for Jordan")

        db.expire_all()
        driver = (await db.execute(select(Driver).where(Driver.phone == REVIEW_PHONE))).scalar_one()
        print(f"driver after: {driver.full_name}")
        loads = (await db.execute(
            select(Load).where(Load.carrier_id == carrier_id).order_by(Load.delivery_time)
        )).scalars().all()
        for load in loads:
            print(f"  {load.load_number} {load.status:<10} pickup {load.pickup_time:%a %b %d} "
                  f"delivery {load.delivery_time:%a %b %d}")
        threads = (await db.execute(
            select(EmailThread).where(EmailThread.carrier_id == carrier_id)
        )).scalars().all()
        for t in threads:
            print(f"  thread {t.subject!r} {t.status} created {t.created_at:%b %d %H:%M} UTC")
        approvals = (await db.execute(
            select(ApprovalQueue).join(EmailThread).where(EmailThread.carrier_id == carrier_id)
        )).scalars().all()
        for a in approvals:
            print(f"  approval created {a.created_at:%b %d %H:%M} UTC decision={a.decision}")
        await demo_state(db, carrier_id, "after")
        after = await other_carriers(db, carrier_id)
        print("other carriers after:", after)
        print("OTHER CARRIERS UNCHANGED" if after == before else "WARNING: OTHER CARRIERS CHANGED")
    await engine.dispose()
    return 0


sys.exit(asyncio.run(main()))
