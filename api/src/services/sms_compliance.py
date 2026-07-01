"""SMS compliance service — consent checks, opt-out handling, rate limiting.

Phase 6 trust hardening: every outbound SMS to a driver must pass through
`send_sms_if_consented()` which enforces consent + rate limits before sending.
"""

import uuid
from datetime import datetime, timedelta, timezone

import structlog
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from src.config import settings
from src.db.models import Driver, SmsSendLog

log = structlog.get_logger()


async def check_sms_consent(db: AsyncSession, driver_id: uuid.UUID) -> bool:
    """Return True if the driver has given SMS consent and has not opted out."""
    result = await db.execute(
        select(Driver.sms_consent_at, Driver.sms_opted_out).where(Driver.id == driver_id)
    )
    row = result.one_or_none()
    if row is None:
        return False
    consent_at, opted_out = row
    return consent_at is not None and not opted_out


async def record_consent(db: AsyncSession, driver_id: uuid.UUID, consent_language: str) -> None:
    """Record that the driver consented to receive SMS.

    Sets sms_consent_at to now and stores the consent text for audit trail.
    Also clears any previous opt-out so the driver can receive messages.
    """
    result = await db.execute(select(Driver).where(Driver.id == driver_id))
    driver = result.scalar_one_or_none()
    if driver is None:
        log.warning("sms_consent_driver_not_found", driver_id=str(driver_id))
        return
    driver.sms_consent_at = datetime.now(timezone.utc)
    driver.sms_consent_language = consent_language
    driver.sms_opted_out = False
    driver.sms_opted_out_at = None
    await db.flush()
    log.info("sms_consent_recorded", driver_id=str(driver_id))


async def handle_opt_out(db: AsyncSession, driver_phone: str) -> bool:
    """Mark a driver as opted out of SMS (triggered by STOP keyword).

    Finds driver by phone (normalized last-10-digit match).
    Returns True if a driver was found and opted out.
    """
    last10 = "".join(c for c in driver_phone if c.isdigit())[-10:]
    result = await db.execute(
        select(Driver).where(
            text("regexp_replace(phone, '[^0-9]', '', 'g') LIKE :pat").bindparams(
                pat=f"%{last10}"
            )
        )
    )
    driver = result.scalars().first()
    if driver is None:
        log.warning("sms_opt_out_driver_not_found", phone=driver_phone)
        return False
    driver.sms_opted_out = True
    driver.sms_opted_out_at = datetime.now(timezone.utc)
    await db.flush()
    log.info("sms_opt_out", driver_id=str(driver.id), phone=driver_phone)
    return True


async def handle_opt_in(db: AsyncSession, driver_phone: str) -> bool:
    """Re-enable SMS for a driver (triggered by START/UNSTOP keyword).

    Returns True if a driver was found and re-subscribed.
    """
    last10 = "".join(c for c in driver_phone if c.isdigit())[-10:]
    result = await db.execute(
        select(Driver).where(
            text("regexp_replace(phone, '[^0-9]', '', 'g') LIKE :pat").bindparams(
                pat=f"%{last10}"
            )
        )
    )
    driver = result.scalars().first()
    if driver is None:
        log.warning("sms_opt_in_driver_not_found", phone=driver_phone)
        return False
    driver.sms_opted_out = False
    driver.sms_opted_out_at = None
    # Treat opt-in as implicit consent if they never consented before
    if driver.sms_consent_at is None:
        driver.sms_consent_at = datetime.now(timezone.utc)
        driver.sms_consent_language = "Implicit consent via START keyword"
    await db.flush()
    log.info("sms_opt_in", driver_id=str(driver.id), phone=driver_phone)
    return True


async def check_sms_rate_limit(
    db: AsyncSession, driver_id: uuid.UUID, carrier_sms_cap: int | None = None,
) -> tuple[bool, str]:
    """Check if sending another SMS to this driver is allowed.

    Returns (allowed, reason). If not allowed, reason explains why.
    Checks:
      1. Daily cap: per-tenant sms_max_per_driver_day (Phase 7) or global fallback
      2. Cooldown: at least SMS_COOLDOWN_SECONDS since last SMS

    Args:
        carrier_sms_cap: Per-tenant override from carriers.sms_max_per_driver_day.
                         If None, uses the global settings default.
    """
    max_per_day = carrier_sms_cap if carrier_sms_cap is not None else settings.sms_max_per_driver_per_day
    now = datetime.now(timezone.utc)
    today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)

    # Count today's SMS for this driver
    count_result = await db.execute(
        select(func.count(SmsSendLog.id)).where(
            SmsSendLog.driver_id == driver_id,
            SmsSendLog.sent_at >= today_start,
        )
    )
    daily_count = count_result.scalar() or 0
    if daily_count >= max_per_day:
        return False, f"Daily SMS cap reached ({daily_count}/{max_per_day})"

    # Check cooldown — find last SMS sent to this driver
    last_result = await db.execute(
        select(SmsSendLog.sent_at)
        .where(SmsSendLog.driver_id == driver_id)
        .order_by(SmsSendLog.sent_at.desc())
        .limit(1)
    )
    last_sent = last_result.scalar_one_or_none()
    if last_sent is not None:
        # Ensure last_sent is offset-aware for comparison
        if last_sent.tzinfo is None:
            elapsed = (now.replace(tzinfo=None) - last_sent).total_seconds()
        else:
            elapsed = (now - last_sent).total_seconds()
        if elapsed < settings.sms_cooldown_seconds:
            remaining = int(settings.sms_cooldown_seconds - elapsed)
            return False, f"SMS cooldown active ({remaining}s remaining)"

    return True, ""


async def send_sms_if_consented(
    db: AsyncSession,
    driver_id: uuid.UUID,
    message: str,
) -> bool:
    """Send an SMS to a driver only if they have consented and rate limits allow.

    Returns True if the message was sent, False if blocked.
    Logs structured events for blocked messages.
    """
    # 1. Check consent
    if not await check_sms_consent(db, driver_id):
        log.warning(
            "sms_blocked_no_consent",
            driver_id=str(driver_id),
            message_preview=message[:50],
        )
        return False

    # 2. Check rate limit
    allowed, reason = await check_sms_rate_limit(db, driver_id)
    if not allowed:
        log.warning(
            "sms_blocked_rate_limit",
            driver_id=str(driver_id),
            reason=reason,
            message_preview=message[:50],
        )
        return False

    # 3. Look up driver phone
    result = await db.execute(
        select(Driver).where(Driver.id == driver_id)
    )
    driver = result.scalar_one_or_none()
    if driver is None:
        log.error("sms_driver_not_found", driver_id=str(driver_id))
        return False

    # 4. Send via Twilio
    from src.integrations.twilio_sms import send_sms

    try:
        sid = send_sms(to=driver.phone, body=message)
    except Exception:
        log.exception("sms_send_failed", driver_id=str(driver_id))
        return False

    # 5. Log to sms_send_log for rate-limit tracking
    db.add(SmsSendLog(
        driver_id=driver_id,
        carrier_id=driver.carrier_id,
        message_body=message[:500],  # truncate for storage
        twilio_sid=sid,
        status="sent",
    ))
    await db.flush()

    log.info(
        "sms_sent_compliant",
        driver_id=str(driver_id),
        twilio_sid=sid,
    )
    return True
