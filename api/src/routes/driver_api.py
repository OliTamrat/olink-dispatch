"""Driver PWA API — SMS auth, GPS location updates, load status, current load.

Endpoints:
  POST /driver/auth/send-code   — send 6-digit OTP via Twilio Verify
  POST /driver/auth/verify      — verify OTP, return driver JWT
  POST /driver/auth/refresh     — issue fresh JWT (called by PWA near expiry)
  GET  /driver/me               — current driver profile
  POST /driver/location         — GPS ping (writes driver_locations + upserts driver_current_location)
  POST /driver/status           — update driver duty status
  GET  /driver/load             — current active load for this driver

Auth: Bearer JWT with role=driver — obtained via /driver/auth/verify.

OTP: Twilio Verify service (no in-memory store needed — Twilio manages state).
"""

import uuid
from datetime import date, datetime, timedelta
from typing import Any

import structlog
from fastapi import APIRouter, Depends, HTTPException, Query, Request, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from twilio.rest import Client as TwilioClient

from src.auth.driver_deps import CurrentDriver
from src.auth.jwt import create_access_token
from src.config import settings
from src.db.models import (
    AuditLog,
    DeviceToken,
    Driver,
    DriverCurrentLocation,
    DriverLocation,
    DriverSettlement,
    FuelTransaction,
    Carrier,
    EldEvent,
    Load,
    LoadDocument,
    RecurringDeduction,
    Truck,
)
from src.db.session import get_db
from src.routes.branding_api import branding_fields
from src.routes.load_changes_api import deliveries_left, stamp_stop_times, stops_out, stored_stops
from src.integrations import maps, storage, weather
from src.services.account_deletion import DELETION_WINDOW_DAYS, send_deletion_request_email
from src.services.faster_pay import maybe_draft_after_pod
from src.services.driver_pay import PayLoad, naive_range, pay_summary, summarize_week, week_bounds
from src.services.driver_brief import (
    DayInputs,
    Lang,
    build_day_facts,
    build_week_facts,
    template_day_headline,
    template_week_headline,
    to_payload,
    write_text,
)
from src.services.driver_brief import Model as BriefModel
from src.services.driver_brief import city as brief_city
from src.services.hos import DRIVE_LIMIT_MIN, HosClocks, from_eld_payload, unavailable
from src.services.next_stop import is_at_stop, next_stop_kind, route_cache
from src.services.settlement import resolve_recurring
from src.services.tax_id import masked
from src.utils.time import as_naive_utc, local_hour, local_today, utcnow
from src.middleware.ratelimit import RateLimit

log = structlog.get_logger()
router = APIRouter()

_ACTIVE_LOAD_STATUSES = {"dispatched", "at_pickup", "picked_up", "in_transit", "at_delivery"}


def _twilio() -> TwilioClient:
    return TwilioClient(settings.twilio_account_sid, settings.twilio_auth_token)


# ---------------------------------------------------------------------------
# Request / response models
# ---------------------------------------------------------------------------


class SendCodeRequest(BaseModel):
    phone: str  # E.164 e.g. +12025551234


class VerifyCodeRequest(BaseModel):
    phone: str
    code: str


class LocationUpdate(BaseModel):
    lat: float
    lng: float
    heading: float | None = None
    speed_mph: float | None = None
    load_status: str | None = None  # empty | loaded | at_pickup | at_delivery


class StatusUpdate(BaseModel):
    status: str  # available | on_load | off_duty


class PushTokenRequest(BaseModel):
    token: str  # Expo push token, e.g. ExponentPushToken[xxxx]
    platform: str | None = None  # ios | android | web


def _coerce_platform(platform: str | None) -> str | None:
    return platform if platform in ("ios", "android", "web") else None


# ---------------------------------------------------------------------------
# Auth
# ---------------------------------------------------------------------------


# App Store / Play review sign-in for the demo carrier ("Olink Demo Freight").
# No text message is sent for this number and this code always works for it.
REVIEW_PHONE = "+15005550006"
REVIEW_CODE = "482926"

# send-code is counted only for real numbers (each one bills a Twilio SMS).
# The review number sends nothing, and app reviewers often share one office IP,
# so their taps must never lock each other out. verify stays limited for every
# number, the review one included, so its code cannot be guessed.
_SEND_LIMIT = RateLimit("otp_send", times=5, seconds=300)


def _normalize_phone(raw: str) -> str:
    """Normalize a US phone number to E.164 (+1XXXXXXXXXX).

    Handles: 2022945648, 202-294-5648, (202) 294-5648, +12022945648, 12022945648
    """
    digits = "".join(c for c in raw if c.isdigit())
    if len(digits) == 10:
        return f"+1{digits}"
    if len(digits) == 11 and digits.startswith("1"):
        return f"+{digits}"
    # Already E.164 or unknown format — return with + prefix if missing
    return raw if raw.startswith("+") else f"+{digits}"


async def _drivers_for_phone(db: AsyncSession, phone: str) -> list[Driver]:
    """Drivers who may sign in with this number. Removed (archived) drivers keep
    their row but can't sign in. One number can be on more than one carrier."""
    result = await db.execute(
        select(Driver).where(Driver.phone == phone, Driver.archived_at.is_(None))
    )
    return list(result.scalars().all())


ON_TWO_CARRIERS = (
    "This phone number is set up with more than one carrier. "
    "Ask your dispatcher to remove it from the carrier you no longer drive for."
)


@router.post("/auth/send-code")
async def send_code(
    body: SendCodeRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> dict[str, bool]:
    """Send a 6-digit OTP SMS to the driver's registered phone number.

    Always returns {"sent": true} — never reveals whether the phone is in the DB
    (prevents enumeration). Normalizes US phone numbers to E.164 before lookup.
    """
    phone = _normalize_phone(body.phone.strip())

    # App Store review: skip Twilio for the demo phone (no real SMS needed)
    if phone == REVIEW_PHONE:
        log.info("review_otp_skipped", phone=phone)
        return {"sent": True}

    # Each counted call bills a Twilio Verify SMS to an unauthenticated caller.
    await _SEND_LIMIT.hit(request)
    drivers = await _drivers_for_phone(db, phone)

    if drivers:
        try:
            _twilio().verify.v2.services(settings.twilio_verify_service_sid) \
                .verifications.create(to=phone, channel="sms")
            log.info("driver_otp_sent", driver_ids=[str(d.id) for d in drivers])
        except Exception:
            log.exception("driver_otp_send_failed", phone=phone)

    return {"sent": True}


@router.post(
    "/auth/verify",
    # Caps OTP guessing.
    dependencies=[Depends(RateLimit("otp_verify", times=10, seconds=300))],
)
async def verify_code(
    body: VerifyCodeRequest,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Verify OTP via Twilio Verify and return a signed driver JWT."""
    phone = _normalize_phone(body.phone.strip())
    # A pasted code can carry spaces or a dash ("123 456"); codes are digits only.
    code = "".join(c for c in body.code if c.isdigit())

    # Dev bypass: code 000000 skips Twilio Verify in non-production environments
    is_dev_bypass = settings.env != "production" and code == "000000"

    # App Store review bypass: fixed demo phone + code for Apple/Google reviewers
    is_review_bypass = phone == REVIEW_PHONE and code == REVIEW_CODE

    if not is_dev_bypass and not is_review_bypass:
        try:
            check = _twilio().verify.v2.services(settings.twilio_verify_service_sid) \
                .verification_checks.create(to=phone, code=code)
        except Exception:
            raise HTTPException(status_code=400, detail="Invalid or expired code")
        if check.status != "approved":
            raise HTTPException(status_code=400, detail="Invalid or expired code")

    drivers = await _drivers_for_phone(db, phone)
    if not drivers:
        raise HTTPException(status_code=404, detail="Driver not found")
    if len(drivers) > 1:
        # Signing in to either carrier would be a guess: the driver could land in
        # the wrong company's loads and pay. Their dispatcher removes the old one.
        log.warning("driver_login_phone_on_two_carriers",
                    driver_ids=[str(d.id) for d in drivers])
        raise HTTPException(status_code=409, detail=ON_TWO_CARRIERS)
    driver = drivers[0]

    token = create_access_token(
        user_id=driver.id,
        carrier_id=driver.carrier_id,
        role="driver",
    )
    log.info("driver_login", driver_id=str(driver.id))
    return {
        "access_token": token,
        "driver_id": str(driver.id),
        "full_name": driver.full_name,
        "preferred_language": driver.preferred_language or "en",
    }


@router.post("/auth/refresh")
async def refresh_token(
    current: CurrentDriver,
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    """Issue a fresh JWT for a driver whose current token is still valid.

    Called by the PWA on app open when the token is near expiry.
    """
    driver, carrier_id = current
    token = create_access_token(
        user_id=driver.id,
        carrier_id=carrier_id,
        role="driver",
    )
    log.info("driver_token_refreshed", driver_id=str(driver.id))
    return {"access_token": token}


# ---------------------------------------------------------------------------
# Driver profile
# ---------------------------------------------------------------------------


@router.get("/me")
async def get_me(current: CurrentDriver, db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    driver, carrier_id = current
    # Look up the truck currently assigned to this driver
    truck_result = await db.execute(
        select(Truck).where(Truck.current_driver_id == driver.id)
    )
    truck = truck_result.scalar_one_or_none()
    return {
        "id": str(driver.id),
        "full_name": driver.full_name,
        "phone": driver.phone,
        "status": driver.status,
        "preferred_language": driver.preferred_language or "en",
        "truck_unit": truck.unit_number if truck else None,
        "cdl_number": driver.cdl_number,
        "cdl_state": driver.cdl_state,
        "cdl_expiry": driver.cdl_expiry.isoformat() if driver.cdl_expiry else None,
        # "SSN xxx-xx-1234" for the settlement PDF — only the last four are stored.
        "tax_id_masked": masked(driver.tax_id_type, driver.tax_id_last4),
    }


@router.get("/carrier")
async def get_my_carrier(
    current: CurrentDriver, db: AsyncSession = Depends(get_db)
) -> dict[str, Any]:
    """The carrier's business details, printed on the driver's settlement statements."""
    _, carrier_id = current
    carrier = (
        await db.execute(select(Carrier).where(Carrier.id == carrier_id))
    ).scalar_one_or_none()
    if carrier is None:
        raise HTTPException(status_code=404, detail="Carrier not found")
    return {
        "name": carrier.name,
        "address": carrier.address,
        "phone": carrier.contact_phone,
        "email": carrier.contact_email,
        "mc_number": carrier.mc_number,
        "dot_number": carrier.dot_number,
        # The carrier's own logo and colour for its pay statements and the app's header.
        **(await branding_fields(carrier)),
    }


class DeletionRequestBody(BaseModel):
    reason: str | None = Field(default=None, max_length=500)


@router.post(
    "/account/delete-request",
    # A real person reads each request; cap repeats.
    dependencies=[Depends(RateLimit("driver_delete_request", times=3, seconds=3600))],
)
async def request_account_deletion(
    body: DeletionRequestBody,
    current: CurrentDriver,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Driver asks, from the app, for their account and personal data to be deleted.

    Recorded in audit_log and emailed to the carrier and Olink support, who remove
    the driver within DELETION_WINDOW_DAYS. Records the carrier must keep for tax
    and compliance (settlements, loads) are retained, per the privacy policy.
    """
    driver, carrier_id = current
    carrier = (
        await db.execute(select(Carrier).where(Carrier.id == carrier_id))
    ).scalar_one_or_none()
    requested_at = utcnow()
    reason = (body.reason or "").strip() or None
    db.add(
        AuditLog(
            carrier_id=carrier_id,
            actor=f"driver:{driver.id}",
            action="driver.account_deletion_requested",
            entity_type="driver",
            entity_id=str(driver.id),
            log_metadata={"reason": reason} if reason else {},
        )
    )
    await db.commit()
    emailed = await send_deletion_request_email(
        carrier_email=carrier.contact_email if carrier else None,
        carrier_name=carrier.name if carrier else "Unknown carrier",
        driver_name=driver.full_name,
        driver_phone=driver.phone,
        driver_id=str(driver.id),
        requested_at=requested_at.strftime("%B %d, %Y %H:%M UTC"),
        reason=reason,
    )
    log.info("driver_account_deletion_requested", driver_id=str(driver.id), emailed=emailed)
    return {
        "status": "received",
        "requested_at": requested_at.isoformat(),
        "complete_within_days": DELETION_WINDOW_DAYS,
    }


@router.post("/push-token")
async def register_push_token(
    body: PushTokenRequest,
    current: CurrentDriver,
    db: AsyncSession = Depends(get_db),
) -> dict[str, bool]:
    """Register (or re-register) this device's Expo push token for the driver.

    Tokens are unique; if the token already exists it's reassigned to this
    driver (e.g. a shared device, or a token that moved carriers).
    """
    driver, carrier_id = current
    result = await db.execute(select(DeviceToken).where(DeviceToken.token == body.token))
    existing = result.scalar_one_or_none()
    if existing:
        existing.carrier_id = carrier_id
        existing.driver_id = driver.id
        existing.user_id = None
        existing.role = "driver"
        existing.platform = _coerce_platform(body.platform)
    else:
        db.add(DeviceToken(
            carrier_id=carrier_id,
            driver_id=driver.id,
            role="driver",
            token=body.token,
            platform=_coerce_platform(body.platform),
        ))
    await db.commit()
    log.info("driver_push_token_registered", driver_id=str(driver.id))
    return {"registered": True}


@router.get("/settlements")
async def get_driver_settlements(
    current: CurrentDriver,
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    """Return the driver's pay settlements, most recent first."""
    driver, _ = current
    result = await db.execute(
        select(DriverSettlement)
        .where(DriverSettlement.driver_id == driver.id)
        .order_by(DriverSettlement.period_end.desc())
        .limit(20)
    )
    settlements = result.scalars().all()
    return [
        {
            "id": str(s.id),
            "period_start": s.period_start.isoformat() if s.period_start else None,
            "period_end": s.period_end.isoformat() if s.period_end else None,
            "gross_pay": float(s.gross_pay) if s.gross_pay else 0,
            "net_pay": float(s.net_pay) if s.net_pay else 0,
            "status": s.status,
            "truck_unit": s.truck_unit,
            "loads": s.loads or [],
            "deductions": s.deductions or [],
            "notes": s.notes,
        }
        for s in settlements
    ]


# ---------------------------------------------------------------------------
# Pay summary — the Pay tab's hero and week-over-week line
# ---------------------------------------------------------------------------


async def _pay_week(
    db: AsyncSession,
    driver: Driver,
    carrier_id: uuid.UUID,
    start: date,
    end: date,
    recurring: list[dict[str, Any]],
) -> tuple[dict[str, Any], list[PayLoad]]:
    lo, hi = naive_range(start, end)
    # Same selection as the office's settlement builder: loads by pickup date.
    loads = [
        PayLoad(
            id=str(ld.id),
            load_number=ld.load_number,
            pickup_location=ld.pickup_location,
            delivery_location=ld.delivery_location,
            pickup_time=ld.pickup_time,
            delivery_time=ld.delivery_time,
            rate=float(ld.rate) if ld.rate else 0.0,
            miles=ld.miles,
            status=ld.status,
        )
        for ld in (
            await db.execute(
                select(Load)
                .where(
                    Load.carrier_id == carrier_id,
                    Load.assigned_driver_id == driver.id,
                    Load.pickup_time >= lo,
                    Load.pickup_time <= hi,
                )
                .order_by(Load.pickup_time)
            )
        ).scalars().all()
    ]
    # Only fleet-card fuel comes off pay; fuel on the driver's own card was
    # never the carrier's money.
    fuel = [
        (float(f.amount or 0), float(f.gallons or 0))
        for f in (
            await db.execute(
                select(FuelTransaction).where(
                    FuelTransaction.carrier_id == carrier_id,
                    FuelTransaction.driver_id == driver.id,
                    FuelTransaction.fleet_card.is_(True),
                    FuelTransaction.transacted_at >= lo,
                    FuelTransaction.transacted_at <= hi,
                )
            )
        ).scalars().all()
    ]
    week = summarize_week(
        loads=loads,
        fuel_amounts=fuel,
        commission_rate=driver.commission_rate,
        recurring=recurring,
        pay_type=driver.pay_type,
        pay_rate=driver.pay_rate,
        fuel_from_pay=driver.fuel_from_pay,
    )
    return week, loads


@router.get("/pay/summary")
async def get_pay_summary(
    current: CurrentDriver,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """This week's estimated pay and the change from last week.

    Computed with the settlement waterfall (the driver's own fee rate, fleet-
    card fuel, the carrier's recurring deductions), so the estimate a driver
    sees is the one the office will settle — not an app-side 9% guess.
    """
    driver, carrier_id = current
    return await _pay_summary_for(db, driver, carrier_id)


async def _pay_summary_for(
    db: AsyncSession, driver: Driver, carrier_id: uuid.UUID
) -> dict[str, Any]:
    carrier = (
        await db.execute(select(Carrier).where(Carrier.id == carrier_id))
    ).scalar_one_or_none()
    today = local_today(getattr(carrier, "timezone", None))
    start, end = week_bounds(today)

    rec = (
        await db.execute(
            select(RecurringDeduction).where(
                RecurringDeduction.carrier_id == carrier_id,
                RecurringDeduction.active.is_(True),
                or_(
                    RecurringDeduction.driver_id.is_(None),
                    RecurringDeduction.driver_id == driver.id,
                ),
            )
        )
    ).scalars().all()
    recurring = resolve_recurring([
        {"id": str(r.id), "label": r.label, "amount": float(r.amount),
         "driver_id": str(r.driver_id) if r.driver_id else None}
        for r in rec
    ])

    this_week, loads = await _pay_week(db, driver, carrier_id, start, end, recurring)
    last_week, _ = await _pay_week(
        db, driver, carrier_id, start - timedelta(days=7), end - timedelta(days=7), recurring
    )
    return pay_summary(today=today, this_week=this_week, last_week=last_week, loads=loads)


# ---------------------------------------------------------------------------
# Day / week brief (ADR-0020) — numbers from queries, the model only phrases
# ---------------------------------------------------------------------------

# Rebuilt at most every 30 minutes per driver, period and language unless the
# driver pulls to refresh; the morning push warms it.
_BRIEF_TTL = timedelta(minutes=30)
_brief_cache: dict[tuple[str, str, str, str], tuple[datetime, dict[str, Any]]] = {}


async def gemini_model(prompt: str) -> str | None:
    """One short call to the classifier model; None when no key is configured."""
    if not settings.gemini_api_key:
        return None
    from google import genai
    from google.genai import types

    client = genai.Client(api_key=settings.gemini_api_key)
    response = await client.aio.models.generate_content(
        model=settings.classifier_model_version,
        contents=prompt,
        config=types.GenerateContentConfig(temperature=0.2, max_output_tokens=120),
    )
    return response.text


async def build_driver_brief(
    db: AsyncSession,
    driver: Driver,
    carrier_id: uuid.UUID,
    period: str,
    lang: Lang,
    *,
    model: BriefModel | None = gemini_model,
) -> dict[str, Any]:
    """Gather the facts for one driver's brief and write it. Shared by the
    endpoint and the morning push."""
    carrier = (
        await db.execute(select(Carrier).where(Carrier.id == carrier_id))
    ).scalar_one_or_none()
    tz_name = getattr(carrier, "timezone", None) or "America/New_York"
    now = utcnow()

    if period == "week":
        facts = build_week_facts(await _pay_summary_for(db, driver, carrier_id), lang)
        text, by_model = await write_text(facts, template_week_headline(facts), model)
        return to_payload(facts, text, by_model, now.isoformat())

    today = local_today(tz_name)
    loads = (
        await db.execute(
            select(Load)
            .where(Load.assigned_driver_id == driver.id)
            .where(Load.carrier_id == carrier_id)
            .where(Load.status.in_(_ACTIVE_LOAD_STATUSES))
            .order_by(Load.updated_at.desc())
        )
    ).scalars().all()
    lo, hi = naive_range(today, today)
    inputs = DayInputs(
        first_name=(driver.full_name or "").split(" ")[0] or None,
        hour=local_hour(tz_name),
        # Pickups still ahead today: a load already picked up doesn't count.
        pickups_today=sum(
            1
            for ld in loads
            if ld.pickup_time
            and next_stop_kind(ld.status) == "pickup"
            and lo <= as_naive_utc(ld.pickup_time) <= hi
        ),
        queued=max(0, sum(1 for ld in loads if ld.status == "dispatched") - 1),
    )
    current = loads[0] if loads else None
    origin: tuple[float, float] | None = None
    dcl = (
        await db.execute(
            select(DriverCurrentLocation).where(DriverCurrentLocation.driver_id == driver.id)
        )
    ).scalar_one_or_none()
    if dcl is not None and dcl.lat is not None and dcl.lng is not None:
        origin = (float(dcl.lat), float(dcl.lng))

    weather_points: list[tuple[float, float]] = [origin] if origin else []
    if current is not None:
        kind = next_stop_kind(current.status)
        address = current.pickup_location if kind == "pickup" else current.delivery_location
        when = as_naive_utc(current.pickup_time if kind == "pickup" else current.delivery_time)
        inputs.next_kind = kind
        inputs.next_city = brief_city(address)
        inputs.at_stop = is_at_stop(current.status)
        # Load times are stored naive and shown as written, like the office's views.
        inputs.next_time = when
        inputs.next_is_today = bool(when and lo <= when <= hi)
        inputs.load_miles = current.miles
        inputs.dest_city = brief_city(current.delivery_location)
        if address and origin and settings.maps_api_key and not inputs.at_stop:
            route = await route_cache.get(str(current.id), kind, origin, address, maps.get_route)
            if route:
                inputs.route_miles = float(route["distance_miles"])
                pts = route["points"]
                weather_points = [
                    (pts[0][0], pts[0][1]),
                    (pts[len(pts) // 2][0], pts[len(pts) // 2][1]),
                    (pts[-1][0], pts[-1][1]),
                ]

    hos = await _latest_hos(db, driver, carrier)
    inputs.hos_source = hos.source
    inputs.drive_left_min = hos.drive_remaining_min
    inputs.drive_limit_min = DRIVE_LIMIT_MIN

    if weather_points:
        inputs.alerts = [(a.event, a.area) for a in await weather.alerts_along(weather_points)]

    facts = build_day_facts(inputs, lang)
    text, by_model = await write_text(facts, template_day_headline(facts, inputs), model)
    return to_payload(facts, text, by_model, now.isoformat())


@router.get("/brief")
async def get_driver_brief(
    current: CurrentDriver,
    db: AsyncSession = Depends(get_db),
    period: str = Query("day"),
    lang: str | None = Query(None),
    refresh: bool = Query(False),
) -> dict[str, Any]:
    """The driver's day or week brief: templated points, a short text written
    around computed facts, its sources and when it was made (ADR-0020)."""
    if period not in ("day", "week"):
        raise HTTPException(status_code=422, detail="period must be day or week")
    driver, carrier_id = current
    language: Lang = "es" if (lang or driver.preferred_language) == "es" else "en"
    key = (str(driver.id), period, language, utcnow().date().isoformat())
    now = utcnow()
    hit = _brief_cache.get(key)
    if hit and not refresh and now - hit[0] < _BRIEF_TTL:
        return hit[1]
    payload = await build_driver_brief(
        db, driver, carrier_id, period, language, model=gemini_model
    )
    if len(_brief_cache) > 5000:
        _brief_cache.clear()
    _brief_cache[key] = (now, payload)
    log.info("driver_brief_built", driver_id=str(driver.id), period=period,
             by_model=payload["written_by_model"])
    return payload


# ---------------------------------------------------------------------------
# GPS location
# ---------------------------------------------------------------------------


@router.post("/location")
async def update_location(
    body: LocationUpdate,
    current: CurrentDriver,
    db: AsyncSession = Depends(get_db),
) -> dict[str, bool]:
    """Append GPS ping to driver_locations and upsert driver_current_location.

    Called by the PWA every 5 minutes while the driver is on duty.
    source is always 'pwa' from this endpoint.
    """
    driver, carrier_id = current
    now = utcnow()

    # Append to history table
    db.add(DriverLocation(
        driver_id=driver.id,
        lat=body.lat,
        lng=body.lng,
        heading=body.heading,
        speed_mph=body.speed_mph,
        load_status=body.load_status,
        source="pwa",
    ))

    # Upsert current location (single row per driver)
    result = await db.execute(
        select(DriverCurrentLocation).where(DriverCurrentLocation.driver_id == driver.id)
    )
    current_loc = result.scalar_one_or_none()
    if current_loc:
        current_loc.lat = body.lat
        current_loc.lng = body.lng
        current_loc.heading = body.heading
        current_loc.speed_mph = body.speed_mph
        current_loc.load_status = body.load_status
        current_loc.source = "pwa"
        current_loc.recorded_at = now
    else:
        db.add(DriverCurrentLocation(
            driver_id=driver.id,
            carrier_id=carrier_id,
            lat=body.lat,
            lng=body.lng,
            heading=body.heading,
            speed_mph=body.speed_mph,
            load_status=body.load_status,
            source="pwa",
            recorded_at=now,
        ))

    await db.commit()
    log.info("driver_location_updated", driver_id=str(driver.id), lat=body.lat, lng=body.lng)
    return {"ok": True}


# ---------------------------------------------------------------------------
# Driver status
# ---------------------------------------------------------------------------


@router.post("/status")
async def update_status(
    body: StatusUpdate,
    current: CurrentDriver,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Update driver duty status (available | on_load | off_duty)."""
    driver, _ = current
    allowed = {"available", "on_load", "off_duty"}
    if body.status not in allowed:
        raise HTTPException(status_code=400, detail=f"status must be one of: {', '.join(sorted(allowed))}")

    driver.status = body.status
    await db.commit()
    log.info("driver_status_updated", driver_id=str(driver.id), status=body.status)
    return {"ok": True, "status": body.status}




# ---------------------------------------------------------------------------
# Hours of Service
# ---------------------------------------------------------------------------


async def _latest_hos(db: AsyncSession, driver: Driver, carrier: Carrier | None) -> HosClocks:
    """Most recent synced ELD duty-status event for a driver, as clocks.

    Returns `unavailable(...)` rather than a guess when there is no ELD or no
    reading. HOS is a federal record: an estimate rendered as a clock invites a
    driver to keep rolling on a number nobody measured.
    """
    if carrier is not None and not getattr(carrier, "eld_provider_name", None):
        return unavailable("No ELD connected. Connect one in Settings to see HOS.")

    result = await db.execute(
        select(EldEvent)
        .where(
            EldEvent.driver_id == driver.id,
            EldEvent.event_type == "duty_status",
        )
        .order_by(EldEvent.event_at.desc())
        .limit(1)
    )
    event = result.scalar_one_or_none()
    if not event:
        return unavailable("No HOS reading yet. Waiting for the first ELD sync.")

    # A stale reading is worse than none: a driver's clocks move in real time,
    # and yesterday's numbers look authoritative while being wrong.
    age_min = (utcnow() - as_naive_utc(event.event_at)).total_seconds() / 60
    if age_min > 60:
        hours = int(age_min // 60)
        return unavailable(f"Last ELD reading is {hours}h old. Clocks may be out of date.")

    return from_eld_payload(
        event.payload or {},
        updated_at=event.event_at,
        provider=event.eld_provider,
    )


@router.get("/hos")
async def driver_hos(
    current: CurrentDriver,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """The driver's own hours-of-service clocks.

    A home screen for a US truck driver without drive-time remaining is a fuel
    gauge with no needle — but the needle has to be real, so this reports the
    absence honestly when there is no ELD behind it.
    """
    driver, carrier_id = current
    carrier_result = await db.execute(select(Carrier).where(Carrier.id == carrier_id))
    clocks = await _latest_hos(db, driver, carrier_result.scalar_one_or_none())
    return clocks.to_dict()


# ---------------------------------------------------------------------------
# Load status — driver updates the canonical Load.status from the PWA
# ---------------------------------------------------------------------------

# Maps driver PWA tap → canonical Load.status
_DRIVER_TO_LOAD_STATUS: dict[str, str] = {
    "at_pickup":   "at_pickup",
    "loaded":      "picked_up",
    "at_delivery": "at_delivery",
    "empty":       "delivered",
}


class FuelEntryCreate(BaseModel):
    date: str               # ISO date string e.g. "2026-06-19"
    gallons: float
    price_per_gallon: float
    odometer_miles: float | None = None
    station: str | None = None
    fleet_card: bool = False


# ---------------------------------------------------------------------------
# Fuel entries
# ---------------------------------------------------------------------------


@router.post("/fuel-entries")
async def create_fuel_entry(
    body: FuelEntryCreate,
    current: CurrentDriver,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Record a driver fuel fill-up in the database.

    Stores to fuel_transactions (migration 0002 + 0009).
    Called by the PWA after every fuel log save.
    """
    from datetime import date as date_type
    driver, carrier_id = current

    try:
        txn_date = date_type.fromisoformat(body.date)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid date format — use YYYY-MM-DD")

    txn = FuelTransaction(
        carrier_id=carrier_id,
        driver_id=driver.id,
        gallons=round(body.gallons, 3),
        price_per_gallon=round(body.price_per_gallon, 4),
        amount=round(body.gallons * body.price_per_gallon, 2),
        location_name=body.station or None,
        odometer_miles=body.odometer_miles,
        fleet_card=body.fleet_card,
        fuel_type="diesel",
        # Naive UTC — the ORM column is TIMESTAMP WITHOUT TIME ZONE, and asyncpg
        # rejects an aware datetime bound to it.
        transacted_at=datetime(txn_date.year, txn_date.month, txn_date.day),
    )
    db.add(txn)
    await db.commit()
    await db.refresh(txn)
    log.info("fuel_entry_created", driver_id=str(driver.id), amount=float(txn.amount or 0), fleet_card=body.fleet_card)
    return {"ok": True, "id": txn.id}


@router.get("/fuel-entries")
async def list_fuel_entries(
    current: CurrentDriver,
    db: AsyncSession = Depends(get_db),
    limit: int = 50,
) -> list[dict[str, Any]]:
    """Return this driver's fuel entries, most recent first."""
    driver, _ = current
    result = await db.execute(
        select(FuelTransaction)
        .where(FuelTransaction.driver_id == driver.id)
        .order_by(FuelTransaction.transacted_at.desc())
        .limit(limit)
    )
    entries = result.scalars().all()
    out: list[dict[str, Any]] = []
    for e in entries:
        out.append({
            "id": e.id,
            "date": e.transacted_at.date().isoformat() if e.transacted_at else None,
            "gallons": float(e.gallons or 0),
            "price_per_gallon": float(e.price_per_gallon or 0),
            "amount": float(e.amount or 0),
            "station": e.location_name,
            "odometer_miles": float(e.odometer_miles) if e.odometer_miles is not None else None,
            "fleet_card": e.fleet_card,
            "receipt_url": await storage.signed_url(e.receipt_path) if e.receipt_path else None,
        })
    return out


@router.post("/fuel-entries/{entry_id}/receipt")
async def upload_fuel_receipt(
    entry_id: int,
    file: UploadFile,
    current: CurrentDriver,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Attach a receipt photo to a fuel entry. Stored privately; returns a signed URL."""
    driver, carrier_id = current

    result = await db.execute(
        select(FuelTransaction).where(
            FuelTransaction.id == entry_id,
            FuelTransaction.driver_id == driver.id,  # carrier-scoped via driver ownership
        )
    )
    txn = result.scalar_one_or_none()
    if not txn:
        raise HTTPException(status_code=404, detail="Fuel entry not found")

    content_type = file.content_type or "application/octet-stream"
    if content_type not in storage.IMAGE_CONTENT_TYPES:
        raise HTTPException(status_code=415, detail="Receipt must be a JPG, PNG, WebP, or HEIC image.")

    data = await file.read()
    if len(data) > storage.MAX_FILE_BYTES:
        raise HTTPException(status_code=413, detail="Receipt exceeds 20 MB limit.")

    ext = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic"}.get(content_type, "jpg")
    path = f"{carrier_id}/fuel/{entry_id}.{ext}"

    if not await storage.upload_object(path, data, content_type):
        raise HTTPException(status_code=502, detail="Failed to store receipt")

    txn.receipt_path = path
    await db.commit()
    log.info("fuel_receipt_uploaded", entry_id=entry_id, driver_id=str(driver.id))
    return {"ok": True, "receipt_url": await storage.signed_url(path)}


# ---------------------------------------------------------------------------
# Load documents from the truck
# ---------------------------------------------------------------------------
#
# Until now a driver could file exactly one document, of exactly one type, at
# exactly one moment: the POD, from the alert shown when tapping "Complete
# Delivery". Tap Skip, lose signal, or have the upload fail and there was no
# way back — and the POD is what the carrier bills against, so a skipped one
# leaves an invoice that cannot be supported.
#
# A driver also carries paperwork that had nowhere to go at all: the signed BOL
# at pickup, lumper receipts, scale tickets, detention forms, damage photos.
#
# Everything lands in LoadDocument, the same table the dashboard and the
# dispatch app read, so a photo taken in the cab shows up in the dispatcher's
# document list for that load rather than in a driver-only silo.

# Free-text is deliberate: a driver at a dock should not be blocked because
# their situation is not in a dropdown. The label is only ever used for display
# and filenames, never for logic.
_DRIVER_DOC_TYPES = {
    "pod": "POD",
    "bol": "BOL",
    "lumper": "Lumper Receipt",
    "scale": "Scale Ticket",
    "detention": "Detention",
    "damage": "Damage Photo",
    "other": "Document",
}


def doc_type_from_path(storage_path: str) -> str:
    """The document type a driver upload was filed as.

    Driver uploads are stored as `<type>-<stamp>.<ext>`; anything else
    (operator uploads, older files) reads as "other".
    """
    name = storage_path.rsplit("/", 1)[-1]
    prefix = name.split("-", 1)[0].lower()
    return prefix if prefix in _DRIVER_DOC_TYPES else "other"


async def _driver_load_or_404(db: AsyncSession, driver: Driver, load_id: str) -> Load:
    try:
        load_uuid = uuid.UUID(load_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid load ID") from None

    result = await db.execute(
        select(Load).where(Load.id == load_uuid, Load.assigned_driver_id == driver.id)
    )
    load = result.scalar_one_or_none()
    if not load:
        raise HTTPException(status_code=404, detail="Load not found")
    return load


@router.get("/load/{load_id}/documents")
async def list_driver_load_documents(
    load_id: str,
    current: CurrentDriver,
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    """Documents already filed against this load.

    The driver needs to see what is on file to know whether the POD actually
    landed. Without this the app could only ever say "sent" and hope.
    """
    driver, carrier_id = current
    load = await _driver_load_or_404(db, driver, load_id)

    rows = (
        await db.execute(
            select(LoadDocument)
            .where(
                LoadDocument.load_id == load.id,
                LoadDocument.carrier_id == carrier_id,
            )
            .order_by(LoadDocument.created_at.desc())
        )
    ).scalars().all()

    return [
        {
            "id": str(d.id),
            "file_name": d.file_name,
            "doc_type": doc_type_from_path(d.storage_path),
            "content_type": d.content_type,
            "file_size_bytes": d.file_size_bytes,
            "created_at": d.created_at.isoformat() if d.created_at else None,
            "url": await storage.signed_url(d.storage_path),
        }
        for d in rows
    ]


@router.post("/load/{load_id}/documents")
async def upload_driver_load_document(
    load_id: str,
    file: UploadFile,
    current: CurrentDriver,
    db: AsyncSession = Depends(get_db),
    doc_type: str = Query("other", description="pod | bol | lumper | scale | detention | damage | other"),
) -> dict[str, Any]:
    """File any load document from the truck, at any time.

    Deliberately not restricted to a delivery moment or a status: paperwork
    arrives when it arrives, and a driver who has already marked a load
    delivered still needs to be able to send the POD they skipped.
    """
    driver, carrier_id = current
    load = await _driver_load_or_404(db, driver, load_id)

    label = _DRIVER_DOC_TYPES.get(doc_type.lower(), _DRIVER_DOC_TYPES["other"])

    content_type = file.content_type or "application/octet-stream"
    allowed = storage.IMAGE_CONTENT_TYPES | {"application/pdf"}
    if content_type not in allowed:
        raise HTTPException(
            status_code=415,
            detail="Documents must be a JPG, PNG, WebP, HEIC image or a PDF.",
        )

    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="File is empty.")
    if len(data) > storage.MAX_FILE_BYTES:
        raise HTTPException(status_code=413, detail="File exceeds 20 MB limit.")

    ext = {
        "image/jpeg": "jpg",
        "image/png": "png",
        "image/webp": "webp",
        "image/heic": "heic",
        "application/pdf": "pdf",
    }.get(content_type, "jpg")

    # Timestamped so a second photo never silently replaces the first — a
    # delivery can legitimately need several.
    stamp = utcnow().strftime("%Y%m%d-%H%M%S")
    path = f"{carrier_id}/loads/{load.id}/{doc_type.lower()}-{stamp}.{ext}"

    if not await storage.upload_object(path, data, content_type):
        raise HTTPException(status_code=502, detail="Failed to store the document")

    doc = LoadDocument(
        carrier_id=carrier_id,
        load_id=load.id,
        file_name=f"{label} {stamp}.{ext}",
        storage_path=path,
        content_type=content_type,
        file_size_bytes=len(data),
        uploaded_by_user_id=driver.user_id,
    )
    db.add(doc)
    await db.commit()
    await db.refresh(doc)

    log.info(
        "driver_document_uploaded",
        load_id=str(load.id),
        driver_id=str(driver.id),
        doc_type=doc_type,
        size_bytes=len(data),
    )

    out = {
        "id": str(doc.id),
        "file_name": doc.file_name,
        "doc_type": doc_type.lower(),
        "content_type": doc.content_type,
        "file_size_bytes": doc.file_size_bytes,
        "url": await storage.signed_url(path),
    }
    if doc_type.lower() == "pod":
        await maybe_draft_after_pod(db, carrier_id, load.id)
    return out


@router.post("/load/{load_id}/pod")
async def upload_pod(
    load_id: str,
    file: UploadFile,
    current: CurrentDriver,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Attach a proof-of-delivery photo to the driver's load.

    POD is a payment document and a legal artifact: it is what gets the driver
    paid and what defends the carrier when a broker disputes delivery weeks
    later. The app previously opened the camera, captured the photo, discarded
    it and fired a success haptic — so the driver believed it was filed and
    nothing existed.

    Stored as a LoadDocument so it appears in the operator's documents list for
    the load, alongside the BOL and rate confirmation, rather than in a
    driver-only silo the dispatcher cannot see.
    """
    driver, carrier_id = current

    try:
        load_uuid = uuid.UUID(load_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid load ID") from None

    result = await db.execute(
        select(Load).where(
            Load.id == load_uuid,
            Load.assigned_driver_id == driver.id,
        )
    )
    load = result.scalar_one_or_none()
    if not load:
        raise HTTPException(status_code=404, detail="Load not found")

    content_type = file.content_type or "application/octet-stream"
    if content_type not in storage.IMAGE_CONTENT_TYPES:
        raise HTTPException(
            status_code=415,
            detail="Proof of delivery must be a JPG, PNG, WebP, or HEIC image.",
        )

    data = await file.read()
    if len(data) > storage.MAX_FILE_BYTES:
        raise HTTPException(status_code=413, detail="Photo exceeds 20 MB limit.")

    ext = {
        "image/jpeg": "jpg", "image/png": "png",
        "image/webp": "webp", "image/heic": "heic",
    }.get(content_type, "jpg")

    # Timestamped so a second photo never silently replaces the first — a
    # delivery can legitimately need several.
    stamp = utcnow().strftime("%Y%m%d-%H%M%S")
    path = f"{carrier_id}/loads/{load_uuid}/pod-{stamp}.{ext}"

    if not await storage.upload_object(path, data, content_type):
        raise HTTPException(status_code=502, detail="Failed to store proof of delivery")

    db.add(
        LoadDocument(
            carrier_id=carrier_id,
            load_id=load_uuid,
            file_name=f"POD {stamp}.{ext}",
            storage_path=path,
            content_type=content_type,
            file_size_bytes=len(data),
            uploaded_by_user_id=driver.user_id,
        )
    )
    await db.commit()

    log.info("pod_uploaded", load_id=str(load_uuid), driver_id=str(driver.id), bytes=len(data))
    out = {"ok": True, "pod_url": await storage.signed_url(path)}
    # A delivered load with its POD in gets its invoice drafted for the office.
    await maybe_draft_after_pod(db, carrier_id, load_uuid)
    return out


class LoadStatusUpdate(BaseModel):
    driver_status: str  # empty | loaded | at_pickup | at_delivery (from PWA buttons)


@router.post("/load/status")
async def update_load_status(
    body: LoadStatusUpdate,
    current: CurrentDriver,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Translate a driver PWA tap into a canonical Load.status update.

    at_pickup  → Load.status = at_pickup
    loaded     → Load.status = picked_up
    at_delivery→ Load.status = at_delivery
    empty      → no-op (operator marks the load delivered)
    """
    driver, carrier_id = current

    # Always sync driver_current_location.load_status from the PWA tap
    # so the Live Fleet panel updates immediately (no GPS ping required)
    dcl_result = await db.execute(
        select(DriverCurrentLocation).where(DriverCurrentLocation.driver_id == driver.id)
    )
    dcl = dcl_result.scalar_one_or_none()
    if dcl:
        dcl.load_status = body.driver_status if body.driver_status in {"empty", "loaded", "at_pickup", "at_delivery"} else dcl.load_status

    load_status = _DRIVER_TO_LOAD_STATUS.get(body.driver_status)

    if not load_status:
        # "empty" tap — no load table update, but DCL was synced above
        await db.commit()
        return {"ok": True, "updated": False}

    result = await db.execute(
        select(Load)
        .where(Load.assigned_driver_id == driver.id)
        .where(Load.status.in_(_ACTIVE_LOAD_STATUSES))
        .order_by(Load.updated_at.desc())
        .limit(1)
    )
    load = result.scalar_one_or_none()
    if not load:
        await db.commit()
        return {"ok": True, "updated": False, "reason": "no active load"}

    # Record the time at the stop (detention is billed from these). On a load
    # with more drops, "empty" at one of them isn't the end of the load: the
    # truck is back on the road to the next drop.
    try:
        async with db.begin_nested():
            await stamp_stop_times(db, load, load_status)
            if load_status == "delivered" and deliveries_left(await stored_stops(db, load)) > 0:
                load_status = "in_transit"
    except Exception as e:  # noqa: BLE001 — a stop time must never block the tap
        log.warning("driver_stop_time_failed", load_id=str(load.id), error=str(e))

    old_status = load.status
    load.status = load_status
    load_uuid = load.id
    await db.commit()
    log.info("load_status_updated_by_driver",
             driver_id=str(driver.id), load_id=str(load_uuid),
             old=old_status, new=load_status)
    if load_status == "delivered" and old_status != "delivered":
        # The POD may already be in (some drivers send it before the tap).
        await maybe_draft_after_pod(db, carrier_id, load_uuid)
    return {"ok": True, "updated": True, "load_id": str(load_uuid), "load_status": load_status}


async def _driver_stops(db: AsyncSession, load: Load) -> list[dict[str, Any]]:
    """Every stop of the load, in order, as the driver sees it (no money)."""
    return stops_out(load, await stored_stops(db, load))


def _serialize_load(load: Load) -> dict[str, Any]:
    """Shared serializer for driver-facing load responses."""
    return {
        "id": str(load.id),
        "load_number": load.load_number,
        "broker_name": load.broker_name,
        "broker_email": load.broker_email,
        "broker_phone": getattr(load, "broker_phone", None),
        "pickup_location": load.pickup_location,
        "pickup_time": load.pickup_time.isoformat() if load.pickup_time else None,
        "delivery_location": load.delivery_location,
        "delivery_time": load.delivery_time.isoformat() if load.delivery_time else None,
        "commodity": load.commodity,
        "weight_lbs": load.weight_lbs,
        "rate": float(load.rate) if load.rate else None,
        "miles": getattr(load, "miles", None),
        "status": load.status,
        "driver_instructions": load.driver_instructions,
    }


# ---------------------------------------------------------------------------
# Load history (completed/delivered) — MUST be before /loads/{load_id}
# ---------------------------------------------------------------------------


@router.get("/loads/history")
async def get_load_history(
    current: CurrentDriver,
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    """Return all delivered/cancelled loads for this driver, newest first."""
    driver, _ = current

    result = await db.execute(
        select(Load)
        .where(Load.assigned_driver_id == driver.id)
        .where(Load.status.in_({"delivered", "cancelled"}))
        .order_by(Load.updated_at.desc())
        .limit(50)
    )
    loads = result.scalars().all()
    return [_serialize_load(ld) for ld in loads]


@router.get("/loads/active")
async def get_active_loads(
    current: CurrentDriver,
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    """Every load assigned to this driver that is not finished, soonest pickup first.

    `/driver/load` answers "what am I on now" with one load; the Loads tab
    also needs what is queued after it (Next) so a driver can plan the week.
    """
    driver, carrier_id = current
    result = await db.execute(
        select(Load)
        .where(Load.assigned_driver_id == driver.id)
        .where(Load.carrier_id == carrier_id)
        .where(Load.status.in_(_ACTIVE_LOAD_STATUSES))
        .order_by(Load.pickup_time.asc().nulls_last(), Load.created_at.asc())
        .limit(50)
    )
    return [_serialize_load(ld) for ld in result.scalars().all()]


# ---------------------------------------------------------------------------
# Load by ID
# ---------------------------------------------------------------------------


@router.get("/loads/{load_id}")
async def get_load_by_id(
    load_id: str,
    current: CurrentDriver,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Return a specific load by ID (active or delivered), scoped to this driver."""
    driver, _ = current
    try:
        uid = uuid.UUID(load_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid load ID")

    result = await db.execute(
        select(Load)
        .where(Load.id == uid)
        .where(Load.assigned_driver_id == driver.id)
    )
    load = result.scalar_one_or_none()
    if not load:
        raise HTTPException(status_code=404, detail="Load not found")

    return {"load": {**_serialize_load(load), "stops": await _driver_stops(db, load)}}


# ---------------------------------------------------------------------------
# Current load
# ---------------------------------------------------------------------------


@router.get("/load")
async def get_current_load(
    current: CurrentDriver,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Return the driver's current active load, or null if none."""
    driver, _ = current

    result = await db.execute(
        select(Load)
        .where(Load.assigned_driver_id == driver.id)
        .where(Load.status.in_(_ACTIVE_LOAD_STATUSES))
        .order_by(Load.updated_at.desc())
        .limit(1)
    )
    load = result.scalar_one_or_none()

    if not load:
        return {"load": None}

    return {"load": {**_serialize_load(load), "stops": await _driver_stops(db, load)}}


# ---------------------------------------------------------------------------
# Next stop — what Home's peek shows
# ---------------------------------------------------------------------------


@router.get("/load/next-stop")
async def get_next_stop(
    current: CurrentDriver,
    db: AsyncSession = Depends(get_db),
    lat: float | None = Query(None, ge=-90, le=90),
    lng: float | None = Query(None, ge=-180, le=180),
) -> dict[str, Any]:
    """The stop the driver is heading to (or at), with road distance and time.

    Origin is the phone's fix passed in, else the last stored GPS ping. The
    route is None when there is no fix, no Maps key, or Google finds no route
    — the app then shows the appointment alone rather than a guessed distance.
    """
    driver, carrier_id = current
    load = (
        await db.execute(
            select(Load)
            .where(Load.assigned_driver_id == driver.id)
            .where(Load.carrier_id == carrier_id)
            .where(Load.status.in_(_ACTIVE_LOAD_STATUSES))
            .order_by(Load.updated_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    if load is None:
        return {"load_id": None}

    kind = next_stop_kind(load.status)
    address = load.pickup_location if kind == "pickup" else load.delivery_location
    when = load.pickup_time if kind == "pickup" else load.delivery_time
    at_stop = is_at_stop(load.status)
    # A load with stops written down: the next one is the first the truck
    # hasn't left yet, which may be a second pickup or a middle drop.
    open_stop = next((s for s in await stored_stops(db, load) if s.departed_at is None), None)
    if open_stop is not None:
        kind = open_stop.kind
        address = open_stop.location
        when = open_stop.appt_start
        at_stop = open_stop.arrived_at is not None

    origin: tuple[float, float] | None = (lat, lng) if lat is not None and lng is not None else None
    if origin is None:
        dcl = (
            await db.execute(
                select(DriverCurrentLocation).where(DriverCurrentLocation.driver_id == driver.id)
            )
        ).scalar_one_or_none()
        if dcl is not None and dcl.lat is not None and dcl.lng is not None:
            origin = (float(dcl.lat), float(dcl.lng))

    route = None
    if not at_stop and address and origin is not None and settings.maps_api_key:
        route = await route_cache.get(str(load.id), kind, origin, address, maps.get_route)

    return {
        "load_id": str(load.id),
        "stop": kind,
        "address": address,
        "appointment": when.isoformat() if when else None,
        "at_stop": at_stop,
        "route": route,
    }


# ---------------------------------------------------------------------------
# GPS config — dynamic reporting interval based on load status
# ---------------------------------------------------------------------------


@router.get("/gps-config")
async def get_gps_config(
    current: CurrentDriver,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Return GPS reporting intervals based on driver's current load status.

    If the driver has an active in_transit load: return the short (active) interval.
    Otherwise: return the longer (passive) interval.
    Off-duty drivers should not report GPS at all (interval = 0 means disabled).
    """
    driver, _ = current

    # Check if driver is off duty — no GPS needed
    if driver.status == "off_duty":
        return {
            "interval_seconds": 0,
            "mode": "off_duty",
            "reason": "Driver is off duty — GPS reporting disabled",
        }

    # Check if driver has an active in_transit load
    result = await db.execute(
        select(Load.status)
        .where(Load.assigned_driver_id == driver.id)
        .where(Load.status == "in_transit")
        .limit(1)
    )
    has_in_transit = result.scalar_one_or_none() is not None

    if has_in_transit:
        return {
            "interval_seconds": settings.gps_active_interval_seconds,
            "mode": "active",
            "reason": "Active in_transit load — high-frequency GPS",
        }

    return {
        "interval_seconds": settings.gps_passive_interval_seconds,
        "mode": "passive",
        "reason": "No active in_transit load — low-frequency GPS",
    }
