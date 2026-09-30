"""Office-staff invites: token handling and the invite email.

The invite token is `<carrier_id>.<secret>`. The carrier id lets the public
accept endpoint set the RLS tenant before it reads `staff_invites`; the secret
(32 random bytes) is what proves the link is genuine. Only SHA-256 of the whole
token is stored, so a database leak does not expose working invite links.
"""

import hashlib
import html
import secrets
import uuid
from datetime import datetime, timedelta

import httpx
import structlog

from src.config import settings

log = structlog.get_logger()

__all__ = [
    "INVITE_TTL",
    "ROLE_LABELS",
    "hash_token",
    "invite_url",
    "new_invite_token",
    "normalize_email",
    "parse_token_carrier",
    "send_invite_email",
]

INVITE_TTL = timedelta(days=7)

ROLE_LABELS: dict[str, str] = {
    "owner": "Owner",
    "dispatcher": "Dispatcher",
    "driver_manager": "Driver manager",
    "accountant": "Accountant",
    "read_only": "Read-only",
}


def normalize_email(email: str) -> str:
    return email.strip().lower()


def new_invite_token(carrier_id: uuid.UUID) -> str:
    return f"{carrier_id}.{secrets.token_urlsafe(32)}"


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def parse_token_carrier(token: str) -> uuid.UUID | None:
    """Carrier id embedded in a token, or None if the token is malformed."""
    carrier_part, sep, secret = token.partition(".")
    if not sep or not secret:
        return None
    try:
        return uuid.UUID(carrier_part)
    except ValueError:
        return None


def invite_url(token: str) -> str:
    return f"{settings.app_base_url}/accept-invite?token={token}"


async def send_invite_email(
    *,
    to: str,
    full_name: str,
    carrier_name: str,
    role: str,
    inviter_name: str,
    token: str,
    expires_at: datetime,
) -> bool:
    """Send the invite via Resend. Returns True if Resend accepted it. Never raises."""
    if not settings.resend_api_key:
        log.warning("staff_invite_email_skipped", reason="RESEND_API_KEY not set")
        return False

    url = invite_url(token)
    role_label = ROLE_LABELS.get(role, role)
    expires = expires_at.strftime("%B %d, %Y")
    # Names come from user input — escape before putting them in HTML.
    h_name = html.escape(full_name)
    h_carrier = html.escape(carrier_name)
    h_inviter = html.escape(inviter_name)
    html_body = f"""
<h2 style="color:#18181b;font-family:sans-serif">
  You're invited to {h_carrier} on Olink Dispatch
</h2>
<p style="font-family:sans-serif;font-size:14px;color:#3f3f46">
  Hi {h_name}, {h_inviter} added you to the {h_carrier} dispatch team as
  <strong>{role_label}</strong>.
</p>
<p style="margin-top:20px">
  <a href="{url}"
     style="background:#7c3aed;color:#fff;padding:10px 20px;border-radius:8px;
            text-decoration:none;font-family:sans-serif;font-size:14px;font-weight:600">
    Accept invitation
  </a>
</p>
<p style="font-family:sans-serif;font-size:12px;color:#71717a">
  This link works once and expires on {expires}. If you weren't expecting it, ignore this email.
</p>
"""
    text_body = (
        f"Hi {full_name},\n\n"
        f"{inviter_name} added you to the {carrier_name} dispatch team on Olink Dispatch "
        f"as {role_label}.\n\n"
        f"Accept the invitation and set your password: {url}\n\n"
        f"This link works once and expires on {expires}.\n"
    )
    payload = {
        "from": f"Olink Dispatch <{settings.resend_from_email}>",
        "to": [to],
        "subject": f"You're invited to join {carrier_name} on Olink Dispatch",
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
    except Exception as e:  # noqa: BLE001 — the invite still exists; the owner can copy the link
        log.error("staff_invite_email_error", error=str(e))
        return False
    if resp.status_code not in (200, 201):
        log.error("staff_invite_email_error", status=resp.status_code, body=resp.text[:200])
        return False
    log.info("staff_invite_email_sent", to=to)
    return True
