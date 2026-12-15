"""Connect the dispatch inbox when it isn't Gmail: any mailbox that speaks IMAP.

GET    /operator/mailbox        which mailbox Dispatch reads, and how it's doing
POST   /operator/mailbox/imap   sign in to an IMAP/SMTP mailbox (owner only)
DELETE /operator/mailbox/imap   stop reading it (owner only)

The password (for Yahoo, iCloud and AOL an app password) is checked against
both servers before anything is saved, then stored encrypted. It is never sent
back. Nothing is sent from the mailbox while connecting.
"""

from __future__ import annotations

import asyncio
import ipaddress
import socket
from typing import Any

import structlog
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.deps import CurrentUser
from src.config import settings
from src.db.models import Carrier
from src.db.session import get_db
from src.integrations.email.factory import mailbox_connected
from src.integrations.email.imap import ImapProvider, MailboxConnectError, MailboxLoginError
from src.services.encryption import encrypt, encryption_ready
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
