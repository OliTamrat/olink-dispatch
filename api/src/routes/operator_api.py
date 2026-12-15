"""Operator dashboard API — inbox, approval queue, Gmail OAuth flow.

Endpoints:
  GET  /operator/inbox               — list all email threads for a carrier
  GET  /operator/approvals           — list pending approval queue items
  POST /operator/approvals/{id}/approve  — send the draft reply as-is
  POST /operator/approvals/{id}/edit     — send an edited draft
  POST /operator/approvals/{id}/reject   — discard and close thread
  POST /operator/approvals/{id}/counter  — re-draft as counter-offer at operator's rate

Auth: Bearer JWT — obtain via POST /auth/token.
"""

import uuid
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Any

import httpx
import structlog
from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile
from fastapi.responses import RedirectResponse
from google_auth_oauthlib.flow import Flow  # type: ignore[import-untyped]
from pydantic import BaseModel
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.agents.classifier import classify_email
from src.agents.info_agent import (
    gather_check_call_data,
    gather_document_request_data,
    gather_info_request_data,
)
from src.agents.load_agent import _draft_load_reply
from src.agents.reply_composer import compose_reply
from src.auth.deps import ActiveSubscription, CurrentUser
from src.config import settings
from src.db.models import (
    AgentAction,
    ApprovalQueue,
    AuditLog,
    Broker,
    Carrier,
    DeviceToken,
    Driver,
    DriverCurrentLocation,
    DriverSettlement,
    EldEvent,
    EmailMessage,
    EmailThread,
    FailedEmail,
    FuelTransaction,
    Load,
    LoadBid,
    LoadBoardCache,
    LoadDocument,
    RecurringDeduction,
    Truck,
)
from src.db.session import get_db
from src.integrations import storage, stripe_client
from src.integrations.email.factory import get_email_provider, mailbox_connected
from src.integrations.push import notify_devices
from src.integrations.routing import get_truck_route, routing_provider
from src.routes.fleet_api import driver_fleet_fields, truck_out
from src.routes.load_changes_api import load_detail
from src.routes.sse_api import broadcast
from src.services.brief import build_facts, to_payload, write_headline
from src.services.fraud_inbox import block_domain_for as fraud_block_domain
from src.services.fraud_shield import has_high
from src.services.hos import from_eld_payload, unavailable
from src.services.load_summary import PERIODS, LoadRow, Period, summarize
from src.services.metrics import compute_metrics_range, get_metrics_summary
from src.services.plans import is_valid_tier, plan_for_tier
from src.services.settlement import build_breakdown, load_pay, pay_label, resolve_recurring
from src.services.subscription import access_blocked, days_remaining, normalize_interval
from src.services.tax_id import TaxId, masked
from src.utils.time import as_naive_utc, utcnow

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
            "risk_flags": t.risk_flags or [],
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

    _, carrier_uuid = current

    t_result = await db.execute(
        select(EmailThread)
        .where(EmailThread.id == _uuid.UUID(thread_id))
        .where(EmailThread.carrier_id == carrier_uuid)
    )
    thread = t_result.scalar_one_or_none()
    if not thread:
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
        "risk_flags": thread.risk_flags or [],
    }


# ---------------------------------------------------------------------------
# Drivers — list
# ---------------------------------------------------------------------------


class PushTokenBody(BaseModel):
    token: str  # Expo push token, e.g. ExponentPushToken[xxxx]
    platform: str | None = None  # ios | android | web


@router.post("/push-token")
async def register_operator_push_token(
    body: PushTokenBody,
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> dict[str, bool]:
    """Register (or re-register) this device's Expo push token for the operator."""
    user, carrier_uuid = current
    platform = body.platform if body.platform in ("ios", "android", "web") else None

    result = await db.execute(select(DeviceToken).where(DeviceToken.token == body.token))
    existing = result.scalar_one_or_none()
    if existing:
        existing.carrier_id = carrier_uuid
        existing.user_id = user.id
        existing.driver_id = None
        existing.role = "operator"
        existing.platform = platform
    else:
        db.add(DeviceToken(
            carrier_id=carrier_uuid,
            user_id=user.id,
            role="operator",
            token=body.token,
            platform=platform,
        ))
    await db.commit()
    log.info("operator_push_token_registered", user_id=str(user.id))
    return {"registered": True}


@router.get("/drivers")
async def list_drivers(
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
    include_archived: bool = Query(False),
) -> list[dict[str, Any]]:
    """Return the carrier's drivers with their last known location.

    Removed (archived) drivers are left out unless include_archived is set; the
    dashboard shows them in a "Removed" group so they can be restored.
    """
    _, carrier_uuid = current

    stmt = (
        select(Driver, DriverCurrentLocation)
        .outerjoin(DriverCurrentLocation, Driver.id == DriverCurrentLocation.driver_id)
        .where(Driver.carrier_id == carrier_uuid)
        .order_by(Driver.full_name)
    )
    if not include_archived:
        stmt = stmt.where(Driver.archived_at.is_(None))
    result = await db.execute(stmt)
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
            "commission_rate": float(d.commission_rate) if d.commission_rate else None,
            "tax_id_type": d.tax_id_type,
            "tax_id_last4": d.tax_id_last4,
            "lat": loc.lat if loc else None,
            "lng": loc.lng if loc else None,
            "load_status": loc.load_status if loc else None,
            "last_ping": loc.recorded_at.isoformat() if loc else None,
            "gps_source": loc.source if loc else None,
            **driver_fleet_fields(d),
        }
        for d, loc in rows
    ]


# ---------------------------------------------------------------------------
# Fuel card charges — operator view for payroll
# ---------------------------------------------------------------------------


@router.get("/drivers/{driver_id}/fuel-card-charges")
async def get_driver_fuel_card_charges(
    driver_id: uuid.UUID,
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
    period_start: str | None = None,
    period_end: str | None = None,
) -> dict[str, Any]:
    """Return fleet-card fuel charges for a driver within a pay period.

    Used by the payroll page to auto-populate the fleet card deduction.
    """
    from datetime import date, datetime

    _, carrier_uuid = current

    stmt = (
        select(FuelTransaction)
        .where(FuelTransaction.carrier_id == carrier_uuid)
        .where(FuelTransaction.driver_id == driver_id)
        .where(FuelTransaction.fleet_card.is_(True))
        .order_by(FuelTransaction.transacted_at.desc())
    )

    if period_start:
        try:
            # Naive bounds — transacted_at is TIMESTAMP WITHOUT TIME ZONE, and
            # asyncpg rejects an aware datetime bound against it.
            ps = datetime.combine(date.fromisoformat(period_start), datetime.min.time())
            stmt = stmt.where(FuelTransaction.transacted_at >= ps)
        except ValueError:
            pass

    if period_end:
        try:
            pe = datetime.combine(date.fromisoformat(period_end), datetime.max.time().replace(microsecond=0))
            stmt = stmt.where(FuelTransaction.transacted_at <= pe)
        except ValueError:
            pass

    result = await db.execute(stmt)
    entries = result.scalars().all()

    total = sum(float(e.amount or 0) for e in entries)
    total_gallons = sum(float(e.gallons or 0) for e in entries)

    return {
        "driver_id": str(driver_id),
        "total": round(total, 2),
        "total_gallons": round(total_gallons, 3),
        "count": len(entries),
        "entries": [
            {
                "id": e.id,
                "date": e.transacted_at.date().isoformat() if e.transacted_at else None,
                "gallons": float(e.gallons or 0),
                "price_per_gallon": float(e.price_per_gallon or 0),
                "amount": float(e.amount or 0),
                "station": e.location_name,
            }
            for e in entries
        ],
    }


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
            # Threads the relevance gate judged not to be dispatch work. Their
            # queue rows are kept rather than deleted — the decided ones are the
            # only labelled record of what the agent got right and wrong — but a
            # dispatcher should never be asked to review a Coinbase receipt.
            EmailThread.status != "ignored",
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


def _guard_fraud(aq: ApprovalQueue) -> None:
    """Refuse to send while a serious fraud warning on the item hasn't been checked."""
    ctx = aq.context_json or {}
    if ctx.get("source") == "fraud_shield":
        raise HTTPException(
            status_code=409,
            detail="This is a fraud warning. There's nothing to send: mark it real or fraud.",
        )
    if has_high(ctx.get("fraud_flags")) and not ctx.get("fraud_checked_at"):
        raise HTTPException(
            status_code=409,
            detail=(
                "This email has a fraud warning. Call the sender on a number you already "
                "had, mark it checked, then send."
            ),
        )


# Threads Dispatch starts itself (an offer on a load-board load) have no thread
# at the mail provider yet: their first message goes out as a new email.
OUTBOUND_PREFIX = "outbound:"

NO_MAILBOX = "Connect your email in Settings before sending."


def _send_reply(carrier: Carrier, thread: EmailThread, reply_body: str) -> str | None:
    """Send the approved text through the carrier's mailbox. Returns the sent message id.

    In production a missing or broken mailbox is a 409, never a quiet success:
    the dispatcher reads "sent" as "the broker has it". Elsewhere (dev, demo,
    tests) the send is only logged, so the approval flow can be tried without
    a mailbox.
    """
    outbound = thread.provider_thread_id.startswith(OUTBOUND_PREFIX)
    subject = (thread.subject or "") if outbound else f"Re: {thread.subject or ''}"
    if not mailbox_connected(carrier):
        if settings.env == "production":
            raise HTTPException(status_code=409, detail=NO_MAILBOX)
        log.warning(
            "send_reply_simulated",
            carrier_id=str(carrier.id),
            reason="no email credentials configured — reply logged but not sent",
            to=thread.broker_email,
            subject=subject,
        )
        return None

    try:
        provider = get_email_provider(carrier)
        if outbound:
            return provider.send_with_attachments(  # type: ignore[attr-defined]
                to=thread.broker_email or "", subject=subject, body=reply_body, attachments=[],
            )
        return provider.send_reply(  # type: ignore[attr-defined]
            thread_id=thread.provider_thread_id,
            to=thread.broker_email or "",
            subject=subject,
            body=reply_body,
        )
    except ValueError as exc:
        # The mailbox looked connected but its sign-in is unusable.
        if settings.env == "production":
            raise HTTPException(status_code=409, detail=NO_MAILBOX) from exc
        log.warning("send_reply_simulated", carrier_id=str(carrier.id), reason=str(exc))
        return None


async def _after_send(db: AsyncSession, aq: ApprovalQueue, message_id: str | None) -> None:
    """Bookkeeping for an approved load-board offer: the bid is now really sent."""
    ctx = aq.context_json or {}
    if ctx.get("kind") != "load_board_offer" or not ctx.get("bid_id"):
        return
    bid = await db.get(LoadBid, uuid.UUID(ctx["bid_id"]))
    if bid is not None:
        bid.email_sent = message_id is not None or settings.env != "production"
        bid.sent_at = utcnow()
    cached = await db.get(LoadBoardCache, uuid.UUID(ctx["cache_id"])) if ctx.get("cache_id") else None
    if cached is not None:
        cached.status = "offered"
    if message_id:
        aq.context_json = {**ctx, "sent_message_id": message_id}


async def _record_decision(
    db: AsyncSession,
    aq: ApprovalQueue,
    thread: EmailThread,
    carrier: Carrier,
    decision: str,
    operator_id: str,
) -> None:
    aq.decision = decision
    aq.decided_at = utcnow()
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
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    """Send the draft reply exactly as composed by the agent."""
    user, carrier_uuid = current
    aq, thread, carrier = await _get_approval_item(approval_id, str(carrier_uuid), db)
    _guard_fraud(aq)

    try:
        sent_id = _send_reply(carrier, thread, aq.draft_reply)
        thread.status = "auto_replied"
    except HTTPException:
        raise
    except Exception as e:
        log.error("approve_send_error", approval_id=approval_id, error=str(e))
        raise HTTPException(status_code=502, detail=f"Failed to send reply: {e}")
    await _after_send(db, aq, sent_id)

    await _record_decision(db, aq, thread, carrier, "approve", body.operator_id)
    log.info("approval_approved", approval_id=approval_id, operator=body.operator_id)
    await broadcast(carrier_uuid, "approval_resolved", {"approval_id": approval_id, "action": "approve"})
    return {"status": "sent", "approval_id": approval_id}


@router.post("/approvals/{approval_id}/edit")
async def edit_and_send(
    approval_id: str,
    body: EditBody,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    """Send an operator-edited version of the draft reply."""
    if not body.edited_reply.strip():
        raise HTTPException(status_code=400, detail="edited_reply cannot be empty")

    _, carrier_uuid = current
    aq, thread, carrier = await _get_approval_item(approval_id, str(carrier_uuid), db)
    _guard_fraud(aq)

    try:
        sent_id = _send_reply(carrier, thread, body.edited_reply)
        thread.status = "auto_replied"
        aq.draft_reply = body.edited_reply  # persist what was actually sent
    except HTTPException:
        raise
    except Exception as e:
        log.error("edit_send_error", approval_id=approval_id, error=str(e))
        raise HTTPException(status_code=502, detail=f"Failed to send reply: {e}")
    await _after_send(db, aq, sent_id)

    await _record_decision(db, aq, thread, carrier, "edit", body.operator_id)
    log.info("approval_edited_sent", approval_id=approval_id, operator=body.operator_id)
    await broadcast(carrier_uuid, "approval_resolved", {"approval_id": approval_id, "action": "edit"})
    return {"status": "sent", "approval_id": approval_id}


@router.post("/approvals/{approval_id}/reject")
async def reject_reply(
    approval_id: str,
    body: DecideBody,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    """Discard the draft — nothing is sent and the thread is filed away.

    A rejected draft is a decision the dispatcher already made, so the thread
    is `ignored`, not `escalated`: "escalated" shows red as "needs a person",
    and every rejected newsletter used to sit in the inbox in red (ADR-0020).
    """
    _, carrier_uuid = current
    aq, thread, carrier = await _get_approval_item(approval_id, str(carrier_uuid), db)

    thread.status = "ignored"
    await _record_decision(db, aq, thread, carrier, "reject", body.operator_id)
    log.info("approval_rejected", approval_id=approval_id, operator=body.operator_id)
    await broadcast(carrier_uuid, "approval_resolved", {"approval_id": approval_id, "action": "reject"})
    return {"status": "rejected", "approval_id": approval_id}


class FraudVerdictBody(BaseModel):
    verdict: str  # "safe": checked by phone, it's real | "fraud"
    operator_id: str = "operator"


@router.post("/approvals/{approval_id}/fraud")
async def fraud_verdict(
    approval_id: str,
    body: FraudVerdictBody,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """The office's answer to a fraud warning.

    safe:  they called the sender on a number they already had and it's real.
           On a warning with nothing to send, that closes it; on an email with a
           draft, the draft can now be sent.
    fraud: nothing is sent, the thread is filed away and the sender's domain is
           remembered (unless it's free mail or a saved broker's own domain, where
           the broker's real mailbox was used: block the broker instead).
    """
    if body.verdict not in ("safe", "fraud"):
        raise HTTPException(status_code=400, detail="verdict must be 'safe' or 'fraud'")
    user, carrier_uuid = current
    aq, thread, carrier = await _get_approval_item(approval_id, str(carrier_uuid), db)
    ctx = dict(aq.context_json or {})
    flags = ctx.get("fraud_flags") or thread.risk_flags or []
    if not flags:
        raise HTTPException(status_code=400, detail="This item has no fraud warning.")
    who = getattr(user, "email", None) or body.operator_id
    now = utcnow()
    blocked: str | None = None

    if body.verdict == "fraud":
        from_addr = ctx.get("from") or thread.broker_email or ""
        brokers = list(
            (await db.execute(select(Broker).where(Broker.carrier_id == carrier.id)))
            .scalars()
            .all()
        )
        blocked = fraud_block_domain(carrier, brokers, from_addr)
        if blocked and blocked not in (carrier.fraud_domains or []):
            carrier.fraud_domains = [*(carrier.fraud_domains or []), blocked][-200:]
        ctx["fraud_verdict"] = "fraud"
        aq.context_json = ctx
        thread.status = "ignored"
        await _record_decision(db, aq, thread, carrier, "reject", body.operator_id)
        action = "fraud_confirmed"
    else:
        ctx["fraud_checked_at"] = now.isoformat()
        ctx["fraud_checked_by"] = who
        ctx["fraud_verdict"] = "safe"
        aq.context_json = ctx
        if ctx.get("source") == "fraud_shield":
            thread.status = "approved"
            await _record_decision(db, aq, thread, carrier, "reject", body.operator_id)
        action = "fraud_cleared"

    db.add(AuditLog(
        carrier_id=carrier.id,
        actor=who,
        action=action,
        entity_type="approval_queue",
        entity_id=str(aq.id),
        log_metadata={
            "thread_id": str(thread.id),
            "codes": sorted({str(f.get("code")) for f in flags}),
            "blocked_domain": blocked,
        },
    ))
    await db.commit()
    closed = aq.decision is not None
    if closed:
        await broadcast(carrier_uuid, "approval_resolved", {"approval_id": approval_id, "action": action})
    log.info("fraud_verdict", approval_id=approval_id, verdict=body.verdict, blocked=blocked)
    return {
        "status": body.verdict,
        "approval_id": approval_id,
        "closed": closed,
        "blocked_domain": blocked,
    }


class CounterBody(BaseModel):
    counter_rate: int
    operator_id: str = "operator"


@router.post("/approvals/{approval_id}/counter")
async def counter_offer(
    approval_id: str,
    body: CounterBody,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    """Re-draft the reply as a polite counter-offer at the operator's chosen rate."""
    _, carrier_uuid = current
    aq, thread, carrier = await _get_approval_item(approval_id, str(carrier_uuid), db)

    ctx = aq.context_json or {}
    load_data = ctx.get("load_data", {})
    subject = ctx.get("subject", thread.subject or "")

    draft = await _draft_load_reply(
        intent="load_offer",
        load_data=load_data,
        carrier_name=carrier.name or "Dispatch",
        thread_subject=subject,
        counter_rate=body.counter_rate,
        email_body=ctx.get("body_preview", ""),
    )

    # Persist the counter rate in context for audit trail
    ctx["counter_rate"] = body.counter_rate
    aq.context_json = ctx

    db.add(AuditLog(
        carrier_id=carrier_uuid,
        actor=body.operator_id,
        action="counter_offer_drafted",
        entity_type="approval_queue",
        entity_id=str(aq.id),
        log_metadata={"counter_rate": body.counter_rate},
    ))
    await db.commit()

    log.info("counter_offer_drafted", approval_id=approval_id, rate=body.counter_rate)
    return {"draft_reply": draft, "approval_id": approval_id}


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
    current: ActiveSubscription,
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

    # Step 2 & 3 — Route by intent
    from src.agents.load_agent import handle_load_offer, handle_rate_con

    draft = ""
    if classification.auto_reply:
        # Auto-reply intents: compose and save as outbound message (simulated send)
        if classification.intent == "info_request":
            gather_result = await gather_info_request_data(db, carrier_id)
        elif classification.intent == "check_call":
            gather_result = await gather_check_call_data(db, carrier_id)
        else:  # document_request
            gather_result = await gather_document_request_data(db, carrier_id)

        draft = await compose_reply(
            intent=classification.intent,
            data=gather_result.data,
            thread_subject=payload.subject,
            email_body=payload.body,
        )
        thread.status = "auto_replied"
        db.add(EmailMessage(
            thread_id=thread.id,
            gmail_message_id=f"sim-reply-{uuid.uuid4().hex[:12]}",
            direction="outbound",
            from_addr=carrier.email_address or "dispatch@carrier.com",
            to_addr=payload.from_email,
            subject=f"Re: {payload.subject}",
            body_text=draft,
        ))

    elif classification.intent == "load_offer":
        # Route through LoadAgent — it creates the ApprovalQueue entry and sets thread status
        await handle_load_offer(
            db=db,
            thread_id=str(thread.id),
            carrier_id=carrier_id,
            body=payload.body,
            subject=payload.subject,
        )
        draft = "(see approval queue)"

    elif classification.intent == "rate_confirmation":
        await handle_rate_con(
            db=db,
            thread_id=str(thread.id),
            carrier_id=carrier_id,
            body=payload.body,
            subject=payload.subject,
        )
        draft = "(see approval queue)"

    else:
        # "other" intent — compose a contextual reply using the email body
        draft = await compose_reply(
            intent="other",
            data={"carrier": {"name": carrier.name or "Dispatch"}, "email_body": payload.body},
            thread_subject=payload.subject,
        )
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

    # Real-time push to all connected clients
    if not classification.auto_reply:
        await broadcast(carrier_uuid, "approval_new", {"thread_id": str(thread.id), "intent": classification.intent, "subject": payload.subject})
    else:
        await broadcast(carrier_uuid, "inbox_new", {"thread_id": str(thread.id), "intent": classification.intent, "auto_replied": True})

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
# Carrier profile
# ---------------------------------------------------------------------------


class CarrierUpdate(BaseModel):
    name: str | None = None
    mc_number: str | None = None
    dot_number: str | None = None
    contact_email: str | None = None
    contact_phone: str | None = None
    email_address: str | None = None
    address: str | None = None


@router.get("/carrier")
async def get_carrier(
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Return current carrier profile and Gmail connection status."""
    _, carrier_uuid = current
    result = await db.execute(select(Carrier).where(Carrier.id == carrier_uuid))
    carrier = result.scalar_one_or_none()
    if not carrier:
        raise HTTPException(status_code=404, detail="Carrier not found")

    gmail_connected = bool(carrier.email_oauth and carrier.email_oauth.get("refresh_token"))
    return {
        "id": str(carrier.id),
        "name": carrier.name,
        "mc_number": carrier.mc_number,
        "dot_number": carrier.dot_number,
        "contact_email": carrier.contact_email,
        "contact_phone": carrier.contact_phone,
        "email_address": carrier.email_address,
        "address": carrier.address,
        "email_provider": carrier.email_provider,
        "gmail_connected": gmail_connected,
        "mailbox_connected": mailbox_connected(carrier),
        "mailbox_address": _mailbox_address(carrier),
        "subscription_tier": carrier.subscription_tier,
    }


def _mailbox_address(carrier: Carrier) -> str | None:
    if carrier.email_provider in ("imap", "outlook"):
        return (carrier.email_config or {}).get("address")
    return carrier.email_address


@router.put("/carrier")
async def update_carrier(
    body: CarrierUpdate,
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    """Update carrier profile fields."""
    _, carrier_uuid = current
    result = await db.execute(select(Carrier).where(Carrier.id == carrier_uuid))
    carrier = result.scalar_one_or_none()
    if not carrier:
        raise HTTPException(status_code=404, detail="Carrier not found")

    for field, val in body.model_dump(exclude_none=True).items():
        setattr(carrier, field, val)
    await db.commit()
    log.info("carrier_updated", carrier_id=str(carrier_uuid))
    return {"status": "ok"}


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
            "equipment_type": l.equipment_type,
            "miles": l.miles,
            "pickup_number": l.pickup_number,
            "delivery_number": l.delivery_number,
            "temperature_f": l.temperature_f,
            "driver_name": driver_map.get(l.assigned_driver_id) if l.assigned_driver_id else None,
            "driver_id": str(l.assigned_driver_id) if l.assigned_driver_id else None,
            "driver_instructions": l.driver_instructions,
            "special_requirements": l.special_requirements,
            "created_at": l.created_at.isoformat(),
        }
        for l in loads
    ]


class LoadCreate(BaseModel):
    load_number: str | None = None
    pickup_location: str
    pickup_time: str | None = None   # ISO datetime string e.g. "2026-06-01T10:00"
    delivery_location: str
    delivery_time: str | None = None
    rate: float | None = None
    commodity: str | None = None
    weight_lbs: int | None = None
    equipment_type: str | None = None
    miles: int | None = None
    pickup_number: str | None = None
    delivery_number: str | None = None
    temperature_f: int | None = None
    broker_name: str | None = None
    broker_email: str | None = None
    driver_id: str | None = None
    driver_instructions: str | None = None
    special_requirements: str | None = None


@router.post("/loads")
async def create_load(
    body: LoadCreate,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Manually create a load — for loads booked via phone call."""
    from decimal import Decimal as _Decimal

    user, carrier_id = current

    load = Load(
        carrier_id=carrier_id,
        load_number=body.load_number,
        pickup_location=body.pickup_location,
        pickup_time=datetime.fromisoformat(body.pickup_time) if body.pickup_time else None,
        delivery_location=body.delivery_location,
        delivery_time=datetime.fromisoformat(body.delivery_time) if body.delivery_time else None,
        rate=_Decimal(str(body.rate)) if body.rate is not None else None,
        commodity=body.commodity,
        weight_lbs=body.weight_lbs,
        equipment_type=body.equipment_type,
        miles=body.miles,
        pickup_number=body.pickup_number,
        delivery_number=body.delivery_number,
        temperature_f=body.temperature_f,
        broker_name=body.broker_name,
        broker_email=body.broker_email,
        driver_instructions=body.driver_instructions,
        special_requirements=body.special_requirements,
        status="booked",
        dispatched_by_user_id=user.id,
    )

    if body.driver_id:
        driver_uuid = uuid.UUID(body.driver_id)
        dr = await db.execute(
            select(Driver).where(Driver.id == driver_uuid, Driver.carrier_id == carrier_id)
        )
        driver = dr.scalar_one_or_none()
        if not driver:
            raise HTTPException(status_code=404, detail="Driver not found")
        if driver.archived_at is not None:
            raise HTTPException(status_code=400, detail="That driver has been removed.")
        load.assigned_driver_id = driver_uuid
        load.status = "dispatched"

    db.add(load)
    await db.flush()
    # Point the load at the saved broker it matches, so its invoice picks up
    # the broker's terms and billing email.
    from src.services.brokers import link_load as _link_load

    await _link_load(db, load)

    db.add(AuditLog(
        carrier_id=carrier_id,
        actor="operator",
        action="manual_load_created",
        entity_type="load",
        entity_id=str(load.id),
        log_metadata={
            "load_number": body.load_number,
            "pickup": body.pickup_location,
            "delivery": body.delivery_location,
        },
    ))
    await db.commit()
    await db.refresh(load)

    driver_name = None
    if load.assigned_driver_id:
        dr2 = await db.execute(select(Driver).where(Driver.id == load.assigned_driver_id))
        d = dr2.scalar_one_or_none()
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
        "equipment_type": load.equipment_type,
        "miles": load.miles,
        "pickup_number": load.pickup_number,
        "delivery_number": load.delivery_number,
        "temperature_f": load.temperature_f,
        "driver_name": driver_name,
        "driver_id": str(load.assigned_driver_id) if load.assigned_driver_id else None,
        "driver_instructions": load.driver_instructions,
        "special_requirements": load.special_requirements,
        "created_at": load.created_at.isoformat(),
    }


@router.get("/loads/{load_id}")
async def get_load(
    load_id: str,
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Return a single load with full detail, its stops and its charges."""
    _, carrier_id = current
    try:
        load_uuid = uuid.UUID(load_id)
    except ValueError as e:
        raise HTTPException(status_code=404, detail="Load not found") from e
    result = await db.execute(
        select(Load).where(Load.id == load_uuid, Load.carrier_id == carrier_id)
    )
    load = result.scalar_one_or_none()
    if not load:
        raise HTTPException(status_code=404, detail="Load not found")
    return await load_detail(db, load)


# ---------------------------------------------------------------------------
# Trucks
# ---------------------------------------------------------------------------

@router.get("/trucks")
async def list_trucks(
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
    include_archived: bool = Query(False),
) -> list[dict[str, Any]]:
    """Return the carrier's trucks; removed ones only with include_archived."""
    _, carrier_id = current
    stmt = select(Truck).where(Truck.carrier_id == carrier_id).order_by(Truck.unit_number)
    if not include_archived:
        stmt = stmt.where(Truck.archived_at.is_(None))
    result = await db.execute(stmt)
    trucks = result.scalars().all()

    driver_ids = {t.current_driver_id for t in trucks if t.current_driver_id}
    driver_map: dict[uuid.UUID, str] = {}
    if driver_ids:
        dr = await db.execute(select(Driver).where(Driver.id.in_(driver_ids)))
        for d in dr.scalars().all():
            driver_map[d.id] = d.full_name

    return [
        {
            **truck_out(t, driver_map.get(t.current_driver_id) if t.current_driver_id else None),
            "trailer_tag": t.trailer_tag,
        }
        for t in trucks
    ]


@router.patch("/drivers/{driver_id}/tax-id")
async def set_driver_tax_id(
    driver_id: uuid.UUID,
    body: TaxId,
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Set the masked SSN/EIN printed on this driver's settlements (last four digits only)."""
    user, carrier_uuid = current
    if (body.tax_id_type is None) != (body.tax_id_last4 is None):
        raise HTTPException(status_code=400, detail="Give both the ID type and its last 4 digits.")
    result = await db.execute(
        select(Driver).where(Driver.id == driver_id, Driver.carrier_id == carrier_uuid)
    )
    driver = result.scalar_one_or_none()
    if driver is None:
        raise HTTPException(status_code=404, detail="Driver not found")
    driver.tax_id_type = body.tax_id_type
    driver.tax_id_last4 = body.tax_id_last4
    db.add(AuditLog(
        carrier_id=carrier_uuid,
        actor=f"user:{user.id}",
        action="driver_tax_id_set",
        entity_type="driver",
        entity_id=str(driver.id),
        # Never log the digits themselves.
        log_metadata={"tax_id_type": body.tax_id_type, "cleared": body.tax_id_last4 is None},
    ))
    await db.commit()
    return {
        "driver_id": str(driver.id),
        "tax_id_type": driver.tax_id_type,
        "tax_id_last4": driver.tax_id_last4,
        "tax_id_masked": masked(driver.tax_id_type, driver.tax_id_last4),
    }


# ---------------------------------------------------------------------------
# Driver invite
# ---------------------------------------------------------------------------


@router.post("/drivers/{driver_id}/invite")
async def invite_driver(
    driver_id: str,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    """Send the driver an SMS with the PWA install link and login instructions.

    The invite SMS itself serves as consent collection — the message includes
    opt-out instructions and we record consent upon sending. Subsequent SMS
    will be gated by the consent + rate-limit checks in sms_compliance.
    """
    from src.integrations.twilio_sms import send_sms
    from src.services.sms_compliance import record_consent

    _, carrier_uuid = current

    result = await db.execute(
        select(Driver)
        .where(Driver.id == uuid.UUID(driver_id))
        .where(Driver.carrier_id == carrier_uuid)
    )
    driver = result.scalar_one_or_none()
    if not driver:
        raise HTTPException(status_code=404, detail="Driver not found")
    if not driver.phone:
        raise HTTPException(status_code=400, detail="Driver has no phone number on file")

    # Check if driver has opted out — block invite if so
    if driver.sms_opted_out:
        raise HTTPException(
            status_code=409,
            detail="Driver has opted out of SMS. They must text START to re-subscribe."
        )

    pwa_url = f"{settings.app_base_url.rstrip('/')}/driver" if "localhost" not in settings.app_base_url else "https://driver-pgw0xeb0a-oli-olis-projects.vercel.app"
    consent_text = (
        f"Hi {driver.full_name.split()[0]}, you've been invited to Olink Dispatch. "
        f"Install the driver app here: {pwa_url} — "
        f"Log in with this phone number ({driver.phone}) and the code we text you. "
        f"By continuing, you consent to receive dispatch SMS. "
        f"Reply STOP to opt out, HELP for info."
    )

    try:
        sid = send_sms(to=driver.phone, body=consent_text)
        # Record consent — invite is the consent moment
        await record_consent(db, driver.id, consent_text)
        await db.commit()
        log.info("driver_invite_sent", driver_id=driver_id, phone=driver.phone, sid=sid)
        return {"status": "sent", "driver_id": driver_id, "phone": driver.phone}
    except Exception as e:
        log.error("driver_invite_failed", driver_id=driver_id, error=str(e))
        raise HTTPException(status_code=502, detail=f"SMS send failed: {e}")


# ---------------------------------------------------------------------------
# Settlements (Payroll)
# ---------------------------------------------------------------------------


class SettlementIn(BaseModel):
    driver_id: str | None = None
    driver_name: str
    driver_phone: str | None = None
    truck_unit: str | None = None
    carrier_name: str | None = None
    period_start: str  # ISO date YYYY-MM-DD
    period_end: str
    loads: list[dict[str, Any]] = []
    deductions: list[dict[str, Any]] = []
    gross_pay: float = 0.0
    net_pay: float = 0.0
    status: str = "draft"
    notes: str | None = None


def _settlement_out(s: DriverSettlement, tax_id: str | None = None) -> dict[str, Any]:
    return {
        "id": str(s.id),
        "carrier_id": str(s.carrier_id),
        "driver_id": str(s.driver_id) if s.driver_id else None,
        "driver_name": s.driver_name,
        # "SSN xxx-xx-1234" from the driver's record — only the last four are stored.
        "driver_tax_id_masked": tax_id,
        "driver_phone": s.driver_phone,
        "truck_unit": s.truck_unit,
        "carrier_name": s.carrier_name,
        "period_start": s.period_start.isoformat() if s.period_start else None,
        "period_end": s.period_end.isoformat() if s.period_end else None,
        "loads": s.loads,
        "deductions": s.deductions,
        "gross_pay": float(s.gross_pay),
        "net_pay": float(s.net_pay),
        "status": s.status,
        "notes": s.notes,
        "created_at": s.created_at.isoformat() if s.created_at else None,
        "updated_at": s.updated_at.isoformat() if s.updated_at else None,
    }


async def _driver_tax_ids(
    db: AsyncSession, carrier_id: uuid.UUID, settlements: list[DriverSettlement]
) -> dict[uuid.UUID, str | None]:
    driver_ids = {s.driver_id for s in settlements if s.driver_id is not None}
    if not driver_ids:
        return {}
    rows = await db.execute(
        select(Driver.id, Driver.tax_id_type, Driver.tax_id_last4).where(
            Driver.carrier_id == carrier_id, Driver.id.in_(list(driver_ids))
        )
    )
    return {did: masked(kind, last4) for did, kind, last4 in rows.all()}


async def _settlements_out(
    db: AsyncSession, carrier_id: uuid.UUID, settlements: list[DriverSettlement]
) -> list[dict[str, Any]]:
    tax_ids = await _driver_tax_ids(db, carrier_id, settlements)
    return [
        _settlement_out(s, tax_ids.get(s.driver_id) if s.driver_id else None)
        for s in settlements
    ]


# ---------------------------------------------------------------------------
# Hours of Service — fleet-wide
# ---------------------------------------------------------------------------


@router.get("/hos")
async def fleet_hos(
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    """HOS clocks for every driver, worst-first.

    A dispatcher assigning a load needs to know who has hours before they need
    to know anything else about them. Drivers with no reading sort last rather
    than looking healthy.
    """
    _, carrier_uuid = current

    carrier_result = await db.execute(select(Carrier).where(Carrier.id == carrier_uuid))
    carrier = carrier_result.scalar_one_or_none()
    eld_connected = bool(carrier and getattr(carrier, "eld_provider_name", None))

    drivers_result = await db.execute(
        select(Driver)
        .where(Driver.carrier_id == carrier_uuid, Driver.archived_at.is_(None))
        .order_by(Driver.full_name)
    )
    drivers = drivers_result.scalars().all()
    if not drivers:
        return []

    events: dict[str, EldEvent] = {}
    if eld_connected:
        # One query for the fleet; keep the newest duty_status per driver.
        ev_result = await db.execute(
            select(EldEvent)
            .where(
                EldEvent.carrier_id == carrier_uuid,
                EldEvent.event_type == "duty_status",
            )
            .order_by(EldEvent.event_at.desc())
            .limit(1000)
        )
        for ev in ev_result.scalars().all():
            events.setdefault(str(ev.driver_id), ev)

    now = utcnow()
    out: list[dict[str, Any]] = []
    for d in drivers:
        if not eld_connected:
            clocks = unavailable("No ELD connected.")
        else:
            ev = events.get(str(d.id))
            if not ev:
                clocks = unavailable("No HOS reading yet.")
            elif (now - as_naive_utc(ev.event_at)).total_seconds() / 60 > 60:
                hours = int((now - as_naive_utc(ev.event_at)).total_seconds() // 3600)
                clocks = unavailable(f"Last reading {hours}h old.")
            else:
                clocks = from_eld_payload(
                    ev.payload or {}, updated_at=ev.event_at, provider=ev.eld_provider
                )
        out.append({
            "driver_id": str(d.id),
            "driver_name": d.full_name,
            "status": d.status,
            **clocks.to_dict(),
        })

    rank = {"violation": 0, "critical": 1, "warning": 2, "ok": 3, "unknown": 4}
    out.sort(key=lambda r: (rank.get(r["severity"], 5), r["driver_name"]))
    return out


# ---------------------------------------------------------------------------
# Truck routing — proxied so the provider key never ships inside the app
# ---------------------------------------------------------------------------


@router.get("/route")
async def truck_route(
    origin: str,
    destination: str,
    current: CurrentUser,
    load_rate: float | None = None,
) -> dict[str, Any]:
    """Truck-legal route between two places, for the load detail screen.

    The mobile app used to call Trimble directly with a key baked into the
    bundle, which anyone could extract and spend against. The key now stays in
    Secret Manager and this route sits behind the operator's JWT.

    Trimble was never issued a key, so OpenRouteService serves this now. When
    no provider is configured the response carries a `reason` instead of a
    silent null — and never a car route, which for a 13'6" trailer is a
    bridge strike.
    """
    _ = current
    provider = routing_provider()
    # The app shows `reason` to the dispatcher word for word, so it says what
    # happened in their terms. The configuration detail goes to the log.
    if provider is None:
        log.warning("truck_route_unconfigured", hint="set ORS_API_KEY")
        return {
            "route": None,
            "provider": None,
            "reason": "Truck route preview isn't available yet.",
        }

    route = await get_truck_route(origin, destination, load_rate)
    if route is None:
        log.info("truck_route_not_found", provider=provider)
        return {
            "route": None,
            "provider": provider,
            "reason": "No truck route found between these addresses.",
        }
    return {"route": route, "provider": provider, "reason": None}


# ---------------------------------------------------------------------------
# Recurring settlement deductions — the operator's real fixed weekly charges
# ---------------------------------------------------------------------------


class RecurringDeductionIn(BaseModel):
    label: str
    amount: float
    driver_id: str | None = None   # None = applies to every driver on the carrier
    active: bool = True


class RecurringDeductionUpdate(BaseModel):
    label: str | None = None
    amount: float | None = None
    active: bool | None = None


def _serialize_recurring(d: RecurringDeduction) -> dict[str, Any]:
    return {
        "id": str(d.id),
        "driver_id": str(d.driver_id) if d.driver_id else None,
        "label": d.label,
        "amount": float(d.amount),
        "active": d.active,
        "scope": "driver" if d.driver_id else "carrier",
    }


@router.get("/recurring-deductions")
async def list_recurring_deductions(
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
    driver_id: str | None = None,
) -> list[dict[str, Any]]:
    """List the carrier's recurring deductions.

    With driver_id, returns what actually applies to that driver: the
    carrier-wide rows plus their own. Without it, returns everything so the
    settings screen can manage the full set.
    """
    _, carrier_uuid = current

    stmt = select(RecurringDeduction).where(
        RecurringDeduction.carrier_id == carrier_uuid
    )
    if driver_id:
        try:
            did = uuid.UUID(driver_id)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="Invalid driver_id") from exc
        stmt = stmt.where(
            or_(
                RecurringDeduction.driver_id.is_(None),
                RecurringDeduction.driver_id == did,
            )
        )
    result = await db.execute(stmt.order_by(RecurringDeduction.label))
    return [_serialize_recurring(d) for d in result.scalars().all()]


@router.post("/recurring-deductions")
async def create_recurring_deduction(
    body: RecurringDeductionIn,
    current: CurrentUser,
    _sub: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Add a fixed weekly charge the carrier recovers from settlements."""
    _, carrier_uuid = current

    if body.amount < 0:
        raise HTTPException(status_code=400, detail="Amount cannot be negative")
    label = body.label.strip()
    if not label:
        raise HTTPException(status_code=400, detail="Label is required")

    driver_uuid = None
    if body.driver_id:
        try:
            driver_uuid = uuid.UUID(body.driver_id)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="Invalid driver_id") from exc
        # Never let one carrier attach a deduction to another carrier's driver.
        owned = await db.execute(
            select(Driver.id).where(
                Driver.id == driver_uuid, Driver.carrier_id == carrier_uuid
            )
        )
        if not owned.scalar_one_or_none():
            raise HTTPException(status_code=404, detail="Driver not found")

    row = RecurringDeduction(
        carrier_id=carrier_uuid,
        driver_id=driver_uuid,
        label=label,
        amount=Decimal(str(round(body.amount, 2))),
        active=body.active,
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    log.info("recurring_deduction_created", carrier_id=str(carrier_uuid), label=label)
    return _serialize_recurring(row)


@router.patch("/recurring-deductions/{deduction_id}")
async def update_recurring_deduction(
    deduction_id: uuid.UUID,
    body: RecurringDeductionUpdate,
    current: CurrentUser,
    _sub: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Edit a recurring deduction's label, amount, or active flag."""
    _, carrier_uuid = current

    result = await db.execute(
        select(RecurringDeduction).where(
            RecurringDeduction.id == deduction_id,
            RecurringDeduction.carrier_id == carrier_uuid,
        )
    )
    row = result.scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="Deduction not found")

    if body.label is not None:
        label = body.label.strip()
        if not label:
            raise HTTPException(status_code=400, detail="Label is required")
        row.label = label
    if body.amount is not None:
        if body.amount < 0:
            raise HTTPException(status_code=400, detail="Amount cannot be negative")
        row.amount = Decimal(str(round(body.amount, 2)))
    if body.active is not None:
        row.active = body.active

    await db.commit()
    await db.refresh(row)
    return _serialize_recurring(row)


@router.delete("/recurring-deductions/{deduction_id}")
async def delete_recurring_deduction(
    deduction_id: uuid.UUID,
    current: CurrentUser,
    _sub: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    """Remove a recurring deduction."""
    _, carrier_uuid = current

    result = await db.execute(
        select(RecurringDeduction).where(
            RecurringDeduction.id == deduction_id,
            RecurringDeduction.carrier_id == carrier_uuid,
        )
    )
    row = result.scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="Deduction not found")

    await db.delete(row)
    await db.commit()
    return {"status": "deleted"}


@router.get("/settlements/suggest")
async def suggest_settlement(
    driver_id: str,
    period_start: str,
    period_end: str,
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Auto-build a settlement for a driver and period from carrier data.

    Loads, fuel, the dispatch fee rate and the recurring expenses all come from
    the database. Nothing on a settlement is model-generated.
    """
    from datetime import date as _date

    _, carrier_uuid = current
    start = _date.fromisoformat(period_start)
    end = _date.fromisoformat(period_end)

    # Resolve driver
    dr = await db.execute(
        select(Driver).where(
            Driver.id == uuid.UUID(driver_id),
            Driver.carrier_id == carrier_uuid,
        )
    )
    driver = dr.scalar_one_or_none()
    if not driver:
        raise HTTPException(status_code=404, detail="Driver not found")

    # Fetch loads — DB stores pickup_time as TIMESTAMP WITHOUT TIME ZONE (naive)
    start_dt = datetime(start.year, start.month, start.day, 0, 0, 0)
    end_dt   = datetime(end.year,   end.month,   end.day,   23, 59, 59)
    loads_res = await db.execute(
        select(Load).where(
            Load.carrier_id == carrier_uuid,
            Load.assigned_driver_id == uuid.UUID(driver_id),
            Load.pickup_time >= start_dt,
            Load.pickup_time <= end_dt,
            # A cancelled load wasn't hauled, so it isn't pay (as on the
            # driver's own pay screen, services/driver_pay.py).
            Load.status != "cancelled",
        ).order_by(Load.pickup_time)
    )
    db_loads = loads_res.scalars().all()

    # Build load lines (matches frontend LoadLine format). Each line's amount is
    # what the load pays this driver, so the statement's gross is their pay: the
    # load's pay for a dispatch-fee driver, their share or miles times their rate
    # for a company driver, and nothing per load for a salaried one.
    pay_type = driver.pay_type or "dispatch_fee"
    pay_rate = driver.pay_rate
    load_lines: list[dict[str, Any]] = []
    load_pairs: list[tuple[float, int | None]] = []
    for i, ld in enumerate(db_loads):
        origin = ld.pickup_location or "Origin"
        dest   = ld.delivery_location or "Destination"
        pick   = ld.pickup_time.date().isoformat()   if ld.pickup_time   else period_start
        deliv  = ld.delivery_time.date().isoformat() if ld.delivery_time else period_end
        rate = float(ld.rate) if ld.rate else 0.0
        load_pairs.append((rate, ld.miles))
        route = f"{origin} → {dest}"
        if pay_type == "per_mile":
            route += f" ({ld.miles:,} mi)" if ld.miles else " (no miles)"
        load_lines.append({
            "id":       f"auto_{i + 1}",
            "route":    route,
            "pickDate": pick,
            "delDate":  deliv,
            "amount":   load_pay(pay_type, pay_rate, rate, ld.miles),
        })

    load_gross = round(sum(r for r, _ in load_pairs), 2)
    load_count = len(load_lines)

    # Real fleet-card fuel for this driver and period. This is money the carrier
    # already fronted, so it is recovered from the settlement. Fuel the driver
    # bought on their own card is deliberately excluded — it was never the
    # carrier's money to take back.
    fuel_res = await db.execute(
        select(FuelTransaction)
        .where(
            FuelTransaction.carrier_id == carrier_uuid,
            FuelTransaction.driver_id == uuid.UUID(driver_id),
            FuelTransaction.fleet_card.is_(True),
            FuelTransaction.transacted_at >= start_dt,
            FuelTransaction.transacted_at <= end_dt,
        )
        .order_by(FuelTransaction.transacted_at)
    )
    fuel_txns = fuel_res.scalars().all()
    fuel_total = round(sum(float(f.amount or 0) for f in fuel_txns), 2)
    fuel_gallons = round(sum(float(f.gallons or 0) for f in fuel_txns), 3)
    fuel_lines = [
        {
            "id": f.id,
            "date": f.transacted_at.date().isoformat() if f.transacted_at else None,
            "station": f.location_name,
            "gallons": float(f.gallons or 0),
            "price_per_gallon": float(f.price_per_gallon or 0),
            "amount": float(f.amount or 0),
        }
        for f in fuel_txns
    ]

    # Deductions come from carrier data only. Rule 5 of the project guidelines is
    # that agents never invent driver, carrier or load values, and a settlement is
    # the last place a guess belongs — an invented line is money taken off a real
    # person's pay. The arithmetic lives in services.settlement so it can be unit
    # tested without a database.
    rec_res = await db.execute(
        select(RecurringDeduction).where(
            RecurringDeduction.carrier_id == carrier_uuid,
            RecurringDeduction.active.is_(True),
            or_(
                RecurringDeduction.driver_id.is_(None),
                RecurringDeduction.driver_id == uuid.UUID(driver_id),
            ),
        )
    )
    recurring_rows = [
        {
            "id": str(r.id),
            "label": r.label,
            "amount": float(r.amount),
            "driver_id": str(r.driver_id) if r.driver_id else None,
            "scope": "driver" if r.driver_id else "carrier",
        }
        for r in rec_res.scalars().all()
    ]

    breakdown = build_breakdown(
        gross=load_gross,
        commission_rate=driver.commission_rate,
        fuel_total=fuel_total,
        fuel_count=len(fuel_lines),
        fuel_gallons=fuel_gallons,
        recurring=resolve_recurring(recurring_rows),
        pay_type=pay_type,
        pay_rate=pay_rate,
        loads=load_pairs,
        period_days=(end - start).days + 1,
        fuel_from_pay=driver.fuel_from_pay,
    )
    if pay_type == "salary" and breakdown.pay > 0:
        load_lines.insert(0, {
            "id":       "auto_salary",
            "route":    f"Salary, {pay_label(pay_type, pay_rate)}",
            "pickDate": period_start,
            "delDate":  period_end,
            "amount":   breakdown.pay,
        })
    gross = round(sum(ln["amount"] for ln in load_lines), 2)
    deductions = breakdown.deductions
    dispatch_fee = breakdown.dispatch_fee
    total_expenses = breakdown.total_expenses
    warnings = breakdown.warnings
    net = breakdown.net_pay

    return {
        "driver_name":  driver.full_name,
        "driver_phone": driver.phone or "",
        "period_start": period_start,
        "period_end":   period_end,
        "loads":        load_lines,
        "deductions":   deductions,
        "gross_pay":     gross,
        "dispatch_fee":  dispatch_fee,
        "dispatch_fee_rate": breakdown.dispatch_fee_rate,
        "total_expenses": total_expenses,
        "net_pay":       net,
        "load_count":    load_count,
        "warnings":      warnings,
        "pay_type":      pay_type,
        "pay_rate":      breakdown.pay_rate if pay_type != "dispatch_fee" else None,
        "pay_label":     pay_label(pay_type, pay_rate),
        "load_gross":    load_gross,
        "fuel_deducted": breakdown.fuel_deducted,
        "fuel": {
            "total":   fuel_total,
            "gallons": fuel_gallons,
            "count":   len(fuel_lines),
            "entries": fuel_lines,
        },
    }


@router.get("/settlements")
async def list_settlements(
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    _, carrier_uuid = current
    result = await db.execute(
        select(DriverSettlement)
        .where(DriverSettlement.carrier_id == carrier_uuid)
        .order_by(DriverSettlement.created_at.desc())
    )
    return await _settlements_out(db, carrier_uuid, list(result.scalars().all()))


@router.post("/settlements")
async def create_settlement(
    body: SettlementIn,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    _, carrier_uuid = current
    from datetime import date as _date
    s = DriverSettlement(
        carrier_id=carrier_uuid,
        driver_id=uuid.UUID(body.driver_id) if body.driver_id else None,
        driver_name=body.driver_name,
        driver_phone=body.driver_phone,
        truck_unit=body.truck_unit,
        carrier_name=body.carrier_name,
        period_start=_date.fromisoformat(body.period_start),
        period_end=_date.fromisoformat(body.period_end),
        loads=body.loads,
        deductions=body.deductions,
        gross_pay=body.gross_pay,
        net_pay=body.net_pay,
        status=body.status,
        notes=body.notes,
    )
    db.add(s)
    await db.commit()
    await db.refresh(s)
    [out] = await _settlements_out(db, carrier_uuid, [s])
    return out


@router.get("/settlements/{settlement_id}")
async def get_settlement(
    settlement_id: str,
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    _, carrier_uuid = current
    result = await db.execute(
        select(DriverSettlement).where(
            DriverSettlement.id == uuid.UUID(settlement_id),
            DriverSettlement.carrier_id == carrier_uuid,
        )
    )
    s = result.scalar_one_or_none()
    if not s:
        raise HTTPException(status_code=404, detail="Settlement not found")
    [out] = await _settlements_out(db, carrier_uuid, [s])
    return out


@router.put("/settlements/{settlement_id}")
async def update_settlement(
    settlement_id: str,
    body: SettlementIn,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    _, carrier_uuid = current
    from datetime import date as _date
    result = await db.execute(
        select(DriverSettlement).where(
            DriverSettlement.id == uuid.UUID(settlement_id),
            DriverSettlement.carrier_id == carrier_uuid,
        )
    )
    s = result.scalar_one_or_none()
    if not s:
        raise HTTPException(status_code=404, detail="Settlement not found")
    s.driver_id = uuid.UUID(body.driver_id) if body.driver_id else None
    s.driver_name = body.driver_name
    s.driver_phone = body.driver_phone
    s.truck_unit = body.truck_unit
    s.carrier_name = body.carrier_name
    s.period_start = _date.fromisoformat(body.period_start)
    s.period_end = _date.fromisoformat(body.period_end)
    s.loads = body.loads
    s.deductions = body.deductions
    s.gross_pay = body.gross_pay
    s.net_pay = body.net_pay
    s.status = body.status
    s.notes = body.notes
    s.updated_at = utcnow()
    await db.commit()
    await db.refresh(s)
    [out] = await _settlements_out(db, carrier_uuid, [s])
    return out


@router.delete("/settlements/{settlement_id}")
async def delete_settlement(
    settlement_id: str,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    _, carrier_uuid = current
    result = await db.execute(
        select(DriverSettlement).where(
            DriverSettlement.id == uuid.UUID(settlement_id),
            DriverSettlement.carrier_id == carrier_uuid,
        )
    )
    s = result.scalar_one_or_none()
    if not s:
        raise HTTPException(status_code=404, detail="Settlement not found")
    await db.delete(s)
    await db.commit()
    return {"status": "deleted"}


# ---------------------------------------------------------------------------
# Insights — loads summary for the mobile Loads screen (ADR-0020)
# ---------------------------------------------------------------------------


@router.get("/insights/loads")
async def get_loads_insights(
    current: CurrentUser,
    period: str = Query("week"),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Gross, $/mile and loads for today / this week / this month against the
    same stretch of the period before, and lanes ranked by $/mile. Numbers
    only — the Olink brief is written around these, never instead of them."""
    if period not in PERIODS:
        raise HTTPException(status_code=422, detail="period must be today, week or month")
    _, carrier_uuid = current
    # Two months back covers this month, last month and the 90-day lane window's
    # busiest part without reading a carrier's whole history.
    since = utcnow() - timedelta(days=95)
    result = await db.execute(
        select(
            Load.status, Load.rate, Load.miles, Load.pickup_location, Load.delivery_location,
            Load.pickup_time, Load.delivery_time, Load.assigned_driver_id,
        ).where(
            Load.carrier_id == carrier_uuid,
            or_(
                Load.delivery_time >= since,
                Load.pickup_time >= since,
                Load.status.notin_(["delivered", "completed", "invoiced", "paid", "cancelled"]),
            ),
        )
    )
    rows = [LoadRow(*r) for r in result.all()]
    p: Period = period  # type: ignore[assignment]
    return summarize(rows, p, utcnow())


# The brief is cheap to rebuild but not free (one model call); 20 minutes is
# fresh enough for a dispatcher glancing at their phone.
_BRIEF_TTL = timedelta(minutes=20)
_brief_cache: dict[tuple[str, str, str], tuple[datetime, dict[str, Any]]] = {}


async def _brief_model(prompt: str) -> str | None:
    """One short Gemini call for the brief's headline; None when not configured."""
    if not settings.gemini_api_key:
        return None
    from google import genai
    from google.genai import types

    client = genai.Client(api_key=settings.gemini_api_key)
    response = await client.aio.models.generate_content(
        model=settings.classifier_model_version,
        contents=prompt,
        config=types.GenerateContentConfig(temperature=0.2, max_output_tokens=120),
    )
    return response.text


@router.get("/insights/brief")
async def get_brief(
    current: CurrentUser,
    period: str = Query("week"),
    lang: str = Query("en"),
    refresh: bool = Query(False),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """The Olink brief (ADR-0020): templated points and a short headline,
    every number taken from the carrier's own data. The model only phrases the
    headline, and its sentence is dropped if it contains a number it was not
    given."""
    if period not in PERIODS:
        raise HTTPException(status_code=422, detail="period must be today, week or month")
    language = "es" if lang == "es" else "en"
    _, carrier_uuid = current
    key = (str(carrier_uuid), period, language)
    now = utcnow()
    hit = _brief_cache.get(key)
    if hit and not refresh and now - hit[0] < _BRIEF_TTL:
        return hit[1]

    summary = await get_loads_insights(current, period=period, db=db)
    start = datetime.fromisoformat(summary["start"])
    pending = (await db.execute(
        select(func.count()).select_from(ApprovalQueue)
        .join(EmailThread, ApprovalQueue.thread_id == EmailThread.id)
        .where(EmailThread.carrier_id == carrier_uuid, ApprovalQueue.decision.is_(None))
    )).scalar_one()
    offers = (await db.execute(
        select(func.count()).select_from(EmailThread).where(
            EmailThread.carrier_id == carrier_uuid,
            EmailThread.intent == "load_offer",
            EmailThread.last_message_at >= start,
        )
    )).scalar_one()
    idle = (await db.execute(
        select(func.count()).select_from(Driver).where(
            Driver.carrier_id == carrier_uuid, Driver.status == "available",
        )
    )).scalar_one()

    facts = build_facts(summary, int(pending), int(offers), int(idle), language)  # type: ignore[arg-type]
    headline, by_model = await write_headline(facts, _brief_model)
    payload = to_payload(facts, headline, by_model, now.isoformat())
    _brief_cache[key] = (now, payload)
    log.info("brief_built", carrier_id=str(carrier_uuid), period=period, by_model=by_model)
    return payload


# ---------------------------------------------------------------------------
# Stats — single-call dashboard summary
# ---------------------------------------------------------------------------


@router.get("/stats")
async def get_stats(
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Return a summary of carrier stats for the dashboard.

    Single call replaces separate inbox/approvals/drivers/trucks calls.
    """
    from sqlalchemy import func

    _, carrier_uuid = current

    # Threads
    t_result = await db.execute(
        select(EmailThread.status, EmailThread.intent, func.count())
        .where(EmailThread.carrier_id == carrier_uuid)
        .group_by(EmailThread.status, EmailThread.intent)
    )
    thread_rows = t_result.all()
    total_threads = sum(r[2] for r in thread_rows)
    auto_replied  = sum(r[2] for r in thread_rows if r[0] == "auto_replied")
    pending       = sum(r[2] for r in thread_rows if r[0] == "awaiting_approval")

    # Pending approvals
    aq_result = await db.execute(
        select(func.count())
        .select_from(ApprovalQueue)
        .join(EmailThread, ApprovalQueue.thread_id == EmailThread.id)
        .where(
            EmailThread.carrier_id == carrier_uuid,
            ApprovalQueue.decision.is_(None),
        )
    )
    pending_approvals = aq_result.scalar_one()

    # Drivers
    d_result = await db.execute(
        select(Driver.status, func.count())
        .where(Driver.carrier_id == carrier_uuid, Driver.archived_at.is_(None))
        .group_by(Driver.status)
    )
    driver_rows = d_result.all()
    total_drivers    = sum(r[1] for r in driver_rows)
    available_drivers = sum(r[1] for r in driver_rows if r[0] == "available")
    on_load_drivers   = sum(r[1] for r in driver_rows if r[0] == "on_load")

    # Trucks
    tk_result = await db.execute(
        select(func.count()).select_from(Truck).where(Truck.carrier_id == carrier_uuid)
    )
    total_trucks = tk_result.scalar_one()

    # Loads — active + delivered revenue
    l_result = await db.execute(
        select(Load.status, func.count(), func.coalesce(func.sum(Load.rate), 0))
        .where(Load.carrier_id == carrier_uuid)
        .group_by(Load.status)
    )
    load_rows = l_result.all()
    active_loads    = sum(r[1] for r in load_rows if r[0] in ("dispatched", "at_pickup", "picked_up", "in_transit", "at_delivery"))
    delivered_loads = sum(r[1] for r in load_rows if r[0] == "delivered")
    total_revenue   = sum(float(r[2]) for r in load_rows if r[0] == "delivered")

    # Drivers with GPS
    gps_result = await db.execute(
        select(func.count()).select_from(DriverCurrentLocation)
        .join(Driver, DriverCurrentLocation.driver_id == Driver.id)
        .where(Driver.carrier_id == carrier_uuid)
    )
    drivers_with_gps = gps_result.scalar_one()

    return {
        "threads": {
            "total":        total_threads,
            "auto_replied": auto_replied,
            "pending":      pending,
        },
        "approvals": {
            "pending": pending_approvals,
        },
        "drivers": {
            "total":          total_drivers,
            "available":      available_drivers,
            "on_load":        on_load_drivers,
            "with_gps":       drivers_with_gps,
        },
        "trucks": {
            "total": total_trucks,
        },
        "loads": {
            "active":    active_loads,
            "delivered": delivered_loads,
            "revenue":   round(total_revenue),
        },
    }


# ---------------------------------------------------------------------------
# Load assignment
# ---------------------------------------------------------------------------


class AssignLoadBody(BaseModel):
    driver_id: str | None = None  # null to unassign


@router.patch("/loads/{load_id}/assign")
async def assign_load(
    load_id: str,
    body: AssignLoadBody,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Assign (or unassign) a driver to a load. Advances status to dispatched."""
    user, carrier_id = current
    result = await db.execute(
        select(Load).where(Load.id == uuid.UUID(load_id), Load.carrier_id == carrier_id)
    )
    load = result.scalar_one_or_none()
    if not load:
        raise HTTPException(status_code=404, detail="Load not found")

    if body.driver_id:
        driver_uuid = uuid.UUID(body.driver_id)
        dr = await db.execute(select(Driver).where(Driver.id == driver_uuid, Driver.carrier_id == carrier_id))
        driver = dr.scalar_one_or_none()
        if not driver:
            raise HTTPException(status_code=404, detail="Driver not found")
        if driver.archived_at is not None:
            raise HTTPException(status_code=400, detail="That driver has been removed.")
        load.assigned_driver_id = driver_uuid
        if load.status in ("offered", "booked"):
            load.status = "dispatched"
        # Credit the first person who put a driver on it — staff commission reads this.
        if load.dispatched_by_user_id is None:
            load.dispatched_by_user_id = user.id
        driver_name = driver.full_name
    else:
        load.assigned_driver_id = None
        driver_name = None

    await db.commit()

    # Notify the newly-assigned driver on their device.
    if body.driver_id:
        try:
            await notify_devices(
                db,
                carrier_id,
                title="New load assigned",
                body=f"{load.pickup_location or 'Pickup'} → {load.delivery_location or 'Delivery'}",
                driver_id=uuid.UUID(body.driver_id),
                data={"type": "load_assigned", "load_id": load_id},
            )
            await db.commit()
        except Exception as e:  # noqa: BLE001 — push must never break assignment
            log.warning("driver_assign_push_failed", error=str(e))

    await broadcast(carrier_id, "load_updated", {"load_id": load_id, "status": load.status, "driver_name": driver_name})
    return {"ok": True, "load_id": load_id, "driver_id": body.driver_id, "driver_name": driver_name, "status": load.status}


# ---------------------------------------------------------------------------
# Load documents
# ---------------------------------------------------------------------------

_STORAGE_BUCKET = "load-documents"
_ALLOWED_CONTENT_TYPES = {
    "application/pdf",
    "image/jpeg",
    "image/png",
    "image/webp",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}
_MAX_FILE_BYTES = 20 * 1024 * 1024  # 20 MB


def _storage_url(path: str) -> str:
    return f"{settings.supabase_url}/storage/v1/object/{_STORAGE_BUCKET}/{path}"


def _storage_headers() -> dict[str, str]:
    return {
        "Authorization": f"Bearer {settings.supabase_service_role_key}",
        "Content-Type": "application/octet-stream",
    }


async def _signed_url(storage_path: str) -> str:
    """Generate a 1-hour signed download URL from Supabase Storage."""
    sign_url = f"{settings.supabase_url}/storage/v1/object/sign/{_STORAGE_BUCKET}/{storage_path}"
    async with httpx.AsyncClient(timeout=10) as client:
        resp = await client.post(
            sign_url,
            headers={"Authorization": f"Bearer {settings.supabase_service_role_key}"},
            json={"expiresIn": 3600},
        )
    if resp.status_code == 200:
        data = resp.json()
        return f"{settings.supabase_url}/storage/v1{data.get('signedURL', '')}"
    return ""


# ---------------------------------------------------------------------------
# Carrier compliance documents (W9 + certificate of insurance)
# ---------------------------------------------------------------------------
#
# These are the two files every broker asks for before tendering freight, and
# both columns were empty on every carrier with nothing able to fill them, so
# document_request replies could only ever promise to send them by hand.
#
# Being able to upload them does NOT change the release policy, and must not.
# info_agent.py tiers these deliberately: the certificate of insurance is
# restricted to verified brokers, while the W9 is never_auto because it carries
# the carrier's EIN. W9 harvesting is a known freight-fraud route — a fraudster
# posing as a broker collects a carrier's tax identity to redirect payments.
# Uploading a W9 makes it available to a human who chooses to send it. It never
# makes it auto-sendable.

_COMPLIANCE_DOC_TYPES = {
    "w9": "w9_url",
    "insurance_cert": "insurance_cert_url",
}

# These URLs are pasted into broker emails, so the one-hour signature used for
# load documents is useless here — a broker opening the mail next morning would
# get an expired link. Signed for a year instead. The exposure is that anyone
# holding the link can fetch the file, which is the same exposure as emailing
# the PDF, and emailing it is exactly what a carrier does with these two.
_COMPLIANCE_URL_TTL_SECONDS = 365 * 24 * 3600

_RELEASE_NOTE = {
    "w9": "human approval always - contains the carrier EIN",
    "insurance_cert": "verified brokers only, may be sent automatically",
}


async def _signed_url_with_ttl(storage_path: str, expires_in: int) -> str:
    sign_url = f"{settings.supabase_url}/storage/v1/object/sign/{_STORAGE_BUCKET}/{storage_path}"
    async with httpx.AsyncClient(timeout=10) as client:
        resp = await client.post(
            sign_url,
            headers={"Authorization": f"Bearer {settings.supabase_service_role_key}"},
            json={"expiresIn": expires_in},
        )
    if resp.status_code == 200:
        return f"{settings.supabase_url}/storage/v1{resp.json().get('signedURL', '')}"
    log.error("supabase_sign_failed", status=resp.status_code, body=resp.text[:200])
    return ""


@router.get("/carrier/documents")
async def list_carrier_documents(
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Which compliance documents are on file, and how each may be released."""
    _, carrier_uuid = current
    carrier = (
        await db.execute(select(Carrier).where(Carrier.id == carrier_uuid))
    ).scalar_one_or_none()
    if carrier is None:
        raise HTTPException(status_code=404, detail="Carrier not found")

    return {
        "documents": [
            {
                "type": "insurance_cert",
                "label": "Certificate of Insurance",
                "on_file": bool(carrier.insurance_cert_url),
                "url": carrier.insurance_cert_url,
                "release": _RELEASE_NOTE["insurance_cert"],
            },
            {
                "type": "w9",
                "label": "Form W-9",
                "on_file": bool(carrier.w9_url),
                "url": carrier.w9_url,
                "release": _RELEASE_NOTE["w9"],
            },
        ]
    }


@router.post("/carrier/documents/{doc_type}")
async def upload_carrier_document(
    doc_type: str,
    file: UploadFile,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Store a compliance document and record its URL on the carrier."""
    _, carrier_uuid = current

    column = _COMPLIANCE_DOC_TYPES.get(doc_type)
    if column is None:
        allowed = ", ".join(sorted(_COMPLIANCE_DOC_TYPES))
        raise HTTPException(
            status_code=400,
            detail=f"Unknown document type. Expected one of: {allowed}.",
        )

    carrier = (
        await db.execute(select(Carrier).where(Carrier.id == carrier_uuid))
    ).scalar_one_or_none()
    if carrier is None:
        raise HTTPException(status_code=404, detail="Carrier not found")

    content_type = file.content_type or "application/octet-stream"
    if content_type not in _ALLOWED_CONTENT_TYPES:
        raise HTTPException(
            status_code=415,
            detail=f"Unsupported file type: {content_type}. Allowed: PDF, JPG, PNG, DOCX.",
        )

    file_bytes = await file.read()
    if not file_bytes:
        raise HTTPException(status_code=400, detail="File is empty.")
    if len(file_bytes) > _MAX_FILE_BYTES:
        raise HTTPException(status_code=413, detail="File exceeds 20 MB limit.")

    safe_name = "".join(
        c for c in (file.filename or f"{doc_type}.pdf") if c.isalnum() or c in "._- "
    )
    storage_path = f"{carrier_uuid}/compliance/{doc_type}_{uuid.uuid4().hex[:8]}_{safe_name}"

    async with httpx.AsyncClient(timeout=30) as client:
        upload_resp = await client.post(
            _storage_url(storage_path),
            content=file_bytes,
            headers={
                "Authorization": f"Bearer {settings.supabase_service_role_key}",
                "Content-Type": content_type,
                "x-upsert": "true",
            },
        )
    if upload_resp.status_code not in (200, 201):
        log.error(
            "carrier_document_upload_failed",
            status=upload_resp.status_code,
            body=upload_resp.text[:200],
        )
        raise HTTPException(status_code=502, detail="Storage upload failed.")

    url = await _signed_url_with_ttl(storage_path, _COMPLIANCE_URL_TTL_SECONDS)
    if not url:
        raise HTTPException(status_code=502, detail="Could not sign the stored document.")

    setattr(carrier, column, url)
    db.add(
        AuditLog(
            carrier_id=carrier_uuid,
            actor="operator",
            action="carrier_document_uploaded",
            entity_type="carrier",
            entity_id=str(carrier_uuid),
            log_metadata={
                "doc_type": doc_type,
                "file_name": safe_name,
                "size_bytes": len(file_bytes),
            },
        )
    )
    await db.commit()

    log.info("carrier_document_uploaded", doc_type=doc_type, carrier_id=str(carrier_uuid))
    return {
        "type": doc_type,
        "file_name": safe_name,
        "content_type": content_type,
        "file_size_bytes": len(file_bytes),
        "url": url,
        "release": _RELEASE_NOTE[doc_type],
    }


@router.delete("/carrier/documents/{doc_type}")
async def delete_carrier_document(
    doc_type: str,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Clear a compliance document so replies stop offering a stale one.

    An expired certificate of insurance is worse than none on file: a broker who
    tenders freight against it discovers the gap at claim time.
    """
    _, carrier_uuid = current
    column = _COMPLIANCE_DOC_TYPES.get(doc_type)
    if column is None:
        raise HTTPException(status_code=400, detail="Unknown document type.")

    carrier = (
        await db.execute(select(Carrier).where(Carrier.id == carrier_uuid))
    ).scalar_one_or_none()
    if carrier is None:
        raise HTTPException(status_code=404, detail="Carrier not found")

    setattr(carrier, column, None)
    db.add(
        AuditLog(
            carrier_id=carrier_uuid,
            actor="operator",
            action="carrier_document_removed",
            entity_type="carrier",
            entity_id=str(carrier_uuid),
            log_metadata={"doc_type": doc_type},
        )
    )
    await db.commit()
    return {"type": doc_type, "on_file": False}


@router.get("/loads/{load_id}/documents")
async def list_load_documents(
    load_id: str,
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    _, carrier_id = current
    # verify load belongs to carrier
    load_res = await db.execute(
        select(Load.id).where(Load.id == uuid.UUID(load_id), Load.carrier_id == carrier_id)
    )
    if not load_res.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Load not found")

    docs_res = await db.execute(
        select(LoadDocument)
        .where(LoadDocument.load_id == uuid.UUID(load_id), LoadDocument.carrier_id == carrier_id)
        .order_by(LoadDocument.created_at.desc())
    )
    docs = docs_res.scalars().all()

    result = []
    for doc in docs:
        url = await _signed_url(doc.storage_path)
        result.append({
            "id": str(doc.id),
            "file_name": doc.file_name,
            "content_type": doc.content_type,
            "file_size_bytes": doc.file_size_bytes,
            "created_at": doc.created_at.isoformat(),
            "url": url,
        })
    return result


@router.post("/loads/{load_id}/documents")
async def upload_load_document(
    load_id: str,
    file: UploadFile,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    _, carrier_id = current

    # verify load belongs to carrier
    load_res = await db.execute(
        select(Load.id).where(Load.id == uuid.UUID(load_id), Load.carrier_id == carrier_id)
    )
    if not load_res.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Load not found")

    content_type = file.content_type or "application/octet-stream"
    if content_type not in _ALLOWED_CONTENT_TYPES:
        raise HTTPException(status_code=415, detail=f"Unsupported file type: {content_type}. Allowed: PDF, JPG, PNG, DOCX.")

    file_bytes = await file.read()
    if len(file_bytes) > _MAX_FILE_BYTES:
        raise HTTPException(status_code=413, detail="File exceeds 20 MB limit.")

    # sanitise file name and build storage path
    safe_name = "".join(c for c in (file.filename or "document") if c.isalnum() or c in "._- ")
    storage_path = f"{carrier_id}/{load_id}/{uuid.uuid4().hex[:8]}_{safe_name}"

    # upload to Supabase Storage
    async with httpx.AsyncClient(timeout=30) as client:
        upload_resp = await client.post(
            _storage_url(storage_path),
            content=file_bytes,
            headers={
                "Authorization": f"Bearer {settings.supabase_service_role_key}",
                "Content-Type": content_type,
                "x-upsert": "true",
            },
        )
    if upload_resp.status_code not in (200, 201):
        log.error("supabase_storage_upload_error", status=upload_resp.status_code, body=upload_resp.text)
        raise HTTPException(status_code=502, detail="Storage upload failed.")

    doc = LoadDocument(
        carrier_id=carrier_id,
        load_id=uuid.UUID(load_id),
        file_name=safe_name,
        storage_path=storage_path,
        content_type=content_type,
        file_size_bytes=len(file_bytes),
    )
    db.add(doc)
    await db.commit()
    await db.refresh(doc)

    url = await _signed_url(storage_path)
    out = {
        "id": str(doc.id),
        "file_name": doc.file_name,
        "content_type": doc.content_type,
        "file_size_bytes": doc.file_size_bytes,
        "created_at": doc.created_at.isoformat(),
        "url": url,
    }
    # A POD the office scanned in counts the same as the driver's photo.
    from src.services.faster_pay import doc_kind, maybe_draft_after_pod

    if doc_kind(storage_path, safe_name) == "pod":
        await maybe_draft_after_pod(db, carrier_id, doc.load_id)
    return out


class SendDocumentsBody(BaseModel):
    document_ids: list[str]
    to: str | None = None          # defaults to the load's broker
    subject: str | None = None
    message: str | None = None


# Gmail rejects a message over 25 MB. Stay under it with room for base64
# expansion, which inflates the payload by roughly a third.
_MAX_ATTACHMENT_TOTAL_BYTES = 15 * 1024 * 1024


@router.post("/loads/{load_id}/documents/send")
async def send_load_documents(
    load_id: str,
    body: SendDocumentsBody,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Email stored load documents to the broker, as attachments.

    This is the last link in the chain that gets a carrier paid. A driver
    photographs the POD in the cab, it lands on the load, the dispatcher sees
    it — and then had to leave the app, download the file and send it from
    their own mail client. The POD is what the invoice is defended with, so
    that gap sat directly on revenue.

    Attachments rather than links on purpose: brokers file the document into
    their own system, and a signed URL is worth nothing three weeks later when
    the invoice is disputed. The bytes travel with the message.
    """
    _, carrier_uuid = current

    try:
        load_uuid = uuid.UUID(load_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid load ID") from None

    load = (
        await db.execute(
            select(Load).where(Load.id == load_uuid, Load.carrier_id == carrier_uuid)
        )
    ).scalar_one_or_none()
    if load is None:
        raise HTTPException(status_code=404, detail="Load not found")

    recipient = (body.to or load.broker_email or "").strip()
    if not recipient:
        raise HTTPException(
            status_code=400,
            detail="No recipient: this load has no broker email, so one must be given.",
        )

    if not body.document_ids:
        raise HTTPException(status_code=400, detail="Select at least one document to send.")

    carrier = (
        await db.execute(select(Carrier).where(Carrier.id == carrier_uuid))
    ).scalar_one_or_none()
    if carrier is None or not mailbox_connected(carrier):
        raise HTTPException(
            status_code=409,
            detail="No mailbox is connected for this carrier, so nothing can be sent.",
        )

    # Only documents that belong to THIS load and THIS carrier. Passing another
    # load's document id must not exfiltrate it.
    try:
        wanted = [uuid.UUID(d) for d in body.document_ids]
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid document ID") from None

    docs = (
        await db.execute(
            select(LoadDocument).where(
                LoadDocument.id.in_(wanted),
                LoadDocument.load_id == load_uuid,
                LoadDocument.carrier_id == carrier_uuid,
            )
        )
    ).scalars().all()

    if len(docs) != len(set(wanted)):
        raise HTTPException(
            status_code=404,
            detail="One or more documents were not found on this load.",
        )

    attachments: list[tuple[str, bytes, str]] = []
    total = 0
    for doc in docs:
        data = await storage.download_object(doc.storage_path)
        if data is None:
            log.error(
                "load_document_unreadable",
                document_id=str(doc.id),
                storage_path=doc.storage_path,
            )
            raise HTTPException(
                status_code=502,
                detail=f"Could not read {doc.file_name} from storage.",
            )
        total += len(data)
        if total > _MAX_ATTACHMENT_TOTAL_BYTES:
            raise HTTPException(
                status_code=413,
                detail="Attachments exceed 15 MB in total. Send them in two emails.",
            )
        attachments.append(
            (doc.file_name, data, doc.content_type or "application/octet-stream")
        )

    reference = load.load_number or str(load.id)[:8]
    subject = body.subject or f"Documents - Load {reference}"
    # A neutral default. It states what is attached and nothing else: this
    # message goes to a broker, and no automated text of ours discusses money.
    message = body.message or (
        f"Please find attached the documents for load {reference}.\n\n"
        f"{chr(10).join('- ' + d.file_name for d in docs)}"
    )

    try:
        provider = get_email_provider(carrier)
    except ValueError:
        raise HTTPException(
            status_code=409,
            detail="Connect your email in Settings before sending.",
        ) from None
    try:
        sent_id = provider.send_with_attachments(
            to=recipient,
            subject=subject,
            body=message,
            attachments=attachments,
        )
    except NotImplementedError:
        raise HTTPException(
            status_code=501,
            detail="The connected mail provider cannot send attachments yet.",
        ) from None
    except Exception as exc:
        log.error("load_document_send_failed", load_id=load_id, error=str(exc)[:200])
        raise HTTPException(status_code=502, detail="The mail provider rejected the message.") from None

    db.add(
        AuditLog(
            carrier_id=carrier_uuid,
            actor="operator",
            action="load_documents_sent",
            entity_type="load",
            entity_id=str(load_uuid),
            log_metadata={
                "to": recipient,
                "subject": subject,
                "documents": [d.file_name for d in docs],
                "message_id": sent_id,
                "total_bytes": total,
            },
        )
    )
    await db.commit()

    log.info(
        "load_documents_sent",
        load_id=load_id,
        to=recipient,
        count=len(docs),
        total_bytes=total,
    )
    return {
        "sent": True,
        "to": recipient,
        "subject": subject,
        "documents": [{"id": str(d.id), "file_name": d.file_name} for d in docs],
        "message_id": sent_id,
    }


@router.delete("/loads/{load_id}/documents/{doc_id}")
async def delete_load_document(
    load_id: str,
    doc_id: str,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    _, carrier_id = current
    res = await db.execute(
        select(LoadDocument).where(
            LoadDocument.id == uuid.UUID(doc_id),
            LoadDocument.load_id == uuid.UUID(load_id),
            LoadDocument.carrier_id == carrier_id,
        )
    )
    doc = res.scalar_one_or_none()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")

    # delete from Supabase Storage
    async with httpx.AsyncClient(timeout=10) as client:
        await client.delete(
            _storage_url(doc.storage_path),
            headers={"Authorization": f"Bearer {settings.supabase_service_role_key}"},
        )

    await db.delete(doc)
    await db.commit()
    return {"ok": True}


# ---------------------------------------------------------------------------
# Activity feed — Command screen "Recent Activity" (read side of audit_log)
# ---------------------------------------------------------------------------

# Maps a raw audit action to operator-facing copy + a client icon/colour hint.
# Unknown actions fall back to a humanised version of the action string, so a
# newly-logged action surfaces immediately rather than being silently dropped.
_ACTIVITY_LABELS: dict[str, str] = {
    "approval_approved": "Approved an AI draft reply",
    "approval_rejected": "Rejected an AI draft reply",
    "counter_offer_drafted": "Drafted a counter-offer",
    "load_offer_queued": "AI queued a load offer for review",
    "rate_con_queued": "AI queued a rate confirmation",
    "manual_load_created": "Created a load",
    "simulate_email": "Simulated a broker email",
    "sms_location_update": "Driver sent a location update",
}

_ACTIVITY_KIND: dict[str, str] = {
    "approval_approved": "approval",
    "approval_rejected": "approval",
    "counter_offer_drafted": "rate",
    "load_offer_queued": "ai",
    "rate_con_queued": "ai",
    "manual_load_created": "load",
    "simulate_email": "email",
    "sms_location_update": "driver",
}


def _render_activity(log: AuditLog) -> dict[str, Any]:
    """Shape one audit_log row into a feed item. Pure — unit-tested offline."""
    action = log.action or ""
    meta = log.log_metadata or {}
    label = _ACTIVITY_LABELS.get(action) or (
        action.replace("_", " ").capitalize() if action else "Activity"
    )

    detail: str | None = None
    if action == "counter_offer_drafted" and meta.get("counter_rate") is not None:
        try:
            detail = f"Countered at ${int(meta['counter_rate']):,}"
        except (TypeError, ValueError):
            detail = None
    elif action.startswith("approval_") and meta.get("intent"):
        detail = str(meta["intent"]).replace("_", " ")

    return {
        "id": log.id,
        "action": action,
        "kind": _ACTIVITY_KIND.get(action, "event"),
        "label": label,
        "detail": detail,
        "actor": log.actor,
        "entity_type": log.entity_type,
        "entity_id": log.entity_id,
        "created_at": log.created_at.isoformat() if log.created_at else None,
    }


@router.get("/activity")
async def list_activity(
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
    limit: int = Query(25, ge=1, le=100),
) -> list[dict[str, Any]]:
    """Recent carrier activity from the audit log — powers the Command feed.

    Carrier-scoped (multi-tenancy rule). Most-recent first.
    """
    _, carrier_uuid = current

    result = await db.execute(
        select(AuditLog)
        .where(AuditLog.carrier_id == carrier_uuid)
        .order_by(AuditLog.created_at.desc())
        .limit(limit)
    )
    return [_render_activity(log) for log in result.scalars().all()]


# ---------------------------------------------------------------------------
# Agent Actions — Phase 2 audit view
# ---------------------------------------------------------------------------


@router.get("/agent-actions")
async def list_agent_actions(
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
    intent: str | None = Query(None, description="Filter by intent"),
    action: str | None = Query(None, description="Filter by action type"),
    start_date: str | None = Query(None, description="Start date (ISO format YYYY-MM-DD)"),
    end_date: str | None = Query(None, description="End date (ISO format YYYY-MM-DD)"),
    page: int = Query(1, ge=1, description="Page number"),
    per_page: int = Query(25, ge=1, le=100, description="Items per page"),
) -> dict[str, Any]:
    """Paginated list of agent actions for this carrier.

    Operator-facing audit view. Carrier-scoped via JWT (multi-tenant safe).
    """
    from sqlalchemy import func

    _, carrier_uuid = current

    stmt = select(AgentAction).where(AgentAction.carrier_id == carrier_uuid)
    count_stmt = (
        select(func.count())
        .select_from(AgentAction)
        .where(AgentAction.carrier_id == carrier_uuid)
    )

    if intent:
        stmt = stmt.where(AgentAction.intent == intent)
        count_stmt = count_stmt.where(AgentAction.intent == intent)

    if action:
        stmt = stmt.where(AgentAction.action == action)
        count_stmt = count_stmt.where(AgentAction.action == action)

    if start_date:
        try:
            from datetime import date as _date
            sd = datetime.combine(_date.fromisoformat(start_date), datetime.min.time())
            stmt = stmt.where(AgentAction.created_at >= sd)
            count_stmt = count_stmt.where(AgentAction.created_at >= sd)
        except ValueError:
            pass

    if end_date:
        try:
            from datetime import date as _date
            ed = datetime.combine(
                _date.fromisoformat(end_date),
                datetime.max.time().replace(microsecond=0),
            )
            stmt = stmt.where(AgentAction.created_at <= ed)
            count_stmt = count_stmt.where(AgentAction.created_at <= ed)
        except ValueError:
            pass

    # Total count
    total_result = await db.execute(count_stmt)
    total = total_result.scalar_one()

    # Paginated results
    offset = (page - 1) * per_page
    stmt = stmt.order_by(AgentAction.created_at.desc()).offset(offset).limit(per_page)
    result = await db.execute(stmt)
    rows = result.scalars().all()

    items = [
        {
            "id": row.id,
            "carrier_id": str(row.carrier_id),
            "email_message_id": str(row.email_message_id) if row.email_message_id else None,
            "thread_id": str(row.thread_id) if row.thread_id else None,
            "intent": row.intent,
            "classifier_confidence": row.classifier_confidence,
            "action": row.action,
            "fields_sent": row.fields_sent,
            "outbound_body": row.outbound_body,
            "broker_verification_status": row.broker_verification_status,
            "model_version": row.model_version,
            "prompt_version": row.prompt_version,
            "latency_ms": row.latency_ms,
            "llm_cost_usd": row.llm_cost_usd,
            "created_at": row.created_at.isoformat() if row.created_at else None,
        }
        for row in rows
    ]

    total_pages = (total + per_page - 1) // per_page if total > 0 else 1

    return {
        "items": items,
        "pagination": {
            "page": page,
            "per_page": per_page,
            "total": total,
            "total_pages": total_pages,
            "has_next": page < total_pages,
            "has_prev": page > 1,
        },
    }


# ---------------------------------------------------------------------------
# Failed Emails (Phase 4 — Dead-Letter Queue)
# ---------------------------------------------------------------------------


@router.get("/failed-emails")
async def list_failed_emails(
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
    page: int = Query(1, ge=1),
    per_page: int = Query(20, ge=1, le=100),
    resolved: bool | None = Query(None),
) -> dict[str, Any]:
    """Paginated list of failed emails for the carrier's dead-letter queue."""
    _, carrier_uuid = current

    stmt = select(FailedEmail).where(FailedEmail.carrier_id == carrier_uuid)
    count_stmt = select(func.count(FailedEmail.id)).where(FailedEmail.carrier_id == carrier_uuid)

    if resolved is not None:
        stmt = stmt.where(FailedEmail.resolved == resolved)
        count_stmt = count_stmt.where(FailedEmail.resolved == resolved)

    total_result = await db.execute(count_stmt)
    total = total_result.scalar_one()

    offset = (page - 1) * per_page
    stmt = stmt.order_by(FailedEmail.created_at.desc()).offset(offset).limit(per_page)
    result = await db.execute(stmt)
    rows = result.scalars().all()

    items = [
        {
            "id": row.id,
            "carrier_id": str(row.carrier_id),
            "thread_id": str(row.thread_id) if row.thread_id else None,
            "message_id": str(row.message_id) if row.message_id else None,
            "provider_message_id": row.provider_message_id,
            "error_message": row.error_message,
            "error_type": row.error_type,
            "attempts": row.attempts,
            "resolved": row.resolved,
            "resolved_at": row.resolved_at.isoformat() if row.resolved_at else None,
            "created_at": row.created_at.isoformat() if row.created_at else None,
        }
        for row in rows
    ]

    total_pages = (total + per_page - 1) // per_page if total > 0 else 1

    return {
        "items": items,
        "pagination": {
            "page": page,
            "per_page": per_page,
            "total": total,
            "total_pages": total_pages,
            "has_next": page < total_pages,
            "has_prev": page > 1,
        },
    }


@router.post("/failed-emails/{failed_id}/resolve")
async def resolve_failed_email(
    failed_id: int,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Mark a failed email as resolved (operator acknowledgment)."""
    _, carrier_uuid = current

    result = await db.execute(
        select(FailedEmail).where(
            FailedEmail.id == failed_id,
            FailedEmail.carrier_id == carrier_uuid,
        )
    )
    failed = result.scalar_one_or_none()
    if failed is None:
        raise HTTPException(status_code=404, detail="Failed email not found")

    if failed.resolved:
        return {"status": "already_resolved", "id": failed.id}

    failed.resolved = True
    failed.resolved_at = utcnow()
    await db.commit()

    return {"status": "resolved", "id": failed.id}


# ---------------------------------------------------------------------------
# Metrics — ROI instrumentation (Phase 5)
# ---------------------------------------------------------------------------


class MetricsRefreshBody(BaseModel):
    start_date: str  # ISO date YYYY-MM-DD
    end_date: str    # ISO date YYYY-MM-DD


@router.get("/metrics/summary")
async def metrics_summary(
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
    start_date: str | None = Query(None, description="Start date (YYYY-MM-DD), default 30 days ago"),
    end_date: str | None = Query(None, description="End date (YYYY-MM-DD), default today"),
) -> dict[str, Any]:
    """Per-tenant, date-ranged ROI metrics summary.

    Aggregates daily rollups from tenant_metrics_daily into totals, averages,
    and hours-saved estimates. Carrier-scoped via JWT.
    """
    from datetime import date as _date

    _, carrier_uuid = current

    today = _date.today()
    try:
        sd = _date.fromisoformat(start_date) if start_date else today - timedelta(days=30)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid start_date format (expected YYYY-MM-DD)")

    try:
        ed = _date.fromisoformat(end_date) if end_date else today
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid end_date format (expected YYYY-MM-DD)")

    if sd > ed:
        raise HTTPException(status_code=400, detail="start_date must be <= end_date")

    summary = await get_metrics_summary(db, carrier_uuid, sd, ed)
    return summary


@router.post("/metrics/refresh")
async def metrics_refresh(
    body: MetricsRefreshBody,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Trigger recomputation of daily metrics for a date range.

    Upserts tenant_metrics_daily rows by querying agent_actions, approval_queue,
    loads, and notification_log. Carrier-scoped via JWT.
    """
    from datetime import date as _date

    _, carrier_uuid = current

    try:
        sd = _date.fromisoformat(body.start_date)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid start_date format")

    try:
        ed = _date.fromisoformat(body.end_date)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid end_date format")

    if sd > ed:
        raise HTTPException(status_code=400, detail="start_date must be <= end_date")

    # Cap range to 90 days to prevent abuse
    if (ed - sd).days > 90:
        raise HTTPException(status_code=400, detail="Date range cannot exceed 90 days")

    rows = await compute_metrics_range(db, carrier_uuid, sd, ed)

    log.info(
        "metrics_refreshed",
        carrier_id=str(carrier_uuid),
        start=body.start_date,
        end=body.end_date,
        days_computed=len(rows),
    )

    return {
        "status": "ok",
        "days_computed": len(rows),
        "start_date": body.start_date,
        "end_date": body.end_date,
    }


# ---------------------------------------------------------------------------
# Subscription — status + renewal (billing lifecycle)
# ---------------------------------------------------------------------------


async def _current_carrier(carrier_uuid: uuid.UUID, db: AsyncSession) -> Carrier:
    result = await db.execute(select(Carrier).where(Carrier.id == carrier_uuid))
    carrier = result.scalar_one_or_none()
    if not carrier:
        raise HTTPException(status_code=404, detail="Carrier not found")
    return carrier


@router.get("/subscription")
async def get_subscription(
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Current carrier's subscription status — powers the billing UI + renew prompt."""
    _, carrier_uuid = current
    carrier = await _current_carrier(carrier_uuid, db)
    now = utcnow()
    return {
        "tier": carrier.subscription_tier,
        "status": carrier.subscription_status,
        "interval": carrier.subscription_interval,
        "current_period_end": carrier.subscription_current_period_end.isoformat()
        if carrier.subscription_current_period_end else None,
        "days_remaining": days_remaining(carrier.subscription_current_period_end, now),
        "enforced": carrier.subscription_enforced,
        "needs_renewal": access_blocked(carrier.subscription_enforced, carrier.subscription_status),
        "plan": plan_for_tier(carrier.subscription_tier),
        "billing_enabled": stripe_client.is_configured(),
    }


# NOTE: there is deliberately NO operator-facing "renew" endpoint. Reactivation
# must come from a real payment — the Stripe webhook (`/webhooks/stripe`) calls
# `renew_subscription` after `checkout.session.completed` / `invoice.paid`. A
# free `POST /subscription/renew` gated only by the operator's own JWT would let
# a past-due carrier reactivate itself for free and defeat enforcement entirely.
# If an admin comp/manual-renewal is ever needed, add it behind the cron secret
# (service actor), not `CurrentUser`.


class CheckoutBody(BaseModel):
    interval: str = "monthly"     # 'monthly' | 'yearly'
    tier: str | None = None       # override plan (e.g. upgrade); default = current tier


@router.post("/subscription/checkout")
async def create_subscription_checkout(
    current: CurrentUser,
    body: CheckoutBody | None = None,
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    """Start a hosted Stripe Checkout for the carrier's plan. Returns {url} to
    redirect the operator to. Payment confirmation arrives via /webhooks/stripe,
    which extends the subscription — so no card data touches our servers.

    Accepts an optional `interval` (monthly/yearly) and `tier` override so the
    same endpoint powers renewal, upgrades, and annual switches."""
    _, carrier_uuid = current
    carrier = await _current_carrier(carrier_uuid, db)
    body = body or CheckoutBody()
    interval = normalize_interval(body.interval)
    # A 'trial' carrier has no paid tier yet — default the checkout to Starter.
    tier = body.tier or carrier.subscription_tier
    if tier == "trial":
        tier = "starter"
    # Reject bogus tiers up front (clear 400) — but note Stripe is the ultimate
    # source of truth: the webhook sets the carrier's tier from the price paid,
    # so a tampered value can't grant a richer plan than was actually purchased.
    if not is_valid_tier(tier):
        raise HTTPException(status_code=400, detail=f"Unknown plan '{tier}'.")
    base = settings.app_base_url.rstrip("/")
    try:
        session = await stripe_client.create_checkout_session(
            carrier_id=str(carrier.id),
            tier=tier,
            customer_email=carrier.contact_email,
            stripe_customer_id=carrier.stripe_customer_id,
            success_url=f"{base}/settings?billing=success",
            cancel_url=f"{base}/settings?billing=cancelled",
            interval=interval,
        )
    except RuntimeError as e:
        raise HTTPException(status_code=503, detail=str(e)) from e
    return {"url": session["url"] or "", "session_id": session["id"] or ""}
