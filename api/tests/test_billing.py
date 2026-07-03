"""Offline tests for renew_subscription's period/interval logic.

Uses a tiny fake AsyncSession + carrier stand-in so we exercise the real branch
logic (interval resolution, explicit period_end override, stacking) without a DB.
"""

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from typing import Any

import pytest

from src.services.billing import cancel_subscription, renew_subscription
from src.services.subscription import (
    CANCELED,
    MONTHLY,
    PERIOD_DAYS,
    PERIOD_DAYS_YEARLY,
    YEARLY,
)

NOW = datetime(2026, 7, 3, 12, 0, tzinfo=UTC)


class FakeSession:
    """Minimal AsyncSession stand-in — records added rows, no-op commit."""

    def __init__(self) -> None:
        self.added: list[Any] = []

    def add(self, obj: Any) -> None:
        self.added.append(obj)

    async def commit(self) -> None:  # noqa: D401 - test stub
        return None


def _carrier(**over: Any) -> SimpleNamespace:
    base = dict(
        id="11111111-1111-1111-1111-111111111111",
        subscription_status="past_due",
        subscription_current_period_end=None,
        subscription_interval=MONTHLY,
        subscription_tier="starter",
    )
    base.update(over)
    return SimpleNamespace(**base)


async def test_renew_monthly_from_expired() -> None:
    carrier = _carrier(subscription_current_period_end=NOW - timedelta(days=2))
    db = FakeSession()
    new_end = await renew_subscription(db, carrier, now=NOW)  # type: ignore[arg-type]
    assert new_end == NOW + timedelta(days=PERIOD_DAYS)
    assert carrier.subscription_status == "active"
    assert carrier.subscription_interval == MONTHLY
    assert carrier.subscription_current_period_end == new_end
    assert db.added  # an AuditLog row was written


async def test_renew_yearly_interval() -> None:
    carrier = _carrier()
    db = FakeSession()
    new_end = await renew_subscription(db, carrier, now=NOW, interval="year")  # Stripe raw
    assert new_end == NOW + timedelta(days=PERIOD_DAYS_YEARLY)
    assert carrier.subscription_interval == YEARLY


async def test_renew_uses_explicit_period_end_from_stripe() -> None:
    carrier = _carrier()
    db = FakeSession()
    anniversary = datetime(2027, 1, 15, tzinfo=UTC)
    new_end = await renew_subscription(
        db, carrier, now=NOW, interval=YEARLY, period_end=anniversary
    )
    assert new_end == anniversary  # Stripe's real date wins over computed extension


async def test_renew_defaults_to_carrier_interval() -> None:
    carrier = _carrier(subscription_interval=YEARLY)
    db = FakeSession()
    new_end = await renew_subscription(db, carrier, now=NOW)  # no interval passed
    assert new_end == NOW + timedelta(days=PERIOD_DAYS_YEARLY)


async def test_renew_early_stacks_remaining_time() -> None:
    future = NOW + timedelta(days=10)
    carrier = _carrier(subscription_status="active", subscription_current_period_end=future)
    db = FakeSession()
    new_end = await renew_subscription(db, carrier, now=NOW, interval=MONTHLY)
    assert new_end == future + timedelta(days=PERIOD_DAYS)  # not discarded


async def test_renew_syncs_tier_from_stripe() -> None:
    # Carrier is on enterprise but the paid Stripe price maps to starter — the
    # webhook's tier must win (no pay-less-keep-more).
    carrier = _carrier(subscription_tier="enterprise")
    db = FakeSession()
    await renew_subscription(db, carrier, now=NOW, interval=MONTHLY, tier="starter")
    assert carrier.subscription_tier == "starter"


async def test_renew_without_tier_leaves_tier_unchanged() -> None:
    carrier = _carrier(subscription_tier="growth")
    db = FakeSession()
    await renew_subscription(db, carrier, now=NOW)  # no tier passed
    assert carrier.subscription_tier == "growth"


async def test_cancel_subscription() -> None:
    carrier = _carrier(subscription_status="active")
    db = FakeSession()
    await cancel_subscription(db, carrier)
    assert carrier.subscription_status == CANCELED
    assert db.added  # audit row written


async def test_cancel_is_idempotent() -> None:
    carrier = _carrier(subscription_status=CANCELED)
    db = FakeSession()
    await cancel_subscription(db, carrier)
    assert db.added == []  # no-op, no duplicate audit


pytestmark = pytest.mark.asyncio
