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

from datetime import UTC, date, datetime, timezone
from typing import overload
from zoneinfo import ZoneInfo

__all__ = ["as_naive_utc", "local_hour", "local_today", "utcnow"]


def utcnow() -> datetime:
    """Current UTC time as a naive datetime, matching the ORM's columns."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


@overload
def as_naive_utc(value: datetime) -> datetime: ...
@overload
def as_naive_utc(value: None) -> None: ...
def as_naive_utc(value: datetime | None) -> datetime | None:
    """A value read back from the database, as a naive UTC datetime.

    The reverse of the problem above: the migrations made many columns
    TIMESTAMPTZ, so asyncpg hands them back timezone-aware even though the
    model says naive. Comparing one with `utcnow()` or a `naive_range` raises
    TypeError. Run a read value through this before comparing it in Python.
    Naive values pass through unchanged.
    """
    if value is None or value.tzinfo is None:
        return value
    return value.astimezone(UTC).replace(tzinfo=None)


def local_today(tz_name: str | None) -> date:
    """Today's calendar date in a carrier's timezone (a date, never a datetime).

    Pay weeks and briefs follow the carrier's local day, not UTC's: at 9 PM on
    a Sunday in New York it is already Monday in UTC.
    """
    return datetime.now(ZoneInfo(tz_name or "America/New_York")).date()


def local_hour(tz_name: str | None) -> int:
    """The hour (0-23) on a carrier's clock — for greetings and send windows."""
    return datetime.now(ZoneInfo(tz_name or "America/New_York")).hour
