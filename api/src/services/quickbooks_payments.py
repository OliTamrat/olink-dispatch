"""Mark invoices paid here once they are paid in QuickBooks, about every hour.

The office used to have to press Check QuickBooks payments. Now the API asks
QuickBooks by itself, the same way it checks IMAP mailboxes
(src/services/mailbox_poll.py): a cheap in-memory check on each request starts
the work in the background when it is due. Nothing is billed and nothing new
has to be set up at Intuit. When nobody uses Dispatch (overnight) the check
waits for the next request; POST /cron/quickbooks/check-payments lets a
scheduler run it too.

Only reads QuickBooks. The same rules as the button apply
(accounting_api.apply_quickbooks_payments): an invoice is marked paid only
when QuickBooks shows nothing left to pay on it, and the audit log says
Dispatch did it.

Each carrier is locked while it is checked, and skipped when another copy of
the API holds it or checked it within the hour, so two copies never ask
QuickBooks twice. A carrier whose QuickBooks sign-in was revoked, or whose
subscription is locked, is left alone until someone fixes it.
"""

from __future__ import annotations

import asyncio
import time as _time
from datetime import datetime, timedelta
from typing import Any

import structlog
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.db.models import Carrier
from src.services.subscription import access_blocked
from src.utils.time import as_naive_utc, utcnow

log = structlog.get_logger()

CHECK_EVERY_S = 3600
# A carrier checked this recently (by any copy, or by the button) is skipped.
FRESH_FOR = timedelta(minutes=55)

_next_run = 0.0
_running: set[asyncio.Task[None]] = set()


def _connected(cfg: dict[str, Any] | None) -> bool:
    return bool(cfg and cfg.get("refresh_token_enc") and cfg.get("realm_id"))


def _checked_recently(cfg: dict[str, Any], now: datetime) -> bool:
    when = cfg.get("payments_checked_at")
    if not when:
        return False
    try:
        seen = as_naive_utc(datetime.fromisoformat(str(when)))
    except ValueError:
        return False
    return now - seen < FRESH_FOR


async def check_all(db: AsyncSession, now: datetime | None = None) -> dict[str, Any]:
    """Check every connected carrier once. One carrier failing never stops the rest."""
    from src.integrations.accounting.quickbooks import (
        AccountingError,
        AccountingLoginError,
        QuickBooks,
    )
    from src.routes.accounting_api import _available, _keep, apply_quickbooks_payments

    totals: dict[str, Any] = {
        "carriers": 0, "checked": 0, "marked_paid": 0, "skipped": 0, "failed": 0,
    }
    if not _available():
        return totals
    now = now or utcnow()
    candidates = (await db.execute(select(Carrier.id, Carrier.accounting))).all()
    await db.commit()
    for carrier_id, cfg in candidates:
        if not _connected(cfg):
            continue
        try:
            carrier = (await db.execute(
                select(Carrier).where(Carrier.id == carrier_id)
                .with_for_update(skip_locked=True)
                .execution_options(populate_existing=True)
            )).scalar_one_or_none()
            cfg = carrier.accounting if carrier is not None else None
            if (
                carrier is None  # another copy is checking it right now
                or not _connected(cfg)
                or (cfg or {}).get("last_error") == "login"  # needs Connect again
                or access_blocked(carrier.subscription_enforced, carrier.subscription_status)
                or _checked_recently(cfg or {}, now)
            ):
                totals["skipped"] += 1
                await db.commit()
                continue
            books = QuickBooks(cfg)
            try:
                result = await apply_quickbooks_payments(db, carrier, books, None, now)
            except AccountingLoginError:
                # Settings shows "Connect again"; checks stop until someone does.
                _keep(carrier, books, last_error="login")
                await db.commit()
                totals["failed"] += 1
                log.warning("quickbooks_payments_login_failed", carrier_id=str(carrier_id))
                continue
            except AccountingError as e:
                # Most likely QuickBooks being slow. Keep any new token and try next hour;
                # don't flag the connection, since nothing the office sent went wrong.
                _keep(carrier, books)
                await db.commit()
                totals["failed"] += 1
                log.warning("quickbooks_payments_check_failed",
                            carrier_id=str(carrier_id), error=str(e)[:200])
                continue
            await db.commit()
            totals["carriers"] += 1
            totals["checked"] += result["checked"]
            totals["marked_paid"] += len(result["marked_paid"])
        except Exception as e:  # noqa: BLE001 — one carrier must not stop the rest
            await db.rollback()
            totals["failed"] += 1
            log.error("quickbooks_payments_carrier_failed",
                      carrier_id=str(carrier_id), error=str(e)[:200])
    log.info("quickbooks_payments_ran", **totals)
    return totals


async def _run_in_background() -> None:
    from src.db.session import AsyncSessionLocal

    try:
        async with AsyncSessionLocal() as db:
            await check_all(db)
    except Exception as e:  # noqa: BLE001 — background work must never surface
        log.error("quickbooks_payments_all_failed", error=str(e)[:200])


def maybe_start_quickbooks_payments() -> None:
    """Called on each request; checks QuickBooks for payments about once an hour."""
    global _next_run
    mono = _time.monotonic()
    if mono < _next_run or _running:
        return
    _next_run = mono + CHECK_EVERY_S
    task = asyncio.get_running_loop().create_task(_run_in_background())
    _running.add(task)
    task.add_done_callback(_running.discard)
