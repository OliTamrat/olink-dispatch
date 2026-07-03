"""Stripe billing — thin REST client (httpx) + webhook signature verification.

We call Stripe's REST API directly (like our Resend/Expo/Supabase integrations)
instead of adding the SDK. Checkout Sessions are hosted, so no card data touches
our servers. Webhook signatures are verified with a pure HMAC check (unit-tested).
"""

from __future__ import annotations

import hashlib
import hmac
import time
from typing import Any

import httpx
import structlog

from src.config import settings

log = structlog.get_logger()

_STRIPE_API = "https://api.stripe.com/v1"


def price_for_tier(tier: str) -> str | None:
    """Stripe Price ID configured for a subscription tier (or None)."""
    return {
        "starter": settings.stripe_price_starter,
        "growth": settings.stripe_price_growth,
        "enterprise": settings.stripe_price_enterprise,
    }.get(tier) or None


def is_configured() -> bool:
    return bool(settings.stripe_secret_key)


async def create_checkout_session(
    *,
    carrier_id: str,
    tier: str,
    customer_email: str | None,
    stripe_customer_id: str | None,
    success_url: str,
    cancel_url: str,
) -> dict[str, Any]:
    """Create a hosted Stripe Checkout Session for a subscription. Returns
    {"id", "url"}. Raises RuntimeError if Stripe isn't configured / on API error."""
    if not is_configured():
        raise RuntimeError("Stripe not configured (STRIPE_SECRET_KEY missing)")
    price = price_for_tier(tier)
    if not price:
        raise RuntimeError(f"No Stripe price configured for tier '{tier}'")

    # Stripe API is form-encoded, incl. nested bracket keys for line items.
    data: dict[str, str] = {
        "mode": "subscription",
        "line_items[0][price]": price,
        "line_items[0][quantity]": "1",
        "success_url": success_url,
        "cancel_url": cancel_url,
        "client_reference_id": carrier_id,
        "metadata[carrier_id]": carrier_id,
    }
    if stripe_customer_id:
        data["customer"] = stripe_customer_id
    elif customer_email:
        data["customer_email"] = customer_email

    async with httpx.AsyncClient(timeout=15) as client:
        resp = await client.post(
            f"{_STRIPE_API}/checkout/sessions",
            data=data,
            headers={"Authorization": f"Bearer {settings.stripe_secret_key}"},
        )
    if resp.status_code not in (200, 201):
        log.error("stripe_checkout_error", status=resp.status_code, body=resp.text[:300])
        raise RuntimeError(f"Stripe checkout failed ({resp.status_code})")
    body = resp.json()
    return {"id": body.get("id"), "url": body.get("url")}


def verify_webhook_signature(
    payload: bytes,
    sig_header: str,
    secret: str,
    *,
    tolerance: int = 300,
    now: int | None = None,
) -> bool:
    """Verify a Stripe webhook signature (the `Stripe-Signature` header).

    Header format: `t=<unix>,v1=<hex>[,v1=<hex>…]`. Signed payload is
    `f"{t}.{raw_body}"` HMAC-SHA256 with the endpoint secret. Constant-time
    compare; reject stale timestamps outside `tolerance` seconds. Pure/testable.
    """
    if not secret or not sig_header:
        return False
    parts = dict(
        p.split("=", 1) for p in sig_header.split(",") if "=" in p
    )
    ts = parts.get("t")
    if not ts:
        return False
    try:
        ts_int = int(ts)
    except ValueError:
        return False
    current = now if now is not None else int(time.time())
    if abs(current - ts_int) > tolerance:
        return False

    signed = f"{ts}.".encode() + payload
    expected = hmac.new(secret.encode(), signed, hashlib.sha256).hexdigest()
    # Any provided v1 signature matching is acceptable (Stripe may send several).
    provided = [
        v for k, v in (p.split("=", 1) for p in sig_header.split(",") if "=" in p) if k == "v1"
    ]
    return any(hmac.compare_digest(expected, sig) for sig in provided)
