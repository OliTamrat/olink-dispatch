"""Gmail OAuth 2.0 flow — authorization + callback + token storage.

Flow:
  1. Operator visits GET /gmail/auth?carrier_id=<uuid>
     → redirected to Google consent screen.
  2. Google redirects to GET /gmail/callback?code=...&state=<carrier_id>
     → exchange code for tokens → store in carrier.email_oauth → done.

Token shape stored in carrier.email_oauth (JSONB):
  {
    "access_token": "...",
    "refresh_token": "...",
    "token_uri": "https://oauth2.googleapis.com/token",
    "client_id": "...",
    "client_secret": "...",
    "scopes": ["https://www.googleapis.com/auth/gmail.readonly", ...],
    "expiry": null   # updated by GmailProvider on first refresh
  }
"""

import uuid
from urllib.parse import urlencode

import httpx
import structlog
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import RedirectResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.config import settings
from src.db.models import Carrier
from src.db.session import get_db
from src.services.encryption import encrypt_json

log = structlog.get_logger()
router = APIRouter()

SCOPES = " ".join([
    "https://www.googleapis.com/auth/gmail.readonly",
    "https://www.googleapis.com/auth/gmail.send",
    "https://www.googleapis.com/auth/gmail.modify",
])

GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"


# ---------------------------------------------------------------------------
# Step 1: Redirect to Google consent screen
# ---------------------------------------------------------------------------


@router.get("/auth")
async def gmail_auth(carrier_id: str, email: str | None = None) -> RedirectResponse:
    """Start Gmail OAuth flow for a carrier.

    Pass ?email=nehm332@gmail.com to pre-select the target account via
    login_hint — bypasses whichever Google account is active in the browser.
    """
    try:
        uuid.UUID(carrier_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid carrier_id")

    params = {
        "client_id": settings.gmail_client_id,
        "redirect_uri": settings.gmail_redirect_uri,
        "response_type": "code",
        "scope": SCOPES,
        "access_type": "offline",
        "prompt": "select_account consent",  # force account picker + refresh_token
        "state": carrier_id,
    }
    if email:
        params["login_hint"] = email
    url = f"{GOOGLE_AUTH_URL}?{urlencode(params)}"
    log.info("gmail_oauth_redirect", carrier_id=carrier_id)
    return RedirectResponse(url=url)


# ---------------------------------------------------------------------------
# Step 2: Handle Google callback, exchange code for tokens, save to DB
# ---------------------------------------------------------------------------


@router.get("/callback")
async def gmail_callback(
    code: str,
    state: str,
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    """Exchange authorization code for tokens and store in carrier record."""
    try:
        carrier_uuid = uuid.UUID(state)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid state / carrier_id")

    result = await db.execute(select(Carrier).where(Carrier.id == carrier_uuid))
    carrier = result.scalar_one_or_none()
    if carrier is None:
        raise HTTPException(status_code=404, detail="Carrier not found")

    async with httpx.AsyncClient() as client:
        resp = await client.post(
            GOOGLE_TOKEN_URL,
            data={
                "code": code,
                "client_id": settings.gmail_client_id,
                "client_secret": settings.gmail_client_secret,
                "redirect_uri": settings.gmail_redirect_uri,
                "grant_type": "authorization_code",
            },
            headers={"Content-Type": "application/x-www-form-urlencoded"},
            timeout=15,
        )

    if resp.status_code != 200:
        log.error("gmail_token_exchange_failed", status=resp.status_code, body=resp.text)
        raise HTTPException(status_code=502, detail="Token exchange failed")

    token_data = resp.json()

    if "refresh_token" not in token_data:
        log.error("gmail_no_refresh_token", carrier_id=str(carrier_uuid))
        raise HTTPException(
            status_code=400,
            detail="No refresh_token returned — revoke app access in Google Account settings and retry.",
        )

    oauth_data = {
        "access_token": token_data["access_token"],
        "refresh_token": token_data["refresh_token"],
        "token_uri": GOOGLE_TOKEN_URL,
        "client_id": settings.gmail_client_id,
        "client_secret": settings.gmail_client_secret,
        "scopes": SCOPES.split(),
        "expiry": None,
    }
    carrier.email_oauth = oauth_data
    # Phase 7: also store encrypted version for defense in depth
    carrier.email_oauth_encrypted = encrypt_json(oauth_data)
    carrier.email_provider = "gmail"
    await db.commit()

    log.info("gmail_oauth_stored", carrier_id=str(carrier_uuid))

    # Start reading the inbox now. Without this a new or redone Gmail sign-in
    # waited for the next daily renewal before Dispatch saw any mail.
    from src.routes.gmail_watch import _watch_carrier

    try:
        await _watch_carrier(carrier)
    except Exception as e:  # the sign-in is saved either way; the daily renewal retries
        log.error("gmail_watch_after_connect_failed", carrier_id=str(carrier_uuid), error=str(e))
    return {
        "status": "ok",
        "message": "Gmail connected successfully",
        "carrier_id": str(carrier_uuid),
    }
