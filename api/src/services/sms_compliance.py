"""SMS compliance service — consent checks, opt-out handling, rate limiting.

Phase 6 trust hardening: every outbound SMS to a driver must pass through
`send_sms_if_consented()` which enforces consent + rate limits before sending.
"""

import uuid
from datetime import datetime

import structlog
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from src.config import settings
from src.db.models import Driver, DriverCurrentLocation, SmsSendLog
from src.utils.time import as_naive_utc, utcnow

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
    driver.sms_consent_at = utcnow()
    driver.sms_consent_language = consent_language
    driver.sms_opted_out = False
    driver.sms_opted_out_at = None
    await db.flush()
    log.info("sms_consent_recorded", driver_id=str(driver_id))


def _last10(phone: str) -> str:
    return "".join(c for c in phone if c.isdigit())[-10:]


async def drivers_with_phone(
    db: AsyncSession, phone: str, include_archived: bool = False
) -> list[Driver]:
    """Every driver row, on any carrier, whose phone has the same last 10 digits.

    One person can drive for (or have been entered by) more than one carrier, so
    a number can match several rows.
    """
    q = select(Driver).where(
        text("regexp_replace(phone, '[^0-9]', '', 'g') LIKE :pat").bindparams(
            pat=f"%{_last10(phone)}"
        )
    )
    if not include_archived:
        q = q.where(Driver.archived_at.is_(None))
    return list((await db.execute(q)).scalars().all())


async def handle_opt_out(db: AsyncSession, driver_phone: str) -> bool:
    """Mark a number as opted out of SMS (triggered by STOP keyword).

    STOP is about the phone, not one carrier's record of it: every driver row
    with this number, on every carrier and archived ones included, is opted
    out, so no carrier can keep texting it. Returns True if any row matched.
    """
    drivers = await drivers_with_phone(db, driver_phone, include_archived=True)
    if not drivers:
        log.warning("sms_opt_out_driver_not_found", phone=driver_phone)
        return False
    now = utcnow()
    for driver in drivers:
        driver.sms_opted_out = True
        driver.sms_opted_out_at = now
    await db.flush()
    log.info("sms_opt_out", driver_ids=[str(d.id) for d in drivers], phone=driver_phone)
    return True


async def handle_opt_in(db: AsyncSession, driver_phone: str) -> bool:
    """Re-enable SMS for a number (triggered by START/UNSTOP keyword).

    Like STOP, it applies to every driver row with this number.
    Returns True if any row was re-subscribed.
    """
    drivers = await drivers_with_phone(db, driver_phone, include_archived=True)
    if not drivers:
        log.warning("sms_opt_in_driver_not_found", phone=driver_phone)
        return False
    now = utcnow()
    for driver in drivers:
        driver.sms_opted_out = False
        driver.sms_opted_out_at = None
        # Treat opt-in as implicit consent if they never consented before
        if driver.sms_consent_at is None:
            driver.sms_consent_at = now
            driver.sms_consent_language = "Implicit consent via START keyword"
    await db.flush()
    log.info("sms_opt_in", driver_ids=[str(d.id) for d in drivers], phone=driver_phone)
    return True


async def driver_for_inbound_sms(db: AsyncSession, phone: str) -> Driver | None:
    """The driver an inbound text from this number is about.

    With one active match, that driver. When the number is on more than one
    carrier, the reply most likely answers the carrier that texted it last, so
    the driver whose row got the latest outbound SMS wins; with no outbound SMS
    on record, the one whose location was reported most recently; then the
    newest row. Archived drivers are never matched.
    """
    drivers = await drivers_with_phone(db, phone)
    if len(drivers) <= 1:
        return drivers[0] if drivers else None

    ids = [d.id for d in drivers]
    last_sms = dict(
        (
            await db.execute(
                select(SmsSendLog.driver_id, func.max(SmsSendLog.sent_at))
                .where(SmsSendLog.driver_id.in_(ids))
                .group_by(SmsSendLog.driver_id)
            )
        ).all()
    )
    last_seen = dict(
        (
            await db.execute(
                select(DriverCurrentLocation.driver_id, DriverCurrentLocation.recorded_at)
                .where(DriverCurrentLocation.driver_id.in_(ids))
            )
        ).all()
    )

    def rank(d: Driver) -> tuple[int, datetime, int, datetime, datetime]:
        sms = as_naive_utc(last_sms.get(d.id))
        seen = as_naive_utc(last_seen.get(d.id))
        return (
            sms is not None, sms or datetime.min,
            seen is not None, seen or datetime.min,
            as_naive_utc(d.created_at) or datetime.min,
        )

    chosen = max(drivers, key=rank)
    log.info("sms_phone_on_several_carriers", chosen=str(chosen.id),
             driver_ids=[str(i) for i in ids])
    return chosen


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
    now = utcnow()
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
        # Both are naive UTC now; tolerate a stored aware value just in case.
        other = last_sent.replace(tzinfo=None) if last_sent.tzinfo else last_sent
        elapsed = (now - other).total_seconds()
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
