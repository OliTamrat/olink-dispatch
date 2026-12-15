"""Keep each saved broker's FMCSA check current and notice when the record changes.

A broker whose FMCSA authority lapses, or whose name, phone or address is
changed on FMCSA, is the classic start of a double-brokering or identity
takeover. The daily job re-checks every saved broker with an MC or DOT number
at most once a day, oldest check first, and when the record changed it keeps
what changed on the broker (`fmcsa_data.changes`, `changed_at`, and a short
history), writes the audit log and pushes the office's phones. The inbox's
fraud shield then flags email from that broker for 30 days.

Without an FMCSA key nothing runs and nothing is guessed (services/fmcsa.py).
"""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

import structlog
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.config import settings
from src.db.models import AuditLog, Broker
from src.services.fmcsa import FmcsaCheck, check_broker, clean_number
from src.services.fraud_shield import fmcsa_changes
from src.utils.time import utcnow

log = structlog.get_logger()

_KEEP = ("changes", "changed_at", "change_history")


def apply_check(b: Broker, result: FmcsaCheck, now: datetime | None = None) -> list[dict[str, Any]]:
    """Store an FMCSA answer on the broker. Returns what changed since the last one."""
    if result.status == "not_configured":
        return []
    if result.status == "error" and b.fmcsa_status:
        return []  # keep the last real answer rather than overwrite it with "no answer"
    now = now or utcnow()
    old_status, old = b.fmcsa_status, dict(b.fmcsa_data or {})
    data = result.to_dict()
    data.pop("status", None)
    changes = fmcsa_changes(old_status, old, result.status, data)
    if changes:
        data["changes"] = changes
        data["changed_at"] = now.isoformat()
        history = list(old.get("change_history") or [])
        history.insert(0, {"at": now.isoformat(), "changes": changes})
        data["change_history"] = history[:10]
    else:
        for k in _KEEP:
            if k in old:
                data[k] = old[k]
    b.fmcsa_status = result.status
    b.fmcsa_checked_at = now
    b.fmcsa_data = data
    if not b.dot_number and result.dot_number:
        b.dot_number = clean_number(result.dot_number) or None
    return changes


async def recheck(b: Broker) -> list[dict[str, Any]]:
    if not (b.mc_number or b.dot_number):
        return []
    result = await check_broker(mc=b.mc_number, dot=None if b.mc_number else b.dot_number)
    return apply_check(b, result)


def change_text(broker_name: str, changes: list[dict[str, Any]]) -> str:
    parts = [f"{c.get('label')}: {c.get('before')} to {c.get('after')}" for c in changes[:3]]
    return f"{broker_name}'s FMCSA record changed. " + "; ".join(parts)


async def record_change(
    db: AsyncSession, b: Broker, changes: list[dict[str, Any]], actor: str = "system"
) -> None:
    """Audit log and a push to the office's phones."""
    from src.integrations.push import notify_devices

    db.add(AuditLog(
        carrier_id=b.carrier_id,
        actor=actor,
        action="broker_fmcsa_changed",
        entity_type="broker",
        entity_id=str(b.id),
        log_metadata={"changes": changes[:10]},
    ))
    try:
        await notify_devices(
            db,
            b.carrier_id,
            title="Broker's FMCSA record changed",
            body=change_text(b.company_name, changes)[:180],
            operator=True,
            data={"type": "broker", "url": f"/brokers?open={b.id}"},
            prune=False,
        )
    except Exception as e:  # noqa: BLE001 — a push must never stop the check
        log.warning("broker_change_push_failed", error=str(e))


async def recheck_due_brokers(
    db: AsyncSession, now: datetime | None = None, limit: int = 300
) -> dict[str, int]:
    """Re-check saved brokers last checked over 20 hours ago. Returns counts.

    Brokers sit behind row-level security, so each carrier's are read with
    that carrier set as the tenant.
    """
    if not settings.fmcsa_api_key:
        return {"checked": 0, "changed": 0, "skipped_no_key": 1}
    from src.db.models import Carrier
    from src.db.session import set_tenant_id

    now = now or utcnow()
    cutoff = now - timedelta(hours=20)
    checked = changed = 0
    carrier_ids = list((await db.execute(select(Carrier.id))).scalars().all())
    for cid in carrier_ids:
        if checked >= limit:
            break
        await set_tenant_id(db, cid)
        brokers = (
            await db.execute(
                select(Broker)
                .where(
                    Broker.carrier_id == cid,
                    or_(Broker.mc_number.isnot(None), Broker.dot_number.isnot(None)),
                    or_(Broker.fmcsa_checked_at.is_(None), Broker.fmcsa_checked_at < cutoff),
                )
                .order_by(Broker.fmcsa_checked_at.asc().nulls_first())
                .limit(limit - checked)
            )
        ).scalars().all()
        for b in brokers:
            changes = await recheck(b)
            checked += 1
            if changes:
                changed += 1
                await record_change(db, b, changes)
        await db.commit()
    log.info("broker_fmcsa_recheck", checked=checked, changed=changed)
    return {"checked": checked, "changed": changed}
