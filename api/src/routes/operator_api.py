"""Operator dashboard API — inbox, approval queue, Gmail OAuth flow.

Endpoints:
  GET  /operator/inbox               — list all email threads for a carrier
  GET  /operator/approvals           — list pending approval queue items
  POST /operator/approvals/{id}/approve  — send the draft reply as-is
  POST /operator/approvals/{id}/edit     — send an edited draft
  POST /operator/approvals/{id}/reject   — discard and close thread

Auth: carrier_id passed as query param (Week 1 — real JWT auth in Week 3).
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

from src.config import settings
from src.db.models import ApprovalQueue, AuditLog, Carrier, EmailThread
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
    carrier_id: str = Query(..., description="Carrier UUID"),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    """Return all email threads for a carrier, newest first."""
    try:
        carrier_uuid = uuid.UUID(carrier_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid carrier_id")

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
# Approval queue — list
# ---------------------------------------------------------------------------


@router.get("/approvals")
async def list_approvals(
    carrier_id: str = Query(..., description="Carrier UUID"),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    """Return pending approval queue items for a carrier."""
    try:
        carrier_uuid = uuid.UUID(carrier_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid carrier_id")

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
        to_addr=thread.broker_email or "",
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
    carrier_id: str = Query(...),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    """Send the draft reply exactly as composed by the agent."""
    aq, thread, carrier = await _get_approval_item(approval_id, carrier_id, db)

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
    carrier_id: str = Query(...),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    """Send an operator-edited version of the draft reply."""
    if not body.edited_reply.strip():
        raise HTTPException(status_code=400, detail="edited_reply cannot be empty")

    aq, thread, carrier = await _get_approval_item(approval_id, carrier_id, db)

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
    carrier_id: str = Query(...),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    """Discard the draft — mark thread as escalated, no email sent."""
    aq, thread, carrier = await _get_approval_item(approval_id, carrier_id, db)

    thread.status = "escalated"
    await _record_decision(db, aq, thread, carrier, "reject", body.operator_id)
    log.info("approval_rejected", approval_id=approval_id, operator=body.operator_id)
    return {"status": "rejected", "approval_id": approval_id}
