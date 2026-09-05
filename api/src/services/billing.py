"""Carrier subscription billing — DB-touching lifecycle operations.

Cron delegates here (thin route, like drift/cost monitors). Pure date/state
logic lives in `services/subscription.py`; this module reads/writes carriers,
audits every transition, and sends best-effort renewal emails via Resend.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

import httpx
import structlog
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.config import settings
from src.db.models import AuditLog, Carrier
from src.services.subscription import (
    ACTIVE,
    CANCELED,
    PAST_DUE,
    next_period_end,
    normalize_interval,
)
from src.utils.time import utcnow

log = structlog.get_logger()


async def run_subscription_expiry_check(
    db: AsyncSession, *, now: datetime | None = None
) -> dict[str, Any]:
    """Flip every ACTIVE carrier past its paid period end to PAST_DUE.

    Idempotent (only touches active+expired rows), so it's safe to run monthly
    or daily. Audits each transition and emails the carrier to renew.
    """
    now = now or utcnow()

    result = await db.execute(
        select(Carrier).where(
            Carrier.subscription_status == ACTIVE,
            Carrier.subscription_current_period_end.is_not(None),
            Carrier.subscription_current_period_end <= now,
        )
    )
    expired = list(result.scalars().all())

    for carrier in expired:
        carrier.subscription_status = PAST_DUE
        db.add(AuditLog(
            carrier_id=carrier.id,
            actor="system",
            action="subscription_past_due",
            entity_type="carrier",
            entity_id=str(carrier.id),
            log_metadata={
                "period_end": carrier.subscription_current_period_end.isoformat()
                if carrier.subscription_current_period_end else None,
                "tier": carrier.subscription_tier,
            },
        ))
    await db.commit()

    # Best-effort notifications after the state is durably committed.
    for carrier in expired:
        await _send_renewal_email(carrier)

    log.info("subscription_expiry_check", expired=len(expired))
    return {"expired": len(expired), "carrier_ids": [str(c.id) for c in expired]}


async def renew_subscription(
    db: AsyncSession,
    carrier: Carrier,
    *,
    actor: str = "operator",
    now: datetime | None = None,
    interval: str | None = None,
    period_end: datetime | None = None,
    tier: str | None = None,
) -> datetime:
    """Extend the carrier one billing period and reactivate. Returns new end.

    `interval` sets the plan cadence (monthly/yearly); defaults to the carrier's
    current interval. `period_end`, when provided, is used verbatim — the Stripe
    webhook passes the subscription's real anniversary date so we track Stripe
    rather than a flat +30/+365 day extension. `tier`, when provided (Stripe is
    the source of truth for what was actually paid for), updates the carrier's
    plan so a client can't pay for a cheaper tier yet keep a richer one.
    """
    now = now or utcnow()
    resolved_interval = normalize_interval(interval or carrier.subscription_interval)
    new_end = period_end or next_period_end(
        carrier.subscription_current_period_end, now, resolved_interval
    )
    carrier.subscription_current_period_end = new_end
    carrier.subscription_status = ACTIVE
    carrier.subscription_interval = resolved_interval
    if tier:
        carrier.subscription_tier = tier
    db.add(AuditLog(
        carrier_id=carrier.id,
        actor=actor,
        action="subscription_renewed",
        entity_type="carrier",
        entity_id=str(carrier.id),
        log_metadata={
            "period_end": new_end.isoformat(),
            "tier": carrier.subscription_tier,
            "interval": resolved_interval,
        },
    ))
    await db.commit()
    log.info(
        "subscription_renewed",
        carrier_id=str(carrier.id),
        period_end=new_end.isoformat(),
        interval=resolved_interval,
        tier=carrier.subscription_tier,
    )
    return new_end


async def cancel_subscription(
    db: AsyncSession, carrier: Carrier, *, actor: str = "stripe"
) -> None:
    """Mark a carrier's subscription canceled (e.g. Stripe subscription deleted).

    Access enforcement (`access_blocked`) already treats any non-active status as
    blocked when enforced, so this both records the cancellation and, for enforced
    carriers, gates paid features going forward. Idempotent.
    """
    if carrier.subscription_status == CANCELED:
        return
    carrier.subscription_status = CANCELED
    db.add(AuditLog(
        carrier_id=carrier.id,
        actor=actor,
        action="subscription_canceled",
        entity_type="carrier",
        entity_id=str(carrier.id),
        log_metadata={"tier": carrier.subscription_tier},
    ))
    await db.commit()
    log.info("subscription_canceled", carrier_id=str(carrier.id))


async def _send_renewal_email(carrier: Carrier) -> None:
    """Best-effort 'your subscription expired — renew' email. Never raises."""
    if not settings.resend_api_key:
        log.warning("renewal_email_skipped", reason="RESEND_API_KEY not set")
        return
    to = carrier.contact_email or settings.operator_email
    if not to:
        log.warning("renewal_email_skipped", reason="no contact email", carrier_id=str(carrier.id))
        return

    billing_url = f"{settings.app_base_url}/settings"
    html_body = f"""
<h2 style="color:#18181b;font-family:sans-serif">Your Olink Dispatch subscription has expired</h2>
<p style="font-family:sans-serif;font-size:14px;color:#3f3f46">
  Hi {carrier.name}, your {carrier.subscription_tier} plan's billing period has ended.
  Renew to keep the AI dispatch pipeline, approvals, and fleet tools active.
</p>
<p style="margin-top:20px">
  <a href="{billing_url}"
     style="background:#7c3aed;color:#fff;padding:10px 20px;border-radius:8px;
            text-decoration:none;font-family:sans-serif;font-size:14px;font-weight:600">
    Renew subscription
  </a>
</p>
"""
    text_body = (
        f"Your Olink Dispatch subscription has expired.\n\n"
        f"Your {carrier.subscription_tier} plan has reached the end of its billing period.\n"
        f"Renew to keep dispatch active: {billing_url}\n"
    )
    payload = {
        "from": f"Olink Dispatch <{settings.resend_from_email}>",
        "to": [to],
        "subject": "[Action Required] Renew your Olink Dispatch subscription",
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
            log.error("renewal_email_error", status=resp.status_code, body=resp.text[:200])
        else:
            log.info("renewal_email_sent", carrier_id=str(carrier.id), to=to)
    except Exception as e:  # noqa: BLE001 — email must never break the cron
        log.error("renewal_email_error", error=str(e))
