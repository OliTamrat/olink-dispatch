"""Subscription lifecycle — pure, DB-free logic (unit-tested offline).

A carrier's paid access is gated only when `enforced` is True. The cron flips an
active carrier to past_due once its current period end passes; renewal extends
the period one month and reactivates.

Datetimes: the ORM writes naive UTC (`src/utils/time.utcnow`), but the
subscription columns are TIMESTAMPTZ in Postgres, so reads come back aware.
Every comparison here goes through `_utc()` so either form works; mixing them
raw raises "can't subtract offset-naive and offset-aware datetimes".
"""

from __future__ import annotations

import math
from datetime import UTC, datetime, timedelta

ACTIVE = "active"
PAST_DUE = "past_due"
CANCELED = "canceled"

# Billing intervals a carrier can choose at checkout.
MONTHLY = "monthly"
YEARLY = "yearly"

# Flat periods — predictable, no month-length edge cases. The webhook overrides
# these with Stripe's real `current_period_end` when a live subscription exists;
# these are the fallback used by the operator "renew" endpoint and the expiry math.
PERIOD_DAYS = 30           # monthly
PERIOD_DAYS_YEARLY = 365   # annual

# Free trial (ADR-0018): 7 days from sign-up, a reminder email when 2 days or
# fewer remain, then the daily cron locks the account until a paid checkout.
TRIAL = "trial"
TRIAL_DAYS = 7
REMINDER_DAYS_BEFORE = 2


def _utc(dt: datetime) -> datetime:
    """Naive UTC, whatever came in (naive is taken to be UTC already)."""
    return dt.astimezone(UTC).replace(tzinfo=None) if dt.tzinfo is not None else dt


def normalize_interval(interval: str | None) -> str:
    """Coerce any input (incl. Stripe's 'month'/'year') to MONTHLY/YEARLY."""
    if interval in (YEARLY, "year", "annual", "annually"):
        return YEARLY
    return MONTHLY


def period_days_for_interval(interval: str | None) -> int:
    return PERIOD_DAYS_YEARLY if normalize_interval(interval) == YEARLY else PERIOD_DAYS


def is_expired(status: str, period_end: datetime | None, now: datetime) -> bool:
    """True when an ACTIVE subscription has passed its paid period end.
    NULL period_end = not billed (never expires)."""
    if status != ACTIVE or period_end is None:
        return False
    return _utc(period_end) <= _utc(now)


def trial_end(now: datetime) -> datetime:
    """When a trial started at `now` runs out."""
    return now + timedelta(days=TRIAL_DAYS)


def reminder_due(
    status: str,
    period_end: datetime | None,
    reminder_sent_at: datetime | None,
    now: datetime,
) -> bool:
    """True when an ACTIVE subscription ends within REMINDER_DAYS_BEFORE days and
    this period has not been reminded yet. Renewal clears `reminder_sent_at`, so
    each period gets one reminder."""
    if status != ACTIVE or period_end is None or reminder_sent_at is not None:
        return False
    end, now = _utc(period_end), _utc(now)
    return now < end <= now + timedelta(days=REMINDER_DAYS_BEFORE)


def access_blocked(enforced: bool, status: str) -> bool:
    """Whether the carrier must renew before using paid features."""
    return enforced and status != ACTIVE


def next_period_end(
    current_end: datetime | None, now: datetime, interval: str | None = MONTHLY
) -> datetime:
    """Period end after renewal: one interval from the later of now / current end,
    so renewing early stacks time instead of discarding the remainder."""
    aware = now.tzinfo is not None
    naive_now = _utc(now)
    current = _utc(current_end) if current_end is not None else None
    base = current if (current is not None and current > naive_now) else naive_now
    end = base + timedelta(days=period_days_for_interval(interval))
    # Hand back the same kind of datetime the caller passed in.
    return end.replace(tzinfo=UTC) if aware else end


def days_remaining(period_end: datetime | None, now: datetime) -> int | None:
    """Whole days until expiry (ceil), floored at 0. None if not billed."""
    if period_end is None:
        return None
    return max(0, math.ceil((_utc(period_end) - _utc(now)).total_seconds() / 86400))
