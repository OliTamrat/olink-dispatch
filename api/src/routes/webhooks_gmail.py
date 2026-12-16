"""Gmail Pub/Sub push webhook — full dispatch pipeline.

Flow:
  1. Pub/Sub push -> decode notification -> fetch thread from Gmail API -> upsert DB
  2. ClassifierAgent -> intent + confidence + auto_reply flag
  3. Sender verification: check broker domain, SPF/DKIM/DMARC, verification status
  4a. Auto-reply intents (info_request, check_call, document_request):
       Only if sender is verified + no sensitive fields requested.
       InfoAgent gathers data -> ReplyComposerAgent drafts reply -> send via Gmail
  4b. All other intents, or unverified/blocked/spoofed senders:
       Save draft to approval_queue -> notify operator by email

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
from contextvars import ContextVar
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from typing import Any

import httpx
import structlog
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession
from structlog.contextvars import bind_contextvars

from src.agents.classifier import classify_email, get_auto_reply_intents
from src.agents.info_agent import (
    GatherResult,
    gather_check_call_data,
    gather_document_request_data,
    gather_info_request_data,
)
from src.agents.load_agent import handle_load_offer, handle_rate_con
from src.agents.reply_composer import compose_reply, compose_reply_with_validation
from src.config import settings
from src.db.models import (
    AgentAction,
    ApprovalQueue,
    AuditLog,
    Carrier,
    EmailMessage,
    EmailThread,
    FailedEmail,
    User,
    UserRole,
)
from src.db.session import get_db, set_tenant_id
from src.integrations.email.base import EmailThread as ProviderThread
from src.integrations.email.factory import get_email_provider
from src.integrations.push import notify_devices
from src.services.broker_verify import (
    BrokerVerification,
    should_allow_auto_reply,
    verify_sender,
)
from src.services.encryption import encrypt_json
from src.services.fraud_inbox import CarrierFraudContext, scan_new_messages
from src.services.fraud_inbox import apply_flags as apply_fraud_flags
from src.services.fraud_inbox import load_context as load_fraud_context
from src.services.fraud_shield import summary_line
from src.services.rate_con_reader import pdf_candidates
from src.services.rate_con_reader import process_message as read_rate_cons
from src.services.relevance import assess
from src.services.subscription import access_blocked

log = structlog.get_logger()
router = APIRouter()

# Set while the pipeline runs on a thread whose first email carries a PDF: a
# rate confirmation there is read from the file after the pipeline, so the
# body-only reader must not queue a second, emptier copy of it.
_defer_rate_con: ContextVar[bool] = ContextVar("_defer_rate_con", default=False)


# ---------------------------------------------------------------------------
# Webhook entry point
# ---------------------------------------------------------------------------


async def _carrier_for_mailbox(
    db: AsyncSession, email_address: str
) -> tuple[Carrier | None, str]:
    """The one carrier whose Gmail this push is about, or (None, why not).

    Matched without regard to case. New addresses are unique per carrier
    (services/carrier_email.py), but rows saved before that check may share
    one: then only a carrier with a Gmail sign-in can be the mailbox's owner,
    and if that is still more than one, the push is logged and skipped rather
    than guessed.
    """
    wanted = email_address.strip().lower()
    rows = (
        await db.execute(
            select(Carrier).where(func.lower(func.trim(Carrier.email_address)) == wanted)
        )
    ).scalars().all()
    if not rows:
        log.warning("gmail_push_unknown_carrier", email_address=email_address)
        return None, "unknown_carrier"
    if len(rows) == 1:
        return rows[0], ""
    signed_in = [
        c for c in rows
        if c.email_oauth is not None and (c.email_provider or "gmail") == "gmail"
    ]
    if len(signed_in) == 1:
        return signed_in[0], ""
    log.error(
        "gmail_push_ambiguous_carrier",
        email_address=email_address,
        carrier_ids=[str(c.id) for c in rows],
    )
    return None, "ambiguous_carrier"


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

    carrier, reason = await _carrier_for_mailbox(db, email_address)
    if carrier is None:
        # Acknowledge: Pub/Sub retries anything that isn't a 2xx, forever.
        return {"status": "ignored", "reason": reason}

    # Phase 7: set RLS tenant context for this non-JWT code path
    await set_tenant_id(db, carrier.id)

    if carrier.email_oauth is None:
        log.error("gmail_push_no_oauth", carrier_id=str(carrier.id))
        return {"status": "ignored", "reason": "no_oauth_tokens"}

    # The carrier moved its inbox to another mailbox; an old Gmail watch may still push.
    if (carrier.email_provider or "gmail") != "gmail":
        log.info("gmail_push_ignored_other_mailbox", carrier_id=str(carrier.id))
        return {"status": "ignored", "reason": "mailbox_not_gmail"}

    # A locked account (trial or plan ended, ADR-0018) gets no AI processing.
    # Advance the stored history id so renewing doesn't replay — and auto-reply
    # to — every broker email that arrived while the account was paused.
    if access_blocked(carrier.subscription_enforced, carrier.subscription_status):
        await _save_history_id(db, carrier, history_id)
        log.info("gmail_push_skipped_locked", carrier_id=str(carrier.id))
        return {"status": "ignored", "reason": "subscription_inactive"}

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

    await _save_history_id(db, carrier, history_id)

    processed = await process_threads(db, carrier, provider, thread_metas)

    await _write_audit(db, carrier, history_id, processed)
    await db.commit()
    log.info("gmail_push_done", processed=processed, carrier_id=str(carrier.id))
    return {"status": "ok", "processed": processed}


async def process_threads(
    db: AsyncSession,
    carrier: Carrier,
    provider: object,
    thread_metas: list[dict[str, Any]],
) -> int:
    """Store and process each changed thread; returns how many new threads ran the pipeline.

    Shared by the Gmail push webhook and the mailbox poll (IMAP, Outlook).
    """
    processed = 0
    fraud_ctx: CarrierFraudContext | None = None
    for meta in thread_metas:
        thread_id: str = meta.get("id", "")
        if not thread_id:
            continue
        try:
            provider_thread = provider.get_thread(thread_id)
            thread_row, is_new, new_ids = await _upsert_thread(db, carrier, provider_thread)
            first = provider_thread.messages[0] if provider_thread.messages else None
            pdf_on_first = bool(first is not None and pdf_candidates(first))
            # Fraud shield: check every email new to us before anything can reply.
            new_flags: list[dict[str, Any]] = []
            if thread_row is not None and new_ids:
                if fraud_ctx is None:
                    fraud_ctx = await load_fraud_context(db, carrier)
                new_flags = scan_new_messages(
                    fraud_ctx, thread_row, provider_thread.messages, new_ids
                )
            if is_new and thread_row is not None:
                # Pass the first inbound message's headers for sender verification
                first_inbound_headers = _get_first_inbound_headers(provider_thread)
                token = _defer_rate_con.set(pdf_on_first)
                try:
                    await _run_pipeline(db, carrier, provider, thread_row, first_inbound_headers)
                finally:
                    _defer_rate_con.reset(token)
                processed += 1
            if thread_row is not None:
                await _read_rate_con_pdfs(
                    db, carrier, provider, thread_row, provider_thread, new_ids,
                    body_fallback=is_new and pdf_on_first,
                )
            if thread_row is not None and new_flags and fraud_ctx is not None:
                await _apply_fraud_flags(db, carrier, fraud_ctx, thread_row, provider_thread, new_flags)
            await db.commit()
        except Exception as e:
            log.error("pipeline_error", thread_id=thread_id, error=str(e))
            await db.rollback()
            # Rollback expires all ORM objects — refresh carrier so next iteration works
            try:
                await db.refresh(carrier)
            except Exception:
                pass
            # --- Dead-letter handling (Phase 4) ---
            await _handle_pipeline_failure(db, carrier, thread_id, e)
            try:
                await db.commit()
            except Exception:
                await db.rollback()
    return processed


def _get_first_inbound_headers(provider_thread: ProviderThread) -> dict[str, str]:
    """Extract headers from the first inbound message in a thread."""
    for msg in provider_thread.messages:
        if msg.direction == "inbound" and msg.headers:
            return msg.headers
    # Fallback: return headers from first message regardless of direction
    if provider_thread.messages and provider_thread.messages[0].headers:
        return provider_thread.messages[0].headers
    return {}


# ---------------------------------------------------------------------------
# Pipeline
# ---------------------------------------------------------------------------


async def _save_history_id(db: AsyncSession, carrier: Carrier, history_id: str) -> None:
    """Persist the new Gmail history id via raw SQL to avoid asyncpg JSONB
    type-inference issues with statement_cache_size=0 on Supabase pgBouncer."""
    oauth_data: dict[str, Any] = dict(carrier.email_oauth) if carrier.email_oauth else {}
    try:
        new_oauth = {**oauth_data, "last_history_id": history_id}
        encrypted = encrypt_json(new_oauth)
        await db.execute(
            text(
                "UPDATE carriers SET email_oauth = CAST(:oauth AS jsonb), "
                "email_oauth_encrypted = :encrypted "
                "WHERE id = CAST(:id AS uuid)"
            ),
            {"oauth": json.dumps(new_oauth), "encrypted": encrypted, "id": str(carrier.id)},
        )
        await db.commit()
    except Exception as e:
        log.error("history_id_update_failed", error=str(e))
        await db.rollback()


async def _run_pipeline(
    db: AsyncSession,
    carrier: Carrier,
    provider: object,
    thread_row: EmailThread,
    gmail_headers: dict[str, str] | None = None,
) -> None:
    """Run ClassifierAgent -> SenderVerification -> InfoAgent/ApprovalQueue -> ReplyComposer for one thread."""
    # Phase 8: generate per-email trace_id and bind pipeline context to structlog
    pipeline_trace_id = str(uuid.uuid4())
    bind_contextvars(
        trace_id=pipeline_trace_id,
        carrier_id=str(carrier.id),
        thread_id=str(thread_row.id),
        provider_thread_id=thread_row.provider_thread_id,
    )

    first_msg = await db.execute(
        select(EmailMessage)
        .where(EmailMessage.thread_id == thread_row.id)
        .order_by(EmailMessage.id)
        .limit(1)
    )
    msg = first_msg.scalar_one_or_none()
    if msg is None:
        return

    # Bind message_id to context now that we have it
    bind_contextvars(message_id=str(msg.id))

    # --- Idempotency guard (Phase 4) ---
    # If this message has already been fully processed, skip it.
    if msg.processing_status in ("done", "replied", "queued"):
        log.info(
            "pipeline_skipped_already_processed",
            processing_status=msg.processing_status,
        )
        return

    # Increment processing attempt counter
    msg.processing_attempts = (msg.processing_attempts or 0) + 1
    await db.flush()

    subject = msg.subject or ""
    body = msg.body_text or ""
    # Fallback: strip HTML tags when plain-text body is missing (e.g. forwarded emails)
    if not body and msg.body_html:
        body = re.sub(r"<[^>]+>", " ", html.unescape(msg.body_html))
        body = re.sub(r"\s+", " ", body).strip()
    carrier_id = str(carrier.id)
    from_addr = msg.from_addr or ""

    # Step 0 — Is this dispatch work at all?
    #
    # The Gmail watch subscribes to the whole INBOX, which is right for a
    # dedicated dispatch mailbox and catastrophic for a general one: a mailbox
    # wired up for testing put 990 Coinbase receipts, Indeed alerts, Medium
    # digests and USPS notices through the classifier and the reply agent, and
    # queued a drafted reply to every one for a human to reject by hand. The
    # agent addressed Resend's founder as "Dear Zeno". Nothing unsafe was ever
    # sent — the auto-reply confidence gate held — but the queue was unusable
    # and every message cost a model call.
    #
    # This runs before classification so junk costs nothing, and it biases
    # toward letting mail through: a missed broker is a lost load.
    verdict = assess(subject, body, from_addr)
    if not verdict.relevant:
        thread_row.status = "ignored"
        msg.processing_status = "done"
        await db.flush()
        log.info(
            "pipeline_skipped_not_freight",
            thread_id=str(thread_row.id),
            rule=verdict.rule,
            reason=verdict.reason,
            from_addr=from_addr,
        )
        await _write_audit(
            db, carrier, "ignore_not_freight",
            extra={
                "thread_id": str(thread_row.id),
                "rule": verdict.rule,
                "reason": verdict.reason,
                "subject": subject[:200],
            },
        )
        return

    # Step 1 — Classify
    classification = await classify_email(subject=subject, body=body)

    # Phase 7: re-evaluate auto_reply using per-tenant intent allowlist
    tenant_intents = get_auto_reply_intents(carrier)
    tenant_auto_reply = classification.intent in tenant_intents
    if tenant_auto_reply != classification.auto_reply:
        classification = classification.model_copy(update={"auto_reply": tenant_auto_reply})

    # Never auto-reply to a message the carrier sent themselves. When a
    # dispatcher forwards a broker email into the dispatch inbox, the "from" is
    # the carrier, so replying answers the dispatcher instead of the broker.
    #
    # This used to compare against carrier.email_address alone — the connected
    # mailbox. The pilot connects nehm332@gmail.com but its dispatcher forwards
    # from nehmtrucking@gmail.com, the operator login, which the check could
    # never match: the comment named that very address as the example while the
    # code was blind to it, and a forward was auto-replied in production.
    # Every address the carrier is known by counts as internal.
    if classification.auto_reply:
        internal_addresses = {
            addr.lower()
            for addr in (carrier.email_address, carrier.contact_email)
            if addr
        }
        # The operator logins too: the dispatcher forwards from the account they
        # sign in with, which is often not the connected mailbox. Only queried
        # when a reply would actually be sent, so ordinary mail costs nothing.
        operator_emails = await db.execute(
            select(User.email)
            .join(UserRole, UserRole.user_id == User.id)
            .where(UserRole.carrier_id == carrier.id)
        )
        internal_addresses |= {e.lower() for (e,) in operator_emails.all() if e}

        sender = from_addr.lower()
        if any(addr in sender for addr in internal_addresses):
            log.info(
                "auto_reply_suppressed_internal_forward",
                thread_id=str(thread_row.id),
                from_addr=from_addr,
            )
            classification = classification.model_copy(update={"auto_reply": False})

    thread_row.intent = classification.intent
    thread_row.classifier_confidence = classification.confidence
    # Update processing status after classification (Phase 4 state machine)
    msg.processing_status = "classified"
    await db.flush()

    # Phase 8: bind intent to structlog context after classification
    bind_contextvars(intent=classification.intent)

    log.info(
        "pipeline_classified",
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

    # Step 2 — Sender verification (Phase 1 trust hardening)
    verification = await verify_sender(
        db=db,
        carrier_id=carrier_id,
        from_email=from_addr,
        gmail_headers=gmail_headers or {},
    )

    log.info(
        "pipeline_sender_verified",
        thread_id=str(thread_row.id),
        verification_status=verification.status,
        domain=verification.domain,
        is_new_sender=verification.is_new_sender,
        spf=verification.spf_pass,
        dkim=verification.dkim_pass,
        dmarc=verification.dmarc_pass,
    )

    await _write_audit(
        db, carrier, "sender_verification",
        extra={
            "thread_id": str(thread_row.id),
            "verification_status": verification.status,
            "domain": verification.domain,
            "is_new_sender": verification.is_new_sender,
            "spf_pass": verification.spf_pass,
            "dkim_pass": verification.dkim_pass,
            "dmarc_pass": verification.dmarc_pass,
            "broker_id": str(verification.broker_id) if verification.broker_id else None,
        },
    )

    # Step 3 — Confidence threshold gate (Phase 2 trust hardening)
    confidence_threshold = getattr(carrier, "agent_confidence_threshold", 0.85)
    confidence_too_low = classification.confidence < confidence_threshold

    if confidence_too_low and classification.auto_reply:
        log.info(
            "auto_reply_blocked_low_confidence",
            thread_id=str(thread_row.id),
            confidence=classification.confidence,
            threshold=confidence_threshold,
        )
        await _handle_approval_queue(
            db, carrier, carrier_id, thread_row,
            classification.intent, subject, body,
            verification_note=(
                f"Low confidence ({classification.confidence:.2f} < "
                f"threshold {confidence_threshold:.2f}) — escalated for review"
            ),
        )
        # Log agent action: escalated due to low confidence
        await _log_agent_action(
            db, carrier, thread_row, msg,
            intent=classification.intent,
            confidence=classification.confidence,
            action="escalated",
            verification_status=verification.status,
            outbound_body=None,
            fields_sent=None,
        )
        msg.processing_status = "queued"
        return

    # Step 3b — Fraud shield: a thread with any fraud warning never gets an
    # automatic reply, whatever the sender verification or strictness says.
    if classification.auto_reply and thread_row.risk_flags:
        fraud_note = summary_line(thread_row.risk_flags)
        log.warning(
            "auto_reply_blocked_by_fraud_shield",
            thread_id=str(thread_row.id),
            codes=sorted({str(f.get("code")) for f in thread_row.risk_flags}),
        )
        await _handle_approval_queue(
            db, carrier, carrier_id, thread_row,
            classification.intent, subject, body,
            verification_note=fraud_note,
        )
        await _log_agent_action(
            db, carrier, thread_row, msg,
            intent=classification.intent,
            confidence=classification.confidence,
            action="escalated",
            verification_status=verification.status,
            outbound_body=None,
            fields_sent=None,
        )
        msg.processing_status = "queued"
        return

    # Step 4 — Route decision: gate auto-reply based on verification
    if classification.auto_reply and should_allow_auto_reply(verification, carrier):
        # --- Thread awareness check (Phase 4) ---
        # Before auto-replying, check if we already auto-replied with the same
        # intent in this thread. If so, escalate instead of double-replying.
        duplicate_reply = await _check_thread_duplicate_reply(
            db, thread_row.id, classification.intent,
        )
        if duplicate_reply:
            log.info(
                "auto_reply_blocked_thread_duplicate",
                thread_id=str(thread_row.id),
                intent=classification.intent,
            )
            await _handle_approval_queue(
                db, carrier, carrier_id, thread_row,
                classification.intent, subject, body,
                verification_note=(
                    "Repeat request in thread — previous auto-reply already "
                    f"sent for intent '{classification.intent}'"
                ),
            )
            await _log_agent_action(
                db, carrier, thread_row, msg,
                intent=classification.intent,
                confidence=classification.confidence,
                action="escalated",
                verification_status=verification.status,
                outbound_body=None,
                fields_sent=None,
            )
            msg.processing_status = "queued"
            return

        # Determine broker tier for field filtering
        broker_tier = "verified" if verification.status == "verified" else "unverified"
        await _handle_auto_reply(
            db, provider, carrier, carrier_id, thread_row,
            classification.intent, subject, body,
            broker_tier=broker_tier,
            verification=verification,
            msg=msg,
        )
    elif classification.auto_reply and not should_allow_auto_reply(verification, carrier):
        # Classifier wanted auto-reply but verification blocks it
        override_reason = _get_verification_override_reason(verification)
        log.info(
            "auto_reply_blocked_by_verification",
            thread_id=str(thread_row.id),
            verification_status=verification.status,
            reason=override_reason,
        )
        await _handle_approval_queue(
            db, carrier, carrier_id, thread_row,
            classification.intent, subject, body,
            verification_note=override_reason,
        )
        # Log agent action: escalated due to verification failure
        await _log_agent_action(
            db, carrier, thread_row, msg,
            intent=classification.intent,
            confidence=classification.confidence,
            action="escalated",
            verification_status=verification.status,
            outbound_body=None,
            fields_sent=None,
        )
        msg.processing_status = "queued"
    else:
        await _handle_approval_queue(
            db, carrier, carrier_id, thread_row,
            classification.intent, subject, body,
        )
        # Log agent action: drafted for approval
        await _log_agent_action(
            db, carrier, thread_row, msg,
            intent=classification.intent,
            confidence=classification.confidence,
            action="drafted",
            verification_status=verification.status,
            outbound_body=None,
            fields_sent=None,
        )
        msg.processing_status = "queued"


def _get_verification_override_reason(verification: BrokerVerification) -> str:
    """Build a human-readable reason for why auto-reply was blocked."""
    if verification.status == "spoofed":
        failures = []
        if not verification.spf_pass:
            failures.append("SPF")
        if not verification.dkim_pass:
            failures.append("DKIM")
        if not verification.dmarc_pass:
            failures.append("DMARC")
        return f"SPF/DKIM failure — possible spoofing ({', '.join(failures)} failed)"
    elif verification.status == "blocked":
        return f"Blocked broker — {verification.reason}"
    elif verification.is_new_sender:
        return f"New broker domain ({verification.domain}) — verify before auto-replying"
    else:
        return verification.reason


async def _handle_auto_reply(
    db: AsyncSession,
    provider: object,
    carrier: Carrier,
    carrier_id: str,
    thread_row: EmailThread,
    intent: str,
    subject: str,
    body: str = "",
    broker_tier: str = "unverified",
    verification: BrokerVerification | None = None,
    msg: EmailMessage | None = None,
) -> None:
    """Gather data -> compose reply -> validate -> send via email provider -> update thread status.

    If the gather function detects that never_auto fields (W9/EIN/banking) were
    requested, the email is redirected to the approval queue instead of auto-replying.
    If post-generation validation fails (hallucinated tokens), routes to approval queue.
    """
    import time as _time

    t0 = _time.monotonic()

    # Gather data with sensitivity tiering
    gather_result: GatherResult
    if intent == "info_request":
        gather_result = await gather_info_request_data(
            db, carrier_id, broker_tier=broker_tier, email_body=body,
        )
    elif intent == "check_call":
        gather_result = await gather_check_call_data(
            db, carrier_id, broker_tier=broker_tier, email_body=body,
        )
    else:  # document_request
        gather_result = await gather_document_request_data(
            db, carrier_id, broker_tier=broker_tier, email_body=body,
        )

    # If sensitive fields were requested, redirect to approval queue
    if gather_result.force_approval:
        log.info(
            "auto_reply_blocked_sensitive_fields",
            thread_id=str(thread_row.id),
            reason=gather_result.force_approval_reason,
        )
        await _handle_approval_queue(
            db, carrier, carrier_id, thread_row, intent, subject, body,
            verification_note=gather_result.force_approval_reason,
        )
        # Log agent action: suppressed due to sensitive fields
        await _log_agent_action(
            db, carrier, thread_row, msg,
            intent=intent,
            confidence=thread_row.classifier_confidence,
            action="suppressed",
            verification_status=verification.status if verification else None,
            outbound_body=None,
            fields_sent=list(gather_result.data.keys()) if gather_result.data else None,
            latency_ms=int((_time.monotonic() - t0) * 1000),
        )
        # Phase 4: mark as queued (routed to approval)
        if msg is not None:
            msg.processing_status = "queued"
        return

    data = gather_result.data

    # Compose with validation — pass email body so Gemini drafts a contextual reply
    compose_result = await compose_reply_with_validation(
        intent=intent, data=data, thread_subject=subject, email_body=body,
    )
    reply_body = compose_result.reply_text
    latency_ms = int((_time.monotonic() - t0) * 1000)

    # Post-generation validation: if hallucinated tokens detected, route to approval
    if compose_result.validation and not compose_result.validation.valid:
        mismatched = [t["value"] for t in compose_result.validation.mismatched_tokens]
        mismatch_note = f"Reply validation failed — hallucinated tokens: {', '.join(mismatched)}"
        log.warning(
            "auto_reply_blocked_validation",
            thread_id=str(thread_row.id),
            mismatched_tokens=mismatched,
        )
        await _handle_approval_queue(
            db, carrier, carrier_id, thread_row, intent, subject, body,
            verification_note=mismatch_note,
        )
        # Log agent action: escalated due to validation failure
        await _log_agent_action(
            db, carrier, thread_row, msg,
            intent=intent,
            confidence=thread_row.classifier_confidence,
            action="escalated",
            verification_status=verification.status if verification else None,
            outbound_body=reply_body,
            fields_sent=list(data.keys()) if data else None,
            latency_ms=latency_ms,
        )
        # Phase 4: mark as queued (routed to approval)
        if msg is not None:
            msg.processing_status = "queued"
        return

    # Send via email provider
    fields_sent = list(data.keys()) if data else None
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

        # Log agent action: auto_reply sent successfully
        await _log_agent_action(
            db, carrier, thread_row, msg,
            intent=intent,
            confidence=thread_row.classifier_confidence,
            action="auto_reply",
            verification_status=verification.status if verification else None,
            outbound_body=reply_body,
            fields_sent=fields_sent,
            latency_ms=latency_ms,
        )
        # Phase 4: mark message as replied
        if msg is not None:
            msg.processing_status = "replied"
    except Exception as e:
        log.error("auto_reply_send_error", error=str(e), thread_id=str(thread_row.id))
        thread_row.status = "escalated"

        # Log agent action: escalated due to send failure
        await _log_agent_action(
            db, carrier, thread_row, msg,
            intent=intent,
            confidence=thread_row.classifier_confidence,
            action="escalated",
            verification_status=verification.status if verification else None,
            outbound_body=reply_body,
            fields_sent=fields_sent,
            latency_ms=latency_ms,
        )
        # Phase 4: mark as queued (escalated to approval)
        if msg is not None:
            msg.processing_status = "queued"

    await _write_audit(
        db, carrier, "auto_reply_sent",
        extra={"thread_id": str(thread_row.id), "intent": intent, "broker_tier": broker_tier},
    )


async def _handle_approval_queue(
    db: AsyncSession,
    carrier: Carrier,
    carrier_id: str,
    thread_row: EmailThread,
    intent: str,
    subject: str,
    body: str,
    verification_note: str = "",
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
    elif intent == "rate_confirmation" and _defer_rate_con.get():
        # Read from the attached PDF right after the pipeline (_read_rate_con_pdfs),
        # which queues and announces it. Falls back to the body if no PDF is one.
        log.info("rate_con_deferred_to_pdf", thread_id=str(thread_row.id))
        return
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
        # Build action summary with verification note if present
        summary = f"Intent: {intent} — requires your review.\nSubject: {subject}"
        if verification_note:
            summary = f"[SECURITY] {verification_note}\n{summary}"

        db.add(ApprovalQueue(
            thread_id=thread_row.id,
            draft_reply=draft,
            action_summary=summary,
            context_json={
                "intent": intent,
                "subject": subject,
                "body_preview": body[:500],
                "verification_note": verification_note or None,
            },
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
        extra={
            "thread_id": str(thread_row.id),
            "intent": intent,
            "verification_note": verification_note or None,
        },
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
    # The sender and subject are written by whoever emailed the carrier, so they
    # are escaped for the HTML part and kept to one line for the subject.
    one_line_subject = " ".join(subject.split())
    h_from = html.escape(broker_email)
    h_subject = html.escape(one_line_subject)
    h_intent = html.escape(intent_label)
    h_url = html.escape(dashboard_url, quote=True)

    html_body = f"""
<h2 style="color:#18181b;font-family:sans-serif">New item in approval queue</h2>
<table style="font-family:sans-serif;font-size:14px;border-collapse:collapse">
  <tr><td style="padding:4px 12px 4px 0;color:#71717a">From</td>
      <td style="padding:4px 0"><strong>{h_from}</strong></td></tr>
  <tr><td style="padding:4px 12px 4px 0;color:#71717a">Subject</td>
      <td style="padding:4px 0">{h_subject}</td></tr>
  <tr><td style="padding:4px 12px 4px 0;color:#71717a">Intent</td>
      <td style="padding:4px 0">{h_intent}</td></tr>
</table>
<p style="margin-top:20px">
  <a href="{h_url}"
     style="background:#18181b;color:#fff;padding:10px 20px;border-radius:8px;
            text-decoration:none;font-family:sans-serif;font-size:14px;font-weight:600">
    Review &amp; Send
  </a>
</p>
"""
    text_body = (
        f"New item in approval queue\n\n"
        f"From:    {broker_email}\n"
        f"Subject: {one_line_subject}\n"
        f"Intent:  {intent_label}\n\n"
        f"Review at: {dashboard_url}\n"
    )

    payload = {
        "from": f"Olink Dispatch <{settings.resend_from_email}>",
        "to": to_list,
        "subject": f"[Action Required] {intent_label}: {one_line_subject[:60]}",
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



def _parse_sent_at(raw: str | None) -> datetime | None:
    """The Date header as a naive UTC datetime, or None if unusable.

    The Gmail provider has always read this header, but the row was inserted
    without it, so 1,042 of 1,044 stored messages carry no timestamp at all.
    Every time-based figure downstream inherited that: median reply latency
    could only ever report 0 ms, which the Analytics panel then displayed as a
    measurement.

    Naive UTC because every datetime column in this schema is timezone-naive —
    binding an aware value raises in asyncpg. See tests/test_naive_datetimes.py.
    """
    if not raw:
        return None
    try:
        parsed = parsedate_to_datetime(raw)
    except (TypeError, ValueError):
        return None
    if parsed is None:
        return None
    if parsed.tzinfo is not None:
        parsed = parsed.astimezone(UTC).replace(tzinfo=None)
    return parsed


async def _upsert_thread(
    db: AsyncSession,
    carrier: Carrier,
    provider_thread: ProviderThread,
) -> tuple[EmailThread | None, bool, set[str]]:
    """Upsert thread + messages. Returns (thread_row, is_new, ids of messages new to us)."""
    if not provider_thread.messages:
        return None, False, set()

    # Provider thread ids are unique only within one mailbox, so per carrier.
    result = await db.execute(
        select(EmailThread).where(
            EmailThread.carrier_id == carrier.id,
            EmailThread.provider_thread_id == provider_thread.provider_thread_id,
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

    new_ids: set[str] = set()
    for msg in provider_thread.messages:
        # Idempotent insert: ON CONFLICT (thread_id, gmail_message_id) DO NOTHING
        # This prevents duplicate messages from Pub/Sub at-least-once delivery.
        # The thread row is this carrier's, so the same provider message id in
        # another carrier's mailbox is a separate row, never a conflict.
        from sqlalchemy.dialects.postgresql import insert as pg_insert

        stmt = pg_insert(EmailMessage.__table__).values(
            id=uuid.uuid4(),
            thread_id=thread_row.id,
            gmail_message_id=msg.provider_message_id,
            direction=msg.direction,
            from_addr=msg.from_addr,
            to_addr=msg.to_addr,
            subject=msg.subject,
            body_text=msg.body_text,
            body_html=msg.body_html,
            sent_at=_parse_sent_at(msg.sent_at),
            processing_status="received",
            processing_attempts=0,
        ).on_conflict_do_nothing(index_elements=["thread_id", "gmail_message_id"]).returning(
            EmailMessage.__table__.c.gmail_message_id
        )
        inserted = (await db.execute(stmt)).scalar_one_or_none()
        if inserted:
            new_ids.add(inserted)

    await db.flush()
    return thread_row, existing is None, new_ids


async def _read_rate_con_pdfs(
    db: AsyncSession,
    carrier: Carrier,
    provider: object,
    thread_row: EmailThread,
    provider_thread: ProviderThread,
    new_ids: set[str],
    body_fallback: bool = False,
) -> None:
    """Read PDF rate confirmations on emails new to us, in new and old threads alike.

    Most rate cons arrive as a reply in a thread already open, which the
    classifier pipeline (new threads only) never sees. Only emails first seen in
    this push are read, so a file is never paid for twice.
    """
    if thread_row.status == "ignored":
        return
    queued = []
    for msg in provider_thread.messages:
        if msg.provider_message_id not in new_ids or not pdf_candidates(msg):
            continue
        queued += await read_rate_cons(db, carrier, provider, thread_row, msg)

    if queued:
        await _announce_rate_cons(db, carrier, thread_row, len(queued))
    elif body_fallback and thread_row.intent == "rate_confirmation":
        # The classifier saw a rate con but no attached PDF was one: read the body.
        first = await db.execute(
            select(EmailMessage)
            .where(EmailMessage.thread_id == thread_row.id)
            .order_by(EmailMessage.id)
            .limit(1)
        )
        row = first.scalar_one_or_none()
        if row is not None:
            await _handle_approval_queue(
                db, carrier, str(carrier.id), thread_row,
                "rate_confirmation", row.subject or "", row.body_text or "",
            )


async def _announce_rate_cons(
    db: AsyncSession, carrier: Carrier, thread_row: EmailThread, count: int
) -> None:
    subject = thread_row.subject or ""
    await _notify_operator(carrier, "rate_confirmation", subject, thread_row.broker_email or "")
    try:
        await notify_devices(
            db,
            carrier.id,
            title="Rate confirmation to check",
            body=subject[:80] if count == 1 else f"{count} rate confirmations: {subject[:60]}",
            operator=True,
            data={"type": "approval", "url": "/approvals"},
            prune=False,
        )
    except Exception as e:  # noqa: BLE001 — push must never break the webhook
        log.warning("operator_push_failed", error=str(e))
    await _write_audit(
        db, carrier, "queued_for_approval",
        extra={"thread_id": str(thread_row.id), "intent": "rate_confirmation", "source": "pdf"},
    )


async def _apply_fraud_flags(
    db: AsyncSession,
    carrier: Carrier,
    fraud_ctx: CarrierFraudContext,
    thread_row: EmailThread,
    provider_thread: ProviderThread,
    new_flags: list[dict[str, Any]],
) -> None:
    """Show the fraud shield's new flags on the thread's approval items, or raise a warning."""
    flagged_ids = {f.get("message_id") for f in new_flags}
    msg = next(
        (m for m in reversed(provider_thread.messages) if m.provider_message_id in flagged_ids),
        None,
    )
    from_addr = msg.from_addr if msg else ""
    await apply_fraud_flags(
        db, carrier, thread_row, new_flags,
        from_addr=from_addr,
        subject=(msg.subject if msg else "") or "",
        body=(msg.body_text if msg else "") or "",
        known_sender=fraud_ctx.broker_for(from_addr) is not None,
    )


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


async def _log_agent_action(
    db: AsyncSession,
    carrier: Carrier,
    thread_row: EmailThread,
    msg: EmailMessage | None,
    *,
    intent: str | None,
    confidence: float | None,
    action: str,
    verification_status: str | None = None,
    outbound_body: str | None = None,
    fields_sent: list[str] | None = None,
    latency_ms: int | None = None,
    model_version: str | None = None,
    prompt_version: str | None = None,
) -> None:
    """Write one row to agent_actions for every processed email."""
    # Phase 8: bind action to structlog context and retrieve trace_id
    bind_contextvars(action=action)
    from structlog.contextvars import get_contextvars
    ctx = get_contextvars()
    resolved_trace_id = ctx.get("trace_id")

    resolved_model = model_version or settings.classifier_model_version
    resolved_prompt = prompt_version or settings.classifier_prompt_version
    try:
        db.add(AgentAction(
            carrier_id=carrier.id,
            email_message_id=msg.id if msg else None,
            thread_id=thread_row.id,
            intent=intent,
            classifier_confidence=confidence,
            action=action,
            fields_sent=fields_sent,
            outbound_body=outbound_body,
            broker_verification_status=verification_status,
            model_version=resolved_model,
            prompt_version=resolved_prompt,
            latency_ms=latency_ms,
            trace_id=resolved_trace_id,
        ))
    except Exception as e:
        log.error("agent_action_log_error", error=str(e))


async def _check_thread_duplicate_reply(
    db: AsyncSession,
    thread_id: uuid.UUID,
    intent: str,
) -> bool:
    """Check if an auto_reply action already exists for this intent in the thread.

    Returns True if a duplicate is found (meaning we should NOT auto-reply again).
    """
    result = await db.execute(
        select(func.count(AgentAction.id)).where(
            AgentAction.thread_id == thread_id,
            AgentAction.intent == intent,
            AgentAction.action == "auto_reply",
        )
    )
    count = result.scalar() or 0
    return count > 0


async def _handle_pipeline_failure(
    db: AsyncSession,
    carrier: Carrier,
    provider_thread_id: str,
    error: Exception,
) -> None:
    """Handle a pipeline failure: update processing_attempts and create dead-letter if max exceeded.

    Called AFTER rollback, so we need to re-query the message from a clean session state.
    """
    try:
        # Find the thread and first message by provider_thread_id
        thread_result = await db.execute(
            select(EmailThread).where(
                EmailThread.carrier_id == carrier.id,
                EmailThread.provider_thread_id == provider_thread_id,
            )
        )
        thread_row = thread_result.scalar_one_or_none()
        if thread_row is None:
            return

        msg_result = await db.execute(
            select(EmailMessage)
            .where(EmailMessage.thread_id == thread_row.id)
            .order_by(EmailMessage.id)
            .limit(1)
        )
        msg = msg_result.scalar_one_or_none()

        # Classify the error type
        error_str = str(error)
        if "classify" in error_str.lower() or "classification" in error_str.lower():
            error_type = "classification_error"
        elif "send" in error_str.lower() or "smtp" in error_str.lower():
            error_type = "send_error"
        elif "validation" in error_str.lower():
            error_type = "validation_error"
        elif "database" in error_str.lower() or "sqlalchemy" in error_str.lower():
            error_type = "db_error"
        else:
            error_type = "pipeline_error"

        attempts = (msg.processing_attempts or 0) if msg else 1

        if attempts >= settings.max_processing_attempts:
            # Max retries exceeded — dead-letter it
            if msg is not None:
                msg.processing_status = "failed"
                msg.processing_error = error_str[:2000]

            db.add(FailedEmail(
                carrier_id=carrier.id,
                thread_id=thread_row.id,
                message_id=msg.id if msg else None,
                provider_message_id=msg.gmail_message_id if msg else None,
                error_message=error_str[:2000],
                error_type=error_type,
                attempts=attempts,
            ))

            log.error(
                "pipeline_dead_letter",
                carrier_id=str(carrier.id),
                thread_id=str(thread_row.id),
                message_id=str(msg.id) if msg else None,
                error_type=error_type,
                attempts=attempts,
                error=error_str[:500],
            )
        else:
            # Under max retries — just update the error for debugging
            if msg is not None:
                msg.processing_error = error_str[:2000]
            log.warning(
                "pipeline_retry_available",
                carrier_id=str(carrier.id),
                thread_id=str(thread_row.id),
                attempts=attempts,
                max_attempts=settings.max_processing_attempts,
            )
    except Exception as inner_err:
        log.error("dead_letter_handler_error", error=str(inner_err))


def _extract_email(from_header: str) -> str:
    if "<" in from_header and ">" in from_header:
        return from_header.split("<")[1].rstrip(">").strip()
    return from_header.strip()
