"""One-off: refresh the App Store review demo on production (demo carrier only).

Refuses to run unless the review carrier and the review driver both sit on the
"Olink Demo Freight" carrier. Prints only counts, names and dates.
"""
import asyncio
import sys

from sqlalchemy import func, select

from src.db.models import ApprovalQueue, Carrier, Driver, EmailThread, Load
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

        result = await _seed_review_tenant(db)
        print("created:", result["created"])
        print("refreshed:", result["refreshed"])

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
        after = await other_carriers(db, carrier_id)
        print("other carriers after:", after)
        print("OTHER CARRIERS UNCHANGED" if after == before else "WARNING: OTHER CARRIERS CHANGED")
    await engine.dispose()
    return 0


sys.exit(asyncio.run(main()))
