"""QuickBooks Online: connect the carrier's books and send invoices there.

GET    /operator/accounting                      connected or not, and the last sync
POST   /operator/accounting/quickbooks/start     Intuit sign-in address (owner, accountant)
POST   /operator/accounting/quickbooks/finish    finish on the dashboard (owner, accountant)
DELETE /operator/accounting/quickbooks           disconnect, and tell Intuit (owner, accountant)
POST   /operator/invoices/{id}/quickbooks        put one invoice (and its payment) in QuickBooks
POST   /operator/accounting/quickbooks/check-payments
                                                 mark invoices paid that were paid in QuickBooks

The sign-in works like Outlook's: Intuit sends the person back to the
dashboard page /settings/quickbooks, which hands over the code, the signed
state and the company id while still signed in to Dispatch. Only the refresh
token is kept, encrypted, and a new one from Intuit is always saved.

Nothing goes to QuickBooks on its own: each invoice is sent when someone in
the office presses the button. Payments come back the other way: about every
hour Dispatch asks QuickBooks which sent invoices are paid there and marks
them paid here (services/quickbooks_payments.py), and the office can check
right away with the Check QuickBooks payments button. Dispatch only reads
QuickBooks for this; it never changes anything there by itself.
"""

from __future__ import annotations

import asyncio
from datetime import datetime
from decimal import Decimal
from typing import Any
from urllib.parse import urlencode

import structlog
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.deps import ActiveSubscription, CurrentUser
from src.config import settings
from src.db.models import Carrier, Invoice, Load
from src.db.session import get_db
from src.integrations.accounting import quickbooks as qbo
from src.integrations.accounting.quickbooks import AccountingError, AccountingLoginError, QuickBooks
from src.routes import invoices_api
from src.services.encryption import decrypt, encrypt, encryption_ready
from src.services.invoice_pdf import invoice_lines
from src.services.oauth_state import BadState, check_state, make_state
from src.utils.time import utcnow

log = structlog.get_logger()
router = APIRouter()

# Invoices the broker has been sent. Drafts aren't in the books yet; void ones never are.
SENDABLE = frozenset({"submitted", "factored", "paid", "disputed"})
# Still waiting on the broker: QuickBooks may know they were paid.
UNPAID = frozenset({"submitted", "factored", "disputed"})


def _available() -> bool:
    """Needs the Intuit app settings, and (in production) the encryption key."""
    return qbo.quickbooks_configured() and (
        settings.env != "production" or encryption_ready()
    )


def accounting_status(carrier: Carrier) -> dict[str, Any]:
    cfg = carrier.accounting or {}
    connected = bool(cfg.get("refresh_token_enc") and cfg.get("realm_id"))
    return {
        "provider": "quickbooks" if connected else None,
        "connected": connected,
        "company_name": cfg.get("company_name") if connected else None,
        "connected_at": cfg.get("connected_at") if connected else None,
        "last_sync_at": cfg.get("last_sync_at") if connected else None,
        "payments_checked_at": cfg.get("payments_checked_at") if connected else None,
        "problem": cfg.get("last_error") if connected else None,
        "available": _available(),
        "sandbox": (settings.quickbooks_environment or "").lower() == "sandbox",
    }


async def _carrier(db: AsyncSession, carrier_id: Any, *, lock: bool = False) -> Carrier:
    q = select(Carrier).where(Carrier.id == carrier_id)
    if lock:
        q = q.with_for_update()
    carrier = (await db.execute(q)).scalar_one_or_none()
    if carrier is None:
        raise HTTPException(status_code=404, detail="Carrier not found")
    return carrier


def _books(carrier: Carrier) -> QuickBooks:
    cfg = carrier.accounting or {}
    if not (cfg.get("refresh_token_enc") and cfg.get("realm_id")):
        raise HTTPException(status_code=409, detail="Connect QuickBooks in Settings first.")
    if not _available():
        raise HTTPException(status_code=503, detail="QuickBooks isn't available right now.")
    return QuickBooks(cfg)


def _keep(carrier: Carrier, books: QuickBooks | None, **changes: Any) -> None:
    """Save sync state, and always the newest refresh token from Intuit."""
    cfg = dict(carrier.accounting or {})
    cfg.update(changes)
    if books is not None:
        if books.new_refresh_token_enc:
            cfg["refresh_token_enc"] = books.new_refresh_token_enc
        if books.item_id:
            cfg["item_id"] = books.item_id
    carrier.accounting = cfg


async def _failed(
    db: AsyncSession, carrier: Carrier, books: QuickBooks, e: Exception
) -> HTTPException:
    """Record the failure (keeping any new token) and say what to do."""
    login = isinstance(e, AccountingLoginError)
    _keep(carrier, books, last_error="login" if login else "sync")
    await db.commit()
    if login:
        return HTTPException(
            status_code=409,
            detail="QuickBooks signed Dispatch out. Connect QuickBooks again in Settings.",
        )
    return HTTPException(status_code=502, detail=f"QuickBooks didn't take it: {e}")


# --------------------------------------------------------------------------- #
# Connect                                                                       #
# --------------------------------------------------------------------------- #


@router.get("/accounting")
async def get_accounting(
    current: CurrentUser, db: AsyncSession = Depends(get_db)
) -> dict[str, Any]:
    _, carrier_id = current
    return accounting_status(await _carrier(db, carrier_id))


@router.post("/accounting/quickbooks/start")
async def quickbooks_start(current: CurrentUser) -> dict[str, str]:
    user, carrier_id = current
    if not _available():
        raise HTTPException(status_code=503, detail="QuickBooks isn't available yet.")
    params = {
        "client_id": settings.quickbooks_client_id,
        "response_type": "code",
        "scope": qbo.SCOPE,
        "redirect_uri": settings.quickbooks_redirect_uri,
        "state": make_state("quickbooks", carrier_id, user.id),
    }
    return {
        "url": f"{qbo.AUTHORIZE_URL}?{urlencode(params)}",
        "return_to": settings.quickbooks_redirect_uri,
    }


class QuickBooksFinish(BaseModel):
    code: str = Field(min_length=1, max_length=4096)
    state: str = Field(min_length=1, max_length=2048)
    realm_id: str = Field(min_length=1, max_length=40, pattern=r"^[0-9]+$")


@router.post("/accounting/quickbooks/finish")
async def quickbooks_finish(
    body: QuickBooksFinish, current: CurrentUser, db: AsyncSession = Depends(get_db)
) -> dict[str, Any]:
    user, carrier_id = current
    if not _available():
        raise HTTPException(status_code=503, detail="QuickBooks isn't available yet.")
    try:
        check_state(body.state, "quickbooks", carrier_id, user.id)
    except BadState:
        raise HTTPException(
            status_code=400,
            detail="This QuickBooks sign-in expired or was started by someone else. Start again.",
        ) from None
    try:
        tokens = await asyncio.to_thread(qbo.exchange_code, body.code)
        if not tokens.get("refresh_token"):
            raise AccountingLoginError("no refresh token")
        books = QuickBooks.from_tokens(body.realm_id, tokens)
        company = await asyncio.to_thread(books.company_name)
    except AccountingLoginError:
        raise HTTPException(
            status_code=400, detail="Intuit didn't accept the sign-in. Start again."
        ) from None
    except AccountingError:
        raise HTTPException(
            status_code=502, detail="Couldn't reach QuickBooks. Try again in a moment."
        ) from None

    carrier = await _carrier(db, carrier_id, lock=True)
    old = carrier.accounting or {}
    same_company = old.get("realm_id") == body.realm_id
    carrier.accounting = {
        "provider": "quickbooks",
        "realm_id": body.realm_id,
        "company_name": company,
        "refresh_token_enc": books.new_refresh_token_enc or encrypt(str(tokens["refresh_token"])),
        "connected_at": utcnow().isoformat(),
        "connected_by": str(user.id),
        # The item belongs to one company; forget it when the company changes.
        **({"item_id": old["item_id"]} if same_company and old.get("item_id") else {}),
    }
    await db.commit()
    log.info("quickbooks_connected", carrier_id=str(carrier_id))
    return accounting_status(carrier)


@router.delete("/accounting/quickbooks")
async def quickbooks_disconnect(
    current: CurrentUser, db: AsyncSession = Depends(get_db)
) -> dict[str, Any]:
    _, carrier_id = current
    carrier = await _carrier(db, carrier_id, lock=True)
    cfg = carrier.accounting or {}
    if not cfg.get("refresh_token_enc"):
        raise HTTPException(status_code=409, detail="QuickBooks isn't connected.")
    revoked = False
    if qbo.quickbooks_configured():
        try:
            revoked = await asyncio.to_thread(qbo.revoke, decrypt(cfg["refresh_token_enc"]))
        except Exception:  # noqa: BLE001 — disconnecting here must not depend on Intuit
            revoked = False
    carrier.accounting = None
    await db.commit()
    log.info("quickbooks_disconnected", carrier_id=str(carrier_id), revoked=revoked)
    return {**accounting_status(carrier), "revoked": revoked}


# --------------------------------------------------------------------------- #
# Invoices                                                                      #
# --------------------------------------------------------------------------- #


def invoice_data(inv: Invoice, load: Load) -> dict[str, Any]:
    """What goes on the QuickBooks invoice."""
    when = inv.submitted_at or inv.created_at or utcnow()
    memo = " · ".join(p for p in (
        f"Olink Dispatch load {load.load_number}" if load.load_number else "Olink Dispatch",
        f"Ref {inv.reference}" if inv.reference else "",
        (f"{load.pickup_location or '?'} to {load.delivery_location or '?'}"
         if (load.pickup_location or load.delivery_location) else ""),
    ) if p)
    return {
        "customer_name": inv.bill_to_name or load.broker_name or "",
        "customer_email": inv.bill_to_email or None,
        "number": inv.invoice_number,
        "txn_date": when.date().isoformat(),
        "due_date": inv.due_at.date().isoformat() if inv.due_at else None,
        "lines": invoice_lines(inv),
        "memo": memo,
    }


@router.post("/invoices/{invoice_id}/quickbooks")
async def send_to_quickbooks(
    invoice_id: str, current: ActiveSubscription, db: AsyncSession = Depends(get_db)
) -> dict[str, Any]:
    user, carrier_id = current
    carrier = await _carrier(db, carrier_id, lock=True)
    books = _books(carrier)
    inv, load = await invoices_api._invoice(db, carrier_id, invoice_id)
    if inv.status not in SENDABLE:
        raise HTTPException(
            status_code=409,
            detail="Send the invoice to the broker first." if inv.status == "draft"
            else "A void invoice doesn't go to QuickBooks.",
        )
    data = invoice_data(inv, load)
    if not data["customer_name"].strip():
        raise HTTPException(status_code=409, detail="Add who the invoice is billed to first.")
    if not data["lines"]:
        raise HTTPException(status_code=409, detail="The invoice has no charges.")

    payment: dict[str, Any] | None = None
    try:
        saved = await asyncio.to_thread(books.save_invoice, data, inv.quickbooks_id)
        inv.quickbooks_id = saved["id"]
        if (inv.status == "paid" and not inv.quickbooks_payment_id
                and inv.paid_amount and saved["status"] != "has_payments"):
            paid_on = (inv.paid_at or utcnow()).date()
            payment = await asyncio.to_thread(
                books.record_payment, saved["id"], float(inv.paid_amount), paid_on
            )
            if payment.get("id"):
                inv.quickbooks_payment_id = payment["id"]
    except (AccountingError, AccountingLoginError) as e:
        # Keep the invoice id if it was made before the payment failed.
        raise await _failed(db, carrier, books, e) from None

    now = utcnow()
    inv.updated_at = now
    _keep(carrier, books, last_sync_at=now.isoformat(), last_error=None)
    db.add(invoices_api._audit(inv, user.id, "invoice_sent_to_quickbooks", {
        "quickbooks_id": saved["id"],
        "result": saved["status"],
        "payment_id": (payment or {}).get("id"),
    }))
    await db.commit()
    return {
        "invoice": invoices_api.invoice_out(inv, load),
        "quickbooks": {
            "id": saved["id"],
            "result": saved["status"],
            "balance": saved.get("balance"),
            "payment_recorded": payment["amount"] if payment and payment.get("id") else None,
        },
    }


async def apply_quickbooks_payments(
    db: AsyncSession, carrier: Carrier, books: QuickBooks, user_id: Any,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Mark the carrier's invoices paid that QuickBooks shows fully paid.

    Asks QuickBooks for the balance of every unpaid invoice sent there. Raises
    AccountingError / AccountingLoginError when QuickBooks doesn't answer; the
    caller commits. user_id None means Dispatch did it by itself (the hourly
    check), and the audit row says so.
    """
    rows = (await db.execute(
        select(Invoice, Load).join(Load, Load.id == Invoice.load_id).where(
            Invoice.carrier_id == carrier.id,
            Invoice.quickbooks_id.is_not(None),
            Invoice.status.in_(UNPAID),
        )
    )).all()
    ids = [str(inv.quickbooks_id) for inv, _ in rows]
    found = await asyncio.to_thread(books.balances, ids) if ids else {}

    now = now or utcnow()
    paid: list[str] = []
    missing: list[str] = []
    for inv, _load in rows:
        qb = found.get(str(inv.quickbooks_id))
        number = inv.invoice_number or str(inv.id)
        if qb is None:
            missing.append(number)
            continue
        balance, total = qb
        if total <= 0 or balance > 0:
            continue
        invoices_api._recompute(inv)
        expected = (inv.net_amount if inv.factoring_company and inv.net_amount is not None
                    else inv.total_amount)
        was = inv.status
        inv.status = "paid"
        inv.paid_amount = expected if expected is not None else Decimal(str(total))
        inv.paid_at = now
        inv.updated_at = now
        await invoices_api._close_followups(db, inv, now)
        db.add(invoices_api._audit(inv, user_id, "invoice_marked_paid", {
            "was": was, "status": "paid", "source": "quickbooks",
            "quickbooks_id": inv.quickbooks_id,
            "paid_amount": float(inv.paid_amount or 0),
        }))
        paid.append(number)

    _keep(carrier, books, payments_checked_at=now.isoformat())
    log.info("quickbooks_payments_checked", carrier_id=str(carrier.id),
             checked=len(rows), paid=len(paid), by="office" if user_id else "dispatch")
    return {"checked": len(rows), "marked_paid": paid, "not_in_quickbooks": missing}


@router.post("/accounting/quickbooks/check-payments")
async def check_quickbooks_payments(
    current: ActiveSubscription, db: AsyncSession = Depends(get_db)
) -> dict[str, Any]:
    """Mark Dispatch invoices paid when QuickBooks shows nothing left to pay."""
    user, carrier_id = current
    carrier = await _carrier(db, carrier_id, lock=True)
    books = _books(carrier)
    try:
        result = await apply_quickbooks_payments(db, carrier, books, user.id)
    except (AccountingError, AccountingLoginError) as e:
        raise await _failed(db, carrier, books, e) from None
    # Settings shows last_sync_at as "last sent", so a check leaves it alone;
    # apply_quickbooks_payments records the check as payments_checked_at.
    _keep(carrier, books, last_error=None)
    await db.commit()
    return result
