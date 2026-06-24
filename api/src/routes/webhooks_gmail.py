"""Gmail Pub/Sub push webhook — full dispatch pipeline.

Flow:
  1. Pub/Sub push → decode notification → fetch thread from Gmail API → upsert DB
  2. ClassifierAgent → intent + confidence + auto_reply flag
  3a. Auto-reply intents (info_request, check_call, document_request):
       InfoAgent gathers data → ReplyComposerAgent drafts reply → send via Gmail
  3b. All other intents (load_offer, rate_confirmation, other):
       Save draft to approval_queue → notify operator by email

Pub/Sub push format:
    {"message": {"data": "<base64-JSON>", "messageId": "...", "publishTime": "..."},
     "subscription": "projects/.../subscriptions/..."}

Decoded data:
    {"emailAddress": "dispatch@example.com", "historyId": "12345"}
"""

import base64
import html
import json
import re
import uuid
from typing import Any

from sqlalchemy import text

import httpx
import structlog
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.agents.classifier import classify_email
from src.agents.info_agent import (
    gather_check_call_data,
    gather_document_request_data,
    gather_info_request_data,
)
from src.agents.load_agent import handle_load_offer, handle_rate_con
from src.agents.reply_composer import compose_reply
from src.config import settings
from src.db.models import ApprovalQueue, AuditLog, Carrier, EmailMessage, EmailThread
from src.db.session import get_db
from src.integrations.email.base import EmailThread as ProviderThread
from src.integrations.email.factory import get_email_provider
from src.integrations.push import notify_devices

log = structlog.get_logger()
router = APIRouter()


# ---------------------------------------------------------------------------
# Webhook entry point
# ---------------------------------------------------------------------------


@router.post("/gmail")
async def gmail_push(request: Request, db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    """Receive a Pub/Sub push notification from Gmail and run the dispatch pipeline."""
    body = await request.json()

    try:
        encoded = body["message"]["data"]
        payload = json.loads(base64.b64decode(encoded).decode())
        email_address: str = payload["emailAddress"]
        history_id: str = str(payload["historyId"])
    except (KeyError, ValueError) as e:
        log.warning("gmail_webhook_decode_error", error=str(e))
        raise HTTPException(status_code=400, detail="Invalid Pub/Sub payload")

    log.info("gmail_push_received", email_address=email_address, history_id=history_id)

    # Resolve carrier by dispatch email address
    result = await db.execute(
        select(Carrier).where(Carrier.email_address == email_address)
    )
    carrier = result.scalar_one_or_none()
    if carrier is None:
        log.warning("gmail_push_unknown_carrier", email_address=email_address)
        return {"status": "ignored", "reason": "unknown_carrier"}

    if carrier.email_oauth is None:
        log.error("gmail_push_no_oauth", carrier_id=str(carrier.id))
        return {"status": "ignored", "reason": "no_oauth_tokens"}

    # Build email provider
    try:
        provider = get_email_provider(
            email_provider=carrier.email_provider,
            email_oauth=carrier.email_oauth,
            email_config=carrier.email_config,
        )
    except Exception as e:
        err_str = str(e)
        log.error("email_provider_fetch_error", error=err_str, carrier_id=str(carrier.id))
        # Return 200 for expired/revoked tokens — retrying won't fix it and
        # returning 500 causes Pub/Sub to retry endlessly (retry storm).
        if "invalid_grant" in err_str or "Token has been expired" in err_str:
            return {"status": "ignored", "reason": "oauth_token_expired"}
        raise HTTPException(status_code=500, detail="Email provider error")

    # Use Gmail History API to find exactly which threads changed.
    # Fall back to listing 20 recent inbox threads if no prior history ID is stored
    # (first push) or if the History API returns nothing (history gap / expiry).
    oauth_data: dict = dict(carrier.email_oauth) if carrier.email_oauth else {}
    last_history_id: str | None = oauth_data.get("last_history_id")

    thread_metas: list[dict] = []
    if last_history_id:
        thread_metas = provider.list_history(last_history_id)  # type: ignore[attr-defined]

    if not thread_metas:
        try:
            thread_metas = provider.list_recent_threads(max_results=20)
        except Exception as e:
            log.error("email_provider_fetch_error", error=str(e), carrier_id=str(carrier.id))
            raise HTTPException(status_code=500, detail="Email provider error")

    # Persist the new history_id via raw SQL to avoid asyncpg JSONB type-inference
    # issues with statement_cache_size=0 on Supabase pgBouncer.
    try:
        new_oauth = {**oauth_data, "last_history_id": history_id}
        await db.execute(
            text("UPDATE carriers SET email_oauth = CAST(:oauth AS jsonb) WHERE id = CAST(:id AS uuid)"),
            {"oauth": json.dumps(new_oauth), "id": str(carrier.id)},
        )
        await db.commit()
    except Exception as e:
        log.error("history_id_update_failed", error=str(e))
        await db.rollback()

    processed = 0
    for meta in thread_metas:
        thread_id: str = meta.get("id", "")
        if not thread_id:
            continue
        try:
            provider_thread = provider.get_thread(thread_id)
            thread_row, is_new = await _upsert_thread(db, carrier, provider_thread)
            if is_new and thread_row is not None:
                await _run_pipeline(db, carrier, provider, thread_row)
                processed += 1
            await db.commit()
        except Exception as e:
            log.error("pipeline_error", thread_id=thread_id, error=str(e))
            await db.rollback()
            # Rollback expires all ORM objects — refresh carrier so next iteration works
            try:
                await db.refresh(carrier)
            except Exception:
                pass

    await _write_audit(db, carrier, history_id, processed)
    await db.commit()
    log.info("gmail_push_done", processed=processed, carrier_id=str(carrier.id))
    return {"status": "ok", "processed": processed}


# ---------------------------------------------------------------------------
# Pipeline
# ---------------------------------------------------------------------------


async def _run_pipeline(
    db: AsyncSession,
    carrier: Carrier,
    provider: object,
    thread_row: EmailThread,
) -> None:
    """Run ClassifierAgent → InfoAgent/ApprovalQueue → ReplyComposer for one thread."""
    first_msg = await db.execute(
        select(EmailMessage)
        .where(EmailMessage.thread_id == thread_row.id)
        .order_by(EmailMessage.id)
        .limit(1)
    )
    msg = first_msg.scalar_one_or_none()
    if msg is None:
        return

    subject = msg.subject or ""
    body = msg.body_text or ""
    # Fallback: strip HTML tags when plain-text body is missing (e.g. forwarded emails)
    if not body and msg.body_html:
        body = re.sub(r"<[^>]+>", " ", html.unescape(msg.body_html))
        body = re.sub(r"\s+", " ", body).strip()
    carrier_id = str(carrier.id)

    # Step 1 — Classify
    classification = await classify_email(subject=subject, body=body)

    # Never auto-reply to emails forwarded from the carrier's own address.
    # When the dispatcher (e.g. nehmtrucking@gmail.com) forwards a broker email
    # to the dispatch inbox, the "from" is the carrier, not the broker.
    # Auto-replying would send a response back to the dispatcher, not the broker.
    if classification.auto_reply and carrier.email_address:
        from_addr = msg.from_addr or ""
        if carrier.email_address.lower() in from_addr.lower():
            log.info(
                "auto_reply_suppressed_internal_forward",
                thread_id=str(thread_row.id),
                from_addr=from_addr,
            )
            classification = classification.model_copy(update={"auto_reply": False})

    thread_row.intent = classification.intent
    thread_row.classifier_confidence = classification.confidence
    await db.flush()

    log.info(
        "pipeline_classified",
        thread_id=str(thread_row.id),
        intent=classification.intent,
        confidence=classification.confidence,
        auto_reply=classification.auto_reply,
    )

    await _write_audit(
        db, carrier, "classify",
        extra={
            "thread_id": str(thread_row.id),
            "intent": classification.intent,
            "confidence": classification.confidence,
        },
    )

    # Step 2 — Route
    if classification.auto_reply:
        await _handle_auto_reply(db, provider, carrier, carrier_id, thread_row, classification.intent, subject, body)
    else:
        await _handle_approval_queue(db, carrier, carrier_id, thread_row, classification.intent, subject, body)


async def _handle_auto_reply(
    db: AsyncSession,
    provider: object,
    carrier: Carrier,
    carrier_id: str,
    thread_row: EmailThread,
    intent: str,
    subject: str,
    body: str = "",
) -> None:
    """Gather data → compose reply → send via email provider → update thread status."""
    # Gather data
    if intent == "info_request":
        data = await gather_info_request_data(db, carrier_id)
    elif intent == "check_call":
        data = await gather_check_call_data(db, carrier_id)
    else:  # document_request
        data = await gather_document_request_data(db, carrier_id)

    # Compose — pass email body so Gemini drafts a contextual reply
    reply_body = await compose_reply(intent=intent, data=data, thread_subject=subject, email_body=body)

    # Send via email provider
    try:
        sent_message_id = provider.send_reply(  # type: ignore[attr-defined]
            thread_id=thread_row.provider_thread_id,
            to=thread_row.broker_email or "",
            subject=f"Re: {subject}",
            body=reply_body,
        )
        thread_row.status = "auto_replied"
        db.add(EmailMessage(
            thread_id=thread_row.id,
            gmail_message_id=sent_message_id,
            direction="outbound",
            from_addr=carrier.email_address,
            to_addr=thread_row.broker_email,
            subject=f"Re: {subject}",
            body_text=reply_body,
        ))
        log.info("auto_reply_sent", thread_id=str(thread_row.id), intent=intent)
    except Exception as e:
        log.error("auto_reply_send_error", error=str(e), thread_id=str(thread_row.id))
        thread_row.status = "escalated"

    await _write_audit(
        db, carrier, "auto_reply_sent",
        extra={"thread_id": str(thread_row.id), "intent": intent},
    )


async def _handle_approval_queue(
    db: AsyncSession,
    carrier: Carrier,
    carrier_id: str,
    thread_row: EmailThread,
    intent: str,
    subject: str,
    body: str,
) -> None:
    """Route to LoadAgent for load_offer/rate_confirmation; generic stub for others."""
    if intent == "load_offer":
        await handle_load_offer(
            db=db,
            thread_id=str(thread_row.id),
            carrier_id=carrier_id,
            body=body,
            subject=subject,
        )
    elif intent == "rate_confirmation":
        await handle_rate_con(
            db=db,
            thread_id=str(thread_row.id),
            carrier_id=carrier_id,
            body=body,
            subject=subject,
        )
    else:
        # Generic fallback for "other" intent — include the email body so the
        # AI has context to draft something meaningful instead of a generic reply.
        draft = await compose_reply(
            intent="other",
            data={"carrier": {"name": carrier.name or "Dispatch"}},
            thread_subject=subject,
            email_body=body,
        )
        db.add(ApprovalQueue(
            thread_id=thread_row.id,
            draft_reply=draft,
            action_summary=f"Intent: {intent} — requires your review.\nSubject: {subject}",
            context_json={"intent": intent, "subject": subject, "body_preview": body[:500]},
        ))
        thread_row.status = "awaiting_approval"

    log.info("queued_for_approval", thread_id=str(thread_row.id), intent=intent)

    await _notify_operator(carrier, intent, subject, thread_row.broker_email or "")

    # Push to the carrier's operator devices. prune=False keeps this read-only
    # inside the webhook transaction (see Pub/Sub retry-storm gotcha).
    try:
        await notify_devices(
            db,
            carrier.id,
            title="New approval needed",
            body=f"{intent.replace('_', ' ').title()}: {subject[:60]}",
            operator=True,
            data={"type": "approval", "url": "/approvals"},
            prune=False,
        )
    except Exception as e:  # noqa: BLE001 — push must never break the webhook
        log.warning("operator_push_failed", error=str(e))

    await _write_audit(
        db, carrier, "queued_for_approval",
        extra={"thread_id": str(thread_row.id), "intent": intent},
    )


async def _notify_operator(
    carrier: Carrier,
    intent: str,
    subject: str,
    broker_email: str,
) -> None:
    """Send an approval-queue notification email to the carrier's dispatcher.

    Primary recipient: carrier.contact_email (per-carrier dispatcher).
    CC: OPERATOR_NOTIFY_CC env var (comma-separated platform-level watchers, e.g. Oli).
    Silently skipped if RESEND_API_KEY is not configured or no recipients found.
    """
    if not settings.resend_api_key:
        log.warning("operator_notify_skipped", reason="RESEND_API_KEY not set")
        return

    # Primary: carrier's own dispatcher email; fallback to global OPERATOR_EMAIL
    primary = carrier.contact_email or settings.operator_email
    if not primary:
        log.warning("operator_notify_skipped", reason="no dispatcher email on carrier and OPERATOR_EMAIL not set")
        return

    to_list = [primary]
    # Platform-level watchers (Oli + others) — CC on all carriers
    if settings.operator_notify_cc:
        extras = [e.strip() for e in settings.operator_notify_cc.split(",") if e.strip() and e.strip() != primary]
        to_list += extras

    dashboard_url = f"{settings.app_base_url}/approvals"
    intent_label = intent.replace("_", " ").title()

    html_body = f"""
<h2 style="color:#18181b;font-family:sans-serif">New item in approval queue</h2>
<table style="font-family:sans-serif;font-size:14px;border-collapse:collapse">
  <tr><td style="padding:4px 12px 4px 0;color:#71717a">From</td>
      <td style="padding:4px 0"><strong>{broker_email}</strong></td></tr>
  <tr><td style="padding:4px 12px 4px 0;color:#71717a">Subject</td>
      <td style="padding:4px 0">{subject}</td></tr>
  <tr><td style="padding:4px 12px 4px 0;color:#71717a">Intent</td>
      <td style="padding:4px 0">{intent_label}</td></tr>
</table>
<p style="margin-top:20px">
  <a href="{dashboard_url}"
     style="background:#18181b;color:#fff;padding:10px 20px;border-radius:8px;
            text-decoration:none;font-family:sans-serif;font-size:14px;font-weight:600">
    Review &amp; Send
  </a>
</p>
"""
    text_body = (
        f"New item in approval queue\n\n"
        f"From:    {broker_email}\n"
        f"Subject: {subject}\n"
        f"Intent:  {intent_label}\n\n"
        f"Review at: {dashboard_url}\n"
    )

    payload = {
        "from": f"Olink Dispatch <{settings.resend_from_email}>",
        "to": to_list,
        "subject": f"[Action Required] {intent_label}: {subject[:60]}",
        "text": text_body,
        "html": html_body,
    }

    try:
        async with httpx.AsyncClient(timeout=10) as client:
            resp = await client.post(
                "https://api.resend.com/emails",
                json=payload,
                headers={"Authorization": f"Bearer {settings.resend_api_key}"},
            )
        if resp.status_code not in (200, 201):
            log.error("resend_error", status=resp.status_code, body=resp.text[:200])
        else:
            log.info("operator_notified", to=to_list, intent=intent)
    except Exception as e:
        log.error("operator_notify_error", error=str(e))


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


async def _upsert_thread(
    db: AsyncSession,
    carrier: Carrier,
    provider_thread: ProviderThread,
) -> tuple[EmailThread | None, bool]:
    """Upsert thread + messages. Returns (thread_row, is_new)."""
    if not provider_thread.messages:
        return None, False

    result = await db.execute(
        select(EmailThread).where(
            EmailThread.provider_thread_id == provider_thread.provider_thread_id
        )
    )
    existing = result.scalar_one_or_none()

    first_msg = provider_thread.messages[0]
    subject = first_msg.subject
    broker_email = _extract_email(first_msg.from_addr)

    if existing is None:
        thread_row = EmailThread(
            carrier_id=carrier.id,
            provider_thread_id=provider_thread.provider_thread_id,
            broker_email=broker_email,
            subject=subject,
            status="classifying",
        )
        db.add(thread_row)
        await db.flush()
    else:
        thread_row = existing

    for msg in provider_thread.messages:
        msg_result = await db.execute(
            select(EmailMessage).where(
                EmailMessage.gmail_message_id == msg.provider_message_id
            )
        )
        if msg_result.scalar_one_or_none() is not None:
            continue
        db.add(EmailMessage(
            thread_id=thread_row.id,
            gmail_message_id=msg.provider_message_id,
            direction=msg.direction,
            from_addr=msg.from_addr,
            to_addr=msg.to_addr,
            subject=msg.subject,
            body_text=msg.body_text,
            body_html=msg.body_html,
        ))

    await db.flush()
    return thread_row, existing is None


async def _write_audit(
    db: AsyncSession,
    carrier: Carrier,
    action: str,
    extra: dict | None = None,
) -> None:
    db.add(AuditLog(
        carrier_id=carrier.id,
        actor="system",
        action=action,
        entity_type="email_thread",
        entity_id=str(carrier.id),
        log_metadata=extra or {},
    ))


def _extract_email(from_header: str) -> str:
    if "<" in from_header and ">" in from_header:
        return from_header.split("<")[1].rstrip(">").strip()
    return from_header.strip()
