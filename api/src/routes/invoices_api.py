"""Invoices: bill a delivered load, send it with its documents, track it to paid.

Before this the `invoices` table sat empty and the Billing screens said
invoicing wasn't connected. A carrier billed brokers from a spreadsheet and
chased payment from memory.

Flow:

* `POST /operator/loads/{id}/invoice` makes a draft from a delivered load (or
  a cancelled one with a truck-order-not-used fee). Every charge is copied
  from the load: linehaul, detention as worked out from the stop times or the
  agreed total, a lumper the carrier side paid, the TONU fee. The bill-to is
  the load's broker. A number comes from the carrier's series.
* While it is a draft (or disputed) any line, the bill-to, reference, terms
  and notes can be edited, or pulled from the load again.
* `GET .../pdf` is the invoice itself.
* `POST .../send` emails the PDF plus the load documents chosen (rate
  confirmation, BOL, POD) from the carrier's own connected mailbox. Sent to
  the broker it becomes "sent" with a due date from its terms; sent to the
  factoring company it is the factoring packet and becomes "factored", with the
  fee and what the carrier nets.
* `POST .../mark` records what happened outside Olink: sent from their own
  mail, factored, paid (in full or short), disputed, or void.

One live (non-void) invoice per load. Voiding frees the load to be billed again.
Every change writes an audit_log row.
"""

from __future__ import annotations

import re
import uuid
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Any, Literal

import structlog
from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.deps import ActiveSubscription
from src.db.models import (
    AuditLog,
    Carrier,
    Invoice,
    InvoiceFollowup,
    Load,
    LoadDocument,
    RateConfirmation,
)
from src.db.session import get_db
from src.integrations import storage
from src.integrations.email.factory import get_email_provider, mailbox_connected
from src.routes.load_changes_api import _text, charges_out, parse_money, stored_stops
from src.services.branding import logo_pdf_image
from src.services.brokers import broker_for_load, link_load
from src.services.faster_pay import kind_of, load_docs, packet_docs, pod_on_file
from src.services.invoice_pdf import (
    invoice_email,
    invoice_lines,
    invoice_total,
    money,
    print_gaps,
    render_invoice,
)
from src.utils.time import as_naive_utc, utcnow

log = structlog.get_logger()
router = APIRouter()

EDITABLE = frozenset({"draft", "disputed"})
OPEN = frozenset({"submitted", "disputed"})
# What each status can be marked as next. "paid" back to "submitted" undoes a
# payment recorded by mistake.
TRANSITIONS: dict[str, frozenset[str]] = {
    "draft": frozenset({"submitted", "factored", "void"}),
    "submitted": frozenset({"factored", "paid", "disputed", "void"}),
    "factored": frozenset({"paid", "disputed", "void"}),
    "disputed": frozenset({"submitted", "factored", "paid", "void"}),
    "paid": frozenset({"submitted"}),
    "void": frozenset(),
}
DEFAULT_TERMS = 30
FIRST_NUMBER = 1001
_MAX_ATTACHMENT_TOTAL_BYTES = 15 * 1024 * 1024
_EMAIL = re.compile(r"^[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+$")


# --------------------------------------------------------------------------- #
# Helpers                                                                      #
# --------------------------------------------------------------------------- #


def _uuid(value: str, what: str) -> uuid.UUID:
    try:
        return uuid.UUID(value)
    except (ValueError, TypeError):
        raise HTTPException(status_code=404, detail=f"{what} not found") from None


def _num(d: Decimal | None) -> float | None:
    return float(d) if d is not None else None


def _iso(dt: datetime | None) -> str | None:
    return dt.isoformat() if dt else None


def _email(value: str | None, field: str) -> str | None:
    v = (value or "").strip()
    if not v:
        return None
    if not _EMAIL.match(v) or len(v) > 254:
        raise HTTPException(status_code=400, detail=f"{field} isn't a valid email address.")
    return v


def _pct(value: Any, field: str) -> Decimal | None:
    if value is None or value == "":
        return None
    try:
        d = Decimal(str(value)).quantize(Decimal("0.001"))
    except Exception:
        raise HTTPException(status_code=400, detail=f"{field} must be a number.") from None
    if d < 0 or d > 30:
        raise HTTPException(status_code=400, detail=f"{field} must be between 0 and 30 percent.")
    return d


def _days(value: Any, field: str) -> int | None:
    if value is None or value == "":
        return None
    try:
        n = int(value)
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail=f"{field} must be a whole number of days.") from None
    if n < 0 or n > 180:
        raise HTTPException(status_code=400, detail=f"{field} must be between 0 and 180 days.")
    return n


def detention_detail(charges: dict[str, Any]) -> str | None:
    det = charges["detention"]
    if not det.get("amount"):
        return None
    if det.get("typed_in") or det.get("rate") is None:
        return "Agreed detention"
    hrs = det["billable_hours"]
    return (
        f"{hrs:g} hours past {det['free_hours']:g} free hours at "
        f"{money(det['rate'])} an hour"
    )


def fee_amount(inv: Invoice) -> Decimal | None:
    if inv.factoring_fee_pct is None or inv.total_amount is None:
        return None
    return (inv.total_amount * inv.factoring_fee_pct / Decimal(100)).quantize(Decimal("0.01"))


def _recompute(inv: Invoice) -> None:
    inv.total_amount = invoice_total(inv)
    fee = fee_amount(inv)
    inv.net_amount = (inv.total_amount - fee) if fee is not None else None


def overdue_days(inv: Invoice, now: datetime | None = None) -> int:
    if inv.status not in OPEN or inv.due_at is None:
        return 0
    # due_at is TIMESTAMPTZ in the database, so a read-back value is timezone-aware.
    days = ((now or utcnow()) - as_naive_utc(inv.due_at)).days
    return max(0, days)


def invoice_out(inv: Invoice, load: Load | None = None) -> dict[str, Any]:
    total = inv.total_amount if inv.total_amount is not None else invoice_total(inv)
    paid = inv.paid_amount
    return {
        "id": str(inv.id),
        "invoice_number": inv.invoice_number,
        "status": inv.status,
        "load_id": str(inv.load_id),
        "load_number": load.load_number if load else None,
        "load_status": load.status if load else None,
        "route": (
            f"{load.pickup_location or '?'} to {load.delivery_location or '?'}" if load else None
        ),
        "delivered_at": _iso(load.delivery_time) if load else None,
        "bill_to_name": inv.bill_to_name,
        "bill_to_email": inv.bill_to_email,
        "bill_to_address": inv.bill_to_address,
        "reference": inv.reference,
        "lines": [
            {"label": label, "amount": float(amount), "detail": detail or None}
            for label, amount, detail in invoice_lines(inv)
        ],
        "linehaul": _num(inv.amount),
        "fuel_surcharge": _num(inv.fuel_surcharge),
        "detention_amount": _num(inv.detention_amount),
        "detention_detail": inv.detention_detail,
        "lumper_amount": _num(inv.lumper_amount),
        "tonu_amount": _num(inv.tonu_amount),
        "other_amount": _num(inv.other_amount),
        "other_label": inv.other_label,
        "total": float(total),
        "factoring_company": inv.factoring_company,
        "factoring_fee_pct": _num(inv.factoring_fee_pct),
        "factoring_fee": _num(fee_amount(inv)),
        "net_amount": _num(inv.net_amount),
        "terms_days": inv.terms_days,
        "created_at": _iso(inv.created_at),
        "submitted_at": _iso(inv.submitted_at),
        "sent_to": inv.sent_to,
        "due_at": _iso(inv.due_at),
        "overdue_days": overdue_days(inv),
        "factored_at": _iso(inv.factored_at),
        "paid_at": _iso(inv.paid_at),
        "paid_amount": _num(paid),
        "short_paid": _num((total - paid).quantize(Decimal("0.01"))) if paid is not None and paid < total else None,
        "disputed_reason": inv.disputed_reason,
        "void_reason": inv.void_reason,
        "voided_at": _iso(inv.voided_at),
        "notes": inv.notes,
        "editable": inv.status in EDITABLE,
        "next": sorted(TRANSITIONS.get(inv.status, frozenset())),
        "quickbooks_id": inv.quickbooks_id,
        "quickbooks_payment_id": inv.quickbooks_payment_id,
    }


async def live_invoice_for_load(db: AsyncSession, carrier_id: uuid.UUID, load_id: uuid.UUID) -> Invoice | None:
    res = await db.execute(
        select(Invoice)
        .where(Invoice.load_id == load_id, Invoice.carrier_id == carrier_id, Invoice.status != "void")
        .order_by(Invoice.created_at.desc())
    )
    return res.scalars().first()


def invoice_brief(inv: Invoice | None) -> dict[str, Any] | None:
    """The bit of an invoice the load screens show."""
    if inv is None:
        return None
    return {
        "id": str(inv.id),
        "invoice_number": inv.invoice_number,
        "status": inv.status,
        "total": _num(inv.total_amount),
        "due_at": _iso(inv.due_at),
        "overdue_days": overdue_days(inv),
        "paid_at": _iso(inv.paid_at),
    }


async def _invoice(db: AsyncSession, carrier_id: uuid.UUID, invoice_id: str) -> tuple[Invoice, Load]:
    res = await db.execute(
        select(Invoice, Load)
        .join(Load, Load.id == Invoice.load_id)
        .where(Invoice.id == _uuid(invoice_id, "Invoice"), Invoice.carrier_id == carrier_id)
    )
    row = res.first()
    if row is None:
        raise HTTPException(status_code=404, detail="Invoice not found")
    return row[0], row[1]


async def _carrier(db: AsyncSession, carrier_id: uuid.UUID, *, lock: bool = False) -> Carrier:
    q = select(Carrier).where(Carrier.id == carrier_id)
    if lock:
        q = q.with_for_update()
    carrier = (await db.execute(q)).scalar_one_or_none()
    if carrier is None:
        raise HTTPException(status_code=404, detail="Carrier not found")
    return carrier


def _audit(inv: Invoice, user_id: uuid.UUID | None, action: str, meta: dict[str, Any]) -> AuditLog:
    """An audit row for the invoice. No user means Olink did it by itself
    (a draft made when the POD came in)."""
    return AuditLog(
        carrier_id=inv.carrier_id,
        actor="operator" if user_id else "system",
        action=action,
        entity_type="invoice",
        entity_id=str(inv.id),
        log_metadata={
            "user_id": str(user_id) if user_id else None,
            "invoice_number": inv.invoice_number,
            "load_id": str(inv.load_id),
            **meta,
        },
    )


async def _print_extras(db: AsyncSession, load: Load, carrier: Carrier) -> dict[str, Any]:
    """What the printed invoice needs beyond the invoice row: the saved broker
    (its MC, contact and billing address), the load's stops, the rate
    confirmation's number and the carrier's logo. All of it is this carrier's
    own; nothing is shared."""
    rc_number = (
        await db.execute(
            select(RateConfirmation.load_number)
            .where(
                RateConfirmation.load_id == load.id,
                RateConfirmation.carrier_id == load.carrier_id,
                RateConfirmation.load_number.is_not(None),
            )
            .order_by(RateConfirmation.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    return {
        "broker": await broker_for_load(db, load),
        "stops": await stored_stops(db, load),
        "rate_con_number": rc_number,
        "logo": await logo_pdf_image(carrier.logo_path),
    }


async def _fill_from_load(db: AsyncSession, inv: Invoice, load: Load) -> None:
    """Copy the charges on the load onto the invoice."""
    stops = await stored_stops(db, load)
    ch = charges_out(load, stops)
    cancelled = load.status == "cancelled"
    inv.amount = Decimal("0") if cancelled else (load.rate or Decimal("0"))
    det = ch["detention"]["amount"]
    inv.detention_amount = None if cancelled or not det else Decimal(str(det))
    inv.detention_detail = None if cancelled else detention_detail(ch)
    lump = Decimal(str(ch["lumper_billable"]))
    inv.lumper_amount = None if cancelled or not lump else lump
    inv.tonu_amount = load.tonu_amount if cancelled else None


async def _next_number(db: AsyncSession, carrier: Carrier) -> str:
    """The next free number in the carrier's series. The carrier row is locked."""
    prefix = carrier.invoice_prefix or ""
    n = carrier.invoice_next_number or FIRST_NUMBER
    taken = set(
        (
            await db.execute(
                select(Invoice.invoice_number).where(
                    Invoice.carrier_id == carrier.id, Invoice.invoice_number.is_not(None)
                )
            )
        ).scalars().all()
    )
    while f"{prefix}{n}" in taken:
        n += 1
    carrier.invoice_next_number = n + 1
    return f"{prefix}{n}"


async def build_draft(
    db: AsyncSession, load: Load, carrier_id: uuid.UUID, user_id: uuid.UUID | None
) -> Invoice:
    """Make the draft invoice for a load from its charges and add it to the
    session. The caller checks the load can be billed and commits.

    `user_id` None is a draft Olink made by itself when the POD came in.
    """
    carrier = await _carrier(db, carrier_id, lock=True)
    # The saved broker for this load, if there is one (linking the load to it
    # now if nobody had), so the invoice uses its terms and billing details.
    broker = await link_load(db, load)

    inv = Invoice(
        id=uuid.uuid4(),
        carrier_id=carrier_id,
        load_id=load.id,
        status="draft",
        bill_to_name=(broker.company_name if broker else None) or load.broker_name,
        bill_to_email=(broker.billing_email or broker.email if broker else None) or load.broker_email,
        bill_to_address=broker.billing_address if broker else None,
        reference=load.load_number,
        terms_days=(broker.payment_terms if broker and broker.payment_terms else None)
        or carrier.invoice_terms_days
        or DEFAULT_TERMS,
        created_by_user_id=user_id,
        updated_at=utcnow(),
    )
    await _fill_from_load(db, inv, load)
    _recompute(inv)
    inv.invoice_number = await _next_number(db, carrier)
    db.add(inv)
    meta: dict[str, Any] = {"total": float(inv.total_amount or 0)}
    if user_id is None:
        meta["reason"] = "pod_on_file"
    db.add(_audit(inv, user_id, "invoice_created", meta))
    return inv


# --------------------------------------------------------------------------- #
# Routes                                                                       #
# --------------------------------------------------------------------------- #


@router.get("/invoices")
async def list_invoices(
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
    status: str | None = None,
) -> dict[str, Any]:
    """Every invoice, newest first, with totals for the billing summary."""
    _, carrier_id = current
    q = (
        select(Invoice, Load)
        .join(Load, Load.id == Invoice.load_id)
        .where(Invoice.carrier_id == carrier_id)
        .order_by(Invoice.created_at.desc())
        .limit(1000)
    )
    if status:
        q = q.where(Invoice.status == status)
    rows = (await db.execute(q)).all()
    now = utcnow()
    since = now - timedelta(days=30)
    totals = {
        "draft": Decimal("0"), "open": Decimal("0"), "overdue": Decimal("0"),
        "factored": Decimal("0"), "disputed": Decimal("0"), "paid_30d": Decimal("0"),
    }
    counts = dict.fromkeys(totals, 0)
    out = []
    for inv, load in rows:
        total = inv.total_amount if inv.total_amount is not None else invoice_total(inv)
        if inv.status == "draft":
            totals["draft"] += total
            counts["draft"] += 1
        elif inv.status in OPEN:
            totals["open"] += total
            counts["open"] += 1
            if overdue_days(inv, now) > 0:
                totals["overdue"] += total
                counts["overdue"] += 1
            if inv.status == "disputed":
                totals["disputed"] += total
                counts["disputed"] += 1
        elif inv.status == "factored":
            totals["factored"] += total
            counts["factored"] += 1
        elif inv.status == "paid" and inv.paid_at and as_naive_utc(inv.paid_at) >= since:
            totals["paid_30d"] += inv.paid_amount if inv.paid_amount is not None else total
            counts["paid_30d"] += 1
        out.append(invoice_out(inv, load))
    return {
        "invoices": out,
        "totals": {k: float(v.quantize(Decimal("0.01"))) for k, v in totals.items()},
        "counts": counts,
    }


@router.post("/loads/{load_id}/invoice")
async def create_invoice(
    load_id: str,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Make a draft invoice from the load's charges."""
    user, carrier_id = current
    load = (
        await db.execute(select(Load).where(Load.id == _uuid(load_id, "Load"), Load.carrier_id == carrier_id))
    ).scalar_one_or_none()
    if load is None:
        raise HTTPException(status_code=404, detail="Load not found")
    if load.status == "cancelled":
        if not load.tonu_amount:
            raise HTTPException(
                status_code=409,
                detail="This load is cancelled with no truck-order-not-used fee, so there's nothing to bill.",
            )
    elif load.status != "delivered":
        raise HTTPException(status_code=409, detail="Bill a load once it's delivered.")

    existing = await live_invoice_for_load(db, carrier_id, load.id)
    if existing is not None:
        raise HTTPException(
            status_code=409,
            detail=f"This load already has invoice {existing.invoice_number}. Void it first to bill it again.",
        )

    inv = await build_draft(db, load, carrier_id, user.id)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(
            status_code=409, detail="Someone else just billed this load. Refresh to see the invoice."
        ) from None
    log.info("invoice_created", invoice_id=str(inv.id), load_id=str(load.id), carrier_id=str(carrier_id))
    return invoice_out(inv, load)


@router.get("/invoices/{invoice_id}")
async def get_invoice(
    invoice_id: str,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    _, carrier_id = current
    inv, load = await _invoice(db, carrier_id, invoice_id)
    carrier = await _carrier(db, carrier_id)
    docs = await load_docs(db, carrier_id, load.id)
    out = invoice_out(inv, load)
    packet = {d.id for d in packet_docs(docs)}
    out["documents"] = [
        {
            "id": str(d.id),
            "file_name": d.file_name,
            "size": d.file_size_bytes,
            "kind": kind_of(d),
            "in_packet": d.id in packet,
        }
        for d in docs
    ]
    out["pod_on_file"] = pod_on_file(docs)
    out["auto_drafted"] = inv.created_by_user_id is None
    out["factoring_ready"] = bool(carrier.factoring_company and carrier.factoring_email)
    out["factoring_company_default"] = carrier.factoring_company
    out["factoring_email_default"] = carrier.factoring_email
    out["factoring_fee_pct_default"] = _num(carrier.factoring_fee_pct)
    out["mailbox_connected"] = mailbox_connected(carrier)
    out["print_gaps"] = print_gaps(inv, carrier, await broker_for_load(db, load))
    return out


class InvoiceEdit(BaseModel):
    linehaul: Any = None
    fuel_surcharge: Any = None
    detention_amount: Any = None
    detention_detail: str | None = None
    lumper_amount: Any = None
    tonu_amount: Any = None
    other_amount: Any = None
    other_label: str | None = None
    bill_to_name: str | None = None
    bill_to_email: str | None = None
    bill_to_address: str | None = None
    reference: str | None = None
    terms_days: Any = None
    notes: str | None = None
    from_load: bool = False


_MONEY_FIELDS = {
    "linehaul": ("amount", "Linehaul"),
    "fuel_surcharge": ("fuel_surcharge", "Fuel surcharge"),
    "detention_amount": ("detention_amount", "Detention"),
    "lumper_amount": ("lumper_amount", "Lumper"),
    "tonu_amount": ("tonu_amount", "Truck order not used fee"),
    "other_amount": ("other_amount", "Other charge"),
}


@router.patch("/invoices/{invoice_id}")
async def edit_invoice(
    invoice_id: str,
    body: InvoiceEdit,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Change a draft or disputed invoice. Only the fields sent change; null clears one.

    `from_load: true` copies the charges from the load again first.
    """
    user, carrier_id = current
    inv, load = await _invoice(db, carrier_id, invoice_id)
    if inv.status not in EDITABLE:
        raise HTTPException(
            status_code=409,
            detail="Only a draft or disputed invoice can be changed. Void it and bill the load again.",
        )
    sent = body.model_fields_set
    before = {k: str(v) for k, v in invoice_out(inv, load).items() if k in (
        "linehaul", "fuel_surcharge", "detention_amount", "lumper_amount", "tonu_amount",
        "other_amount", "total", "bill_to_name", "bill_to_email", "reference", "terms_days",
    )}
    if body.from_load:
        await _fill_from_load(db, inv, load)

    for key, (attr, label) in _MONEY_FIELDS.items():
        if key in sent:
            value = parse_money(getattr(body, key), label)
            if key == "linehaul":
                value = value if value is not None else Decimal("0")
            setattr(inv, attr, value)
    if "detention_detail" in sent:
        inv.detention_detail = _text(body.detention_detail, "Detention note", limit=200)
    if "other_label" in sent:
        inv.other_label = _text(body.other_label, "Other charge name", limit=80)
    if inv.other_amount and not inv.other_label:
        raise HTTPException(status_code=400, detail="Name the other charge, so the broker knows what it is.")
    if "bill_to_name" in sent:
        inv.bill_to_name = _text(body.bill_to_name, "Bill to", limit=200)
    if "bill_to_email" in sent:
        inv.bill_to_email = _email(body.bill_to_email, "Bill-to email")
    if "bill_to_address" in sent:
        inv.bill_to_address = _text(body.bill_to_address, "Bill-to address", limit=500)
    if "reference" in sent:
        inv.reference = _text(body.reference, "Reference", limit=120)
    if "terms_days" in sent:
        inv.terms_days = _days(body.terms_days, "Terms")
    if "notes" in sent:
        inv.notes = _text(body.notes, "Notes", limit=1000)

    _recompute(inv)
    if inv.total_amount is not None and inv.total_amount <= 0:
        raise HTTPException(status_code=400, detail="The invoice total has to be more than zero.")
    inv.updated_at = utcnow()
    after = {k: str(v) for k, v in invoice_out(inv, load).items() if k in before}
    changes = {k: [before[k], after[k]] for k in before if before[k] != after[k]}
    db.add(_audit(inv, user.id, "invoice_edited", {"changes": changes, "from_load": body.from_load}))
    await db.commit()
    return invoice_out(inv, load)


@router.get("/invoices/{invoice_id}/pdf")
async def invoice_pdf(
    invoice_id: str,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> Response:
    _, carrier_id = current
    inv, load = await _invoice(db, carrier_id, invoice_id)
    carrier = await _carrier(db, carrier_id)
    data = render_invoice(inv, carrier, load, **(await _print_extras(db, load, carrier)))
    name = re.sub(r"[^A-Za-z0-9._-]+", "-", f"Invoice-{inv.invoice_number or inv.id}")
    return Response(
        content=data,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{name}.pdf"', "Cache-Control": "no-store"},
    )


class SendInvoiceBody(BaseModel):
    to: str | None = None
    subject: str | None = None
    message: str | None = None
    document_ids: list[str] = []
    factoring: bool = False
    factoring_fee_pct: Any = None


@router.post("/invoices/{invoice_id}/send")
async def send_invoice(
    invoice_id: str,
    body: SendInvoiceBody,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Email the invoice PDF and the chosen load documents.

    To the broker it becomes "sent"; to the factoring company (`factoring`)
    it is the factoring packet and becomes "factored".
    """
    user, carrier_id = current
    inv, load = await _invoice(db, carrier_id, invoice_id)
    inv_id = str(inv.id)  # a rollback below expires the row
    if inv.status in ("void", "paid"):
        raise HTTPException(status_code=409, detail=f"This invoice is {inv.status}, so it can't be sent.")
    carrier = await _carrier(db, carrier_id)
    if not mailbox_connected(carrier):
        raise HTTPException(
            status_code=409,
            detail="No mailbox is connected, so nothing can be sent. Connect one in Settings, "
            "or download the PDF and mark the invoice sent.",
        )

    if body.factoring:
        if not carrier.factoring_company:
            raise HTTPException(status_code=409, detail="Add your factoring company in billing settings first.")
        recipient = _email(body.to or carrier.factoring_email, "Factoring email")
    else:
        recipient = _email(body.to or inv.bill_to_email, "Recipient")
    if not recipient:
        raise HTTPException(status_code=400, detail="Who should get it? Add an email address.")

    try:
        wanted = [uuid.UUID(d) for d in body.document_ids]
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid document ID") from None
    docs: list[LoadDocument] = []
    if wanted:
        docs = list(
            (
                await db.execute(
                    select(LoadDocument).where(
                        LoadDocument.id.in_(wanted),
                        LoadDocument.load_id == load.id,
                        LoadDocument.carrier_id == carrier_id,
                    )
                )
            ).scalars().all()
        )
        if len(docs) != len(set(wanted)):
            raise HTTPException(status_code=404, detail="One or more documents were not found on this load.")
        # Attach in the order asked for: a factoring packet leads with the rate con.
        pos = {d: i for i, d in enumerate(wanted)}
        docs.sort(key=lambda d: pos[d.id])

    # Stamp what the invoice will say before rendering it.
    now = utcnow()
    was = inv.status
    if body.factoring:
        inv.factoring_company = carrier.factoring_company
        pct = _pct(body.factoring_fee_pct, "Factoring fee")
        inv.factoring_fee_pct = pct if pct is not None else carrier.factoring_fee_pct
    if inv.submitted_at is None:
        inv.submitted_at = now
    if inv.due_at is None:
        inv.due_at = as_naive_utc(inv.submitted_at) + timedelta(days=inv.terms_days if inv.terms_days is not None else DEFAULT_TERMS)
    _recompute(inv)

    pdf = render_invoice(inv, carrier, load, **(await _print_extras(db, load, carrier)))
    pdf_name = re.sub(r"[^A-Za-z0-9._-]+", "-", f"Invoice-{inv.invoice_number}") + ".pdf"
    attachments: list[tuple[str, bytes, str]] = [(pdf_name, pdf, "application/pdf")]
    total_bytes = len(pdf)
    for doc in docs:
        data = await storage.download_object(doc.storage_path)
        if data is None:
            doc_id, doc_name = str(doc.id), doc.file_name
            await db.rollback()
            log.error("invoice_document_unreadable", document_id=doc_id, invoice_id=inv_id)
            raise HTTPException(status_code=502, detail=f"Could not read {doc_name} from storage.")
        total_bytes += len(data)
        if total_bytes > _MAX_ATTACHMENT_TOTAL_BYTES:
            await db.rollback()
            raise HTTPException(status_code=413, detail="Attachments exceed 15 MB in total. Leave some out.")
        attachments.append((doc.file_name, data, doc.content_type or "application/octet-stream"))

    ref = load.load_number or inv.invoice_number
    subject = _text(body.subject, "Subject", limit=200) or (
        f"Invoice {inv.invoice_number} - Load {ref}" + (f" - {carrier.name}" if carrier.name else "")
    )
    message = invoice_email(inv, carrier, load, bool(docs), _text(body.message, "Message", limit=4000))

    try:
        provider = get_email_provider(carrier)
    except ValueError:
        await db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Connect your email in Settings before sending.",
        ) from None
    try:
        sent_id = provider.send_with_attachments(
            to=recipient, subject=subject, body=message, attachments=attachments
        )
    except NotImplementedError:
        await db.rollback()
        raise HTTPException(status_code=501, detail="The connected mail provider can't send attachments yet.") from None
    except Exception as exc:
        await db.rollback()
        log.error("invoice_send_failed", invoice_id=inv_id, error=str(exc)[:200])
        raise HTTPException(status_code=502, detail="The mail provider rejected the message.") from None

    inv.sent_to = recipient
    if body.factoring:
        inv.status = "factored"
        inv.factored_at = inv.factored_at or now
        await _close_followups(db, inv, now)
    elif inv.status in ("draft", "disputed"):
        inv.status = "submitted"
    inv.updated_at = now
    db.add(_audit(inv, user.id, "invoice_sent", {
        "to": recipient, "was": was, "status": inv.status, "factoring": body.factoring,
        "documents": [d.file_name for d in docs], "message_id": sent_id, "total": float(inv.total_amount or 0),
    }))
    await db.commit()
    log.info("invoice_sent", invoice_id=str(inv.id), to=recipient, factoring=body.factoring, docs=len(docs))
    out = invoice_out(inv, load)
    out["sent"] = {"to": recipient, "subject": subject, "documents": [d.file_name for d in docs]}
    return out


# --------------------------------------------------------------------------- #
# Faster pay: one tap to the factoring company, payment follow-ups            #
# --------------------------------------------------------------------------- #


@router.post("/invoices/{invoice_id}/factor")
async def factor_invoice(
    invoice_id: str,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Send the factoring packet in one tap.

    The invoice PDF goes to the carrier's factoring company with the packet
    documents on the load (rate confirmation, BOL, POD, lumper, scale and
    detention papers; damage photos and other files stay out), at the
    carrier's usual fee. Refused, with what's missing, until the POD is on
    file, a factoring company is set up and a mailbox is connected.
    """
    _, carrier_id = current
    inv, load = await _invoice(db, carrier_id, invoice_id)
    if inv.status == "factored":
        raise HTTPException(
            status_code=409,
            detail=f"This invoice already went to {inv.factoring_company or 'your factoring company'}.",
        )
    if inv.status in ("void", "paid"):
        raise HTTPException(status_code=409, detail=f"This invoice is {inv.status}, so it can't be factored.")
    carrier = await _carrier(db, carrier_id)
    docs = await load_docs(db, carrier_id, load.id)

    missing: list[str] = []
    if not pod_on_file(docs):
        missing.append(
            "The POD isn't on file yet. The driver can send it from the app, or you can upload it on the load."
        )
    if not (carrier.factoring_company and carrier.factoring_email):
        missing.append("Add your factoring company and its email in billing settings.")
    if not mailbox_connected(carrier):
        missing.append("Connect your mailbox in Settings so the packet can be sent.")
    if missing:
        raise HTTPException(status_code=409, detail=" ".join(missing))

    body = SendInvoiceBody(document_ids=[str(d.id) for d in packet_docs(docs)], factoring=True)
    return await send_invoice(invoice_id, body, current, db)


async def _close_followups(db: AsyncSession, inv: Invoice, now: datetime) -> None:
    """Skip follow-ups still waiting on an invoice that is no longer the
    broker's to pay (paid, factored, disputed or void)."""
    pending = (
        await db.execute(
            select(InvoiceFollowup).where(
                InvoiceFollowup.invoice_id == inv.id, InvoiceFollowup.status == "pending"
            )
        )
    ).scalars().all()
    for fu in pending:
        fu.status = "skipped"
        fu.decided_at = now


def followup_out(fu: InvoiceFollowup, inv: Invoice, load: Load | None) -> dict[str, Any]:
    return {
        "id": str(fu.id),
        "invoice_id": str(inv.id),
        "invoice_number": inv.invoice_number,
        "load_id": str(inv.load_id),
        "load_number": load.load_number if load else None,
        "bill_to_name": inv.bill_to_name,
        "total": _num(inv.total_amount),
        "due_at": _iso(inv.due_at),
        "overdue_days": overdue_days(inv),
        "step": fu.step,
        "status": fu.status,
        "to": fu.to_email,
        "subject": fu.subject,
        "body": fu.body,
        "created_at": _iso(fu.created_at),
    }


@router.get("/invoice-followups")
async def list_followups(
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Payment follow-ups waiting for the office, oldest invoice first."""
    _, carrier_id = current
    rows = (
        await db.execute(
            select(InvoiceFollowup, Invoice, Load)
            .join(Invoice, Invoice.id == InvoiceFollowup.invoice_id)
            .join(Load, Load.id == Invoice.load_id)
            .where(
                InvoiceFollowup.carrier_id == carrier_id,
                InvoiceFollowup.status == "pending",
                Invoice.status == "submitted",
            )
            .order_by(Invoice.due_at.asc())
            .limit(200)
        )
    ).all()
    return {"followups": [followup_out(fu, inv, load) for fu, inv, load in rows]}


async def _followup(
    db: AsyncSession, carrier_id: uuid.UUID, followup_id: str
) -> tuple[InvoiceFollowup, Invoice, Load]:
    row = (
        await db.execute(
            select(InvoiceFollowup, Invoice, Load)
            .join(Invoice, Invoice.id == InvoiceFollowup.invoice_id)
            .join(Load, Load.id == Invoice.load_id)
            .where(
                InvoiceFollowup.id == _uuid(followup_id, "Follow-up"),
                InvoiceFollowup.carrier_id == carrier_id,
            )
        )
    ).first()
    if row is None:
        raise HTTPException(status_code=404, detail="Follow-up not found")
    return row[0], row[1], row[2]


class FollowupSendBody(BaseModel):
    to: str | None = None
    subject: str | None = None
    body: str | None = None


@router.post("/invoice-followups/{followup_id}/send")
async def send_followup(
    followup_id: str,
    body: FollowupSendBody,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Send a payment follow-up from the carrier's mailbox, with the invoice
    attached. The office may change the address, subject and wording first."""
    user, carrier_id = current
    fu, inv, load = await _followup(db, carrier_id, followup_id)
    if fu.status != "pending":
        raise HTTPException(status_code=409, detail=f"This follow-up was already {fu.status}.")
    if inv.status != "submitted":
        fu.status = "skipped"
        fu.decided_at = utcnow()
        fu.decided_by_user_id = user.id
        await db.commit()
        raise HTTPException(
            status_code=409,
            detail=f"Invoice {inv.invoice_number} is {inv.status} now, so the follow-up wasn't sent.",
        )
    carrier = await _carrier(db, carrier_id)
    if not mailbox_connected(carrier):
        raise HTTPException(
            status_code=409, detail="No mailbox is connected, so nothing can be sent. Connect one in Settings."
        )
    to = _email(body.to if body.to is not None else fu.to_email, "Recipient")
    if not to:
        raise HTTPException(status_code=400, detail="Who should get it? Add an email address.")
    subject = _text(body.subject, "Subject", limit=200) or fu.subject
    message = _text(body.body, "Message", limit=4000) or fu.body

    pdf = render_invoice(inv, carrier, load, **(await _print_extras(db, load, carrier)))
    pdf_name = re.sub(r"[^A-Za-z0-9._-]+", "-", f"Invoice-{inv.invoice_number}") + ".pdf"
    try:
        provider = get_email_provider(carrier)
    except ValueError:
        await db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Connect your email in Settings before sending.",
        ) from None
    fu_id = str(fu.id)
    try:
        sent_id = provider.send_with_attachments(
            to=to, subject=subject, body=message, attachments=[(pdf_name, pdf, "application/pdf")]
        )
    except NotImplementedError:
        await db.rollback()
        raise HTTPException(status_code=501, detail="The connected mail provider can't send attachments yet.") from None
    except Exception as exc:
        await db.rollback()
        log.error("invoice_followup_send_failed", followup_id=fu_id, error=str(exc)[:200])
        raise HTTPException(status_code=502, detail="The mail provider rejected the message.") from None

    now = utcnow()
    edited = subject != fu.subject or message != fu.body or to != fu.to_email
    fu.to_email, fu.subject, fu.body = to, subject, message
    fu.status = "sent"
    fu.decided_at = now
    fu.decided_by_user_id = user.id
    fu.message_id = sent_id if isinstance(sent_id, str) else None
    db.add(_audit(inv, user.id, "invoice_followup_sent", {
        "to": to, "step": fu.step, "edited": edited, "message_id": fu.message_id,
    }))
    await db.commit()
    log.info("invoice_followup_sent", followup_id=fu_id, invoice_id=str(inv.id), step=fu.step)
    return followup_out(fu, inv, load)


@router.post("/invoice-followups/{followup_id}/skip")
async def skip_followup(
    followup_id: str,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Don't send this follow-up. A later step is still drafted if the invoice
    stays unpaid."""
    user, carrier_id = current
    fu, inv, load = await _followup(db, carrier_id, followup_id)
    if fu.status != "pending":
        raise HTTPException(status_code=409, detail=f"This follow-up was already {fu.status}.")
    fu.status = "skipped"
    fu.decided_at = utcnow()
    fu.decided_by_user_id = user.id
    db.add(_audit(inv, user.id, "invoice_followup_skipped", {"step": fu.step}))
    await db.commit()
    return followup_out(fu, inv, load)


class MarkBody(BaseModel):
    status: Literal["submitted", "factored", "paid", "disputed", "void"]
    paid_amount: Any = None
    paid_at: str | None = None
    reason: str | None = None
    factoring_fee_pct: Any = None


@router.post("/invoices/{invoice_id}/mark")
async def mark_invoice(
    invoice_id: str,
    body: MarkBody,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Record what happened to an invoice outside Olink."""
    user, carrier_id = current
    inv, load = await _invoice(db, carrier_id, invoice_id)
    new = body.status
    if new not in TRANSITIONS.get(inv.status, frozenset()):
        raise HTTPException(status_code=409, detail=f"A {inv.status} invoice can't be marked {new}.")
    now = utcnow()
    was = inv.status
    meta: dict[str, Any] = {"was": was, "status": new}

    if new == "submitted":
        if was == "paid":
            inv.paid_at = None
            inv.paid_amount = None
        inv.submitted_at = inv.submitted_at or now
        inv.due_at = inv.due_at or as_naive_utc(inv.submitted_at) + timedelta(
            days=inv.terms_days if inv.terms_days is not None else DEFAULT_TERMS
        )
        inv.disputed_reason = None
    elif new == "factored":
        carrier = await _carrier(db, carrier_id)
        company = carrier.factoring_company
        if not company:
            raise HTTPException(status_code=409, detail="Add your factoring company in billing settings first.")
        inv.factoring_company = company
        pct = _pct(body.factoring_fee_pct, "Factoring fee")
        inv.factoring_fee_pct = pct if pct is not None else carrier.factoring_fee_pct
        inv.factored_at = now
        inv.submitted_at = inv.submitted_at or now
        inv.disputed_reason = None
    elif new == "paid":
        _recompute(inv)
        expected = inv.net_amount if inv.factoring_company and inv.net_amount is not None else inv.total_amount
        amount = parse_money(body.paid_amount, "Amount paid")
        inv.paid_amount = amount if amount is not None else expected
        when = None
        if body.paid_at:
            try:
                when = datetime.fromisoformat(body.paid_at.replace("Z", "+00:00")).replace(tzinfo=None)
            except ValueError:
                raise HTTPException(status_code=400, detail="Payment date isn't a valid date.") from None
            if when > now + timedelta(days=1):
                raise HTTPException(status_code=400, detail="Payment date can't be in the future.")
        inv.paid_at = when or now
        meta["paid_amount"] = float(inv.paid_amount or 0)
    elif new == "disputed":
        reason = _text(body.reason, "Reason", required=True, limit=500)
        inv.disputed_reason = reason
        meta["reason"] = reason
    elif new == "void":
        reason = _text(body.reason, "Reason", required=True, limit=500)
        inv.void_reason = reason
        inv.voided_at = now
        meta["reason"] = reason

    inv.status = new
    _recompute(inv)
    inv.updated_at = now
    if new != "submitted":
        await _close_followups(db, inv, now)
    db.add(_audit(inv, user.id, f"invoice_marked_{new}", meta))
    await db.commit()
    return invoice_out(inv, load)


# --------------------------------------------------------------------------- #
# Billing settings                                                             #
# --------------------------------------------------------------------------- #


def settings_out(c: Carrier) -> dict[str, Any]:
    return {
        "company_name": c.name,
        "mc_number": c.mc_number,
        "dot_number": c.dot_number,
        "address": c.address,
        "contact_email": c.contact_email,
        "contact_phone": c.contact_phone,
        "invoice_prefix": c.invoice_prefix or "",
        "invoice_next_number": c.invoice_next_number or FIRST_NUMBER,
        "invoice_terms_days": c.invoice_terms_days if c.invoice_terms_days is not None else DEFAULT_TERMS,
        "remit_to": c.remit_to,
        "factoring_company": c.factoring_company,
        "factoring_email": c.factoring_email,
        "factoring_fee_pct": _num(c.factoring_fee_pct),
        "factoring_remit_to": c.factoring_remit_to,
        "mailbox_connected": mailbox_connected(c),
    }


@router.get("/billing-settings")
async def get_billing_settings(current: ActiveSubscription, db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    _, carrier_id = current
    return settings_out(await _carrier(db, carrier_id))


class BillingSettings(BaseModel):
    invoice_prefix: str | None = None
    invoice_next_number: Any = None
    invoice_terms_days: Any = None
    remit_to: str | None = None
    factoring_company: str | None = None
    factoring_email: str | None = None
    factoring_fee_pct: Any = None
    factoring_remit_to: str | None = None


@router.put("/billing-settings")
async def put_billing_settings(
    body: BillingSettings,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Where payment goes, the invoice number series, default terms and factoring."""
    user, carrier_id = current
    c = await _carrier(db, carrier_id)
    sent = body.model_fields_set
    before = settings_out(c)
    if "invoice_prefix" in sent:
        prefix = (body.invoice_prefix or "").strip()
        if len(prefix) > 12 or not re.fullmatch(r"[A-Za-z0-9-]*", prefix):
            raise HTTPException(status_code=400, detail="Use up to 12 letters, digits or dashes for the prefix.")
        c.invoice_prefix = prefix or None
    if "invoice_next_number" in sent:
        try:
            n = int(body.invoice_next_number)
        except (TypeError, ValueError):
            raise HTTPException(status_code=400, detail="Next invoice number must be a whole number.") from None
        if n < 1 or n > 99_999_999:
            raise HTTPException(status_code=400, detail="Next invoice number must be between 1 and 99,999,999.")
        c.invoice_next_number = n
    if "invoice_terms_days" in sent:
        c.invoice_terms_days = _days(body.invoice_terms_days, "Terms")
    if "remit_to" in sent:
        c.remit_to = _text(body.remit_to, "Remit-to address", limit=500)
    if "factoring_company" in sent:
        c.factoring_company = _text(body.factoring_company, "Factoring company", limit=200)
    if "factoring_email" in sent:
        c.factoring_email = _email(body.factoring_email, "Factoring email")
    if "factoring_fee_pct" in sent:
        c.factoring_fee_pct = _pct(body.factoring_fee_pct, "Factoring fee")
    if "factoring_remit_to" in sent:
        c.factoring_remit_to = _text(body.factoring_remit_to, "Factoring remit-to address", limit=500)
    after = settings_out(c)
    changes = {k: [before[k], after[k]] for k in before if before[k] != after[k]}
    db.add(AuditLog(
        carrier_id=carrier_id, actor="operator", action="billing_settings_changed",
        entity_type="carrier", entity_id=str(carrier_id),
        log_metadata={"user_id": str(user.id), "changes": changes},
    ))
    await db.commit()
    return after
