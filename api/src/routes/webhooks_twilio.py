"""Twilio inbound SMS webhook.

Twilio sends HTTP POST with form data (not JSON) when a driver texts the Twilio number.
Week 3 implementation: parse location/status updates.
"""

import structlog
from fastapi import APIRouter, Form, Response

log = structlog.get_logger()
router = APIRouter()


@router.post("/twilio/sms")
async def twilio_sms(
    From: str = Form(...),
    Body: str = Form(...),
    MessageSid: str = Form(...),
) -> Response:
    """Receive inbound SMS from a driver.

    Twilio sends form-encoded POST — must use Form() not request.json().
    Week 3: parse Body with Gemini to extract load_status and location,
    then call update_driver_location tool.
    """
    log.info("sms_received", from_number=From, message_sid=MessageSid, body=Body)

    # TODO(week-3): look up driver by phone number, parse Body, call update_driver_location
    # Return TwiML 200 with empty response to stop Twilio from retrying
    return Response(
        content='<?xml version="1.0" encoding="UTF-8"?><Response></Response>',
        media_type="application/xml",
    )
