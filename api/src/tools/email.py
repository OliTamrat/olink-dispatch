"""Tools: draft_email_reply, send_email_reply, queue_for_approval, escalate_to_human."""

import uuid
from typing import Any

import structlog
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.db.models import ApprovalQueue, AuditLog, EmailThread

log = structlog.get_logger()

# Intents allowed to auto-send without operator approval.
AUTO_SEND_ALLOWLIST = {"info_request", "check_call", "document_request"}


async def draft_email_reply(
    db: AsyncSession,
    thread_id: str,
    intent: str,
    content: str,
) -> str:
    """Store a draft reply in approval_queue. Returns the draft (approval_queue) row ID."""
    draft = ApprovalQueue(
        thread_id=uuid.UUID(thread_id),
        draft_reply=content,
        action_summary=f"Auto-draft for intent={intent}",
        context_json={"intent": intent},
    )
    db.add(draft)
    await db.commit()
    await db.refresh(draft)
    return str(draft.id)


async def send_email_reply(
    db: AsyncSession,
    draft_id: str,
    carrier_id: str,
    actor: str = "agent",
) -> bool:
    """Send a previously drafted reply via Gmail API.

    Only allowed for AUTO_SEND_ALLOWLIST intents — raises if intent not in allowlist.
    Week 2 implementation: Gmail send call is a stub.
    """
    result = await db.execute(
        select(ApprovalQueue).where(ApprovalQueue.id == uuid.UUID(draft_id))
    )
    draft = result.scalar_one_or_none()
    if draft is None:
        return False

    intent = (draft.context_json or {}).get("intent", "")
    if intent not in AUTO_SEND_ALLOWLIST:
        raise ValueError(
            f"Intent '{intent}' is not in the auto-send allowlist. Use queue_for_approval."
        )

    # TODO(week-2): call integrations.gmail.send_message(...)
    log.info("email_send_stub", draft_id=draft_id, intent=intent)

    # Audit
    db.add(
        AuditLog(
            carrier_id=uuid.UUID(carrier_id),
            actor=actor,
            action="send_email_reply",
            entity_type="approval_queue",
            entity_id=draft_id,
            metadata={"intent": intent},
        )
    )
    await db.commit()
    return True


async def queue_for_approval(
    db: AsyncSession,
    draft_id: str,
    action_summary: str,
    reason: str,
    carrier_id: str,
) -> str:
    """Mark a draft as awaiting operator approval. Returns the draft_id."""
    result = await db.execute(
        select(ApprovalQueue).where(ApprovalQueue.id == uuid.UUID(draft_id))
    )
    draft = result.scalar_one_or_none()
    if draft is None:
        raise ValueError(f"Draft {draft_id} not found")

    draft.action_summary = action_summary
    draft.context_json = {**(draft.context_json or {}), "queue_reason": reason}

    thread_result = await db.execute(
        select(EmailThread).where(EmailThread.id == draft.thread_id)
    )
    thread = thread_result.scalar_one_or_none()
    if thread:
        thread.status = "awaiting_approval"

    db.add(
        AuditLog(
            carrier_id=uuid.UUID(carrier_id),
            actor="agent",
            action="queue_for_approval",
            entity_type="approval_queue",
            entity_id=draft_id,
            metadata={"reason": reason},
        )
    )
    await db.commit()
    return draft_id


async def escalate_to_human(
    db: AsyncSession,
    thread_id: str,
    reason: str,
    carrier_id: str,
) -> bool:
    """Mark thread as escalated and SMS the operator. Returns True on success."""
    result = await db.execute(
        select(EmailThread).where(EmailThread.id == uuid.UUID(thread_id))
    )
    thread = result.scalar_one_or_none()
    if thread is None:
        return False

    thread.status = "escalated"
    db.add(
        AuditLog(
            carrier_id=uuid.UUID(carrier_id),
            actor="agent",
            action="escalate_to_human",
            entity_type="email_thread",
            entity_id=thread_id,
            metadata={"reason": reason},
        )
    )
    await db.commit()

    # TODO(week-2): call integrations.twilio_sms.send to operator phone
    log.info("escalate_to_human_stub", thread_id=thread_id, reason=reason)
    return True
