"""Daily jobs the API runs by itself (ADR-0018 addendum).

The subscription sweep (trial reminders + locks) must run once a day. Rather
than depend on an outside scheduler holding the cron secret, the API starts it
from incoming traffic: the first request after the day's slot time kicks it
off in the background. Cloud Run throttles CPU between requests, so a timer
would be unreliable; traffic (broker email pushes, dashboards, the driver app)
is not.

Exactly once per slot, across every server copy and the GitHub workflow: the
runner first inserts a (job, slot) row into `cron_runs`; only the inserter runs
the job. If the job fails, the claim is released so a later request retries.
"""

from __future__ import annotations

import asyncio
import time as _time
from datetime import date, datetime, time, timedelta
from typing import Any

import structlog
from sqlalchemy import delete, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from src.db.models import AuditLog, CronRun
from src.utils.time import utcnow

log = structlog.get_logger()

SUBSCRIPTION_SWEEP = "subscription_sweep"
# 13:17 UTC = 09:17 New York (08:17 in winter). Same slot as the GitHub workflow.
SWEEP_AT = time(13, 17)
# After a failed attempt, wait this long before a request may try again.
RETRY_AFTER_S = 600


def current_slot(now: datetime, at: time = SWEEP_AT) -> date:
    """The day whose run is due: today once `at` has passed, otherwise yesterday.

    So a slot missed for lack of traffic still runs at the next request, even
    if that request comes after midnight UTC.
    """
    return now.date() if now.time() >= at else now.date() - timedelta(days=1)


async def claim(db: AsyncSession, job: str, slot: date, source: str) -> bool:
    """Insert the (job, slot) row. True only for the caller that inserted it."""
    stmt = (
        insert(CronRun)
        .values(job=job, slot=slot, source=source)
        .on_conflict_do_nothing(index_elements=["job", "slot"])
        .returning(CronRun.job)
    )
    claimed = (await db.execute(stmt)).first() is not None
    await db.commit()
    return claimed


async def last_result(db: AsyncSession, job: str, slot: date) -> dict[str, Any] | None:
    row = (await db.execute(
        select(CronRun.result).where(CronRun.job == job, CronRun.slot == slot)
    )).first()
    return row[0] if row else None


async def run_subscription_sweep_once(
    db: AsyncSession, *, source: str, now: datetime | None = None
) -> dict[str, Any] | None:
    """Run today's subscription sweep unless someone already has.

    Returns the sweep result, or None when this slot was already claimed.
    """
    from src.services.billing import run_subscription_expiry_check

    now = now or utcnow()
    slot = current_slot(now)
    if not await claim(db, SUBSCRIPTION_SWEEP, slot, source):
        return None
    try:
        result = await run_subscription_expiry_check(db, now=now)
    except Exception:
        # Release the claim so the next request (after RETRY_AFTER_S) retries.
        await db.rollback()
        await db.execute(
            delete(CronRun).where(CronRun.job == SUBSCRIPTION_SWEEP, CronRun.slot == slot)
        )
        await db.commit()
        raise
    summary = {k: result[k] for k in ("reminded", "expired") if k in result}
    await db.execute(
        update(CronRun)
        .where(CronRun.job == SUBSCRIPTION_SWEEP, CronRun.slot == slot)
        .values(finished_at=utcnow(), result=result)
    )
    db.add(AuditLog(
        carrier_id=None,
        actor="system",
        action="subscription_sweep_ran",
        entity_type="cron",
        entity_id=f"{SUBSCRIPTION_SWEEP}:{slot.isoformat()}",
        log_metadata={"source": source, **summary},
    ))
    await db.commit()
    log.info("subscription_sweep_ran", source=source, slot=slot.isoformat(), **summary)
    return result


# ── Request-driven trigger ───────────────────────────────────────────────────

_done_slot: date | None = None      # slot this server copy knows is finished
_next_attempt = 0.0                 # monotonic time before which we don't retry
_running: set[asyncio.Task[None]] = set()


def should_start(now: datetime, mono: float) -> bool:
    """Cheap in-memory check on every request; no database hit once done."""
    return current_slot(now) != _done_slot and mono >= _next_attempt and not _running


async def _run_in_background(slot: date) -> None:
    global _done_slot, _next_attempt
    from src.db.session import AsyncSessionLocal

    try:
        async with AsyncSessionLocal() as db:
            await run_subscription_sweep_once(db, source="api")
        _done_slot = slot  # ran it, or another copy / the workflow already had
    except Exception as e:  # noqa: BLE001 — background work must never surface
        _next_attempt = _time.monotonic() + RETRY_AFTER_S
        log.error("subscription_sweep_failed", error=str(e))


def maybe_start_daily_jobs() -> None:
    """Called once per request; starts the sweep in the background when due."""
    global _next_attempt
    # Drivers' morning brief push (driver redesign step 6) has its own window.
    from src.services.driver_brief_push import maybe_start_driver_briefs

    maybe_start_driver_briefs()
    now, mono = utcnow(), _time.monotonic()
    if not should_start(now, mono):
        return
    _next_attempt = mono + RETRY_AFTER_S  # one attempt at a time per copy
    task = asyncio.get_running_loop().create_task(_run_in_background(current_slot(now)))
    _running.add(task)
    task.add_done_callback(_running.discard)
