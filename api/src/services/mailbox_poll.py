"""Read new mail from mailboxes that have no push (IMAP and Outlook).

Gmail tells Dispatch about new mail through Pub/Sub. An IMAP mailbox can't, so
the API checks each one every few minutes, off its own traffic, the same way
the daily jobs run (src/services/daily_jobs.py): a cheap in-memory check on each
request starts the work in the background when it is due. Nothing is billed.

New threads go through the same pipeline as Gmail (webhooks_gmail.process_threads):
fraud shield, classifier, approvals, rate con reader.

The first check after a mailbox is connected only records where the inbox
stands. Mail already there is not processed, so connecting never sends an
auto-reply to an old email.
"""

from __future__ import annotations

import asyncio
import json
import time as _time
from typing import Any

import structlog
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from src.db.models import Carrier
from src.db.session import set_tenant_id
from src.integrations.email.base import EmailThread as ProviderThread
from src.integrations.email.factory import get_email_provider, mailbox_connected
from src.integrations.email.imap import MailboxConnectError, MailboxLoginError
from src.services.subscription import access_blocked
from src.utils.time import utcnow

log = structlog.get_logger()

POLL_EVERY_S = 300
MAX_THREADS = 20

_next_run = 0.0
_running: set[asyncio.Task[None]] = set()


class _Prefetched:
    """Hands the pipeline threads already read off the event loop.

    imaplib blocks; reading every thread in a worker thread first keeps the API
    responsive. Everything else (sending, attachments) goes to the provider.
    """

    def __init__(self, provider: Any, threads: dict[str, ProviderThread]) -> None:
        self._provider = provider
        self._threads = threads

    def get_thread(self, thread_id: str) -> ProviderThread:
        found = self._threads.get(thread_id)
        return found if found is not None else self._provider.get_thread(thread_id)

    def __getattr__(self, name: str) -> Any:
        return getattr(self._provider, name)


async def _save_state(db: AsyncSession, carrier: Carrier, changes: dict[str, Any]) -> None:
    config = {**(carrier.email_config or {}), **changes}
    await db.execute(
        text("UPDATE carriers SET email_config = CAST(:cfg AS jsonb) WHERE id = CAST(:id AS uuid)"),
        {"cfg": json.dumps(config), "id": str(carrier.id)},
    )
    carrier.email_config = config


def _rotated(provider: Any) -> dict[str, Any]:
    """Microsoft may hand back a new refresh token; keep the newest one."""
    enc = getattr(provider, "new_refresh_token_enc", None) if provider is not None else None
    return {"refresh_token_enc": enc} if enc else {}


async def _claim(db: AsyncSession, carrier: Carrier) -> bool:
    """One check per mailbox at a time across every copy of the API."""
    row = await db.execute(
        text(
            "UPDATE carriers SET email_config = jsonb_set(COALESCE(email_config, '{}'::jsonb), "
            "'{poll_claimed_at}', to_jsonb(CAST(now() AS text))) "
            "WHERE id = CAST(:id AS uuid) AND ("
            "  email_config->>'poll_claimed_at' IS NULL OR "
            "  CAST(email_config->>'poll_claimed_at' AS timestamptz)"
            "    < now() - interval '4 minutes')"
            " RETURNING email_config"
        ),
        {"id": str(carrier.id)},
    )
    claimed = row.first()
    await db.commit()
    if claimed is None:
        return False
    carrier.email_config = claimed[0]
    return True


async def poll_carrier(db: AsyncSession, carrier: Carrier) -> dict[str, Any]:
    """Check one carrier's mailbox. Returns what happened, for logs and tests."""
    from src.routes.webhooks_gmail import process_threads

    await set_tenant_id(db, carrier.id)
    config = carrier.email_config or {}
    now = utcnow().isoformat()
    outlook = (carrier.email_provider or "") == "outlook"
    provider: Any = None
    try:
        provider = get_email_provider(carrier)
        if outlook:
            found = await asyncio.to_thread(
                provider.list_new, config.get("cursor"), config.get("cursor_ids") or [], MAX_THREADS
            )
        else:
            last_uid = int(config.get("last_uid") or 0)
            found = await asyncio.to_thread(
                provider.list_new, last_uid, config.get("uidvalidity"), MAX_THREADS
            )
    except MailboxLoginError:
        await _save_state(db, carrier, {"last_checked_at": now, "last_error": "login",
                                        **_rotated(provider)})
        await db.commit()
        log.warning("mailbox_poll_login_failed", carrier_id=str(carrier.id))
        return {"status": "error", "reason": "login"}
    except (MailboxConnectError, OSError, ValueError) as e:
        await _save_state(db, carrier, {"last_checked_at": now, "last_error": "connect",
                                        **_rotated(provider)})
        await db.commit()
        log.warning("mailbox_poll_connect_failed", carrier_id=str(carrier.id), error=str(e)[:200])
        return {"status": "error", "reason": "connect"}

    if outlook:
        state: dict[str, Any] = {
            "cursor": found["cursor"],
            "cursor_ids": found["cursor_ids"],
            "last_checked_at": now,
            "last_error": None,
        }
        first_check = not config.get("cursor")
    else:
        state = {
            "last_uid": found["last_uid"],
            "uidvalidity": found["uidvalidity"],
            "last_checked_at": now,
            "last_error": None,
        }
        first_check = not config.get("last_uid") and not config.get("uidvalidity")
    state.update(_rotated(provider))
    locked = access_blocked(carrier.subscription_enforced, carrier.subscription_status)
    if first_check or locked or not found["threads"]:
        # First check: start from here. Locked account: skip what arrives while
        # paused, so renewing never replays (and auto-replies to) old mail.
        await _save_state(db, carrier, state)
        await db.commit()
        return {"status": "ok", "processed": 0, "baseline": first_check, "locked": locked}

    ids = [t["id"] for t in found["threads"]]

    def _read_all() -> dict[str, ProviderThread]:
        out: dict[str, ProviderThread] = {}
        for thread_id in ids:
            try:
                out[thread_id] = provider.get_thread(thread_id)
            except Exception as e:  # noqa: BLE001 — one bad thread must not stop the rest
                log.warning("mailbox_poll_thread_failed", thread_id=thread_id, error=str(e)[:200])
        return out

    threads = await asyncio.to_thread(_read_all)
    # Save where we got to first: a pipeline error must not replay the same mail forever.
    await _save_state(db, carrier, state)
    await db.commit()
    processed = await process_threads(
        db, carrier, _Prefetched(provider, threads), [{"id": i} for i in ids if i in threads]
    )
    rotated = _rotated(provider)
    if rotated:
        await _save_state(db, carrier, rotated)
    await db.commit()
    log.info("mailbox_poll_done", carrier_id=str(carrier.id), processed=processed, threads=len(ids))
    return {"status": "ok", "processed": processed, "baseline": False, "locked": False}


async def poll_all(db: AsyncSession) -> dict[str, int]:
    rows = (
        await db.execute(select(Carrier).where(Carrier.email_provider.in_(("imap", "outlook"))))
    ).scalars().all()
    checked = failed = 0
    for carrier in rows:
        if not mailbox_connected(carrier):
            continue
        if not await _claim(db, carrier):
            continue  # another copy of the API is checking it right now
        try:
            result = await poll_carrier(db, carrier)
            checked += 1
            if result["status"] != "ok":
                failed += 1
        except Exception as e:  # noqa: BLE001 — one carrier must not stop the rest
            failed += 1
            await db.rollback()
            log.error("mailbox_poll_failed", carrier_id=str(carrier.id), error=str(e)[:200])
    return {"checked": checked, "failed": failed}


async def _run_in_background() -> None:
    from src.db.session import AsyncSessionLocal

    try:
        async with AsyncSessionLocal() as db:
            await poll_all(db)
    except Exception as e:  # noqa: BLE001 — background work must never surface
        log.error("mailbox_poll_all_failed", error=str(e)[:200])


def maybe_start_mailbox_poll() -> None:
    """Called on each request; checks mailboxes in the background every few minutes."""
    global _next_run
    mono = _time.monotonic()
    if mono < _next_run or _running:
        return
    _next_run = mono + POLL_EVERY_S
    task = asyncio.get_running_loop().create_task(_run_in_background())
    _running.add(task)
    task.add_done_callback(_running.discard)
