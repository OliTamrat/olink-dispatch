"""7-day free trial (ADR-0018): reminder 2 days out, lock when it ends."""

import base64
import json
import uuid
from collections.abc import Iterator
from datetime import datetime, timedelta
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.db.models import AuditLog, Carrier
from src.middleware import ratelimit
from src.services import billing
from src.services.billing import renew_subscription, run_subscription_expiry_check
from src.services.subscription import (
    REMINDER_DAYS_BEFORE,
    TRIAL_DAYS,
    reminder_due,
    trial_end,
)
from src.utils.time import utcnow
from tests.conftest import requires_postgres

# Naive UTC, like every datetime column in this schema (see src/utils/time.py).
NOW = datetime(2026, 10, 9, 12, 0)


@pytest.fixture(autouse=True)
def _reset_rate_limits() -> Iterator[None]:
    ratelimit._BUCKETS.clear()
    yield
    ratelimit._BUCKETS.clear()


# ── Pure rules ──────────────────────────────────────────────────────────────

def test_trial_is_seven_days() -> None:
    assert TRIAL_DAYS == 7
    assert trial_end(NOW) == NOW + timedelta(days=7)


def test_reminder_window_is_two_days() -> None:
    assert REMINDER_DAYS_BEFORE == 2
    # Inside the window, not yet reminded.
    assert reminder_due("active", NOW + timedelta(days=2), None, NOW)
    assert reminder_due("active", NOW + timedelta(hours=3), None, NOW)
    # Too early.
    assert not reminder_due("active", NOW + timedelta(days=2, minutes=1), None, NOW)
    # Already ended: that's the lock, not a reminder.
    assert not reminder_due("active", NOW, None, NOW)
    # Once per period.
    assert not reminder_due("active", NOW + timedelta(days=1), NOW - timedelta(hours=1), NOW)
    # Never for a carrier that isn't active or isn't billed.
    assert not reminder_due("past_due", NOW + timedelta(days=1), None, NOW)
    assert not reminder_due("active", None, None, NOW)


class _FakeSession:
    def __init__(self) -> None:
        self.added: list[Any] = []

    def add(self, obj: Any) -> None:
        self.added.append(obj)

    async def commit(self) -> None:
        return None


async def test_renewal_clears_the_reminder_so_the_next_period_gets_one() -> None:
    from types import SimpleNamespace

    carrier = SimpleNamespace(
        id=uuid.uuid4(), subscription_status="past_due", subscription_tier="trial",
        subscription_current_period_end=NOW - timedelta(days=1), subscription_interval="monthly",
        subscription_reminder_sent_at=NOW - timedelta(days=3),
    )
    await renew_subscription(_FakeSession(), carrier, now=NOW, tier="starter")  # type: ignore[arg-type]
    assert carrier.subscription_status == "active"
    assert carrier.subscription_reminder_sent_at is None


# ── The daily sweep against Postgres ────────────────────────────────────────

def _carrier(name: str, **over: Any) -> Carrier:
    base: dict[str, Any] = dict(
        name=name, contact_email=f"{uuid.uuid4().hex[:8]}@example.com",
        subscription_tier="trial", subscription_status="active", subscription_enforced=True,
    )
    base.update(over)
    return Carrier(**base)


@pytest.mark.asyncio
@requires_postgres
async def test_sweep_reminds_then_locks(
    db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    sent: list[tuple[str, str]] = []

    async def fake_reminder(c: Carrier, now: datetime) -> None:
        sent.append(("reminder", c.name))

    async def fake_expired(c: Carrier) -> None:
        sent.append(("expired", c.name))

    monkeypatch.setattr(billing, "_send_reminder_email", fake_reminder)
    monkeypatch.setattr(billing, "_send_renewal_email", fake_expired)

    ending_soon = _carrier("Ending soon", subscription_current_period_end=NOW + timedelta(days=1))
    fresh = _carrier("Fresh", subscription_current_period_end=NOW + timedelta(days=6))
    ended = _carrier("Ended", subscription_current_period_end=NOW - timedelta(minutes=5))
    pilot = _carrier(  # grandfathered: no end date → never reminded or locked
        "Pilot", subscription_current_period_end=None, subscription_enforced=False,
    )
    db_session.add_all([ending_soon, fresh, ended, pilot])
    await db_session.commit()

    r1 = await run_subscription_expiry_check(db_session, now=NOW)
    assert r1["reminded"] == 1 and r1["expired"] == 1
    assert sorted(sent) == [("expired", "Ended"), ("reminder", "Ending soon")]

    for c in (ending_soon, fresh, ended, pilot):
        await db_session.refresh(c)
    assert ending_soon.subscription_reminder_sent_at is not None
    assert ending_soon.subscription_status == "active"
    assert fresh.subscription_reminder_sent_at is None
    assert ended.subscription_status == "past_due"
    assert pilot.subscription_status == "active"

    # Running again the same day sends nothing new (idempotent).
    sent.clear()
    r2 = await run_subscription_expiry_check(db_session, now=NOW + timedelta(hours=2))
    assert r2["reminded"] == 0 and r2["expired"] == 0 and sent == []

    actions = (await db_session.execute(select(AuditLog.action))).scalars().all()
    assert "subscription_reminder_sent" in actions and "subscription_past_due" in actions


@pytest.mark.asyncio
@requires_postgres
async def test_register_starts_a_locked_on_expiry_seven_day_trial(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    before = utcnow()
    r = await client.post("/auth/register", json={
        "company_name": "Trial Trucking", "full_name": "Sam Trial",
        "email": f"{uuid.uuid4().hex[:8]}@example.com", "password": "trial-pass-1",
        "dispatch_email": f"{uuid.uuid4().hex[:8]}@example.com",
    })
    assert r.status_code == 201, r.text
    carrier = (await db_session.execute(
        select(Carrier).where(Carrier.id == uuid.UUID(r.json()["carrier_id"]))
    )).scalar_one()
    assert carrier.subscription_tier == "trial"
    assert carrier.subscription_status == "active"
    assert carrier.subscription_enforced is True
    end = carrier.subscription_current_period_end
    assert end is not None
    assert timedelta(days=7) - timedelta(minutes=1) <= end - before <= timedelta(days=7, minutes=1)


@pytest.mark.asyncio
@requires_postgres
async def test_sign_up_records_which_terms_the_owner_agreed_to(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    r = await client.post("/auth/register", json={
        "company_name": "Terms Trucking", "full_name": "Ana Terms",
        "email": f"{uuid.uuid4().hex[:8]}@example.com", "password": "terms-pass-1",
        "dispatch_email": f"{uuid.uuid4().hex[:8]}@example.com",
        "accepted_terms": "2026-12-16",
    })
    assert r.status_code == 201, r.text
    rows = (await db_session.execute(
        select(AuditLog).where(
            AuditLog.carrier_id == uuid.UUID(r.json()["carrier_id"]),
            AuditLog.action == "terms_accepted",
        )
    )).scalars().all()
    assert len(rows) == 1
    assert rows[0].actor == f"user:{r.json()['user_id']}"
    assert rows[0].log_metadata == {"version": "2026-12-16", "documents": ["terms", "privacy"]}


@pytest.mark.asyncio
@requires_postgres
async def test_an_older_app_can_still_sign_up_without_the_terms_field(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    r = await client.post("/auth/register", json={
        "company_name": "Old App Trucking", "full_name": "Ben Old",
        "email": f"{uuid.uuid4().hex[:8]}@example.com", "password": "old-app-pass-1",
        "dispatch_email": f"{uuid.uuid4().hex[:8]}@example.com",
    })
    assert r.status_code == 201, r.text
    rows = (await db_session.execute(
        select(AuditLog).where(
            AuditLog.carrier_id == uuid.UUID(r.json()["carrier_id"]),
            AuditLog.action == "terms_accepted",
        )
    )).scalars().all()
    assert rows == []


@pytest.mark.asyncio
@requires_postgres
async def test_locked_carrier_gets_no_ai_processing(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    from src.routes import webhooks_gmail

    def must_not_build_provider(**_: Any) -> None:
        raise AssertionError("a locked carrier must not reach the email provider")

    monkeypatch.setattr(webhooks_gmail, "get_email_provider", must_not_build_provider)
    saved: list[str] = []

    async def fake_save(db: AsyncSession, c: Carrier, history_id: str) -> None:
        saved.append(history_id)

    monkeypatch.setattr(webhooks_gmail, "_save_history_id", fake_save)

    inbox = f"{uuid.uuid4().hex[:8]}@example.com"
    db_session.add(_carrier(
        "Locked", email_address=inbox, subscription_status="past_due",
        subscription_current_period_end=NOW - timedelta(days=1),
        email_oauth={"token": "x", "last_history_id": "100"},
    ))
    await db_session.commit()

    data = base64.b64encode(json.dumps({"emailAddress": inbox, "historyId": 250}).encode()).decode()
    r = await client.post("/webhooks/gmail", json={"message": {"data": data}})
    assert r.status_code == 200, r.text
    assert r.json() == {"status": "ignored", "reason": "subscription_inactive"}
    # History moves on so renewing doesn't replay paused-period email.
    assert saved == ["250"]


# ── Mixed naive/aware datetimes (prod columns are TIMESTAMPTZ) ───────────────

def test_helpers_accept_aware_period_end_with_naive_now() -> None:
    """Postgres returns the TIMESTAMPTZ period end aware while utcnow() is naive;
    comparing them raw raised TypeError and 500'd /operator/subscription."""
    from datetime import UTC

    from src.services.subscription import days_remaining, is_expired, next_period_end

    aware_end = (NOW + timedelta(days=1, hours=12)).replace(tzinfo=UTC)
    assert days_remaining(aware_end, NOW) == 2
    assert reminder_due("active", aware_end, None, NOW)
    assert not is_expired("active", aware_end, NOW)
    assert is_expired("active", aware_end, NOW + timedelta(days=3))
    assert next_period_end(aware_end, NOW) == NOW + timedelta(days=31, hours=12)
