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

from src.config import settings
from src.db.models import AuditLog, CronRun, DriverLocation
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


# ── Driver location history retention ────────────────────────────────────────

LOCATION_PURGE = "location_purge"
# The driver app and its privacy text promise drivers that location history is
# kept for 90 days, then deleted automatically. Only the append-only history
# (driver_locations) is purged; each driver's latest position
# (driver_current_location) is a single row that is overwritten, not history.
LOCATION_RETENTION_DAYS = 90


async def run_location_purge_once(
    db: AsyncSession, *, source: str, now: datetime | None = None
) -> dict[str, Any] | None:
    """Delete location history older than the retention window, once per slot.

    Returns {"deleted": n, "cutoff": iso}, or None when this slot already ran.
    """
    now = now or utcnow()
    slot = current_slot(now)
    if not await claim(db, LOCATION_PURGE, slot, source):
        return None
    cutoff = now - timedelta(days=LOCATION_RETENTION_DAYS)
    try:
        res = await db.execute(delete(DriverLocation).where(DriverLocation.recorded_at < cutoff))
        deleted = int(getattr(res, "rowcount", 0) or 0)
        result = {"deleted": deleted, "cutoff": cutoff.isoformat()}
        await db.execute(
            update(CronRun)
            .where(CronRun.job == LOCATION_PURGE, CronRun.slot == slot)
            .values(finished_at=utcnow(), result=result)
        )
        db.add(AuditLog(
            carrier_id=None,
            actor="system",
            action="location_history_purged",
            entity_type="cron",
            entity_id=f"{LOCATION_PURGE}:{slot.isoformat()}",
            log_metadata={"source": source, **result},
        ))
        await db.commit()
    except Exception:
        await db.rollback()
        await db.execute(
            delete(CronRun).where(CronRun.job == LOCATION_PURGE, CronRun.slot == slot)
        )
        await db.commit()
        raise
    log.info("location_history_purged", source=source, slot=slot.isoformat(), deleted=deleted)
    return result


# ── App Store review demo ────────────────────────────────────────────────────

REVIEW_DEMO_REFRESH = "review_demo_refresh"


async def run_review_demo_refresh_once(
    db: AsyncSession, *, source: str, now: datetime | None = None
) -> dict[str, Any] | None:
    """Move the review demo's dates back to today, once per slot.

    The demo's loads, pay statements, fuel fills and broker emails are dated
    relative to when the seed last ran, so without a daily refresh a reviewer
    sees deliveries from weeks ago. Only runs where the demo carrier already
    exists; it never creates the demo tenant on an environment that lacks it.
    Returns the seed's result, or None when skipped or already run.
    """
    from src.db.models import Carrier
    from src.routes.cron_api import REVIEW_OPERATOR_EMAIL, _seed_review_tenant

    exists = (await db.execute(
        select(Carrier.id).where(Carrier.contact_email == REVIEW_OPERATOR_EMAIL)
    )).first()
    if not exists:
        return None
    now = now or utcnow()
    slot = current_slot(now)
    if not await claim(db, REVIEW_DEMO_REFRESH, slot, source):
        return None
    try:
        result = await _seed_review_tenant(db)
    except Exception:
        await db.rollback()
        await db.execute(
            delete(CronRun).where(CronRun.job == REVIEW_DEMO_REFRESH, CronRun.slot == slot)
        )
        await db.commit()
        raise
    summary = {"created": len(result["created"]), "refreshed": len(result["refreshed"])}
    await db.execute(
        update(CronRun)
        .where(CronRun.job == REVIEW_DEMO_REFRESH, CronRun.slot == slot)
        .values(finished_at=utcnow(), result=summary)
    )
    await db.commit()
    log.info("review_demo_refreshed", source=source, slot=slot.isoformat(), **summary)
    return result


# ── Renewal reminders ────────────────────────────────────────────────────────

RENEWAL_REMINDERS = "renewal_reminders"


async def run_renewal_reminders_once(
    db: AsyncSession, *, source: str, now: datetime | None = None
) -> dict[str, Any] | None:
    """Push the office about renewal dates coming up, once per slot.

    A carrier's office phones get one push listing every CDL, medical card,
    registration, inspection, insurance or service date that is a month, two
    weeks, a week or a day away, due today, or a whole number of weeks overdue
    (services/renewals.py). Only carriers with the Dispatch app signed in on a
    phone are looked at. Returns {"carriers": n, "items": n}, or None when this
    slot already ran.
    """
    from src.db.models import Carrier, DeviceToken
    from src.integrations.push import notify_devices
    from src.routes.owner_api import collect_renewals, renewal_items
    from src.services.renewals import due_for_reminder, reminder_text
    from src.utils.time import local_today

    now = now or utcnow()
    slot = current_slot(now)
    if not await claim(db, RENEWAL_REMINDERS, slot, source):
        return None
    sent_carriers = 0
    sent_items = 0
    try:
        carrier_ids = list((await db.execute(
            select(DeviceToken.carrier_id).where(DeviceToken.role == "operator").distinct()
        )).scalars().all())
        for cid in carrier_ids:
            carrier = (
                await db.execute(select(Carrier).where(Carrier.id == cid))
            ).scalar_one_or_none()
            if carrier is None:
                continue
            try:
                today = local_today(carrier.timezone)
            except Exception:  # noqa: BLE001 — a bad zone name falls back to New York
                today = local_today(None)
            items = [
                i for i in renewal_items(await collect_renewals(db, carrier), today)
                if due_for_reminder(i["days_left"])
            ]
            if not items:
                continue
            title, body = reminder_text(items)
            await notify_devices(
                db, cid, title, body, operator=True, data={"type": "renewals"}
            )
            db.add(AuditLog(
                carrier_id=cid,
                actor="system",
                action="renewal_reminder_sent",
                entity_type="carrier",
                entity_id=str(cid),
                log_metadata={"items": [i["key"] for i in items]},
            ))
            sent_carriers += 1
            sent_items += len(items)
        result = {"carriers": sent_carriers, "items": sent_items}
        await db.execute(
            update(CronRun)
            .where(CronRun.job == RENEWAL_REMINDERS, CronRun.slot == slot)
            .values(finished_at=utcnow(), result=result)
        )
        await db.commit()
    except Exception:
        await db.rollback()
        await db.execute(
            delete(CronRun).where(CronRun.job == RENEWAL_REMINDERS, CronRun.slot == slot)
        )
        await db.commit()
        raise
    log.info("renewal_reminders_sent", source=source, slot=slot.isoformat(), **result)
    return result


# ── Broker FMCSA re-check ────────────────────────────────────────────────────

BROKER_RECHECK = "broker_fmcsa_recheck"


async def run_broker_recheck_once(
    db: AsyncSession, *, source: str, now: datetime | None = None
) -> dict[str, Any] | None:
    """Re-check saved brokers with FMCSA once per slot and flag changed records
    (services/broker_watch.py). Returns the counts, or None when this slot
    already ran. Does nothing without an FMCSA key."""
    from src.services.broker_watch import recheck_due_brokers

    now = now or utcnow()
    slot = current_slot(now)
    if not settings.fmcsa_api_key:
        return {"checked": 0, "changed": 0, "skipped_no_key": 1}
    if not await claim(db, BROKER_RECHECK, slot, source):
        return None
    try:
        result = await recheck_due_brokers(db, now=now)
        await db.execute(
            update(CronRun)
            .where(CronRun.job == BROKER_RECHECK, CronRun.slot == slot)
            .values(finished_at=utcnow(), result=result)
        )
        await db.commit()
    except Exception:
        await db.rollback()
        await db.execute(
            delete(CronRun).where(CronRun.job == BROKER_RECHECK, CronRun.slot == slot)
        )
        await db.commit()
        raise
    return result


# ── Faster pay: invoices for delivered loads, payment follow-ups ─────────────

FASTER_PAY = "faster_pay"


async def run_faster_pay_once(
    db: AsyncSession, *, source: str, now: datetime | None = None
) -> dict[str, Any] | None:
    """Once per slot, for every carrier: draft the invoice for any load
    delivered in the last 30 days with its POD on file and no invoice yet, and
    draft polite payment follow-ups for invoices the broker hasn't paid on
    time (services/faster_pay.py). Nothing is sent: the office sends or skips
    each one. Returns the counts, or None when this slot already ran."""
    from src.db.models import Carrier
    from src.services.faster_pay import run_for_carrier

    now = now or utcnow()
    slot = current_slot(now)
    if not await claim(db, FASTER_PAY, slot, source):
        return None
    totals = {"carriers": 0, "invoices": 0, "followups": 0, "failed": 0}
    try:
        carriers = list((await db.execute(select(Carrier))).scalars().all())
        for carrier in carriers:
            try:
                counts = await run_for_carrier(db, carrier, now)
            except Exception as e:  # noqa: BLE001 — one carrier never stops the rest
                await db.rollback()
                totals["failed"] += 1
                log.error("faster_pay_carrier_failed", carrier_id=str(carrier.id), error=str(e)[:200])
                continue
            totals["carriers"] += 1
            totals["invoices"] += counts["invoices"]
            totals["followups"] += counts["followups"]
        await db.execute(
            update(CronRun)
            .where(CronRun.job == FASTER_PAY, CronRun.slot == slot)
            .values(finished_at=utcnow(), result=totals)
        )
        await db.commit()
    except Exception:
        await db.rollback()
        await db.execute(delete(CronRun).where(CronRun.job == FASTER_PAY, CronRun.slot == slot))
        await db.commit()
        raise
    log.info("faster_pay_ran", source=source, slot=slot.isoformat(), **totals)
    return totals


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
            if settings.location_purge_enabled:
                await run_location_purge_once(db, source="api")
            await run_review_demo_refresh_once(db, source="api")
            if settings.renewal_reminders_enabled:
                await run_renewal_reminders_once(db, source="api")
            try:
                await run_broker_recheck_once(db, source="api")
            except Exception as e:  # noqa: BLE001 — retried by the next slot
                await db.rollback()
                log.error("broker_recheck_failed", error=str(e))
            try:
                await run_faster_pay_once(db, source="api")
            except Exception as e:  # noqa: BLE001 — retried by the next slot
                await db.rollback()
                log.error("faster_pay_failed", error=str(e))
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
