"""Rate confirmations read from the inbox (src/services/rate_con_reader.py).

Mounted under /operator.

  GET  /operator/rate-cons                 — recent rate cons, newest first
  GET  /operator/rate-cons/{id}            — one, with a short-lived link to its PDF
  POST /operator/rate-cons/{id}/accept     — the dispatcher accepts it: the load gets its
                                             terms and the PDF, and is booked
  POST /operator/rate-cons/{id}/dispute    — the dispatcher wants a corrected copy
  POST /operator/rate-cons/{id}/void       — not ours / sent by mistake

Accepting is the dispatcher's act, never the reader's. When the rate con
differs from what was agreed, accept refuses until the request says the
differences were seen (`differences_seen`), so a tap past a warning is a choice.
Accepting records the decision here; signing and returning the PDF to the
broker stays the dispatcher's own step.
"""

import re
import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any

import structlog
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.deps import ActiveSubscription
from src.db.models import (
    ApprovalQueue,
    AuditLog,
    EmailThread,
    Load,
    LoadDocument,
    LoadStop,
    RateConfirmation,
)
from src.db.session import get_db
from src.services.fraud_shield import has_high
from src.utils.time import utcnow

log = structlog.get_logger()
router = APIRouter()

OPEN = ("received", "verified", "disputed")


def _uuid(value: str) -> uuid.UUID:
    try:
        return uuid.UUID(value)
    except ValueError:
        raise HTTPException(status_code=404, detail="Rate confirmation not found")


async def _get(db: AsyncSession, carrier_id: uuid.UUID, rc_id: str) -> RateConfirmation:
    rc = (
        await db.execute(
            select(RateConfirmation).where(
                RateConfirmation.id == _uuid(rc_id), RateConfirmation.carrier_id == carrier_id
            )
        )
    ).scalar_one_or_none()
    if rc is None:
        raise HTTPException(status_code=404, detail="Rate confirmation not found")
    return rc


def _out(rc: RateConfirmation, thread: EmailThread | None = None) -> dict[str, Any]:
    diffs = rc.differences or []
    return {
        "id": str(rc.id),
        "status": rc.status,
        "load_id": str(rc.load_id) if rc.load_id else None,
        "load_number": rc.load_number,
        "total_rate": float(rc.agreed_rate) if rc.agreed_rate is not None else None,
        "file_name": rc.file_name,
        "has_file": bool(rc.storage_path),
        "extracted": rc.extracted or {},
        "differences": diffs,
        "high_count": sum(1 for d in diffs if d.get("severity") == "high"),
        "dispute_reason": rc.dispute_reason,
        "approval_id": str(rc.approval_id) if rc.approval_id else None,
        "thread_id": str(rc.email_thread_id) if rc.email_thread_id else None,
        "broker_email": thread.broker_email if thread else None,
        "subject": thread.subject if thread else None,
        "received_at": rc.received_at.isoformat() if rc.received_at else None,
        "accepted_at": rc.accepted_at.isoformat() if rc.accepted_at else None,
    }


@router.get("/rate-cons")
async def list_rate_cons(
    current: ActiveSubscription,
    status: str | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    _, carrier_id = current
    q = (
        select(RateConfirmation, EmailThread)
        .outerjoin(EmailThread, RateConfirmation.email_thread_id == EmailThread.id)
        .where(RateConfirmation.carrier_id == carrier_id, RateConfirmation.source_message_id.is_not(None))
        .order_by(RateConfirmation.created_at.desc())
        .limit(100)
    )
    if status == "open":
        q = q.where(RateConfirmation.status.in_(OPEN))
    elif status:
        q = q.where(RateConfirmation.status == status)
    rows = (await db.execute(q)).all()
    return [_out(rc, th) for rc, th in rows]


@router.get("/rate-cons/{rc_id}")
async def get_rate_con(
    rc_id: str,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    from src.integrations.storage import signed_url

    _, carrier_id = current
    rc = await _get(db, carrier_id, rc_id)
    thread = None
    if rc.email_thread_id:
        thread = (
            await db.execute(select(EmailThread).where(EmailThread.id == rc.email_thread_id))
        ).scalar_one_or_none()
    out = _out(rc, thread)
    out["file_url"] = await signed_url(rc.storage_path, expires_in=600) if rc.storage_path else None
    return out


class AcceptBody(BaseModel):
    load_id: str | None = None
    differences_seen: bool = False


def _money(v: Any) -> Decimal | None:
    if v is None:
        return None
    try:
        return Decimal(str(round(float(v), 2)))
    except (TypeError, ValueError):
        return None


def _when(stop: dict[str, Any]) -> datetime | None:
    if not stop.get("date"):
        return None
    try:
        day = datetime.fromisoformat(stop["date"])
    except ValueError:
        return None
    m = re.search(r"\b([01]?\d|2[0-3]):([0-5]\d)\b", stop.get("time_window") or "")
    if m:
        return day.replace(hour=int(m.group(1)), minute=int(m.group(2)))
    return day


def _int(v: Any) -> int | None:
    try:
        return int(round(float(v))) if v is not None else None
    except (TypeError, ValueError):
        return None


@router.post("/rate-cons/{rc_id}/accept")
async def accept_rate_con(
    rc_id: str,
    body: AcceptBody,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    user, carrier_id = current
    rc = await _get(db, carrier_id, rc_id)
    if rc.status not in OPEN:
        raise HTTPException(status_code=409, detail=f"This rate confirmation is already {rc.status}.")
    high = [d for d in rc.differences or [] if d.get("severity") == "high"]
    if high and not body.differences_seen:
        raise HTTPException(
            status_code=409,
            detail="This rate confirmation differs from what you agreed. Look at the differences first.",
        )

    ex: dict[str, Any] = rc.extracted or {}
    stops = [s for s in ex.get("stops") or [] if s.get("kind") in ("pickup", "delivery") and s.get("city_state")]
    pickups = [s for s in stops if s["kind"] == "pickup"]
    deliveries = [s for s in stops if s["kind"] == "delivery"]
    pu = pickups[0] if pickups else {}
    de = deliveries[-1] if deliveries else {}

    thread = None
    if rc.email_thread_id:
        thread = (
            await db.execute(select(EmailThread).where(EmailThread.id == rc.email_thread_id))
        ).scalar_one_or_none()
    # Accepting books the load. Not on an email with a fraud warning nobody checked.
    if thread is not None and has_high(thread.risk_flags):
        items = (
            await db.execute(
                select(ApprovalQueue.context_json).where(ApprovalQueue.thread_id == thread.id)
            )
        ).scalars().all()
        if not any((c or {}).get("fraud_checked_at") for c in items):
            raise HTTPException(
                status_code=409,
                detail=(
                    "This email has a fraud warning. Call the broker on a number you already "
                    "had and mark it checked before you accept the rate con."
                ),
            )

    load_id = body.load_id or (str(rc.load_id) if rc.load_id else None)
    created = False
    old_rate = None
    if load_id:
        load = (
            await db.execute(
                select(Load).where(Load.id == _uuid(load_id), Load.carrier_id == carrier_id)
            )
        ).scalar_one_or_none()
        if load is None:
            raise HTTPException(status_code=404, detail="Load not found")
        if load.status == "cancelled":
            raise HTTPException(status_code=409, detail="That load was cancelled.")
        old_rate = float(load.rate) if load.rate is not None else None
        # The signed rate con is the contract: its total is the load's rate.
        if rc.agreed_rate is not None:
            load.rate = rc.agreed_rate
        # Everything else only fills what the load doesn't say yet.
        fill = {
            "load_number": rc.load_number,
            "pickup_location": pu.get("city_state"),
            "pickup_time": _when(pu),
            "delivery_location": de.get("city_state"),
            "delivery_time": _when(de),
            "pickup_number": pu.get("reference"),
            "delivery_number": de.get("reference"),
            "commodity": ex.get("commodity"),
            "weight_lbs": _int(ex.get("weight_lbs")),
            "equipment_type": ex.get("equipment"),
            "miles": _int(ex.get("miles")),
            "temperature_f": _int(ex.get("temperature_f")),
            "detention_rate": _money(ex.get("detention_per_hr")),
            "detention_free_hours": _money(ex.get("detention_free_hours")),
            "tonu_amount": _money(ex.get("tonu_usd")),
            "broker_name": ex.get("broker_name"),
        }
        for field, value in fill.items():
            if value is not None and getattr(load, field) in (None, ""):
                setattr(load, field, value)
        if load.status == "offered":
            load.status = "booked"
    else:
        if not (pu and de):
            raise HTTPException(
                status_code=400,
                detail="The pickup and delivery couldn't be read from this file. Pick the load it belongs to.",
            )
        load = Load(
            carrier_id=carrier_id,
            load_number=rc.load_number,
            broker_name=ex.get("broker_name"),
            broker_email=thread.broker_email if thread else None,
            pickup_location=pu["city_state"],
            pickup_time=_when(pu),
            delivery_location=de["city_state"],
            delivery_time=_when(de),
            pickup_number=pu.get("reference"),
            delivery_number=de.get("reference"),
            rate=rc.agreed_rate,
            commodity=ex.get("commodity"),
            weight_lbs=_int(ex.get("weight_lbs")),
            equipment_type=ex.get("equipment"),
            miles=_int(ex.get("miles")),
            temperature_f=_int(ex.get("temperature_f")),
            detention_rate=_money(ex.get("detention_per_hr")),
            detention_free_hours=_money(ex.get("detention_free_hours")),
            tonu_amount=_money(ex.get("tonu_usd")),
            status="booked",
            dispatched_by_user_id=user.id,
        )
        db.add(load)
        await db.flush()
        created = True
        if len(stops) > 2 and stops[0]["kind"] == "pickup" and stops[-1]["kind"] == "delivery":
            for i, s in enumerate(stops):
                db.add(LoadStop(
                    carrier_id=carrier_id,
                    load_id=load.id,
                    seq=i,
                    kind=s["kind"],
                    location=s["city_state"],
                    appt_start=_when(s),
                    reference=s.get("reference"),
                ))
        from src.services.brokers import link_load

        await link_load(db, load)

    if rc.storage_path:
        already = (
            await db.execute(
                select(LoadDocument.id).where(
                    LoadDocument.load_id == load.id, LoadDocument.storage_path == rc.storage_path
                )
            )
        ).scalar_one_or_none()
        if already is None:
            db.add(LoadDocument(
                carrier_id=carrier_id,
                load_id=load.id,
                file_name=rc.file_name or "rate-confirmation.pdf",
                storage_path=rc.storage_path,
                content_type="application/pdf",
                uploaded_by_user_id=user.id,
            ))

    rc.load_id = load.id
    rc.status = "accepted"
    rc.accepted_at = utcnow()
    rc.accepted_by = user.id
    db.add(AuditLog(
        carrier_id=carrier_id,
        actor=str(user.id),
        action="rate_con_accepted",
        entity_type="rate_confirmation",
        entity_id=str(rc.id),
        log_metadata={
            "load_id": str(load.id),
            "load_created": created,
            "rate": float(rc.agreed_rate) if rc.agreed_rate is not None else None,
            "previous_load_rate": old_rate,
            "differences_accepted": [d.get("code") for d in high],
        },
    ))
    await db.commit()
    log.info("rate_con_accepted", rate_con_id=str(rc.id), load_id=str(load.id), created=created)
    return {"status": "accepted", "load_id": str(load.id), "load_created": created}


class DisputeBody(BaseModel):
    reason: str | None = None


@router.post("/rate-cons/{rc_id}/dispute")
async def dispute_rate_con(
    rc_id: str,
    body: DisputeBody,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    user, carrier_id = current
    rc = await _get(db, carrier_id, rc_id)
    if rc.status not in OPEN:
        raise HTTPException(status_code=409, detail=f"This rate confirmation is already {rc.status}.")
    reason = (body.reason or "").strip()[:500] or None
    rc.status = "disputed"
    rc.dispute_reason = reason
    db.add(AuditLog(
        carrier_id=carrier_id,
        actor=str(user.id),
        action="rate_con_disputed",
        entity_type="rate_confirmation",
        entity_id=str(rc.id),
        log_metadata={"reason": reason},
    ))
    await db.commit()
    return {"status": "disputed"}


@router.post("/rate-cons/{rc_id}/void")
async def void_rate_con(
    rc_id: str,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    user, carrier_id = current
    rc = await _get(db, carrier_id, rc_id)
    if rc.status == "accepted":
        raise HTTPException(status_code=409, detail="An accepted rate confirmation can't be voided here.")
    rc.status = "void"
    db.add(AuditLog(
        carrier_id=carrier_id,
        actor=str(user.id),
        action="rate_con_voided",
        entity_type="rate_confirmation",
        entity_id=str(rc.id),
        log_metadata={},
    ))
    await db.commit()
    return {"status": "void"}
