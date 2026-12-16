"""Gmail sign-in: the Google address, Google's callback, and token storage.

Flow:
  1. A signed-in owner presses Connect Gmail on the dashboard, which calls
     POST /operator/mailbox/gmail/start (mailbox_api.py). That returns the
     Google address, with a signed `state` naming the owner, the carrier and
     the dashboard to come back to (15 minutes, see services/oauth_state.py).
  2. Google sends the browser to GET /gmail/callback?code=...&state=...
     The state is checked, the person in it must still be an owner of that
     carrier, then the code is exchanged, the tokens are stored in
     carrier.email_oauth and the inbox watch starts. The browser goes back to
     <dashboard>/settings?tab=connections&gmail=connected (or gmail=failed).

GET /gmail/auth?carrier_id= used to start this with nothing but a carrier id,
so anyone who knew one could connect their own Gmail to that carrier. It now
answers 410.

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

import re
import uuid
from urllib.parse import urlencode, urlsplit

import httpx
import structlog
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import RedirectResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.config import settings
from src.db.models import Carrier, User, UserRole
from src.db.session import get_db, set_tenant_id
from src.services.carrier_email import address_taken, normalize_address
from src.services.encryption import encrypt_json
from src.services.oauth_state import BadState, make_state, read_state

log = structlog.get_logger()
router = APIRouter()

SCOPES = " ".join([
    "https://www.googleapis.com/auth/gmail.readonly",
    "https://www.googleapis.com/auth/gmail.send",
    "https://www.googleapis.com/auth/gmail.modify",
])

GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
# Gmail's own profile call: the signed-in mailbox's address (gmail.readonly covers it).
GMAIL_PROFILE_URL = "https://gmail.googleapis.com/gmail/v1/users/me/profile"

# Where Google's callback may send the browser back to. The owner's dashboard
# passes its own origin; anything else falls back to the live dashboard.
DEFAULT_DASHBOARD = "https://olinkgo.us"
_DASHBOARDS = {
    "https://olinkgo.us",
    "https://www.olinkgo.us",
    "https://dispatch.olinkgo.us",
    "https://operator-dashboard-dun.vercel.app",
    "http://localhost:3000",
    "http://localhost:3001",
}
# Vercel previews of the dashboard project only.
_PREVIEW = re.compile(r"https://operator-dashboard-[a-z0-9-]+-oli-olis-projects\.vercel\.app")


def dashboard_origin(value: str | None) -> str:
    """The dashboard origin to come back to, from a known list only."""
    if not value:
        return DEFAULT_DASHBOARD
    parts = urlsplit(value.strip())
    origin = f"{parts.scheme}://{parts.netloc}".lower()
    if origin in _DASHBOARDS or _PREVIEW.fullmatch(origin):
        return origin
    return DEFAULT_DASHBOARD


def gmail_available() -> bool:
    return bool(settings.gmail_client_id and settings.gmail_client_secret and settings.gmail_redirect_uri)


def google_signin_url(
    carrier_id: uuid.UUID, user_id: uuid.UUID, email: str | None, back_to: str | None
) -> str:
    """The Google sign-in address for this owner and carrier."""
    params = {
        "client_id": settings.gmail_client_id,
        "redirect_uri": settings.gmail_redirect_uri,
        "response_type": "code",
        "scope": SCOPES,
        "access_type": "offline",
        "prompt": "select_account consent",  # force account picker + refresh_token
        "state": make_state("gmail", carrier_id, user_id, {"b": dashboard_origin(back_to)}),
    }
    if email:
        # Pre-selects the dispatch inbox instead of whichever Google account
        # happens to be signed in to the browser.
        params["login_hint"] = email
    return f"{GOOGLE_AUTH_URL}?{urlencode(params)}"


@router.get("/auth")
async def gmail_auth() -> None:
    """Retired: it accepted any carrier id from anyone."""
    raise HTTPException(
        status_code=410,
        detail="Connect Gmail from Settings > Connections in the Dispatch dashboard.",
    )


def _back(origin: str, outcome: str) -> RedirectResponse:
    return RedirectResponse(
        url=f"{origin}/settings?tab=connections&gmail={outcome}", status_code=303
    )


async def _signed_in_address(client: httpx.AsyncClient, access_token: str) -> str | None:
    """The Gmail address these tokens belong to, or None if Google didn't say."""
    try:
        resp = await client.get(
            GMAIL_PROFILE_URL,
            headers={"Authorization": f"Bearer {access_token}"},
            timeout=15,
        )
        if resp.status_code != 200:
            log.warning("gmail_profile_failed", status=resp.status_code)
            return None
        address = resp.json().get("emailAddress")
    except Exception as e:  # the sign-in still works; the address just isn't learned
        log.warning("gmail_profile_failed", error=str(e))
        return None
    return address.strip() if isinstance(address, str) and "@" in address else None


@router.get("/callback")
async def gmail_callback(
    state: str,
    code: str | None = None,
    error: str | None = None,
    db: AsyncSession = Depends(get_db),
) -> RedirectResponse:
    """Check who started this sign-in, then exchange the code and store the tokens."""
    try:
        signed = read_state(state, "gmail")
    except BadState:
        raise HTTPException(
            status_code=400,
            detail="This Google sign-in expired or wasn't started from Dispatch. "
            "Start again from Settings > Connections.",
        ) from None
    carrier_uuid: uuid.UUID = signed["c"]
    user_uuid: uuid.UUID = signed["u"]
    origin = dashboard_origin(signed.get("b"))

    if error or not code:
        # Cancelled on Google's page, or Google refused.
        log.info("gmail_oauth_not_finished", carrier_id=str(carrier_uuid), error=error)
        return _back(origin, "cancelled")

    await set_tenant_id(db, carrier_uuid)
    # The person who started it must still be an active owner of this carrier.
    user = (await db.execute(select(User).where(User.id == user_uuid))).scalar_one_or_none()
    roles = (
        await db.execute(
            select(UserRole.role).where(
                UserRole.user_id == user_uuid, UserRole.carrier_id == carrier_uuid
            )
        )
    ).scalars().all()
    if user is None or not user.is_active or "owner" not in roles:
        log.warning("gmail_oauth_not_owner", carrier_id=str(carrier_uuid), user_id=str(user_uuid))
        return _back(origin, "not_owner")

    result = await db.execute(select(Carrier).where(Carrier.id == carrier_uuid))
    carrier = result.scalar_one_or_none()
    if carrier is None:
        return _back(origin, "failed")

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
            log.error("gmail_token_exchange_failed", status=resp.status_code)
            return _back(origin, "failed")

        token_data = resp.json()

        if "refresh_token" not in token_data:
            # Google only sends one on a fresh consent; prompt=consent normally forces it.
            log.error("gmail_no_refresh_token", carrier_id=str(carrier_uuid))
            return _back(origin, "no_refresh")

        connected = await _signed_in_address(client, token_data["access_token"])

    # Gmail's push names only this mailbox's address, so the webhook finds the
    # carrier by it: record the address actually signed in, but never one that
    # another carrier already has (its pushes would then be ambiguous).
    if connected:
        if await address_taken(db, connected, except_carrier=carrier.id):
            log.warning("gmail_oauth_address_in_use", carrier_id=str(carrier_uuid))
            return _back(origin, "address_in_use")
        if normalize_address(connected) != normalize_address(carrier.email_address):
            log.info("gmail_oauth_address_recorded", carrier_id=str(carrier_uuid))
            carrier.email_address = connected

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

    log.info("gmail_oauth_stored", carrier_id=str(carrier_uuid), user_id=str(user_uuid))

    # Start reading the inbox now. Without this a new or redone Gmail sign-in
    # waited for the next daily renewal before Dispatch saw any mail.
    from src.routes.gmail_watch import _watch_carrier

    try:
        await _watch_carrier(carrier)
    except Exception as e:  # the sign-in is saved either way; the daily renewal retries
        log.error("gmail_watch_after_connect_failed", carrier_id=str(carrier_uuid), error=str(e))
    return _back(origin, "connected")
