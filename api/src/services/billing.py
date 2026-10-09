"""Carrier subscription billing — DB-touching lifecycle operations.

Cron delegates here (thin route, like drift/cost monitors). Pure date/state
logic lives in `services/subscription.py`; this module reads/writes carriers,
audits every transition, and sends best-effort renewal emails via Resend.
"""

from __future__ import annotations

import html
from datetime import datetime, timedelta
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
    REMINDER_DAYS_BEFORE,
    TRIAL,
    days_remaining,
    next_period_end,
    normalize_interval,
    reminder_due,
)
from src.utils.time import utcnow

log = structlog.get_logger()


async def run_subscription_expiry_check(
    db: AsyncSession, *, now: datetime | None = None
) -> dict[str, Any]:
    """Daily subscription sweep (ADR-0018). Two passes, both idempotent:

    1. Remind: every ACTIVE carrier whose period ends within
       REMINDER_DAYS_BEFORE days gets one "ends soon" email per period.
    2. Lock: every ACTIVE carrier past its period end flips to PAST_DUE and gets
       a "renew to continue" email. For enforced carriers (every self-serve
       sign-up) that is the lock: paid routes answer 402, the dashboards show
       the renewal wall and inbound broker email stops being processed.

    Audits each transition. Emails go out only after the state is committed.
    """
    now = now or utcnow()

    soon = await db.execute(
        select(Carrier).where(
            Carrier.subscription_status == ACTIVE,
            Carrier.subscription_current_period_end.is_not(None),
            Carrier.subscription_current_period_end > now,
            Carrier.subscription_current_period_end <= now + timedelta(days=REMINDER_DAYS_BEFORE),
            Carrier.subscription_reminder_sent_at.is_(None),
        )
    )
    to_remind = [
        c for c in soon.scalars().all()
        if reminder_due(c.subscription_status, c.subscription_current_period_end,
                        c.subscription_reminder_sent_at, now)
    ]
    for carrier in to_remind:
        carrier.subscription_reminder_sent_at = now
        db.add(AuditLog(
            carrier_id=carrier.id,
            actor="system",
            action="subscription_reminder_sent",
            entity_type="carrier",
            entity_id=str(carrier.id),
            log_metadata={
                "period_end": carrier.subscription_current_period_end.isoformat()
                if carrier.subscription_current_period_end else None,
                "tier": carrier.subscription_tier,
            },
        ))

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
                "locked": carrier.subscription_enforced,
            },
        ))
    await db.commit()

    # Best-effort notifications after the state is durably committed.
    for carrier in to_remind:
        await _send_reminder_email(carrier, now)
    for carrier in expired:
        await _send_renewal_email(carrier)

    log.info("subscription_expiry_check", reminded=len(to_remind), expired=len(expired))
    return {
        "reminded": len(to_remind),
        "expired": len(expired),
        "carrier_ids": [str(c.id) for c in expired],
        "reminded_carrier_ids": [str(c.id) for c in to_remind],
    }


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
    carrier.subscription_reminder_sent_at = None  # the new period gets its own reminder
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


def _plan_label(carrier: Carrier) -> str:
    tier = carrier.subscription_tier
    return "free trial" if tier == TRIAL else f"{tier} plan"


async def _send_reminder_email(carrier: Carrier, now: datetime) -> None:
    """Best-effort "your trial/plan ends in N days" email. Never raises."""
    days = days_remaining(carrier.subscription_current_period_end, now) or 1
    when = "tomorrow" if days <= 1 else f"in {days} days"
    end = carrier.subscription_current_period_end
    end_text = end.strftime("%B %-d") if end else "soon"
    plan = _plan_label(carrier)
    await _send_billing_email(
        carrier,
        subject=f"Your Olink Dispatch {plan} ends {when}",
        heading=f"Your {plan} ends {when}",
        body=(
            f"Hi {carrier.name}, your Olink Dispatch {plan} ends on {end_text}. "
            "Pick a plan before then to keep broker emails, approvals and fleet tools "
            "running without a break. Your loads, drivers and settlements stay as they are."
        ),
        cta="Choose a plan",
        kind="reminder",
    )


async def _send_renewal_email(carrier: Carrier) -> None:
    """Best-effort "ended — renew to continue" email. Never raises."""
    plan = _plan_label(carrier)
    locked = carrier.subscription_enforced
    await _send_billing_email(
        carrier,
        subject=f"[Action required] Your Olink Dispatch {plan} has ended",
        heading=f"Your {plan} has ended",
        body=(
            f"Hi {carrier.name}, your Olink Dispatch {plan} has ended. "
            + (
                "Your account is paused: the assistant has stopped reading broker email "
                "and approvals, loads and payroll are read-only. Your drivers can still "
                "finish the loads they are on. Choose a plan to switch everything back on; "
                "nothing has been deleted."
                if locked else
                "Renew to keep the AI dispatch pipeline, approvals and fleet tools active."
            )
        ),
        cta="Choose a plan" if carrier.subscription_tier == TRIAL else "Renew subscription",
        kind="expired",
    )


async def _send_billing_email(
    carrier: Carrier, *, subject: str, heading: str, body: str, cta: str, kind: str
) -> None:
    """Send one billing email through Resend. Never raises: email must never break the cron."""
    if not settings.resend_api_key:
        log.warning("billing_email_skipped", kind=kind, reason="RESEND_API_KEY not set")
        return
    to = carrier.contact_email or settings.operator_email
    if not to:
        log.warning(
            "billing_email_skipped", kind=kind, reason="no contact email",
            carrier_id=str(carrier.id),
        )
        return

    billing_url = f"{settings.app_base_url}/settings?tab=billing"
    html_body = f"""
<h2 style="color:#18181b;font-family:sans-serif">{html.escape(heading)}</h2>
<p style="font-family:sans-serif;font-size:14px;line-height:1.5;color:#3f3f46">
  {html.escape(body)}
</p>
<p style="margin-top:20px">
  <a href="{billing_url}"
     style="background:#5b45d6;color:#fff;padding:10px 20px;border-radius:8px;
            text-decoration:none;font-family:sans-serif;font-size:14px;font-weight:600">
    {html.escape(cta)}
  </a>
</p>
"""
    payload = {
        "from": f"Olink Dispatch <{settings.resend_from_email}>",
        "to": [to],
        "subject": subject,
        "text": f"{heading}\n\n{body}\n\n{cta}: {billing_url}\n",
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
            log.error(
                "billing_email_error", kind=kind, status=resp.status_code, body=resp.text[:200],
            )
        else:
            log.info("billing_email_sent", kind=kind, carrier_id=str(carrier.id), to=to)
    except Exception as e:  # noqa: BLE001 — email must never break the cron
        log.error("billing_email_error", kind=kind, error=str(e))
