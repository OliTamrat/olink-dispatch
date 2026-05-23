"""Twilio SMS integration — send messages, parse inbound SMS."""

import structlog
from twilio.rest import Client

from src.config import settings

log = structlog.get_logger()


def get_client() -> Client:
    return Client(settings.twilio_account_sid, settings.twilio_auth_token)


def send_sms(to: str, body: str) -> str:
    """Send an SMS. Returns the Twilio message SID.

    Uses the A2P Messaging Service SID when configured (10DLC compliant).
    Falls back to direct phone number for local dev without the service.
    """
    client = get_client()
    kwargs: dict = {"body": body, "to": to}
    if settings.twilio_messaging_service_sid:
        kwargs["messaging_service_sid"] = settings.twilio_messaging_service_sid
    else:
        kwargs["from_"] = settings.twilio_phone_number
    message = client.messages.create(**kwargs)
    log.info("sms_sent", to=to, sid=message.sid)
    return message.sid


def send_operator_alert(body: str) -> str:
    """Send an SMS to the operator phone (escalation, approvals, alerts)."""
    return send_sms(settings.operator_phone, body)
