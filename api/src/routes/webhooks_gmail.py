"""Gmail Pub/Sub push webhook.

Google sends a POST here when new messages arrive in the watched inbox.

Week 1: decode notification → fetch thread from Gmail API → store in DB.
Week 2: hand off to DispatchAgent → NoiseFilter → Classifier → sub-agents.

Pub/Sub push format:
    {"message": {"data": "<base64-JSON>", "messageId": "...", "publishTime": "..."},
     "subscription": "projects/.../subscriptions/..."}

Decoded data:
    {"emailAddress": "dispatch@example.com", "historyId": "12345"}
"""

import base64
import json
import uuid

import structlog
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.db.models import AuditLog, Carrier, EmailMessage, EmailThread
from src.db.session import get_db
from src.integrations.email.base import EmailThread as ProviderThread
from src.integrations.email.factory import get_email_provider

log = structlog.get_logger()
router = APIRouter()


@router.post("/gmail")
async def gmail_push(request: Request, db: AsyncSession = Depends(get_db)) -> dict[str, str]:
    """Receive a Pub/Sub push notification from Gmail."""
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

    # Look up carrier by email_address (provider-agnostic column name)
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

    try:
        provider = get_email_provider(
            email_provider=carrier.email_provider,
            email_oauth=carrier.email_oauth,
            email_config=carrier.email_config,
        )
        thread_metas = provider.list_recent_threads(max_results=5)
    except Exception as e:
        log.error("email_provider_fetch_error", error=str(e), carrier_id=str(carrier.id))
        raise HTTPException(status_code=500, detail="Email provider error")

    stored_count = 0
    for meta in thread_metas:
        thread_id: str = meta.get("id", "")
        if not thread_id:
            continue
        try:
            provider_thread = provider.get_thread(thread_id)
            was_new = await _upsert_thread(db, carrier, provider_thread)
            if was_new:
                stored_count += 1
        except Exception as e:
            log.error("thread_upsert_error", thread_id=thread_id, error=str(e))

    log.info("gmail_push_processed", stored_count=stored_count, carrier_id=str(carrier.id))

    db.add(
        AuditLog(
            carrier_id=carrier.id,
            actor="system",
            action="gmail_push_received",
            entity_type="carrier",
            entity_id=str(carrier.id),
            metadata={"history_id": history_id, "stored_threads": stored_count},
        )
    )
    await db.commit()

    # TODO(week-2): enqueue each new thread_id to DispatchAgent via Pub/Sub
    return {"status": "ok", "stored": stored_count}


async def _upsert_thread(
    db: AsyncSession,
    carrier: Carrier,
    provider_thread: ProviderThread,
) -> bool:
    """Upsert a provider-normalised EmailThread into DB. Returns True if newly created."""
    if not provider_thread.messages:
        return False

    result = await db.execute(
        select(EmailThread).where(
            EmailThread.provider_thread_id == provider_thread.provider_thread_id
        )
    )
    existing = result.scalar_one_or_none()

    first_msg = provider_thread.messages[0]
    broker_email = _extract_email(first_msg.from_addr)
    subject = first_msg.subject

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

        db.add(
            EmailMessage(
                thread_id=thread_row.id,
                gmail_message_id=msg.provider_message_id,
                direction=msg.direction,
                from_addr=msg.from_addr,
                to_addr=msg.to_addr,
                subject=msg.subject,
                body_text=msg.body_text,
                body_html=msg.body_html,
            )
        )

    await db.commit()
    return existing is None


def _extract_email(from_header: str) -> str:
    if "<" in from_header and ">" in from_header:
        return from_header.split("<")[1].rstrip(">").strip()
    return from_header.strip()
