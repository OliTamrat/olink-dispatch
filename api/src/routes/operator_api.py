"""Operator dashboard API — inbox, approval queue, Gmail OAuth flow.

Endpoints:
  GET  /operator/inbox               — list all email threads for a carrier
  GET  /operator/approvals           — list pending approval queue items
  POST /operator/approvals/{id}/approve  — send the draft reply as-is
  POST /operator/approvals/{id}/edit     — send an edited draft
  POST /operator/approvals/{id}/reject   — discard and close thread

Auth: Bearer JWT — obtain via POST /auth/token.
"""

import uuid
from datetime import datetime, timezone
from typing import Any

import structlog
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import RedirectResponse
from google_auth_oauthlib.flow import Flow  # type: ignore[import-untyped]
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.agents.classifier import classify_email
from src.agents.info_agent import (
    gather_check_call_data,
    gather_document_request_data,
    gather_info_request_data,
)
from src.agents.reply_composer import compose_reply
from src.auth.deps import CurrentUser
from src.config import settings
from src.db.models import ApprovalQueue, AuditLog, Carrier, Driver, EmailMessage, EmailThread, Load, Truck
from src.db.session import get_db
from src.integrations.email.factory import get_email_provider

log = structlog.get_logger()
router = APIRouter()

_GMAIL_SCOPES = [
    "https://www.googleapis.com/auth/gmail.readonly",
    "https://www.googleapis.com/auth/gmail.send",
    "https://www.googleapis.com/auth/gmail.modify",
]

_GMAIL_CLIENT_CONFIG = {
    "web": {
        "client_id": settings.gmail_client_id,
        "client_secret": settings.gmail_client_secret,
        "redirect_uris": [settings.gmail_redirect_uri],
        "auth_uri": "https://accounts.google.com/o/oauth2/auth",
        "token_uri": "https://oauth2.googleapis.com/token",
    }
}


# ---------------------------------------------------------------------------
# Gmail OAuth (legacy flow — carrier_id-aware flow is in /gmail/auth)
# ---------------------------------------------------------------------------


@router.get("/gmail/authorize")
async def gmail_authorize() -> RedirectResponse:
    """Start Gmail OAuth — redirect operator to Google consent screen."""
    flow = Flow.from_client_config(
        _GMAIL_CLIENT_CONFIG,
        scopes=_GMAIL_SCOPES,
        redirect_uri=settings.gmail_redirect_uri,
    )
    auth_url, _ = flow.authorization_url(
        access_type="offline",
        prompt="consent",
        include_granted_scopes="true",
    )
    return RedirectResponse(url=auth_url)


@router.get("/gmail/callback")
async def gmail_callback_legacy() -> dict[str, str]:
    """Legacy OAuth callback stub — use /gmail/auth?carrier_id=<uuid> instead."""
    return {
        "status": "deprecated",
        "note": "Use GET /gmail/auth?carrier_id=<uuid> for the carrier-aware OAuth flow.",
    }


# ---------------------------------------------------------------------------
# Inbox
# ---------------------------------------------------------------------------


@router.get("/inbox")
async def list_inbox(
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    """Return all email threads for a carrier, newest first."""
    _, carrier_uuid = current

    result = await db.execute(
        select(EmailThread)
        .where(EmailThread.carrier_id == carrier_uuid)
        .order_by(EmailThread.created_at.desc())
        .limit(50)
    )
    threads = result.scalars().all()

    return [
        {
            "id": str(t.id),
            "broker_email": t.broker_email,
            "subject": t.subject,
            "status": t.status,
            "intent": t.intent,
            "confidence": t.classifier_confidence,
            "created_at": t.created_at.isoformat() if t.created_at else None,
        }
        for t in threads
    ]


# ---------------------------------------------------------------------------
# Inbox — thread detail with messages
# ---------------------------------------------------------------------------


@router.get("/inbox/{thread_id}")
async def get_thread_detail(
    thread_id: str,
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Return a single thread with its messages and any pending draft reply."""
    import uuid as _uuid

    from src.db.models import ApprovalQueue, EmailMessage

    _, carrier_uuid = current

    t_result = await db.execute(
        select(EmailThread)
        .where(EmailThread.id == _uuid.UUID(thread_id))
        .where(EmailThread.carrier_id == carrier_uuid)
    )
    thread = t_result.scalar_one_or_none()
    if not thread:
        from fastapi import HTTPException
        raise HTTPException(status_code=404, detail="Thread not found")

    msgs_result = await db.execute(
        select(EmailMessage)
        .where(EmailMessage.thread_id == thread.id)
        .order_by(EmailMessage.sent_at)
    )
    messages = msgs_result.scalars().all()

    draft_result = await db.execute(
        select(ApprovalQueue)
        .where(ApprovalQueue.thread_id == thread.id)
        .where(ApprovalQueue.decision.is_(None))
        .order_by(ApprovalQueue.created_at.desc())
        .limit(1)
    )
    draft = draft_result.scalar_one_or_none()

    return {
        "id": str(thread.id),
        "broker_email": thread.broker_email,
        "subject": thread.subject,
        "intent": thread.intent,
        "status": thread.status,
        "confidence": thread.classifier_confidence,
        "created_at": thread.created_at.isoformat() if thread.created_at else None,
        "messages": [
            {
                "id": str(m.id),
                "direction": m.direction,
                "from_addr": m.from_addr,
                "body_text": m.body_text or "",
                "sent_at": m.sent_at.isoformat() if m.sent_at else None,
            }
            for m in messages
        ],
        "draft_reply": draft.draft_reply if draft else None,
        "action_summary": draft.action_summary if draft else None,
    }


# ---------------------------------------------------------------------------
# Drivers — list
# ---------------------------------------------------------------------------


@router.get("/drivers")
async def list_drivers(
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    """Return all drivers for a carrier with their last known location."""
    from src.db.models import DriverCurrentLocation

    _, carrier_uuid = current

    result = await db.execute(
        select(Driver, DriverCurrentLocation)
        .outerjoin(DriverCurrentLocation, Driver.id == DriverCurrentLocation.driver_id)
        .where(Driver.carrier_id == carrier_uuid)
        .order_by(Driver.full_name)
    )
    rows = result.all()

    return [
        {
            "id": str(d.id),
            "full_name": d.full_name,
            "phone": d.phone,
            "email": d.email,
            "status": d.status,
            "eld_provider": d.eld_provider,
            "eld_driver_id": d.eld_driver_id,
            "preferred_language": d.preferred_language,
            "cdl_number": d.cdl_number,
            "cdl_state": d.cdl_state,
            "cdl_expiry": d.cdl_expiry.isoformat() if d.cdl_expiry else None,
            "lat": loc.lat if loc else None,
            "lng": loc.lng if loc else None,
            "load_status": loc.load_status if loc else None,
            "last_ping": loc.updated_at.isoformat() if loc else None,
        }
        for d, loc in rows
    ]


# ---------------------------------------------------------------------------
# Approval queue — list
# ---------------------------------------------------------------------------


@router.get("/approvals")
async def list_approvals(
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    """Return pending approval queue items for a carrier."""
    _, carrier_uuid = current

    result = await db.execute(
        select(ApprovalQueue, EmailThread)
        .join(EmailThread, ApprovalQueue.thread_id == EmailThread.id)
        .where(
            EmailThread.carrier_id == carrier_uuid,
            ApprovalQueue.decision.is_(None),  # pending only
        )
        .order_by(ApprovalQueue.created_at.asc())
    )
    rows = result.all()

    return [
        {
            "id": str(aq.id),
            "thread_id": str(aq.thread_id),
            "broker_email": thread.broker_email,
            "subject": thread.subject,
            "intent": thread.intent,
            "draft_reply": aq.draft_reply,
            "action_summary": aq.action_summary,
            "context": aq.context_json,
            "created_at": aq.created_at.isoformat() if aq.created_at else None,
        }
        for aq, thread in rows
    ]


# ---------------------------------------------------------------------------
# Approval queue — decide
# ---------------------------------------------------------------------------


class EditBody(BaseModel):
    edited_reply: str
    operator_id: str = "operator"


class DecideBody(BaseModel):
    operator_id: str = "operator"


async def _get_approval_item(
    approval_id: str,
    carrier_id: str,
    db: AsyncSession,
) -> tuple[ApprovalQueue, EmailThread, Carrier]:
    """Fetch and validate an approval queue item scoped to the carrier."""
    try:
        aq_uuid = uuid.UUID(approval_id)
        carrier_uuid = uuid.UUID(carrier_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid UUID")

    result = await db.execute(
        select(ApprovalQueue, EmailThread, Carrier)
        .join(EmailThread, ApprovalQueue.thread_id == EmailThread.id)
        .join(Carrier, EmailThread.carrier_id == Carrier.id)
        .where(
            ApprovalQueue.id == aq_uuid,
            EmailThread.carrier_id == carrier_uuid,
        )
    )
    row = result.one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="Approval item not found")

    aq, thread, carrier = row
    if aq.decision is not None:
        raise HTTPException(status_code=409, detail=f"Already decided: {aq.decision}")

    return aq, thread, carrier


def _send_reply(carrier: Carrier, thread: EmailThread, reply_body: str) -> None:
    """Send reply via the carrier's email provider."""
    provider = get_email_provider(
        email_provider=carrier.email_provider,
        email_oauth=carrier.email_oauth,
        email_config=carrier.email_config,
    )
    provider.send_reply(  # type: ignore[attr-defined]
        thread_id=thread.provider_thread_id,
        to=thread.broker_email or "",
        subject=f"Re: {thread.subject or ''}",
        body=reply_body,
    )


async def _record_decision(
    db: AsyncSession,
    aq: ApprovalQueue,
    thread: EmailThread,
    carrier: Carrier,
    decision: str,
    operator_id: str,
) -> None:
    aq.decision = decision
    aq.decided_at = datetime.now(timezone.utc)
    aq.decided_by = operator_id

    db.add(AuditLog(
        carrier_id=carrier.id,
        actor=operator_id,
        action=f"approval_{decision}",
        entity_type="approval_queue",
        entity_id=str(aq.id),
        log_metadata={"thread_id": str(thread.id), "intent": thread.intent},
    ))
    await db.commit()


@router.post("/approvals/{approval_id}/approve")
async def approve_reply(
    approval_id: str,
    body: DecideBody,
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    """Send the draft reply exactly as composed by the agent."""
    user, carrier_uuid = current
    aq, thread, carrier = await _get_approval_item(approval_id, str(carrier_uuid), db)

    try:
        _send_reply(carrier, thread, aq.draft_reply)
        thread.status = "auto_replied"
    except Exception as e:
        log.error("approve_send_error", approval_id=approval_id, error=str(e))
        raise HTTPException(status_code=502, detail=f"Failed to send reply: {e}")

    await _record_decision(db, aq, thread, carrier, "approve", body.operator_id)
    log.info("approval_approved", approval_id=approval_id, operator=body.operator_id)
    return {"status": "sent", "approval_id": approval_id}


@router.post("/approvals/{approval_id}/edit")
async def edit_and_send(
    approval_id: str,
    body: EditBody,
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    """Send an operator-edited version of the draft reply."""
    if not body.edited_reply.strip():
        raise HTTPException(status_code=400, detail="edited_reply cannot be empty")

    _, carrier_uuid = current
    aq, thread, carrier = await _get_approval_item(approval_id, str(carrier_uuid), db)

    try:
        _send_reply(carrier, thread, body.edited_reply)
        thread.status = "auto_replied"
        aq.draft_reply = body.edited_reply  # persist what was actually sent
    except Exception as e:
        log.error("edit_send_error", approval_id=approval_id, error=str(e))
        raise HTTPException(status_code=502, detail=f"Failed to send reply: {e}")

    await _record_decision(db, aq, thread, carrier, "edit", body.operator_id)
    log.info("approval_edited_sent", approval_id=approval_id, operator=body.operator_id)
    return {"status": "sent", "approval_id": approval_id}


@router.post("/approvals/{approval_id}/reject")
async def reject_reply(
    approval_id: str,
    body: DecideBody,
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    """Discard the draft — mark thread as escalated, no email sent."""
    _, carrier_uuid = current
    aq, thread, carrier = await _get_approval_item(approval_id, str(carrier_uuid), db)

    thread.status = "escalated"
    await _record_decision(db, aq, thread, carrier, "reject", body.operator_id)
    log.info("approval_rejected", approval_id=approval_id, operator=body.operator_id)
    return {"status": "rejected", "approval_id": approval_id}


# ---------------------------------------------------------------------------
# Simulate — dev/test only
# ---------------------------------------------------------------------------


class SimulateEmailBody(BaseModel):
    from_email: str = "broker@fastfreightlogistics.com"
    subject: str = "Truck availability inquiry — MD to OH lane"
    body: str = (
        "Hi, we have a load going from Baltimore, MD to Columbus, OH this Friday. "
        "Do you have any dry van trucks available? Please send your carrier packet "
        "and available equipment. Rate is $2.85/mile all-in."
    )


@router.post("/simulate-email")
async def simulate_broker_email(
    payload: SimulateEmailBody,
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Simulate a broker email hitting the dispatch pipeline — no real Gmail needed.

    Creates a fake EmailThread, runs ClassifierAgent + InfoAgent + ReplyComposerAgent,
    saves result to the approval queue (or marks auto_replied for safe intents).
    Use GET /operator/approvals to see the queued draft.
    """
    _, carrier_uuid = current
    carrier_id = str(carrier_uuid)

    result = await db.execute(select(Carrier).where(Carrier.id == carrier_uuid))
    carrier = result.scalar_one_or_none()
    if carrier is None:
        raise HTTPException(status_code=404, detail="Carrier not found")

    # Create a fake thread + message row
    thread = EmailThread(
        carrier_id=carrier.id,
        provider_thread_id=f"sim-{uuid.uuid4().hex[:12]}",
        broker_email=payload.from_email,
        subject=payload.subject,
        status="classifying",
    )
    db.add(thread)
    await db.flush()

    db.add(EmailMessage(
        thread_id=thread.id,
        gmail_message_id=f"sim-msg-{uuid.uuid4().hex[:12]}",
        direction="inbound",
        from_addr=payload.from_email,
        to_addr=carrier.email_address or "dispatch@carrier.com",
        subject=payload.subject,
        body_text=payload.body,
    ))
    await db.flush()

    # Step 1 — Classify
    classification = await classify_email(subject=payload.subject, body=payload.body)
    thread.intent = classification.intent
    thread.classifier_confidence = classification.confidence

    log.info(
        "simulate_classified",
        intent=classification.intent,
        confidence=classification.confidence,
        auto_reply=classification.auto_reply,
    )

    # Step 2 — Gather data + compose draft
    if classification.intent == "info_request":
        data = await gather_info_request_data(db, carrier_id)
    elif classification.intent == "check_call":
        data = await gather_check_call_data(db, carrier_id)
    elif classification.intent == "document_request":
        data = await gather_document_request_data(db, carrier_id)
    else:
        # Non-auto intents: compose a neutral draft for operator review
        data = {
            "carrier": {"name": carrier.name or "Dispatch"},
            "available_trucks": [],
        }

    draft = await compose_reply(
        intent=classification.intent if classification.auto_reply else "info_request",
        data=data,
        thread_subject=payload.subject,
    )

    # Step 3 — Route
    if classification.auto_reply:
        thread.status = "auto_replied"
        # Save draft as outbound message (simulated — no actual send)
        db.add(EmailMessage(
            thread_id=thread.id,
            gmail_message_id=f"sim-reply-{uuid.uuid4().hex[:12]}",
            direction="outbound",
            from_addr=carrier.email_address or "dispatch@carrier.com",
            to_addr=payload.from_email,
            subject=f"Re: {payload.subject}",
            body_text=draft,
        ))
    else:
        thread.status = "awaiting_approval"
        db.add(ApprovalQueue(
            thread_id=thread.id,
            draft_reply=draft,
            action_summary=f"Intent: {classification.intent} — requires your review.",
            context_json={
                "intent": classification.intent,
                "subject": payload.subject,
                "body_preview": payload.body[:300],
                "simulated": True,
            },
        ))

    db.add(AuditLog(
        carrier_id=carrier.id,
        actor="simulate",
        action="simulate_email",
        entity_type="email_thread",
        entity_id=str(thread.id),
        log_metadata={
            "intent": classification.intent,
            "confidence": classification.confidence,
            "auto_reply": classification.auto_reply,
        },
    ))

    await db.commit()

    return {
        "thread_id": str(thread.id),
        "intent": classification.intent,
        "confidence": round(classification.confidence, 3),
        "auto_reply": classification.auto_reply,
        "status": thread.status,
        "draft_reply": draft,
        "next": (
            "GET /operator/approvals  (include Authorization: Bearer <token>)"
            if not classification.auto_reply
            else "Thread auto-replied — check GET /operator/inbox"
        ),
    }


# ---------------------------------------------------------------------------
# Loads
# ---------------------------------------------------------------------------

@router.get("/loads")
async def list_loads(
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
    status: str | None = Query(None),
) -> list[dict[str, Any]]:
    """Return all loads for this carrier, newest first."""
    _, carrier_id = current
    q = select(Load).where(Load.carrier_id == carrier_id)
    if status:
        q = q.where(Load.status == status)
    q = q.order_by(Load.created_at.desc())
    result = await db.execute(q)
    loads = result.scalars().all()

    # Pull driver names in one query
    driver_ids = {l.assigned_driver_id for l in loads if l.assigned_driver_id}
    driver_map: dict[uuid.UUID, str] = {}
    if driver_ids:
        dr = await db.execute(select(Driver).where(Driver.id.in_(driver_ids)))
        for d in dr.scalars().all():
            driver_map[d.id] = d.full_name

    return [
        {
            "id": str(l.id),
            "load_number": l.load_number,
            "status": l.status,
            "broker_name": l.broker_name,
            "broker_email": l.broker_email,
            "pickup_location": l.pickup_location,
            "pickup_time": l.pickup_time.isoformat() if l.pickup_time else None,
            "delivery_location": l.delivery_location,
            "delivery_time": l.delivery_time.isoformat() if l.delivery_time else None,
            "rate": float(l.rate) if l.rate else None,
            "commodity": l.commodity,
            "weight_lbs": l.weight_lbs,
            "driver_name": driver_map.get(l.assigned_driver_id) if l.assigned_driver_id else None,
            "driver_id": str(l.assigned_driver_id) if l.assigned_driver_id else None,
            "driver_instructions": l.driver_instructions,
            "special_requirements": " | ".join(l.special_requirements) if l.special_requirements else None,
            "created_at": l.created_at.isoformat(),
        }
        for l in loads
    ]


@router.get("/loads/{load_id}")
async def get_load(
    load_id: str,
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Return a single load with full detail."""
    _, carrier_id = current
    result = await db.execute(
        select(Load).where(Load.id == uuid.UUID(load_id), Load.carrier_id == carrier_id)
    )
    load = result.scalar_one_or_none()
    if not load:
        raise HTTPException(status_code=404, detail="Load not found")

    driver_name = None
    if load.assigned_driver_id:
        dr = await db.execute(select(Driver).where(Driver.id == load.assigned_driver_id))
        d = dr.scalar_one_or_none()
        driver_name = d.full_name if d else None

    return {
        "id": str(load.id),
        "load_number": load.load_number,
        "status": load.status,
        "broker_name": load.broker_name,
        "broker_email": load.broker_email,
        "pickup_location": load.pickup_location,
        "pickup_time": load.pickup_time.isoformat() if load.pickup_time else None,
        "delivery_location": load.delivery_location,
        "delivery_time": load.delivery_time.isoformat() if load.delivery_time else None,
        "rate": float(load.rate) if load.rate else None,
        "commodity": load.commodity,
        "weight_lbs": load.weight_lbs,
        "driver_instructions": load.driver_instructions,
        "special_requirements": " | ".join(load.special_requirements) if load.special_requirements else None,
        "driver_name": driver_name,
        "driver_id": str(load.assigned_driver_id) if load.assigned_driver_id else None,
        "created_at": load.created_at.isoformat(),
        "updated_at": load.updated_at.isoformat(),
    }


# ---------------------------------------------------------------------------
# Trucks
# ---------------------------------------------------------------------------

@router.get("/trucks")
async def list_trucks(
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    """Return all trucks for this carrier."""
    _, carrier_id = current
    result = await db.execute(
        select(Truck).where(Truck.carrier_id == carrier_id).order_by(Truck.unit_number)
    )
    trucks = result.scalars().all()

    driver_ids = {t.current_driver_id for t in trucks if t.current_driver_id}
    driver_map: dict[uuid.UUID, str] = {}
    if driver_ids:
        dr = await db.execute(select(Driver).where(Driver.id.in_(driver_ids)))
        for d in dr.scalars().all():
            driver_map[d.id] = d.full_name

    return [
        {
            "id": str(t.id),
            "unit_number": t.unit_number,
            "year": t.year,
            "make": t.make,
            "model": t.model,
            "vin": t.vin,
            "plate": t.plate,
            "plate_state": t.plate_state,
            "trailer_tag": t.trailer_tag,
            "trailer_type": t.trailer_type,
            "gross_weight_lbs": t.gross_weight_lbs,
            "eld_provider": t.eld_provider,
            "current_driver_name": driver_map.get(t.current_driver_id) if t.current_driver_id else None,
            "current_driver_id": str(t.current_driver_id) if t.current_driver_id else None,
        }
        for t in trucks
    ]
