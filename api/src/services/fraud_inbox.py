"""The fraud shield in the inbox pipeline (services/fraud_shield.py has the checks).

Every inbound email new to us is checked, in new threads and replies alike,
before the classifier runs, so a flagged thread can never get an automatic
reply. Then the flags go where a person will see them:

* onto every pending approval item for the thread (the dashboard and the
  Dispatch app show them above the draft, and sending needs a "checked by
  phone" first when any flag is serious);
* or, when the thread has nothing pending, onto a new fraud warning item with
  nothing to send, so a "please update our bank details" reply in an old
  thread isn't missed.

Nothing here changes a broker, a billing email or a payment detail.
"""

from __future__ import annotations

import html
import re
from dataclasses import dataclass, field
from typing import Any

import structlog
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.db.models import ApprovalQueue, AuditLog, Broker, Carrier, EmailThread, User, UserRole
from src.services.brokers import email_domain, usable_domains
from src.services.fraud_shield import (
    KnownDomain,
    SenderContext,
    check_email,
    clean_domain,
    fresh_text,
    has_high,
    known_domains,
    merge_flags,
    registrable,
    summary_line,
)

log = structlog.get_logger()

# Codes worth a warning item of their own even on mail the relevance gate
# skipped: they point at a broker the carrier works with, or at the carrier.
_ALWAYS_ALERT = frozenset({"lookalike_domain", "known_fraud", "fmcsa_bad", "fmcsa_changed"})


@dataclass
class CarrierFraudContext:
    brokers: list[Broker]
    known: list[KnownDomain]
    fraud_domains: set[str]
    own_addresses: set[str] = field(default_factory=set)

    def broker_for(self, from_addr: str) -> Broker | None:
        dom = clean_domain(email_domain(from_addr))
        if not dom:
            return None
        for b in self.brokers:
            for d in usable_domains(b.domains):
                if dom == d or dom.endswith("." + d):
                    return b
        return None

    def sender(self, from_addr: str) -> SenderContext:
        b = self.broker_for(from_addr)
        return SenderContext(
            known=self.known,
            fraud_domains=self.fraud_domains,
            broker_name=b.company_name if b else None,
            broker_domains=tuple(usable_domains(b.domains)) if b else (),
            billing_email=(b.billing_email if b else None),
            fmcsa_status=b.fmcsa_status if b else None,
            fmcsa_data=b.fmcsa_data if b else None,
        )


async def load_context(db: AsyncSession, carrier: Carrier) -> CarrierFraudContext:
    brokers = list(
        (await db.execute(select(Broker).where(Broker.carrier_id == carrier.id))).scalars().all()
    )
    own = {a.lower() for a in (carrier.email_address, carrier.contact_email) if a}
    try:
        logins = await db.execute(
            select(User.email)
            .join(UserRole, UserRole.user_id == User.id)
            .where(UserRole.carrier_id == carrier.id)
        )
        own |= {e.lower() for (e,) in logins.all() if e}
    except Exception as e:  # noqa: BLE001 — the shield still runs on what it has
        log.warning("fraud_context_logins_failed", error=type(e).__name__)
    return CarrierFraudContext(
        brokers=brokers,
        known=known_domains(brokers, own),
        fraud_domains={clean_domain(d) for d in (carrier.fraud_domains or []) if d},
        own_addresses=own,
    )


def _body(msg: Any) -> str:
    body = getattr(msg, "body_text", "") or ""
    if not body and getattr(msg, "body_html", ""):
        body = re.sub(r"<[^>]+>", " ", html.unescape(msg.body_html))
    return body


def scan_message(cctx: CarrierFraudContext, msg: Any) -> list[dict[str, Any]]:
    """Flags for one provider message (inbound only; our own mail is never checked)."""
    if getattr(msg, "direction", "inbound") != "inbound":
        return []
    from_addr = getattr(msg, "from_addr", "") or ""
    sender_email = (re.search(r"<([^>]+)>", from_addr) or [None, from_addr])[1] or ""
    if sender_email.strip().lower() in cctx.own_addresses:
        return []  # a dispatcher forwarding mail in; the forwarded part isn't "fresh"
    names = [a.filename for a in getattr(msg, "attachments", None) or []]
    flags = check_email(
        cctx.sender(from_addr), from_addr, getattr(msg, "subject", "") or "", _body(msg),
        headers=getattr(msg, "headers", None), attachment_names=names,
    )
    for f in flags:
        f["message_id"] = getattr(msg, "provider_message_id", None)
        f["from"] = clean_domain(email_domain(from_addr))
    return flags


def scan_new_messages(
    cctx: CarrierFraudContext, thread_row: EmailThread, messages: list[Any], new_ids: set[str]
) -> list[dict[str, Any]]:
    """Check the emails new to us and keep their flags on the thread."""
    found: list[dict[str, Any]] = []
    for msg in messages:
        if getattr(msg, "provider_message_id", None) in new_ids:
            found += scan_message(cctx, msg)
    if found:
        thread_row.risk_flags = merge_flags(thread_row.risk_flags, found)
    return found


# Words that tie a payment-change email to the carrier's own freight money: a
# stranger asking to change where payment for "invoice 1042" or "load 4471"
# goes is the classic fraud, even when the email has no load in it to dispatch.
_FREIGHT_MONEY = re.compile(
    r"\b(invoices?|load\s*(#|no\.?|number)?\s*\d+|rate\s*con(firmation)?s?|freight|"
    r"factoring|remittance|settlements?|line\s?haul|pod|bol|quick\s?pay)\b",
    re.I,
)


def _alert_worthy(
    thread_row: EmailThread, flags: list[dict[str, Any]], known_sender: bool, text: str = ""
) -> bool:
    if any(f.get("code") in _ALWAYS_ALERT for f in flags):
        return True
    # Payment-change wording on mail that isn't dispatch work (bank newsletters)
    # from a stranger is noise; from a saved broker, on a live thread, or when it
    # is about an invoice or a load, it isn't.
    if known_sender or thread_row.status != "ignored":
        return True
    return bool(_FREIGHT_MONEY.search(text or ""))


async def apply_flags(
    db: AsyncSession,
    carrier: Carrier,
    thread_row: EmailThread,
    new_flags: list[dict[str, Any]],
    *,
    from_addr: str = "",
    subject: str = "",
    body: str = "",
    known_sender: bool = False,
) -> ApprovalQueue | None:
    """Put new flags in front of a person. Returns the warning item if one was made."""
    if not new_flags:
        return None
    pending = (
        (
            await db.execute(
                select(ApprovalQueue).where(
                    ApprovalQueue.thread_id == thread_row.id, ApprovalQueue.decision.is_(None)
                )
            )
        )
        .scalars()
        .all()
    )
    line = summary_line(new_flags)
    made: ApprovalQueue | None = None
    if pending and thread_row.status != "ignored":
        for aq in pending:
            ctx = dict(aq.context_json or {})
            ctx["fraud_flags"] = merge_flags(ctx.get("fraud_flags"), new_flags)
            # A new serious flag needs a new check, even if an older one was cleared.
            if has_high(new_flags):
                ctx.pop("fraud_checked_at", None)
                ctx.pop("fraud_checked_by", None)
            aq.context_json = ctx
            summary = aq.action_summary or ""
            if line and line not in summary:
                aq.action_summary = f"[SECURITY] {line}\n{summary}".strip()
    elif _alert_worthy(thread_row, new_flags, known_sender, f"{subject}\n{fresh_text(body)}"):
        made = ApprovalQueue(
            thread_id=thread_row.id,
            draft_reply="",
            action_summary=f"[SECURITY] {line}",
            context_json={
                "source": "fraud_shield",
                "intent": thread_row.intent,
                "subject": subject or thread_row.subject or "",
                "from": from_addr,
                "body_preview": fresh_text(body)[:500],
                "fraud_flags": merge_flags(None, new_flags),
            },
        )
        db.add(made)
        thread_row.status = "awaiting_approval"
    else:
        log.info("fraud_flags_kept_quiet", thread_id=str(thread_row.id), codes=_codes(new_flags))

    db.add(AuditLog(
        carrier_id=carrier.id,
        actor="system",
        action="fraud_flagged",
        entity_type="email_thread",
        entity_id=str(thread_row.id),
        log_metadata={
            "codes": _codes(new_flags),
            "high": has_high(new_flags),
            "sender_domain": clean_domain(email_domain(from_addr)) or None,
            "alert_item": bool(made),
        },
    ))
    await db.flush()
    log.warning(
        "fraud_flagged",
        thread_id=str(thread_row.id),
        codes=_codes(new_flags),
        alert_item=bool(made),
    )
    if made is not None or pending:
        await _push(db, carrier, new_flags)
    return made


def _codes(flags: list[dict[str, Any]]) -> list[str]:
    return sorted({str(f.get("code")) for f in flags})


async def _push(db: AsyncSession, carrier: Carrier, flags: list[dict[str, Any]]) -> None:
    from src.integrations.push import notify_devices

    title = "Possible fraud email" if has_high(flags) else "Check this sender"
    try:
        await notify_devices(
            db,
            carrier.id,
            title=title,
            body="Check it by phone before you reply or change anything.",
            operator=True,
            data={"type": "approval", "url": "/approvals"},
            prune=False,
        )
    except Exception as e:  # noqa: BLE001 — push must never break the webhook
        log.warning("operator_push_failed", error=str(e))


def block_domain_for(carrier: Carrier, cctx_brokers: list[Broker], from_addr: str) -> str | None:
    """The domain to remember as fraud for this sender, or None when it shouldn't be.

    Free-mail domains are shared by millions, and a saved broker's own domain
    means its real mailbox was used: block the broker on the Brokers page
    instead of the whole domain here.
    """
    from src.services.brokers import FREE_MAIL_DOMAINS

    dom = clean_domain(email_domain(from_addr))
    if not dom:
        return None
    reg = registrable(dom)
    if reg in FREE_MAIL_DOMAINS or dom in FREE_MAIL_DOMAINS:
        return None
    for b in cctx_brokers:
        for d in usable_domains(b.domains):
            if reg == registrable(d):
                return None
    return reg
