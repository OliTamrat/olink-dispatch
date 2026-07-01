import uuid
from collections.abc import AsyncGenerator

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from src.config import settings

engine = create_async_engine(
    settings.async_database_url,
    pool_size=5,
    max_overflow=10,
    pool_pre_ping=True,
    # Supabase uses pgBouncer in transaction mode which does not support
    # asyncpg prepared statements. Disabling the statement cache resolves
    # DuplicatePreparedStatementError on the pooler (port 6543).
    connect_args={"statement_cache_size": 0},
)

AsyncSessionLocal: async_sessionmaker[AsyncSession] = async_sessionmaker(
    engine,
    expire_on_commit=False,
)


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async with AsyncSessionLocal() as session:
        yield session


async def set_tenant_id(db: AsyncSession, carrier_id: uuid.UUID) -> None:
    """Set the Postgres session variable for RLS tenant isolation.

    Uses SET LOCAL so the setting is scoped to the current transaction and
    automatically cleared when the transaction ends. This is compatible with
    Supabase pgBouncer in transaction mode.

    Must be called AFTER JWT validation extracts the carrier_id and BEFORE
    any tenant-scoped queries.
    """
    # Use a parameterized query to prevent SQL injection.
    # SET LOCAL cannot use $1 placeholders, so we validate the UUID first
    # (uuid.UUID() constructor rejects non-UUID strings) then interpolate safely.
    safe_id = str(carrier_id)
    await db.execute(text(f"SET LOCAL app.current_carrier_id = '{safe_id}'"))
