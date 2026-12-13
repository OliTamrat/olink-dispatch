"""The morning day brief, pushed to each driver (driver redesign step 6).

Runs off incoming traffic like the subscription sweep (services/daily_jobs):
at most every few minutes per server copy, it looks for carriers whose local
clock is inside the morning window and that have not had today's push. Each
(carrier, local day) is claimed in `cron_runs` first, so a driver gets one
morning brief however many server copies there are. Carriers can turn it off
(`carriers.driver_brief_push`, default on).
"""

from __future__ import annotations

import asyncio
import time as _time
from collections.abc import Awaitable, Callable

import structlog
from sqlalchemy import delete, exists, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.db.models import AuditLog, Carrier, CronRun, DeviceToken, Driver
from src.integrations.push import notify_devices
from src.services.daily_jobs import claim
from src.services.driver_brief import Lang, Model
from src.utils.time import local_hour, local_today, utcnow

log = structlog.get_logger()

JOB_PREFIX = "driver_brief:"
# 5 AM to 11 AM on the carrier's clock. A brief that arrives after lunch is
# not a morning brief, so a missed window waits for tomorrow.
SEND_FROM_HOUR = 5
SEND_UNTIL_HOUR = 11
CHECK_EVERY_S = 300

_TITLE = {"en": "Your day", "es": "Tu día"}

Notify = Callable[..., Awaitable[None]]


async def run_driver_briefs(
    db: AsyncSession,
    *,
    hour_of: Callable[[str | None], int] = local_hour,
    notify: Notify = notify_devices,
    model: Model | None = None,
) -> dict[str, int]:
    """Send today's brief for every carrier in its morning window. Returns counts."""
    from src.routes import driver_api

    sent = carriers = 0
    rows = (
        await db.execute(select(Carrier).where(Carrier.driver_brief_push.is_(True)))
    ).scalars().all()
    for carrier in rows:
        hour = hour_of(carrier.timezone)
        if not SEND_FROM_HOUR <= hour < SEND_UNTIL_HOUR:
            continue
        slot = local_today(carrier.timezone)
        job = f"{JOB_PREFIX}{carrier.id}"
        if not await claim(db, job, slot, "api"):
            continue
        carriers += 1
        try:
            drivers = (
                await db.execute(
                    select(Driver).where(
                        Driver.carrier_id == carrier.id,
                        Driver.status != "off_duty",
                        Driver.archived_at.is_(None),
                        exists().where(
                            DeviceToken.driver_id == Driver.id,
                            DeviceToken.carrier_id == carrier.id,
                        ),
                    )
                )
            ).scalars().all()
            for d in drivers:
                lang: Lang = "es" if d.preferred_language == "es" else "en"
                brief = await driver_api.build_driver_brief(
                    db, d, carrier.id, "day", lang, model=model or driver_api.gemini_model
                )
                await notify(
                    db, carrier.id, _TITLE[lang], brief["text"][:178],
                    driver_id=d.id, data={"type": "day_brief"},
                )
                # Warm the endpoint's cache so opening the app shows the same words.
                key = (str(d.id), "day", lang, utcnow().date().isoformat())
                driver_api._brief_cache[key] = (utcnow(), brief)
                sent += 1
            db.add(AuditLog(
                carrier_id=carrier.id, actor="system", action="driver_briefs_sent",
                entity_type="cron", entity_id=f"{job}:{slot.isoformat()}",
                log_metadata={"drivers": len(drivers)},
            ))
            await db.commit()
        except Exception as e:  # noqa: BLE001 — release the claim so a later request retries
            await db.rollback()
            await db.execute(delete(CronRun).where(CronRun.job == job, CronRun.slot == slot))
            await db.commit()
            log.error("driver_briefs_failed", carrier_id=str(carrier.id), error=str(e))
    if carriers:
        log.info("driver_briefs_ran", carriers=carriers, sent=sent)
    return {"carriers": carriers, "sent": sent}


# ── Request-driven trigger ───────────────────────────────────────────────────

_next_check = 0.0
_running: set[asyncio.Task[None]] = set()


async def _run_in_background() -> None:
    from src.db.session import AsyncSessionLocal

    try:
        async with AsyncSessionLocal() as db:
            await run_driver_briefs(db)
    except Exception as e:  # noqa: BLE001 — background work must never surface
        log.error("driver_briefs_crashed", error=str(e))


def maybe_start_driver_briefs() -> None:
    """Cheap in-memory check per request; a run at most every CHECK_EVERY_S per copy."""
    global _next_check
    mono = _time.monotonic()
    if mono < _next_check or _running:
        return
    _next_check = mono + CHECK_EVERY_S
    task = asyncio.get_running_loop().create_task(_run_in_background())
    _running.add(task)
    task.add_done_callback(_running.discard)
