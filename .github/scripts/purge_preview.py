"""Count what the 90-day location purge would delete. Read-only, rolled back."""
import asyncio
import os
from datetime import datetime, timedelta, timezone

from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

url = os.environ["DATABASE_URL"]
if url.startswith("postgresql://"):
    url = url.replace("postgresql://", "postgresql+asyncpg://", 1)
cutoff = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(days=90)


async def main() -> None:
    engine = create_async_engine(url, connect_args={"statement_cache_size": 0})
    async with engine.connect() as conn:
        await conn.execute(text("SET TRANSACTION READ ONLY"))
        total = (await conn.execute(text(
            "SELECT count(*), min(recorded_at), max(recorded_at) FROM driver_locations"))).one()
        print(f"cutoff (UTC): {cutoff:%Y-%m-%d %H:%M}")
        print(f"all location history: {total[0]} rows, oldest {total[1]}, newest {total[2]}")
        due = (await conn.execute(text(
            "SELECT count(*), min(recorded_at), max(recorded_at) FROM driver_locations "
            "WHERE recorded_at < :c"), {"c": cutoff})).one()
        print(f"WOULD DELETE: {due[0]} rows, oldest {due[1]}, newest {due[2]}")
        rows = (await conn.execute(text(
            "SELECT c.name, count(*), min(dl.recorded_at), max(dl.recorded_at), "
            "count(*) FILTER (WHERE dl.recorded_at < :c) "
            "FROM driver_locations dl JOIN drivers d ON d.id = dl.driver_id "
            "JOIN carriers c ON c.id = d.carrier_id GROUP BY c.name ORDER BY 2 DESC"),
            {"c": cutoff})).all()
        for name, n, lo, hi, n_due in rows:
            print(f"carrier {name!r}: {n} rows ({lo} to {hi}), would delete {n_due}")
        await conn.rollback()
    await engine.dispose()


asyncio.run(main())
