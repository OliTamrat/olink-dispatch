"""Time helpers.

Every ORM model in this project declares `Mapped[datetime]` without a timezone,
so SQLAlchemy binds those columns as `timestamp` even where the migration wrote
TIMESTAMPTZ. Handing asyncpg a timezone-aware datetime for one of them raises:

    asyncpg.exceptions.DataError: invalid input for query argument $N
    TypeError: can't subtract offset-naive and offset-aware datetimes

That has shipped as a production 500 more than once — driver GPS, driver fuel
saves, and the operator's fuel-card lookup all broke this way. Use `utcnow()`
for anything written to or compared against a datetime column.
"""

from datetime import datetime, timezone

__all__ = ["utcnow"]


def utcnow() -> datetime:
    """Current UTC time as a naive datetime, matching the ORM's columns."""
    return datetime.now(timezone.utc).replace(tzinfo=None)
