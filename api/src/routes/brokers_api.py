"""Brokers: the carrier's broker list, and an FMCSA check on each broker.

Mounted under /operator.

  GET    /operator/brokers                 — saved brokers with their numbers, plus brokers
                                             seen on loads that aren't saved yet
  GET    /operator/brokers/lookup?mc=&dot= — FMCSA check on a number, nothing saved
  GET    /operator/brokers/{id}            — one broker with its loads
  POST   /operator/brokers                 — save a broker
  PATCH  /operator/brokers/{id}            — edit, mark verified, block or unblock
  DELETE /operator/brokers/{id}            — remove a saved broker (its loads stay)
  POST   /operator/brokers/{id}/check      — run the FMCSA check and keep the result

Saving or editing a broker links the carrier's loads that match it (see
src/services/brokers.py), so invoices pick up its payment terms and billing
email, and its days-to-pay come from real paid invoices.

The email pipeline (src/services/broker_verify.py) reads these records: a
verified broker's domains count as that broker, and a blocked broker's mail is
held. So free-mail domains are refused as broker domains, and verifying,
blocking and changing domains are written to the audit log. Adding a domain to a
verified broker puts it back to pending until someone verifies it again.
Only the owner and dispatchers can verify, block or change brokers (roles.py).
"""

import re
import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any

import structlog
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.deps import ActiveSubscription, CurrentUser
from src.config import settings
from src.db.models import AuditLog, Broker, Invoice, Load, RateConfirmation, User
from src.db.session import get_db
from src.services.broker_watch import apply_check as apply_fmcsa_check
from src.services.broker_watch import record_change as record_fmcsa_change
from src.services.brokers import (
    FREE_MAIL_DOMAINS,
    best_broker,
    email_domain,
    link_loads_to,
    norm_name,
    usable_domains,
)
from src.services.fmcsa import check_broker, clean_number
from src.utils.time import as_naive_utc, utcnow

log = structlog.get_logger()
router = APIRouter()

DONE = frozenset({"delivered", "cancelled"})
VERIFICATION = frozenset({"verified", "pending", "blocked"})
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_DOMAIN_RE = re.compile(r"^[a-z0-9-]+(\.[a-z0-9-]+)+$")


# --------------------------------------------------------------------------- #
# Validation                                                                   #
# --------------------------------------------------------------------------- #


def _text(value: str | None, *, max_len: int = 200) -> str | None:
    if value is None:
        return None
    value = value.strip()
    if not value:
        return None
    if len(value) > max_len:
        raise HTTPException(status_code=400, detail=f"Keep it under {max_len} characters.")
    return value


def _email(value: str | None) -> str | None:
    v = _text(value, max_len=254)
    if v is None:
        return None
    if not _EMAIL_RE.match(v):
        raise HTTPException(status_code=400, detail="That email address doesn't look right.")
    return v.lower()


def _number(value: str | None, label: str) -> str | None:
    v = _text(value, max_len=20)
    if v is None:
        return None
    digits = clean_number(v).lstrip("0")
    if not digits or len(digits) > 8:
        raise HTTPException(status_code=400, detail=f"{label} should be up to 8 digits.")
    # Leading zeros dropped, so "MC-012345" and "12345" are the same broker.
    return digits


def _terms(value: int | None) -> int | None:
    if value is None:
        return None
    if value < 0 or value > 180:
        raise HTTPException(status_code=400, detail="Payment terms should be 0 to 180 days.")
    return value


def _domains(values: list[str] | None) -> list[str]:
    out: list[str] = []
    for raw in values or []:
        d = (raw or "").strip().lower().lstrip("@")
        if "@" in d:
            d = d.rsplit("@", 1)[-1]
        if not d:
            continue
        if d in FREE_MAIL_DOMAINS:
            raise HTTPException(
                status_code=400,
                detail=(
                    f"{d} is a free email service anyone can use, so it can't stand for one broker."
                ),
            )
        if not _DOMAIN_RE.match(d):
            raise HTTPException(status_code=400, detail=f"{d} doesn't look like an email domain.")
        if d not in out:
            out.append(d)
    if len(out) > 10:
        raise HTTPException(status_code=400, detail="Keep it to 10 domains.")
    return out


def _with_email_domain(
    domains: list[str], *emails: str | None, taken: set[str] | frozenset[str] = frozenset()
) -> list[str]:
    """Add each email's domain, unless it's free mail or another broker's already."""
    for e in emails:
        d = email_domain(e)
        if d and d not in FREE_MAIL_DOMAINS and d not in domains and d not in taken:
            domains.append(d)
    return domains


async def _domain_owners(
    db: AsyncSession, carrier_id: uuid.UUID, domains: list[str], exclude: uuid.UUID | None = None
) -> dict[str, str]:
    """Which of these domains another saved broker of this carrier already has.

    A domain stands for one broker: the inbox looks a sender's domain up and
    expects one answer (services/broker_verify.py), so two brokers on one
    domain would leave it unable to tell them apart.
    """
    if not domains:
        return {}
    q = select(Broker.company_name, Broker.domains).where(
        Broker.carrier_id == carrier_id, Broker.domains.overlap(domains)
    )
    if exclude is not None:
        q = q.where(Broker.id != exclude)
    owners: dict[str, str] = {}
    for name, theirs in (await db.execute(q)).all():
        for d in theirs or []:
            if d in domains:
                owners.setdefault(d, name)
    return owners


def _refuse_taken(owners: dict[str, str]) -> None:
    if owners:
        d, name = next(iter(owners.items()))
        raise HTTPException(
            status_code=409,
            detail=f"{d} already belongs to {name}. A domain can stand for one broker only.",
        )


# --------------------------------------------------------------------------- #
# Output                                                                       #
# --------------------------------------------------------------------------- #


def _iso(dt: datetime | None) -> str | None:
    return dt.isoformat() if dt else None


def _num(v: Decimal | float | None) -> float | None:
    return float(v) if v is not None else None


def fmcsa_out(b: Broker) -> dict[str, Any] | None:
    if not b.fmcsa_status:
        return None
    data = dict(b.fmcsa_data or {})
    data["status"] = b.fmcsa_status
    data["checked_at"] = _iso(b.fmcsa_checked_at)
    return data


def _empty_stats() -> dict[str, Any]:
    return {
        "loads": 0,
        "open_loads": 0,
        "revenue": 0.0,
        "last_load_at": None,
        "paid_invoices": 0,
        "avg_days_to_pay": None,
        "owed": 0.0,
        "overdue": 0,
    }


def broker_out(b: Broker, stats: dict[str, Any] | None = None) -> dict[str, Any]:
    return {
        "id": str(b.id),
        "company_name": b.company_name,
        "mc_number": b.mc_number,
        "dot_number": b.dot_number,
        "contact_name": b.contact_name,
        "email": b.email,
        "phone": b.phone,
        "billing_email": b.billing_email,
        "billing_address": b.billing_address,
        "payment_terms": b.payment_terms,
        "domains": usable_domains(b.domains),
        "is_preferred": bool(b.is_preferred),
        "is_blocked": bool(b.is_blocked) or b.verification_status == "blocked",
        "block_reason": b.block_reason,
        "verification_status": b.verification_status or "pending",
        "verified_at": _iso(b.verified_at),
        "notes": b.notes,
        "fmcsa": fmcsa_out(b),
        "created_at": _iso(b.created_at),
        "updated_at": _iso(b.updated_at),
        "stats": stats or _empty_stats(),
    }


async def _load_rows(db: AsyncSession, carrier_id: uuid.UUID) -> list[Any]:
    return list(
        (
            await db.execute(
                select(
                    Load.id,
                    Load.load_number,
                    Load.status,
                    Load.rate,
                    Load.created_at,
                    Load.broker_id,
                    Load.broker_name,
                    Load.broker_email,
                    Load.pickup_location,
                    Load.delivery_location,
                ).where(Load.carrier_id == carrier_id)
            )
        ).all()
    )


def _owner_of(row: Any, brokers: list[Broker], by_id: dict[uuid.UUID, Broker]) -> Broker | None:
    if row.broker_id and row.broker_id in by_id:
        return by_id[row.broker_id]
    return best_broker(brokers, row.broker_name, row.broker_email)


async def _stats(
    db: AsyncSession, carrier_id: uuid.UUID, brokers: list[Broker], rows: list[Any]
) -> tuple[dict[uuid.UUID, dict[str, Any]], dict[uuid.UUID, uuid.UUID]]:
    """Per-broker numbers, and which broker each load belongs to."""
    by_id = {b.id: b for b in brokers}
    stats = {b.id: _empty_stats() for b in brokers}
    owner: dict[uuid.UUID, uuid.UUID] = {}
    for r in rows:
        b = _owner_of(r, brokers, by_id)
        if b is None:
            continue
        owner[r.id] = b.id
        s = stats[b.id]
        s["loads"] += 1
        if r.status not in DONE:
            s["open_loads"] += 1
        if r.status != "cancelled" and r.rate is not None:
            s["revenue"] += float(r.rate)
        if r.created_at and (
            s["last_load_at"] is None or r.created_at.isoformat() > s["last_load_at"]
        ):
            s["last_load_at"] = r.created_at.isoformat()

    if owner:
        invs = (
            await db.execute(
                select(
                    Invoice.load_id,
                    Invoice.status,
                    Invoice.total_amount,
                    Invoice.amount,
                    Invoice.submitted_at,
                    Invoice.paid_at,
                    Invoice.due_at,
                    Invoice.factored_at,
                ).where(Invoice.carrier_id == carrier_id, Invoice.load_id.in_(list(owner)))
            )
        ).all()
        now = utcnow()
        days: dict[uuid.UUID, list[int]] = {}
        for i in invs:
            bid = owner.get(i.load_id)
            if bid is None:
                continue
            s = stats[bid]
            total = float(i.total_amount if i.total_amount is not None else i.amount or 0)
            if i.status in ("submitted", "disputed"):
                s["owed"] += total
                if i.due_at and as_naive_utc(i.due_at) < now:
                    s["overdue"] += 1
            # Days to pay is the broker's own speed, so factored invoices
            # (paid by the factoring company) don't count.
            if i.status == "paid" and i.paid_at and i.submitted_at and not i.factored_at:
                s["paid_invoices"] += 1
                days.setdefault(bid, []).append(max(0, (as_naive_utc(i.paid_at) - as_naive_utc(i.submitted_at)).days))
        for bid, ds in days.items():
            stats[bid]["avg_days_to_pay"] = round(sum(ds) / len(ds))
    for s in stats.values():
        s["revenue"] = round(s["revenue"], 2)
        s["owed"] = round(s["owed"], 2)
    return stats, owner


def _unsaved(rows: list[Any], owner: dict[uuid.UUID, uuid.UUID]) -> list[dict[str, Any]]:
    """Brokers seen on loads that no saved broker claims, grouped by email or name."""
    groups: dict[str, dict[str, Any]] = {}
    for r in rows:
        if r.id in owner:
            continue
        email = (r.broker_email or "").strip().lower() or None
        name = (r.broker_name or "").strip() or None
        key = email or (norm_name(name) if name else "")
        if not key:
            continue
        g = groups.setdefault(
            key,
            {
                "key": key,
                "company_name": name,
                "email": email,
                "load_ids": [],
                "loads": 0,
                "open_loads": 0,
                "revenue": 0.0,
                "last_load_at": None,
            },
        )
        if not g["company_name"] and name:
            g["company_name"] = name
        g["load_ids"].append(str(r.id))
        g["loads"] += 1
        if r.status not in DONE:
            g["open_loads"] += 1
        if r.status != "cancelled" and r.rate is not None:
            g["revenue"] += float(r.rate)
        if r.created_at and (
            g["last_load_at"] is None or r.created_at.isoformat() > g["last_load_at"]
        ):
            g["last_load_at"] = r.created_at.isoformat()
    out = list(groups.values())
    for g in out:
        g["revenue"] = round(g["revenue"], 2)
    out.sort(key=lambda g: g["last_load_at"] or "", reverse=True)
    return out


async def _get(db: AsyncSession, carrier_id: uuid.UUID, broker_id: str) -> Broker:
    try:
        bid = uuid.UUID(broker_id)
    except ValueError:
        raise HTTPException(status_code=404, detail="Broker not found.") from None
    b = (
        await db.execute(select(Broker).where(Broker.id == bid, Broker.carrier_id == carrier_id))
    ).scalar_one_or_none()
    if b is None:
        raise HTTPException(status_code=404, detail="Broker not found.")
    return b


def _audit(
    carrier_id: uuid.UUID, user: User, action: str, b: Broker, meta: dict[str, Any]
) -> AuditLog:
    return AuditLog(
        carrier_id=carrier_id,
        actor=f"user:{user.id}",
        action=action,
        entity_type="broker",
        entity_id=str(b.id),
        log_metadata={"name": b.company_name, **meta},
    )


async def _one_out(db: AsyncSession, b: Broker) -> dict[str, Any]:
    brokers = list(
        (await db.execute(select(Broker).where(Broker.carrier_id == b.carrier_id))).scalars().all()
    )
    rows = await _load_rows(db, b.carrier_id)
    stats, _ = await _stats(db, b.carrier_id, brokers, rows)
    return broker_out(b, stats.get(b.id))


async def _save(db: AsyncSession, b: Broker) -> None:
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(
            status_code=409, detail="You already have a broker saved with that MC number."
        ) from None


# --------------------------------------------------------------------------- #
# Routes                                                                       #
# --------------------------------------------------------------------------- #


@router.get("/brokers")
async def list_brokers(current: CurrentUser, db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    _, carrier_id = current
    brokers = list(
        (
            await db.execute(
                select(Broker).where(Broker.carrier_id == carrier_id).order_by(Broker.company_name)
            )
        )
        .scalars()
        .all()
    )
    rows = await _load_rows(db, carrier_id)
    stats, owner = await _stats(db, carrier_id, brokers, rows)
    # Which loads are whose, so the screens can show each broker's loads from
    # the load list they already have.
    ids: dict[uuid.UUID, list[str]] = {}
    for load_id, bid in owner.items():
        ids.setdefault(bid, []).append(str(load_id))
    return {
        "brokers": [{**broker_out(b, stats[b.id]), "load_ids": ids.get(b.id, [])} for b in brokers],
        "unsaved": _unsaved(rows, owner),
        "fmcsa_ready": bool(settings.fmcsa_api_key),
    }


@router.get("/brokers/lookup")
async def lookup(
    current: CurrentUser,
    mc: str | None = Query(None, max_length=20),
    dot: str | None = Query(None, max_length=20),
) -> dict[str, Any]:
    """FMCSA check on a number before saving the broker. Nothing is stored."""
    if not clean_number(mc) and not clean_number(dot):
        raise HTTPException(status_code=400, detail="Enter an MC or DOT number to check.")
    result = await check_broker(mc=mc, dot=dot)
    out = result.to_dict()
    out["checked_at"] = utcnow().isoformat()
    return out


@router.get("/brokers/{broker_id}")
async def get_broker(
    broker_id: str, current: CurrentUser, db: AsyncSession = Depends(get_db)
) -> dict[str, Any]:
    _, carrier_id = current
    b = await _get(db, carrier_id, broker_id)
    brokers = list(
        (await db.execute(select(Broker).where(Broker.carrier_id == carrier_id))).scalars().all()
    )
    rows = await _load_rows(db, carrier_id)
    stats, owner = await _stats(db, carrier_id, brokers, rows)
    mine = [r for r in rows if owner.get(r.id) == b.id]
    mine.sort(key=lambda r: r.created_at or datetime.min, reverse=True)
    inv_by_load: dict[uuid.UUID, Any] = {}
    if mine:
        for i in (
            await db.execute(
                select(Invoice.load_id, Invoice.status, Invoice.invoice_number).where(
                    Invoice.carrier_id == carrier_id,
                    Invoice.load_id.in_([r.id for r in mine]),
                    Invoice.status != "void",
                )
            )
        ).all():
            inv_by_load[i.load_id] = i
    out = broker_out(b, stats.get(b.id))
    out["loads"] = [
        {
            "id": str(r.id),
            "load_number": r.load_number,
            "status": r.status,
            "rate": _num(r.rate),
            "pickup_location": r.pickup_location,
            "delivery_location": r.delivery_location,
            "created_at": _iso(r.created_at),
            "invoice_status": inv_by_load[r.id].status if r.id in inv_by_load else None,
            "invoice_number": inv_by_load[r.id].invoice_number if r.id in inv_by_load else None,
        }
        for r in mine[:100]
    ]
    return out


class BrokerIn(BaseModel):
    company_name: str
    mc_number: str | None = None
    dot_number: str | None = None
    contact_name: str | None = None
    email: str | None = None
    phone: str | None = None
    billing_email: str | None = None
    billing_address: str | None = None
    payment_terms: int | None = None
    domains: list[str] | None = None
    is_preferred: bool = False
    notes: str | None = None
    check_fmcsa: bool = True


class BrokerPatch(BaseModel):
    company_name: str | None = None
    mc_number: str | None = None
    dot_number: str | None = None
    contact_name: str | None = None
    email: str | None = None
    phone: str | None = None
    billing_email: str | None = None
    billing_address: str | None = None
    payment_terms: int | None = None
    domains: list[str] | None = None
    is_preferred: bool | None = None
    notes: str | None = None
    verification_status: str | None = None
    block_reason: str | None = None


async def _run_check(b: Broker) -> list[dict[str, Any]]:
    """Check the broker with FMCSA now. Returns what changed since the last check."""
    if not (b.mc_number or b.dot_number):
        return []
    result = await check_broker(mc=b.mc_number, dot=None if b.mc_number else b.dot_number)
    return apply_fmcsa_check(b, result)


@router.post("/brokers", status_code=201)
async def create_broker(
    body: BrokerIn, current: ActiveSubscription, db: AsyncSession = Depends(get_db)
) -> dict[str, Any]:
    user, carrier_id = current
    name = _text(body.company_name, max_len=160)
    if not name:
        raise HTTPException(status_code=400, detail="Broker name is required.")
    email = _email(body.email)
    billing_email = _email(body.billing_email)
    domains = _domains(body.domains)
    _refuse_taken(await _domain_owners(db, carrier_id, domains))
    auto = _with_email_domain([], email, billing_email)
    taken = set(await _domain_owners(db, carrier_id, auto))
    b = Broker(
        id=uuid.uuid4(),
        carrier_id=carrier_id,
        company_name=name,
        mc_number=_number(body.mc_number, "MC number"),
        dot_number=_number(body.dot_number, "DOT number"),
        contact_name=_text(body.contact_name, max_len=120),
        email=email,
        phone=_text(body.phone, max_len=40),
        billing_email=billing_email,
        billing_address=_text(body.billing_address, max_len=500),
        payment_terms=_terms(body.payment_terms),
        domains=_with_email_domain(domains, email, billing_email, taken=taken),
        is_preferred=body.is_preferred,
        notes=_text(body.notes, max_len=2000),
        verification_status="pending",
        updated_at=utcnow(),
    )
    if (
        b.mc_number
        and (
            await db.execute(
                select(Broker.id).where(
                    Broker.carrier_id == carrier_id, Broker.mc_number == b.mc_number
                )
            )
        ).first()
    ):
        raise HTTPException(
            status_code=409, detail="You already have a broker saved with that MC number."
        )
    db.add(b)
    await db.flush()
    linked = await link_loads_to(db, b)
    if body.check_fmcsa:
        await _run_check(b)
    db.add(_audit(carrier_id, user, "broker_created", b, {"linked_loads": linked}))
    await _save(db, b)
    await db.refresh(b)
    return await _one_out(db, b)


@router.patch("/brokers/{broker_id}")
async def update_broker(
    broker_id: str,
    body: BrokerPatch,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    user, carrier_id = current
    b = await _get(db, carrier_id, broker_id)
    sent = body.model_fields_set
    changed: list[str] = []

    if "company_name" in sent:
        name = _text(body.company_name, max_len=160)
        if not name:
            raise HTTPException(status_code=400, detail="Broker name is required.")
        b.company_name = name
        changed.append("company_name")
    if "mc_number" in sent:
        mc = _number(body.mc_number, "MC number")
        if (
            mc
            and mc != b.mc_number
            and (
                await db.execute(
                    select(Broker.id).where(
                        Broker.carrier_id == carrier_id, Broker.mc_number == mc, Broker.id != b.id
                    )
                )
            ).first()
        ):
            raise HTTPException(
                status_code=409, detail="You already have a broker saved with that MC number."
            )
        if mc != b.mc_number:
            b.fmcsa_status, b.fmcsa_checked_at, b.fmcsa_data = None, None, None
        b.mc_number = mc
        changed.append("mc_number")
    if "dot_number" in sent:
        b.dot_number = _number(body.dot_number, "DOT number")
        changed.append("dot_number")
    for field, maxlen in (
        ("contact_name", 120),
        ("phone", 40),
        ("billing_address", 500),
        ("notes", 2000),
    ):
        if field in sent:
            setattr(b, field, _text(getattr(body, field), max_len=maxlen))
            changed.append(field)
    if "email" in sent:
        b.email = _email(body.email)
        changed.append("email")
    if "billing_email" in sent:
        b.billing_email = _email(body.billing_email)
        changed.append("billing_email")
    if "payment_terms" in sent:
        b.payment_terms = _terms(body.payment_terms)
        changed.append("payment_terms")
    if "is_preferred" in sent and body.is_preferred is not None:
        b.is_preferred = body.is_preferred
        changed.append("is_preferred")
    domains_before = set(usable_domains(b.domains))
    if "domains" in sent:
        before = usable_domains(b.domains)
        new_domains = _domains(body.domains)
        _refuse_taken(await _domain_owners(db, carrier_id, new_domains, exclude=b.id))
        b.domains = new_domains
        changed.append("domains")
        if before != b.domains:
            db.add(
                _audit(
                    carrier_id,
                    user,
                    "broker_domains_changed",
                    b,
                    {"before": before, "after": b.domains},
                )
            )
    elif "email" in sent or "billing_email" in sent:
        auto = _with_email_domain([], b.email, b.billing_email)
        taken = set(await _domain_owners(db, carrier_id, auto, exclude=b.id))
        b.domains = _with_email_domain(
            usable_domains(b.domains), b.email, b.billing_email, taken=taken
        )

    # A verified broker's domains are trusted for automatic replies, so a domain
    # added later isn't trusted on the strength of the old check: the broker goes
    # back to pending until someone verifies it again (in this same save, or later).
    added = set(usable_domains(b.domains)) - domains_before
    reverify = (
        bool(added)
        and b.verification_status == "verified"
        and body.verification_status != "verified"
    )
    if reverify:
        db.add(
            _audit(
                carrier_id,
                user,
                "broker_pending_new_domain",
                b,
                {"from": "verified", "added_domains": sorted(added)},
            )
        )
        b.verification_status = "pending"
        b.verified_at = b.verified_by = None
        changed.append("verification_status")

    if "verification_status" in sent and body.verification_status is not None:
        status = body.verification_status
        if status not in VERIFICATION:
            raise HTTPException(
                status_code=400, detail="Status must be verified, pending or blocked."
            )
        if status == "blocked":
            reason = _text(body.block_reason, max_len=300)
            if not reason:
                raise HTTPException(status_code=400, detail="Say why you're blocking this broker.")
            b.is_blocked, b.block_reason = True, reason
        else:
            b.is_blocked, b.block_reason = False, None
        if status == "verified":
            b.verified_at, b.verified_by = utcnow(), f"user:{user.id}"
        if status != b.verification_status:
            db.add(
                _audit(
                    carrier_id,
                    user,
                    f"broker_{status}",
                    b,
                    {"from": b.verification_status, "reason": b.block_reason},
                )
            )
        b.verification_status = status
        changed.append("verification_status")
    elif "block_reason" in sent and b.verification_status == "blocked":
        reason = _text(body.block_reason, max_len=300)
        if reason:
            b.block_reason = reason
            changed.append("block_reason")

    if changed:
        b.updated_at = utcnow()
        await db.flush()
        linked = await link_loads_to(db, b)
        db.add(
            _audit(
                carrier_id, user, "broker_updated", b, {"fields": changed, "linked_loads": linked}
            )
        )
        await _save(db, b)
        await db.refresh(b)
    return await _one_out(db, b)


@router.delete("/brokers/{broker_id}")
async def delete_broker(
    broker_id: str, current: ActiveSubscription, db: AsyncSession = Depends(get_db)
) -> dict[str, Any]:
    """Remove a saved broker. Its loads and invoices stay, with the broker name typed on them."""
    user, carrier_id = current
    b = await _get(db, carrier_id, broker_id)
    await db.execute(
        update(Load)
        .where(Load.carrier_id == carrier_id, Load.broker_id == b.id)
        .values(broker_id=None)
    )
    await db.execute(
        update(RateConfirmation)
        .where(RateConfirmation.carrier_id == carrier_id, RateConfirmation.broker_id == b.id)
        .values(broker_id=None)
    )
    db.add(_audit(carrier_id, user, "broker_deleted", b, {"mc": b.mc_number}))
    await db.delete(b)
    await db.commit()
    return {"deleted": True, "id": broker_id}


@router.post("/brokers/{broker_id}/check")
async def check_saved_broker(
    broker_id: str, current: ActiveSubscription, db: AsyncSession = Depends(get_db)
) -> dict[str, Any]:
    user, carrier_id = current
    b = await _get(db, carrier_id, broker_id)
    if not (b.mc_number or b.dot_number):
        raise HTTPException(status_code=400, detail="Add the broker's MC or DOT number first.")
    if not settings.fmcsa_api_key:
        raise HTTPException(
            status_code=503, detail="FMCSA checks aren't switched on for this account yet."
        )
    changes = await _run_check(b)
    if b.fmcsa_status:
        db.add(_audit(carrier_id, user, "broker_fmcsa_checked", b, {"status": b.fmcsa_status}))
    if changes:
        await record_fmcsa_change(db, b, changes, actor=getattr(user, "email", None) or "operator")
    b.updated_at = utcnow()
    await db.commit()
    await db.refresh(b)
    return await _one_out(db, b)
