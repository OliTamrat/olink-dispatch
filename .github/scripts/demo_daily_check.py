"""Read-only: did the daily review-demo refresh run, and what did it touch?"""
import asyncio
import os
import sys

from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

url = os.environ["DATABASE_URL"].replace("postgresql://", "postgresql+asyncpg://", 1)
label = sys.argv[1] if len(sys.argv) > 1 else ""


async def main() -> None:
    engine = create_async_engine(url, connect_args={"statement_cache_size": 0})
    async with engine.connect() as conn:
        await conn.execute(text("SET TRANSACTION READ ONLY"))
        print(f"--- {label}: db now {(await conn.execute(text('select now()'))).scalar()}")
        for row in (await conn.execute(text(
            "SELECT job, slot, source, started_at, finished_at, result FROM cron_runs "
            "WHERE slot >= current_date - 1 ORDER BY started_at"))).all():
            print("cron_run:", tuple(row))
        for row in (await conn.execute(text(
            "SELECT l.load_number, l.status, l.delivery_time, l.updated_at FROM loads l "
            "JOIN carriers c ON c.id = l.carrier_id WHERE c.contact_email = 'review@olinkgo.us' "
            "AND l.load_number IN ('REV-1001', 'REV-1002') ORDER BY 1"))).all():
            print("demo load:", tuple(row))
        for row in (await conn.execute(text(
            "SELECT c.name, count(*), max(l.updated_at) FROM loads l "
            "JOIN carriers c ON c.id = l.carrier_id WHERE c.contact_email <> 'review@olinkgo.us' "
            "GROUP BY c.name"))).all():
            print("other carrier loads (name, count, last updated):", tuple(row))
        await conn.rollback()
    await engine.dispose()


asyncio.run(main())
