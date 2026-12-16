"""Twilio inbound SMS webhook.

Twilio sends HTTP POST with form data (not JSON) when a driver texts the Twilio number.
Parses driver location/status updates via Gemini, writes to driver_locations +
driver_current_location, and replies to the driver confirming receipt.
"""

import hmac
import json
from base64 import b64encode
from hashlib import sha1

import structlog
from fastapi import APIRouter, Depends, Form, HTTPException, Request, Response
from google import genai
from google.genai import types
from sqlalchemy import func, select, text
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from src.config import settings
from src.db.models import AuditLog, Driver, DriverCurrentLocation, DriverLocation
from src.db.session import get_db
from src.integrations.maps import geocode
from src.utils.time import utcnow

log = structlog.get_logger()
router = APIRouter()

_REPLIES: dict[str, str] = {
    "en": "Got it! Location updated. Safe travels.",
    "es": "¡Recibido! Ubicación actualizada. Buen viaje.",
}

_SMS_SYSTEM_PROMPT = """You are a trucking dispatch assistant. Parse this inbound SMS from a truck driver.
Return ONLY a JSON object with exactly these fields — no other text:
{
  "load_status": "<one of: empty | loaded | at_pickup | at_delivery | unknown>",
  "lat": <float or null>,
  "lng": <float or null>,
  "location_text": "<city and state if mentioned, e.g. 'Memphis TN' — null if not mentioned>"
}

Definitions:
- "empty"       = driver has no freight (bobtail / looking for a load)
- "loaded"      = truck has freight and is in transit
- "at_pickup"   = driver is at or arriving at the pickup address
- "at_delivery" = driver is at or arriving at the delivery address
- "unknown"     = cannot determine from the message

If the message contains GPS coordinates, parse them as lat/lng floats.
If a city/state is mentioned but no coordinates, set location_text and leave lat/lng null.
"""

_VALID_LOAD_STATUSES = frozenset({"empty", "loaded", "at_pickup", "at_delivery"})


def _twilio_signature(url: str, params: dict[str, str], auth_token: str) -> str:
    """Recompute Twilio's X-Twilio-Signature for a form-encoded POST.

    Twilio's scheme: concatenate the full request URL with every POST parameter
    sorted by key, as key immediately followed by value, then HMAC-SHA1 with the
    account auth token and base64 the digest.
    """
    payload = url + "".join(k + params[k] for k in sorted(params))
    digest = hmac.new(auth_token.encode(), payload.encode("utf-8"), sha1).digest()
    return b64encode(digest).decode()


async def _require_twilio_signature(request: Request) -> None:
    """Reject anything that Twilio did not sign.

    Without this the endpoint is an unauthenticated write: anyone who knows a
    driver's number can text STOP on their behalf and cut them off from dispatch
    SMS, push a fabricated GPS position into their location history, or burn
    Gemini spend one request at a time. Fails closed when the auth token is
    unset, matching the cron secret's behaviour.
    """
    expected_token = settings.twilio_auth_token
    if not expected_token:
        log.error("twilio_signature_unconfigured")
        raise HTTPException(status_code=503, detail="Webhook not configured")

    provided = request.headers.get("X-Twilio-Signature", "")
    if not provided:
        log.warning("twilio_signature_missing", path=request.url.path)
        raise HTTPException(status_code=403, detail="Invalid signature")

    form = await request.form()
    params = {k: str(v) for k, v in form.items()}

    # Twilio signs the URL it was configured with. Behind Cloud Run the inbound
    # scheme is http, so rebuild the public https URL rather than trusting
    # request.url, and accept either host form.
    forwarded_proto = request.headers.get("x-forwarded-proto", request.url.scheme)
    candidates = {
        str(request.url),
        f"{forwarded_proto}://{request.url.netloc}{request.url.path}",
    }
    if request.url.query:
        candidates.add(
            f"{forwarded_proto}://{request.url.netloc}{request.url.path}?{request.url.query}"
        )

    for url in candidates:
        if hmac.compare_digest(_twilio_signature(url, params, expected_token), provided):
            return

    log.warning("twilio_signature_invalid", path=request.url.path)
    raise HTTPException(status_code=403, detail="Invalid signature")


def _normalize_phone(raw: str) -> str:
    """Return last 10 digits of a phone string (strips country code, dashes, etc.)."""
    digits = "".join(c for c in raw if c.isdigit())
    return digits[-10:] if len(digits) >= 10 else digits


def _twiml_reply(msg: str) -> Response:
    body = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        f"<Response><Message>{msg}</Message></Response>"
    )
    return Response(content=body, media_type="application/xml")


async def _parse_sms(body: str) -> dict:  # type: ignore[type-arg]
    """Call Gemini to extract load_status + location from a driver SMS."""
    client = genai.Client(api_key=settings.gemini_api_key)
    resp = await client.aio.models.generate_content(
        model="gemini-2.5-flash",
        contents=body,
        config=types.GenerateContentConfig(
            system_instruction=_SMS_SYSTEM_PROMPT,
            response_mime_type="application/json",
        ),
    )
    return json.loads(resp.text)  # type: ignore[no-any-return]


@router.post("/twilio/sms")
async def twilio_sms(
    request: Request,
    From: str = Form(...),
    Body: str = Form(...),
    MessageSid: str = Form(...),
    db: AsyncSession = Depends(get_db),
) -> Response:
    """Receive inbound SMS from a driver.

    Twilio sends form-encoded POST — must use Form() not request.json().
    Flow: STOP/HELP/START keywords → look up driver → parse with Gemini →
    geocode if needed → append driver_locations + upsert driver_current_location →
    audit log → reply.
    """
    await _require_twilio_signature(request)

    log.info("sms_received", from_number=From, message_sid=MessageSid, body=Body)

    # ---- Phase 6: STOP / HELP / START keyword handling (runs FIRST) ----
    from src.services.sms_compliance import handle_opt_in, handle_opt_out

    body_stripped = Body.strip().upper()
    if body_stripped == "STOP":
        await handle_opt_out(db, From)
        await db.commit()
        log.info("sms_opt_out_processed", from_number=From)
        return _twiml_reply(
            "You have been unsubscribed from Olink Dispatch SMS. "
            "Text START to re-subscribe."
        )
    if body_stripped == "HELP":
        log.info("sms_help_requested", from_number=From)
        return _twiml_reply(
            "Olink Dispatch by Olink Technologies LLC. "
            "For help, contact your dispatcher or visit https://olinkgo.us. "
            "Text STOP to unsubscribe."
        )
    if body_stripped in ("START", "UNSTOP"):
        await handle_opt_in(db, From)
        await db.commit()
        log.info("sms_opt_in_processed", from_number=From)
        return _twiml_reply(
            "You have been re-subscribed to Olink Dispatch SMS notifications."
        )
    # ---- End keyword handling ----

    # 1. Look up driver by phone number (normalize both sides to last 10 digits)
    last10 = _normalize_phone(From)
    result = await db.execute(
        select(Driver).where(
            text("regexp_replace(phone, '[^0-9]', '', 'g') LIKE :pat").bindparams(
                pat=f"%{last10}"
            ),
            Driver.archived_at.is_(None),
        )
    )
    driver = result.scalars().first()

    if driver is None:
        log.warning("sms_unknown_sender", from_number=From, message_sid=MessageSid)
        return _twiml_reply("Unrecognized number. Contact your dispatcher.")

    log.info("sms_driver_matched", driver_id=str(driver.id), driver_name=driver.full_name)

    # 2. Parse SMS body with Gemini
    try:
        parsed = await _parse_sms(Body)
    except Exception:
        log.exception("sms_parse_failed", driver_id=str(driver.id))
        # Still reply so driver knows we got the message
        return _twiml_reply(_REPLIES.get(driver.preferred_language, _REPLIES["en"]))

    load_status: str = parsed.get("load_status", "unknown")
    lat: float | None = parsed.get("lat")
    lng: float | None = parsed.get("lng")
    location_text: str | None = parsed.get("location_text")

    # 3. Geocode city/state if Gemini didn't extract raw coordinates
    if (lat is None or lng is None) and location_text:
        try:
            lat, lng = await geocode(location_text)
        except Exception:
            log.warning(
                "sms_geocode_failed",
                location_text=location_text,
                driver_id=str(driver.id),
            )

    if lat is None or lng is None:
        log.warning("sms_no_location", driver_id=str(driver.id), body=Body)
        # No location data — still ack the driver
        return _twiml_reply(_REPLIES.get(driver.preferred_language, _REPLIES["en"]))

    db_load_status: str | None = load_status if load_status in _VALID_LOAD_STATUSES else None
    recorded_at = utcnow()

    # 4. Append row to location history (always — for audit trail)
    db.add(
        DriverLocation(
            driver_id=driver.id,
            lat=lat,
            lng=lng,
            load_status=db_load_status,
            source="sms",
            recorded_at=recorded_at,
        )
    )

    # 5. Upsert driver_current_location — but ONLY if the Driver app hasn't
    #    reported a more recent GPS ping.  Device GPS (source='pwa') is always
    #    more accurate than city names parsed from SMS text, so SMS should
    #    never overwrite a recent device ping.
    existing = await db.execute(
        select(DriverCurrentLocation).where(
            DriverCurrentLocation.driver_id == driver.id
        )
    )
    current_loc = existing.scalar_one_or_none()

    # Allow SMS to update current location only when:
    #   a) No existing location at all, OR
    #   b) Last update was also from SMS, OR
    #   c) Last device GPS ping is older than 2 hours (driver app likely closed)
    _TWO_HOURS_SEC = 7200
    should_update_current = True
    if current_loc and current_loc.source == "pwa":
        age_sec = (recorded_at - current_loc.recorded_at).total_seconds()
        if age_sec < _TWO_HOURS_SEC:
            should_update_current = False
            log.info(
                "sms_location_skipped_fresh_gps",
                driver_id=str(driver.id),
                pwa_age_sec=int(age_sec),
                sms_city=location_text,
            )

    if should_update_current:
        await db.execute(
            pg_insert(DriverCurrentLocation)
            .values(
                driver_id=driver.id,
                carrier_id=driver.carrier_id,
                lat=lat,
                lng=lng,
                load_status=db_load_status,
                source="sms",
                recorded_at=recorded_at,
            )
            .on_conflict_do_update(
                index_elements=["driver_id"],
                set_={
                    "carrier_id": driver.carrier_id,
                    "lat": lat,
                    "lng": lng,
                    "load_status": db_load_status,
                    "source": "sms",
                    "recorded_at": recorded_at,
                    "updated_at": func.now(),
                },
            )
        )
    elif db_load_status and current_loc:
        # Even if we skip the SMS location, still update the load_status
        # since the driver is reporting their status via text
        current_loc.load_status = db_load_status
        current_loc.updated_at = func.now()

    # 6. Sync drivers.status from load_status so fleet map color updates
    _DRIVER_STATUS_MAP = {
        "empty":       "available",
        "loaded":      "on_load",
        "at_pickup":   "on_load",
        "at_delivery": "on_load",
    }
    new_driver_status = _DRIVER_STATUS_MAP.get(load_status)
    if new_driver_status and driver.status != new_driver_status:
        driver.status = new_driver_status
        db.add(driver)

    # 7. Audit log
    db.add(
        AuditLog(
            carrier_id=driver.carrier_id,
            actor=f"driver:{driver.id}",
            action="sms_location_update",
            entity_type="driver",
            entity_id=str(driver.id),
            log_metadata={
                "message_sid": MessageSid,
                "from": From,
                "body": Body,
                "parsed": parsed,
                "lat": lat,
                "lng": lng,
            },
        )
    )

    await db.commit()

    log.info(
        "sms_location_saved",
        driver_id=str(driver.id),
        lat=lat,
        lng=lng,
        load_status=db_load_status,
        location_text=location_text,
    )

    # 8. Reply to driver in their preferred language
    return _twiml_reply(_REPLIES.get(driver.preferred_language, _REPLIES["en"]))
