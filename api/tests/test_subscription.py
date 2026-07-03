"""Unit tests for the pure subscription lifecycle logic (offline, no DB)."""

from datetime import UTC, datetime, timedelta

from src.services.subscription import (
    ACTIVE,
    CANCELED,
    PAST_DUE,
    PERIOD_DAYS,
    access_blocked,
    days_remaining,
    is_expired,
    next_period_end,
)

NOW = datetime(2026, 7, 3, 12, 0, tzinfo=UTC)


def test_is_expired_active_past_end() -> None:
    assert is_expired(ACTIVE, NOW - timedelta(seconds=1), NOW) is True


def test_is_expired_active_future_end() -> None:
    assert is_expired(ACTIVE, NOW + timedelta(days=5), NOW) is False


def test_is_expired_null_end_never_expires() -> None:
    assert is_expired(ACTIVE, None, NOW) is False


def test_is_expired_only_applies_to_active() -> None:
    # A past_due carrier is not re-flagged (cron is idempotent).
    assert is_expired(PAST_DUE, NOW - timedelta(days=10), NOW) is False


def test_access_blocked_enforced_and_past_due() -> None:
    assert access_blocked(True, PAST_DUE) is True
    assert access_blocked(True, CANCELED) is True


def test_access_blocked_active_is_allowed() -> None:
    assert access_blocked(True, ACTIVE) is False


def test_access_not_blocked_when_not_enforced() -> None:
    # Pilot/existing carriers (enforced=False) are never blocked.
    assert access_blocked(False, PAST_DUE) is False


def test_next_period_end_from_now_when_expired() -> None:
    assert next_period_end(NOW - timedelta(days=2), NOW) == NOW + timedelta(days=PERIOD_DAYS)


def test_next_period_end_from_now_when_none() -> None:
    assert next_period_end(None, NOW) == NOW + timedelta(days=PERIOD_DAYS)


def test_next_period_end_stacks_when_renewing_early() -> None:
    future = NOW + timedelta(days=10)
    assert next_period_end(future, NOW) == future + timedelta(days=PERIOD_DAYS)


def test_days_remaining_ceil_and_floor() -> None:
    assert days_remaining(None, NOW) is None
    assert days_remaining(NOW + timedelta(days=3, hours=1), NOW) == 4  # ceil
    assert days_remaining(NOW - timedelta(days=1), NOW) == 0           # floored at 0
