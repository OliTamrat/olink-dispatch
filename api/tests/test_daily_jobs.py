"""The API runs the daily subscription sweep itself, once per slot (ADR-0018)."""

from datetime import date, datetime
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.db.models import AuditLog, CronRun
from src.services import billing, daily_jobs
from src.services.daily_jobs import (
    SUBSCRIPTION_SWEEP,
    claim,
    current_slot,
    run_subscription_sweep_once,
    should_start,
)
from tests.conftest import requires_postgres


def test_slot_is_today_after_the_run_time_else_yesterday() -> None:
    assert current_slot(datetime(2026, 10, 11, 13, 17)) == date(2026, 10, 11)
    assert current_slot(datetime(2026, 10, 11, 23, 59)) == date(2026, 10, 11)
    # Before 13:17 UTC the due run is yesterday's, so a slot missed for lack of
    # traffic still runs at the next request, even after midnight.
    assert current_slot(datetime(2026, 10, 11, 13, 16)) == date(2026, 10, 10)
    assert current_slot(datetime(2026, 10, 11, 0, 5)) == date(2026, 10, 10)


def test_should_start_only_when_slot_not_done_and_not_backing_off(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    now = datetime(2026, 10, 11, 14, 0)
    monkeypatch.setattr(daily_jobs, "_done_slot", None)
    monkeypatch.setattr(daily_jobs, "_next_attempt", 0.0)
    assert should_start(now, mono=1.0)
    monkeypatch.setattr(daily_jobs, "_done_slot", date(2026, 10, 11))
    assert not should_start(now, mono=1.0)            # this copy already knows it's done
    monkeypatch.setattr(daily_jobs, "_done_slot", date(2026, 10, 10))
    monkeypatch.setattr(daily_jobs, "_next_attempt", 500.0)
    assert not should_start(now, mono=100.0)          # backing off after a failure
    assert should_start(now, mono=600.0)


@pytest.mark.asyncio
@requires_postgres
async def test_claim_is_exclusive(db_session: AsyncSession) -> None:
    slot = date(2026, 10, 11)
    assert await claim(db_session, SUBSCRIPTION_SWEEP, slot, "api") is True
    assert await claim(db_session, SUBSCRIPTION_SWEEP, slot, "cron") is False
    assert await claim(db_session, SUBSCRIPTION_SWEEP, date(2026, 10, 12), "cron") is True


@pytest.mark.asyncio
@requires_postgres
async def test_sweep_runs_once_per_slot(
    db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls: list[datetime] = []

    async def fake_sweep(db: AsyncSession, *, now: datetime | None = None) -> dict[str, Any]:
        assert now is not None
        calls.append(now)
        return {"reminded": 1, "expired": 0, "carrier_ids": [], "reminded_carrier_ids": []}

    monkeypatch.setattr(billing, "run_subscription_expiry_check", fake_sweep)
    t = datetime(2026, 10, 11, 14, 0)
    first = await run_subscription_sweep_once(db_session, source="api", now=t)
    second = await run_subscription_sweep_once(db_session, source="cron", now=t)
    assert first is not None and first["reminded"] == 1
    assert second is None and len(calls) == 1

    row = (await db_session.execute(select(CronRun))).scalar_one()
    assert row.source == "api" and row.finished_at is not None and row.result["reminded"] == 1
    audit = (await db_session.execute(
        select(AuditLog).where(AuditLog.action == "subscription_sweep_ran")
    )).scalar_one()
    assert audit.log_metadata == {"source": "api", "reminded": 1, "expired": 0}

    # Next day's slot runs again.
    await run_subscription_sweep_once(db_session, source="api", now=datetime(2026, 10, 12, 13, 20))
    assert len(calls) == 2


@pytest.mark.asyncio
@requires_postgres
async def test_failed_sweep_releases_its_claim(
    db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def boom(db: AsyncSession, *, now: datetime | None = None) -> dict[str, Any]:
        raise RuntimeError("resend down")

    monkeypatch.setattr(billing, "run_subscription_expiry_check", boom)
    t = datetime(2026, 10, 11, 14, 0)
    with pytest.raises(RuntimeError):
        await run_subscription_sweep_once(db_session, source="api", now=t)
    assert (await db_session.execute(select(CronRun))).first() is None  # free to retry


@pytest.mark.asyncio
@requires_postgres
async def test_cron_endpoint_reports_already_ran(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    from src.config import settings

    monkeypatch.setattr(settings, "cron_secret", "s3cret")

    async def fake_sweep(db: AsyncSession, *, now: datetime | None = None) -> dict[str, Any]:
        return {"reminded": 0, "expired": 2, "carrier_ids": ["a", "b"], "reminded_carrier_ids": []}

    monkeypatch.setattr(billing, "run_subscription_expiry_check", fake_sweep)
    h = {"X-Cron-Secret": "s3cret"}
    r1 = await client.post("/cron/subscriptions/expire-check", headers=h)
    r2 = await client.post("/cron/subscriptions/expire-check", headers=h)
    assert r1.status_code == 200 and r1.json()["expired"] == 2 and "already_ran" not in r1.json()
    assert r2.status_code == 200 and r2.json()["already_ran"] is True and r2.json()["expired"] == 2
