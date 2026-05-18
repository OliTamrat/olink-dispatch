"""Twilio SMS integration — send messages, parse inbound SMS."""

import structlog
from twilio.rest import Client

from src.config import settings

log = structlog.get_logger()


def get_client() -> Client:
    return Client(settings.twilio_account_sid, settings.twilio_auth_token)


def send_sms(to: str, body: str) -> str:
    """Send an SMS. Returns the Twilio message SID."""
    client = get_client()
    message = client.messages.create(
        body=body,
        from_=settings.twilio_phone_number,
        to=to,
    )
    log.info("sms_sent", to=to, sid=message.sid)
    return message.sid


def send_operator_alert(body: str) -> str:
    """Send an SMS to the operator phone (escalation, approvals, alerts)."""
    return send_sms(settings.operator_phone, body)
