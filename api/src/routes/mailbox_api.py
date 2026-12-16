"""Connect the dispatch inbox when it isn't Gmail: Outlook, or any IMAP mailbox.

GET    /operator/mailbox                  which mailbox Dispatch reads, and how it's doing
POST   /operator/mailbox/imap             sign in to an IMAP/SMTP mailbox (owner only)
DELETE /operator/mailbox/imap             stop reading it (owner only)
POST   /operator/mailbox/gmail/start      the Google sign-in address (owner only)
POST   /operator/mailbox/outlook/start    the Microsoft sign-in address (owner only)
POST   /operator/mailbox/outlook/finish   finish the sign-in on the dashboard page (owner only)
DELETE /operator/mailbox/outlook          stop reading it (owner only)

Outlook: the owner signs in with Microsoft and comes back to the dashboard page
/settings/outlook, which hands the code to `finish` while still signed in to
Dispatch. The signed state ties the code to that owner and carrier. Only the
refresh token is kept, encrypted.

The password (for Yahoo, iCloud and AOL an app password) is checked against
both servers before anything is saved, then stored encrypted. It is never sent
back. Nothing is sent from the mailbox while connecting.
"""

from __future__ import annotations

import asyncio
import ipaddress
import socket
from typing import Any
from urllib.parse import urlencode

import structlog
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.deps import CurrentUser
from src.config import settings
from src.db.models import Carrier
from src.db.session import get_db
from src.integrations.email import outlook as outlook_mod
from src.integrations.email.factory import mailbox_connected
from src.integrations.email.imap import ImapProvider, MailboxConnectError, MailboxLoginError
from src.routes import gmail_oauth
from src.services.encryption import encrypt, encryption_ready
from src.services.oauth_state import BadState, check_state, make_state
from src.utils.time import utcnow

log = structlog.get_logger()
router = APIRouter()

IMAP_PORTS = {993}
SMTP_PORTS = {465, 587}

# Mail services whose server names are well known. Anything else (a company
# domain at GoDaddy, Bluehost, etc.) gives its own server names.
def _preset(name: str, imap: str, smtp: str, smtp_port: int, app_password: bool) -> dict[str, Any]:
    return {
        "name": name, "imap_host": imap, "smtp_host": smtp,
        "smtp_port": smtp_port, "app_password": app_password,
    }


_YAHOO = _preset("Yahoo", "imap.mail.yahoo.com", "smtp.mail.yahoo.com", 465, True)
_ICLOUD = _preset("iCloud", "imap.mail.me.com", "smtp.mail.me.com", 587, True)
PRESETS: dict[str, dict[str, Any]] = {
    "yahoo.com": _YAHOO,
    "ymail.com": _YAHOO,
    "aol.com": _preset("AOL", "imap.aol.com", "smtp.aol.com", 465, True),
    "icloud.com": _ICLOUD,
    "me.com": _ICLOUD,
    "mac.com": _ICLOUD,
    "zoho.com": _preset("Zoho", "imap.zoho.com", "smtp.zoho.com", 465, False),
    "fastmail.com": _preset("Fastmail", "imap.fastmail.com", "smtp.fastmail.com", 465, True),
}
GMAIL_DOMAINS = {"gmail.com", "googlemail.com"}
MICROSOFT_DOMAINS = {"outlook.com", "hotmail.com", "live.com", "msn.com"}


class ImapConnect(BaseModel):
    address: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=256)
    username: str | None = Field(default=None, max_length=254)
    imap_host: str | None = Field(default=None, max_length=253)
    imap_port: int | None = None
    smtp_host: str | None = Field(default=None, max_length=253)
    smtp_port: int | None = None


def _domain(address: str) -> str:
    return address.rsplit("@", 1)[-1].strip().lower()


def _public_host(host: str) -> str:
    """A server name that resolves only to public addresses (no reaching our own network)."""
    host = host.strip().lower().rstrip(".")
    if not host or "/" in host or ":" in host or " " in host:
        raise HTTPException(
            status_code=400, detail="Enter the server name only, like imap.example.com."
        )
    try:
        infos = socket.getaddrinfo(host, None)
    except OSError:
        raise HTTPException(
            status_code=400, detail=f"{host} could not be found. Check the server name."
        ) from None
    for info in infos:
        ip = ipaddress.ip_address(info[4][0])
        if not ip.is_global:
            raise HTTPException(status_code=400, detail=f"{host} is not a public mail server.")
    return host


def _imap_available() -> bool:
    """Off in production until a real encryption key is set."""
    return settings.env != "production" or encryption_ready()


def _outlook_available() -> bool:
    """Needs the Microsoft app settings, and (in production) the encryption key."""
    return outlook_mod.outlook_configured() and _imap_available()


def mailbox_status(carrier: Carrier) -> dict[str, Any]:
    kind = carrier.email_provider or "gmail"
    config = carrier.email_config or {}
    out: dict[str, Any] = {
        "provider": kind,
        "connected": mailbox_connected(carrier),
        "address": carrier.email_address,
        "last_checked_at": None,
        "problem": None,
    }
    if kind == "imap":
        out["address"] = config.get("address")
        out["imap_host"] = config.get("imap_host")
        out["smtp_host"] = config.get("smtp_host")
        out["last_checked_at"] = config.get("last_checked_at")
        out["problem"] = config.get("last_error")
    if kind == "outlook":
        out["address"] = config.get("address")
        out["last_checked_at"] = config.get("last_checked_at")
        out["problem"] = config.get("last_error")
    return out


async def _carrier(db: AsyncSession, carrier_id: Any) -> Carrier:
    result = await db.execute(select(Carrier).where(Carrier.id == carrier_id))
    carrier = result.scalar_one_or_none()
    if carrier is None:
        raise HTTPException(status_code=404, detail="Carrier not found")
    return carrier


@router.get("/mailbox")
async def get_mailbox(current: CurrentUser, db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    _, carrier_id = current
    status = mailbox_status(await _carrier(db, carrier_id))
    status["presets"] = sorted({p["name"] for p in PRESETS.values()})
    status["imap_available"] = _imap_available()
    status["outlook_available"] = _outlook_available()
    return status


@router.post("/mailbox/imap")
async def connect_imap(
    body: ImapConnect, current: CurrentUser, db: AsyncSession = Depends(get_db)
) -> dict[str, Any]:
    _, carrier_id = current
    if not _imap_available():
        # Never keep a mailbox password in plain text.
        log.error("mailbox_imap_no_encryption_key")
        raise HTTPException(
            status_code=503,
            detail="Mailbox sign-in isn't available yet. Use Connect Gmail for now.",
        )
    address = body.address.strip().lower()
    if "@" not in address:
        raise HTTPException(status_code=400, detail="Enter the full email address.")
    domain = _domain(address)
    if domain in GMAIL_DOMAINS:
        raise HTTPException(
            status_code=400, detail="This is a Gmail address. Use Connect Gmail instead."
        )
    if domain in MICROSOFT_DOMAINS:
        raise HTTPException(
            status_code=400,
            detail=(
                "Outlook and Hotmail addresses use Microsoft sign-in. Use Connect Outlook instead."
                if _outlook_available() else
                "Outlook and Hotmail addresses need Microsoft sign-in, "
                "which isn't available yet."
            ),
        )

    preset = PRESETS.get(domain, {})
    imap_host = body.imap_host or preset.get("imap_host")
    smtp_host = body.smtp_host or preset.get("smtp_host")
    if not imap_host or not smtp_host:
        raise HTTPException(
            status_code=400,
            detail=(
                "Add the incoming (IMAP) and outgoing (SMTP) server names "
                "from your email provider."
            ),
        )
    imap_port = body.imap_port or 993
    smtp_port = body.smtp_port or preset.get("smtp_port") or 465
    if imap_port not in IMAP_PORTS or smtp_port not in SMTP_PORTS:
        raise HTTPException(
            status_code=400, detail="Use port 993 for IMAP and 465 or 587 for SMTP."
        )
    imap_host = await asyncio.to_thread(_public_host, imap_host)
    smtp_host = await asyncio.to_thread(_public_host, smtp_host)

    config: dict[str, Any] = {
        "address": address,
        "username": (body.username or address).strip(),
        "password_enc": encrypt(body.password),
        "imap_host": imap_host,
        "imap_port": imap_port,
        "smtp_host": smtp_host,
        "smtp_port": smtp_port,
        "connected_at": utcnow().isoformat(),
    }
    provider = ImapProvider(config)
    try:
        await asyncio.to_thread(provider.check_login)
    except MailboxLoginError:
        hint = (
            " Use an app password from your email account's security settings."
            if preset.get("app_password") else ""
        )
        raise HTTPException(
            status_code=400, detail="The email or password was not accepted." + hint
        ) from None
    except MailboxConnectError:
        raise HTTPException(
            status_code=400,
            detail="Couldn't reach the mail server. Check the server names and ports.",
        ) from None

    carrier = await _carrier(db, carrier_id)
    carrier.email_config = config
    carrier.email_provider = "imap"
    await db.commit()
    log.info("mailbox_imap_connected", carrier_id=str(carrier_id), host=imap_host)
    return mailbox_status(carrier)


@router.delete("/mailbox/imap")
async def disconnect_imap(
    current: CurrentUser, db: AsyncSession = Depends(get_db)
) -> dict[str, Any]:
    _, carrier_id = current
    carrier = await _carrier(db, carrier_id)
    if carrier.email_provider != "imap":
        raise HTTPException(status_code=409, detail="No IMAP mailbox is connected.")
    carrier.email_config = None
    # Back to Gmail if it is still signed in; otherwise no mailbox at all.
    carrier.email_provider = "gmail"
    await db.commit()
    log.info("mailbox_imap_disconnected", carrier_id=str(carrier_id))
    return mailbox_status(carrier)


@router.post("/mailbox/gmail")
async def use_gmail_again(
    current: CurrentUser, db: AsyncSession = Depends(get_db)
) -> dict[str, Any]:
    """Go back to the Gmail sign-in that is still saved, without signing in again.

    Connecting Outlook or IMAP keeps the Gmail tokens and only stops using them,
    so switching back is one change here. Gmail pushes that arrived meanwhile
    were ignored without moving the history cursor, so the next push catches up.
    """
    _, carrier_id = current
    carrier = await _carrier(db, carrier_id)
    oauth = carrier.email_oauth or {}
    if not oauth.get("refresh_token"):
        raise HTTPException(
            status_code=409,
            detail="Gmail isn't signed in for this carrier. Use Connect Gmail.",
        )
    was = carrier.email_provider or "gmail"
    carrier.email_config = None
    carrier.email_provider = "gmail"
    await db.commit()
    log.info("mailbox_back_to_gmail", carrier_id=str(carrier_id), was=was)
    return mailbox_status(carrier)


class GmailStart(BaseModel):
    email: str | None = Field(default=None, max_length=320)
    # The dashboard's own origin, so Google's callback can send the owner back.
    # Only known dashboards are accepted (gmail_oauth.dashboard_origin).
    back_to: str | None = Field(default=None, max_length=200)


@router.post("/mailbox/gmail/start")
async def gmail_start(body: GmailStart, current: CurrentUser) -> dict[str, str]:
    """The Google sign-in address for Connect Gmail, tied to this owner and carrier."""
    user, carrier_id = current
    if not gmail_oauth.gmail_available():
        raise HTTPException(status_code=503, detail="Gmail sign-in isn't set up on this server.")
    email = (body.email or "").strip() or None
    return {"url": gmail_oauth.google_signin_url(carrier_id, user.id, email, body.back_to)}


# --------------------------------------------------------------------------- #
# Outlook / Microsoft 365                                                       #
# --------------------------------------------------------------------------- #


class OutlookFinish(BaseModel):
    code: str = Field(min_length=1, max_length=4096)
    state: str = Field(min_length=1, max_length=2048)


@router.post("/mailbox/outlook/start")
async def outlook_start(current: CurrentUser) -> dict[str, str]:
    """The Microsoft sign-in address. `return_to` is where Microsoft sends the
    owner back; the dashboard must be open on that same site to finish."""
    user, carrier_id = current
    if not _outlook_available():
        raise HTTPException(
            status_code=503,
            detail="Outlook sign-in isn't available yet. Use Connect Gmail for now.",
        )
    params = {
        "client_id": settings.microsoft_client_id,
        "response_type": "code",
        "redirect_uri": settings.microsoft_redirect_uri,
        "response_mode": "query",
        "scope": outlook_mod.SCOPES,
        "prompt": "select_account",
        "state": make_state("outlook", carrier_id, user.id),
    }
    return {
        "url": f"{outlook_mod.AUTHORIZE_URL}?{urlencode(params)}",
        "return_to": settings.microsoft_redirect_uri,
    }


@router.post("/mailbox/outlook/finish")
async def outlook_finish(
    body: OutlookFinish, current: CurrentUser, db: AsyncSession = Depends(get_db)
) -> dict[str, Any]:
    user, carrier_id = current
    if not _outlook_available():
        raise HTTPException(status_code=503, detail="Outlook sign-in isn't available yet.")
    try:
        check_state(body.state, "outlook", carrier_id, user.id)
    except BadState:
        raise HTTPException(
            status_code=400,
            detail="This Microsoft sign-in expired or was started by someone else. Start again.",
        ) from None
    try:
        tokens = await asyncio.to_thread(outlook_mod.exchange_code, body.code)
        refresh = tokens.get("refresh_token")
        if not refresh:
            raise MailboxLoginError("no refresh token")
        address = await asyncio.to_thread(outlook_mod.mailbox_address, str(tokens["access_token"]))
    except MailboxLoginError:
        raise HTTPException(
            status_code=400, detail="Microsoft didn't accept the sign-in. Start again."
        ) from None
    except MailboxConnectError:
        raise HTTPException(
            status_code=502, detail="Couldn't reach Microsoft. Try again in a moment."
        ) from None
    address = (address or "").strip().lower()
    if "@" not in address:
        raise HTTPException(status_code=400, detail="That Microsoft account has no mailbox.")

    carrier = await _carrier(db, carrier_id)
    carrier.email_config = {
        "address": address,
        "refresh_token_enc": encrypt(str(refresh)),
        "connected_at": utcnow().isoformat(),
    }
    carrier.email_provider = "outlook"
    await db.commit()
    log.info("mailbox_outlook_connected", carrier_id=str(carrier_id))
    return mailbox_status(carrier)


@router.delete("/mailbox/outlook")
async def disconnect_outlook(
    current: CurrentUser, db: AsyncSession = Depends(get_db)
) -> dict[str, Any]:
    _, carrier_id = current
    carrier = await _carrier(db, carrier_id)
    if carrier.email_provider != "outlook":
        raise HTTPException(status_code=409, detail="No Outlook mailbox is connected.")
    carrier.email_config = None
    carrier.email_provider = "gmail"
    await db.commit()
    log.info("mailbox_outlook_disconnected", carrier_id=str(carrier_id))
    return mailbox_status(carrier)
