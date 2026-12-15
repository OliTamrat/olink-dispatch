"""Faster pay: from the driver's POD to money in the bank with fewer steps.

Three things, each one built on the invoices that already exist:

* **The POD drafts the invoice.** When a load is delivered and a proof of
  delivery is on file (the driver's photo from the app, or a POD the office
  uploaded), a draft invoice is made from the load's charges and the office
  phones get a push saying it is ready to send. It is only a draft: nothing
  goes to a broker or a factoring company until someone sends it.
* **One tap to the factoring company.** `doc_kind` tells the packet documents
  (rate confirmation, BOL, POD, lumper, scale, detention) from the rest, so
  the factoring packet can be sent without picking files one by one.
* **Payment follow-ups.** Once a day, an invoice the broker hasn't paid on
  time gets a polite follow-up drafted in the carrier's voice: a day, a week
  and two weeks past due. Drafts wait for the office to send, edit or skip
  them. Nothing is sent on its own.
"""

from __future__ import annotations

import re
import uuid
from collections.abc import Iterable
from datetime import datetime
from typing import Any

import structlog
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.db.models import Carrier, Invoice, InvoiceFollowup, Load, LoadDocument
from src.utils.time import utcnow

log = structlog.get_logger()

# What a factoring company wants in the packet, in the order they read it.
PACKET_KINDS: tuple[str, ...] = ("ratecon", "bol", "pod", "lumper", "scale", "detention")

# Driver uploads are stored as `<carrier>/loads/<load>/<type>-<stamp>.<ext>`
# (routes/driver_api.py).
_DRIVER_KINDS = frozenset({"pod", "bol", "lumper", "scale", "detention", "damage", "other"})

# Words in a file name an office would use. Checked in order: a "signed BOL"
# is the proof of delivery, a "rate confirmation" isn't a delivery receipt.
_NAME_KINDS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("ratecon", re.compile(r"\b(rate ?con(firmation)?s?|load confirmation|carrier confirmation)\b")),
    ("pod", re.compile(r"\b(pod|proof of delivery|delivery receipt|signed bol|signed bill of lading)\b")),
    ("bol", re.compile(r"\b(bol|bill of lading|bills of lading)\b")),
    ("lumper", re.compile(r"\blumper\b")),
    ("scale", re.compile(r"\b(scale|weight) ?(ticket|receipt)?\b")),
    ("detention", re.compile(r"\bdetention\b")),
    ("damage", re.compile(r"\b(damage|damaged|osd|os&d)\b")),
)

# Days past due for each follow-up step.
STEP_DAYS: dict[int, int] = {1: 1, 2: 7, 3: 14}


def doc_kind(storage_path: str | None, file_name: str | None) -> str:
    """What a load document is: ratecon, bol, pod, lumper, scale, detention,
    damage or other."""
    path = (storage_path or "").lower()
    if "/rate-cons/" in path:
        return "ratecon"
    base = path.rsplit("/", 1)[-1]
    if "/loads/" in path:
        prefix = base.split("-", 1)[0]
        if prefix in _DRIVER_KINDS and prefix != "other":
            return prefix
    name = re.sub(r"\.[a-z0-9]{2,5}$", "", (file_name or "").lower())
    name = re.sub(r"[_\-.]+", " ", name)
    for kind, pattern in _NAME_KINDS:
        if pattern.search(name):
            return kind
    return "other"


def kind_of(doc: LoadDocument) -> str:
    return doc_kind(doc.storage_path, doc.file_name)


def pod_on_file(docs: Iterable[LoadDocument]) -> bool:
    return any(kind_of(d) == "pod" for d in docs)


def packet_docs(docs: Iterable[LoadDocument]) -> list[LoadDocument]:
    """The documents that go in a factoring packet, rate confirmation first."""
    order = {k: i for i, k in enumerate(PACKET_KINDS)}
    picked = [d for d in docs if kind_of(d) in order]
    return sorted(picked, key=lambda d: (order[kind_of(d)], d.created_at or utcnow()))


async def load_docs(db: AsyncSession, carrier_id: uuid.UUID, load_id: uuid.UUID) -> list[LoadDocument]:
    return list(
        (
            await db.execute(
                select(LoadDocument)
                .where(LoadDocument.load_id == load_id, LoadDocument.carrier_id == carrier_id)
                .order_by(LoadDocument.created_at)
            )
        ).scalars().all()
    )


# --------------------------------------------------------------------------- #
# The POD drafts the invoice                                                   #
# --------------------------------------------------------------------------- #


async def maybe_draft_after_pod(
    db: AsyncSession, carrier_id: uuid.UUID, load_id: uuid.UUID, *, push: bool = True
) -> Invoice | None:
    """Draft the invoice for a delivered load once its POD is on file.

    Called after a driver files a POD, after a load is marked delivered (by the
    driver or the office), after the office uploads a document, and by the
    daily sweep. Does nothing when the load isn't delivered, has no POD yet or
    already has an invoice. Never raises: the upload or status change that
    called it has already been saved and must not fail because of this.
    """
    from src.db.session import set_tenant_id
    from src.routes.invoices_api import build_draft, live_invoice_for_load

    try:
        await set_tenant_id(db, carrier_id)
        load = (
            await db.execute(select(Load).where(Load.id == load_id, Load.carrier_id == carrier_id))
        ).scalar_one_or_none()
        if load is None or load.status != "delivered":
            return None
        if not pod_on_file(await load_docs(db, carrier_id, load.id)):
            return None
        if await live_invoice_for_load(db, carrier_id, load.id) is not None:
            return None
        inv = await build_draft(db, load, carrier_id, None)
        number, load_number = inv.invoice_number, load.load_number
        await db.commit()
    except IntegrityError:
        # Someone billed the load at the same moment.
        await db.rollback()
        return None
    except Exception as e:  # noqa: BLE001 — must never fail the caller
        await db.rollback()
        log.warning("invoice_auto_draft_failed", load_id=str(load_id), error=str(e)[:200])
        return None

    log.info("invoice_auto_drafted", invoice_id=str(inv.id), load_id=str(load_id))
    if push:
        await _push(
            db,
            carrier_id,
            "Invoice ready to send",
            (f"The POD is in for load {load_number}. " if load_number else "The POD is in. ")
            + f"Invoice {number} is ready to send.",
            {"type": "invoice", "invoice_id": str(inv.id), "url": "/billing"},
        )
    return inv


async def _push(db: AsyncSession, carrier_id: uuid.UUID, title: str, body: str, data: dict[str, Any]) -> None:
    from src.integrations.push import notify_devices

    try:
        await notify_devices(db, carrier_id, title, body, operator=True, data=data)
        await db.commit()
    except Exception as e:  # noqa: BLE001 — a push must never break billing
        await db.rollback()
        log.warning("faster_pay_push_failed", error=str(e)[:200])


# --------------------------------------------------------------------------- #
# Payment follow-ups                                                           #
# --------------------------------------------------------------------------- #


def step_for(days_overdue: int) -> int:
    """The follow-up step an invoice this many days past due is at (0 = none)."""
    step = 0
    for s, d in STEP_DAYS.items():
        if days_overdue >= d:
            step = s
    return step


def followup_to(inv: Invoice) -> str | None:
    """Where the follow-up goes: where the invoice went, else the bill-to email."""
    return (inv.sent_to or inv.bill_to_email or "").strip() or None


def followup_text(carrier: Carrier, inv: Invoice, load: Load | None, step: int) -> tuple[str, str]:
    """Subject and body of a follow-up, in the carrier's voice.

    Polite at every step, never a threat: the broker is a customer, and most
    late payments are a missing document or an invoice that went to the wrong
    inbox.
    """
    from src.services.invoice_pdf import money

    ref = (load.load_number if load else None) or inv.reference or inv.invoice_number
    total = money(inv.total_amount) if inv.total_amount is not None else ""
    due = f"{inv.due_at:%B} {inv.due_at.day}" if inv.due_at else "its due date"
    sign = carrier.name or "Billing"
    greet = f"Hi {inv.bill_to_name}," if inv.bill_to_name else "Hi,"
    amount = f" for {total}" if total else ""
    subject = f"Payment follow-up: invoice {inv.invoice_number}, load {ref}"

    if step == 1:
        lines = [
            f"I'm following up on invoice {inv.invoice_number} for load {ref}{amount}, which was due on {due}.",
            "Could you let me know when it's scheduled to be paid? I've attached the invoice again in case it was missed.",
        ]
    elif step == 2:
        lines = [
            f"I'm checking in again on invoice {inv.invoice_number} for load {ref}{amount}, due on {due}.",
            "If anything is missing or needs a correction, tell me and I'll send it today. Could you share the payment date?",
        ]
    else:
        lines = [
            f"Invoice {inv.invoice_number} for load {ref}{amount} was due on {due} and is now more than two weeks late.",
            "Please let me know when it will be paid, or what is holding it up, so we can settle it. The invoice is attached again.",
        ]
    body = "\n\n".join([greet, *lines, f"Thank you,\n{sign}"])
    return subject, body


async def draft_followups(db: AsyncSession, carrier: Carrier, now: datetime | None = None) -> int:
    """Draft the follow-ups due for one carrier's unpaid invoices. Returns how
    many were drafted. The caller has set the tenant and commits."""
    from src.routes.invoices_api import overdue_days

    now = now or utcnow()
    rows = (
        await db.execute(
            select(Invoice, Load)
            .join(Load, Load.id == Invoice.load_id)
            .where(
                Invoice.carrier_id == carrier.id,
                Invoice.status == "submitted",
                Invoice.due_at.is_not(None),
                Invoice.due_at < now,
            )
        )
    ).all()
    made = 0
    for inv, load in rows:
        days = overdue_days(inv, now)
        step = step_for(days)
        to = followup_to(inv)
        if not step or not to:
            continue
        existing = list(
            (
                await db.execute(select(InvoiceFollowup).where(InvoiceFollowup.invoice_id == inv.id))
            ).scalars().all()
        )
        if any(f.step >= step for f in existing):
            continue
        for f in existing:
            if f.status == "pending":
                f.status = "skipped"
                f.decided_at = now
        subject, body = followup_text(carrier, inv, load, step)
        db.add(
            InvoiceFollowup(
                carrier_id=carrier.id,
                invoice_id=inv.id,
                step=step,
                to_email=to,
                subject=subject,
                body=body,
                days_overdue=days,
            )
        )
        made += 1
    return made


async def delivered_without_invoice(db: AsyncSession, carrier_id: uuid.UUID, since: datetime) -> list[uuid.UUID]:
    """Delivered loads from `since` on that have no live invoice."""
    billed = select(Invoice.load_id).where(Invoice.carrier_id == carrier_id, Invoice.status != "void")
    return list(
        (
            await db.execute(
                select(Load.id).where(
                    Load.carrier_id == carrier_id,
                    Load.status == "delivered",
                    Load.updated_at >= since,
                    Load.id.not_in(billed),
                )
            )
        ).scalars().all()
    )


async def run_for_carrier(db: AsyncSession, carrier: Carrier, now: datetime | None = None) -> dict[str, int]:
    """The daily faster-pay pass for one carrier: draft invoices for delivered
    loads whose POD came in without the hook firing, then draft follow-ups,
    then one push if anything new waits for the office."""
    from datetime import timedelta

    from src.db.session import set_tenant_id

    now = now or utcnow()
    cid = carrier.id
    drafted = 0
    await set_tenant_id(db, cid)
    for load_id in await delivered_without_invoice(db, cid, now - timedelta(days=30)):
        if await maybe_draft_after_pod(db, cid, load_id, push=False) is not None:
            drafted += 1
    await set_tenant_id(db, cid)
    followups = await draft_followups(db, carrier, now)
    await db.commit()

    parts = []
    if drafted:
        parts.append(f"{drafted} invoice{'s' if drafted != 1 else ''} ready to send")
    if followups:
        parts.append(f"{followups} payment follow-up{'s' if followups != 1 else ''} to review")
    if parts:
        await _push(
            db,
            cid,
            "Billing to review",
            " and ".join(parts).capitalize() + ".",
            {"type": "invoice", "url": "/billing"},
        )
    return {"invoices": drafted, "followups": followups}
