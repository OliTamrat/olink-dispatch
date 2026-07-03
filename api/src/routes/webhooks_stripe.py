"""Stripe webhook — confirm payment, then extend the carrier's subscription.

Signature is verified against STRIPE_WEBHOOK_SECRET (pure HMAC in
integrations.stripe_client). On a renewal event we set the carrier's period end
to Stripe's real subscription anniversary (falling back to a computed extension)
and reactivate — the same effect as the operator renew endpoint, driven by a
real payment. Deliveries are deduped by event id (`stripe_events`) so an
at-least-once redelivery can't extend twice.
"""

import json
import uuid
from typing import Any

import structlog
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.config import settings
from src.db.models import Carrier, StripeEvent
from src.db.session import get_db
from src.integrations.stripe_client import get_subscription_details, verify_webhook_signature
from src.services.billing import cancel_subscription, renew_subscription

log = structlog.get_logger()
router = APIRouter()

# Events that mean "the carrier paid" → renew.
_RENEWAL_EVENTS = {"checkout.session.completed", "invoice.paid"}
# Events that end access → mark canceled.
_CANCEL_EVENTS = {"customer.subscription.deleted"}
_HANDLED_EVENTS = _RENEWAL_EVENTS | _CANCEL_EVENTS


async def _resolve_carrier(db: AsyncSession, obj: dict[str, Any]) -> Carrier | None:
    """Map a Stripe object to a Carrier via our metadata, else stripe_customer_id."""
    cid = obj.get("client_reference_id") or (obj.get("metadata") or {}).get("carrier_id")
    if cid:
        try:
            result = await db.execute(select(Carrier).where(Carrier.id == uuid.UUID(cid)))
            carrier = result.scalar_one_or_none()
            if carrier:
                return carrier
        except (ValueError, TypeError):
            pass
    customer_id = obj.get("customer")
    if customer_id:
        result = await db.execute(select(Carrier).where(Carrier.stripe_customer_id == customer_id))
        return result.scalar_one_or_none()
    return None


async def _already_processed(db: AsyncSession, event_id: str) -> bool:
    """True if this event id was handled before (idempotency guard)."""
    result = await db.execute(select(StripeEvent).where(StripeEvent.event_id == event_id))
    return result.scalar_one_or_none() is not None


@router.post("/stripe")
async def stripe_webhook(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> dict[str, bool]:
    """Verify the Stripe signature and apply renewals. Returns 200 quickly so
    Stripe doesn't retry a handled event."""
    payload = await request.body()
    sig = request.headers.get("Stripe-Signature", "")
    if not verify_webhook_signature(payload, sig, settings.stripe_webhook_secret):
        raise HTTPException(status_code=400, detail="Invalid Stripe signature")

    try:
        event = json.loads(payload)
    except json.JSONDecodeError:
        raise HTTPException(status_code=400, detail="Invalid JSON") from None

    event_id = event.get("id")
    event_type = event.get("type")

    # Fast-path idempotency — skip a redelivery we've already applied. The
    # authoritative guard is the unique-PK claim below (handles the race).
    if event_id and await _already_processed(db, event_id):
        log.info("stripe_event_duplicate_skipped", event_id=event_id, event=event_type)
        return {"received": True}

    obj = event.get("data", {}).get("object", {}) if event_type in _HANDLED_EVENTS else {}
    carrier = await _resolve_carrier(db, obj) if obj else None

    # Claim the event id BEFORE any side effect so the unique constraint is the
    # real idempotency guard: a racing duplicate fails here and applies nothing.
    # If the renewal below raises, the whole transaction (incl. this claim) rolls
    # back, so Stripe's retry can reprocess it.
    if event_id:
        db.add(StripeEvent(
            event_id=event_id,
            event_type=event_type,
            carrier_id=carrier.id if carrier else None,
        ))
        try:
            await db.flush()
        except IntegrityError:
            await db.rollback()
            log.info("stripe_event_duplicate_race", event_id=event_id, event=event_type)
            return {"received": True}

    if event_type in _RENEWAL_EVENTS and carrier:
        # Persist the Stripe customer id for future invoices.
        customer_id = obj.get("customer")
        if customer_id and not carrier.stripe_customer_id:
            carrier.stripe_customer_id = customer_id

        # Sync the real anniversary + interval + paid tier from Stripe when we
        # have a subscription id; fall back to a computed extension otherwise.
        # Stripe is the source of truth for tier — a client can't underpay and
        # keep a richer plan.
        sub_id = obj.get("subscription")
        details = await get_subscription_details(sub_id) if sub_id else {}
        interval = details.get("interval") or (obj.get("metadata") or {}).get("interval")
        await renew_subscription(
            db,
            carrier,
            actor="stripe",
            interval=interval,
            period_end=details.get("period_end"),
            tier=details.get("tier"),
        )
        log.info("stripe_renewal_applied", carrier_id=str(carrier.id), event=event_type)
    elif event_type in _CANCEL_EVENTS and carrier:
        await cancel_subscription(db, carrier, actor="stripe")
        log.info("stripe_cancel_applied", carrier_id=str(carrier.id), event=event_type)
    elif event_type in _HANDLED_EVENTS:
        log.warning("stripe_webhook_no_carrier", event=event_type)

    # renew_subscription commits (flushing the claim with it); commit here for
    # non-renewal events / no-carrier so the claim persists.
    await db.commit()
    return {"received": True}
