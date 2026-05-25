"""Driver PWA API — SMS auth, GPS location updates, load status, current load.

Endpoints:
  POST /driver/auth/send-code   — send 6-digit OTP via Twilio SMS
  POST /driver/auth/verify      — verify OTP, return driver JWT
  GET  /driver/me               — current driver profile
  POST /driver/location         — GPS ping (writes driver_locations + upserts driver_current_location)
  POST /driver/status           — update driver duty status
  GET  /driver/load             — current active load for this driver

Auth: Bearer JWT with role=driver — obtained via /driver/auth/verify.

OTP store: in-memory dict (fine for single-instance / Nehim MVP).
FIXME: move to DB table or Redis before multi-instance production deployment.
"""

import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

import structlog
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.driver_deps import CurrentDriver
from src.auth.jwt import create_access_token
from src.config import settings
from src.db.models import Driver, DriverCurrentLocation, DriverLocation, Load
from src.db.session import get_db
from src.integrations.twilio_sms import send_sms

log = structlog.get_logger()
router = APIRouter()

# phone (E.164) → (otp_code, expires_at)
_otp_store: dict[str, tuple[str, datetime]] = {}

_ACTIVE_LOAD_STATUSES = {"dispatched", "at_pickup", "picked_up", "in_transit", "at_delivery"}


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


# ---------------------------------------------------------------------------
# Auth
# ---------------------------------------------------------------------------


@router.post("/auth/send-code")
async def send_code(
    body: SendCodeRequest,
    db: AsyncSession = Depends(get_db),
) -> dict[str, bool]:
    """Send a 6-digit OTP SMS to the driver's registered phone number.

    Always returns {"sent": true} — never reveals whether the phone is in the DB
    (prevents enumeration).
    """
    result = await db.execute(select(Driver).where(Driver.phone == body.phone))
    driver = result.scalar_one_or_none()

    if driver:
        code = f"{secrets.randbelow(1_000_000):06d}"
        _otp_store[body.phone] = (code, datetime.now(timezone.utc) + timedelta(minutes=10))
        msg = f"Your Olink Dispatch code: {code}\nExpires in 10 min. Do not share."
        try:
            send_sms(body.phone, msg)
            log.info("driver_otp_sent", driver_id=str(driver.id))
        except Exception:
            log.exception("driver_otp_send_failed", phone=body.phone)

    return {"sent": True}


@router.post("/auth/verify")
async def verify_code(
    body: VerifyCodeRequest,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Verify OTP and return a signed driver JWT."""
    entry = _otp_store.get(body.phone)
    is_dev_bypass = settings.env != "production" and body.code == "000000"
    if not entry and not is_dev_bypass:
        raise HTTPException(status_code=400, detail="No code was sent to this number — request a new one")

    if entry:
        code, expires_at = entry
        if datetime.now(timezone.utc) > expires_at:
            _otp_store.pop(body.phone, None)
            if not is_dev_bypass:
                raise HTTPException(status_code=400, detail="Code expired — request a new one")
        elif not is_dev_bypass and body.code != code:
            raise HTTPException(status_code=400, detail="Invalid code")

    _otp_store.pop(body.phone, None)

    result = await db.execute(select(Driver).where(Driver.phone == body.phone))
    driver = result.scalar_one_or_none()
    if not driver:
        raise HTTPException(status_code=404, detail="Driver not found")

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


# ---------------------------------------------------------------------------
# Driver profile
# ---------------------------------------------------------------------------


@router.get("/me")
async def get_me(current: CurrentDriver) -> dict[str, Any]:
    driver, _ = current
    return {
        "id": str(driver.id),
        "full_name": driver.full_name,
        "phone": driver.phone,
        "status": driver.status,
        "preferred_language": driver.preferred_language or "en",
    }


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
    now = datetime.now(timezone.utc)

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

    return {
        "load": {
            "id": str(load.id),
            "load_number": load.load_number,
            "broker_name": load.broker_name,
            "broker_email": load.broker_email,
            "pickup_location": load.pickup_location,
            "pickup_time": load.pickup_time.isoformat() if load.pickup_time else None,
            "delivery_location": load.delivery_location,
            "delivery_time": load.delivery_time.isoformat() if load.delivery_time else None,
            "commodity": load.commodity,
            "weight_lbs": load.weight_lbs,
            "status": load.status,
            "driver_instructions": load.driver_instructions,
        }
    }
