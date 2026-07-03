"""Subscription lifecycle — pure, DB-free logic (unit-tested offline).

A carrier's paid access is gated only when `enforced` is True. The cron flips an
active carrier to past_due once its current period end passes; renewal extends
the period one month and reactivates. All datetimes must be timezone-aware.
"""

from __future__ import annotations

import math
from datetime import datetime, timedelta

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
    return period_end <= now


def access_blocked(enforced: bool, status: str) -> bool:
    """Whether the carrier must renew before using paid features."""
    return enforced and status != ACTIVE


def next_period_end(
    current_end: datetime | None, now: datetime, interval: str | None = MONTHLY
) -> datetime:
    """Period end after renewal: one interval from the later of now / current end,
    so renewing early stacks time instead of discarding the remainder."""
    base = current_end if (current_end is not None and current_end > now) else now
    return base + timedelta(days=period_days_for_interval(interval))


def days_remaining(period_end: datetime | None, now: datetime) -> int | None:
    """Whole days until expiry (ceil), floored at 0. None if not billed."""
    if period_end is None:
        return None
    return max(0, math.ceil((period_end - now).total_seconds() / 86400))
