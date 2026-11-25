"""Read-only: traces the App Review demo sign-ins left in the demo tenant."""
import asyncio
import os

from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

url = os.environ["DATABASE_URL"].replace("postgresql://", "postgresql+asyncpg://", 1)
DEMO = "c.contact_email = 'review@olinkgo.us'"


async def main() -> None:
    engine = create_async_engine(url, connect_args={"statement_cache_size": 0})
    async with engine.connect() as conn:
        await conn.execute(text("SET TRANSACTION READ ONLY"))
        q = {
            "operator last sign-in": "SELECT u.email, u.last_login_at FROM users u "
                "WHERE u.email = 'review@olinkgo.us'",
            "demo device tokens": "SELECT d.role, d.platform, d.created_at, d.updated_at "
                "FROM device_tokens d JOIN carriers c ON c.id = d.carrier_id WHERE " + DEMO,
            "demo driver locations since Nov 24": "SELECT count(*), min(l.recorded_at), max(l.recorded_at) "
                "FROM driver_locations l JOIN drivers dr ON dr.id = l.driver_id "
                "JOIN carriers c ON c.id = dr.carrier_id WHERE " + DEMO +
                " AND l.recorded_at >= '2026-11-24'",
            "demo loads changed since Nov 24 22:30": "SELECT l.load_number, l.status, l.updated_at "
                "FROM loads l JOIN carriers c ON c.id = l.carrier_id WHERE " + DEMO +
                " AND l.updated_at >= '2026-11-24 22:30' ORDER BY l.updated_at",
            "demo driver": "SELECT dr.phone, dr.full_name, dr.status FROM drivers dr "
                "JOIN carriers c ON c.id = dr.carrier_id WHERE " + DEMO,
            "cron runs": "SELECT job, slot, started_at, result FROM cron_runs "
                "WHERE slot >= current_date - 1 ORDER BY started_at",
        }
        for label, sql in q.items():
            try:
                rows = (await conn.execute(text(sql))).all()
                print(f"{label}: {[tuple(r) for r in rows]}")
            except Exception as exc:  # report and go on; still read-only
                print(f"{label}: ERROR {type(exc).__name__}: {str(exc)[:160]}")
                await conn.rollback()
                await conn.execute(text("SET TRANSACTION READ ONLY"))
        await conn.rollback()
    await engine.dispose()


asyncio.run(main())
