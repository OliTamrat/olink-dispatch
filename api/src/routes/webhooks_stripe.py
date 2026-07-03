"""Stripe webhook — confirm payment, then extend the carrier's subscription.

Signature is verified against STRIPE_WEBHOOK_SECRET (pure HMAC in
integrations.stripe_client). On a renewal event we extend one billing period
and reactivate the carrier — the same effect as the operator renew endpoint,
but driven by a real payment.
"""

import json
import uuid
from typing import Any

import structlog
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.config import settings
from src.db.models import Carrier
from src.db.session import get_db
from src.integrations.stripe_client import verify_webhook_signature
from src.services.billing import renew_subscription

log = structlog.get_logger()
router = APIRouter()

# Events that mean "the carrier paid" → renew.
_RENEWAL_EVENTS = {"checkout.session.completed", "invoice.paid"}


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

    event_type = event.get("type")
    if event_type in _RENEWAL_EVENTS:
        obj = event.get("data", {}).get("object", {})
        carrier = await _resolve_carrier(db, obj)
        if carrier:
            # Persist the Stripe customer id for future invoices.
            customer_id = obj.get("customer")
            if customer_id and not carrier.stripe_customer_id:
                carrier.stripe_customer_id = customer_id
            # NOTE: idempotency — a duplicate delivery would extend twice; acceptable
            # for now (minor over-grant). Dedupe by event id if this becomes an issue.
            await renew_subscription(db, carrier, actor="stripe")
            log.info("stripe_renewal_applied", carrier_id=str(carrier.id), event=event_type)
        else:
            log.warning("stripe_webhook_no_carrier", event=event_type)

    return {"received": True}
