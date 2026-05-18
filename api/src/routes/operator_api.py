"""Operator dashboard API — inbox, approval queue, Gmail OAuth flow.

Uses provider-agnostic column names (email_address, email_oauth, email_provider).
"""

import structlog
from fastapi import APIRouter, Depends, Request
from fastapi.responses import RedirectResponse
from google_auth_oauthlib.flow import Flow
from sqlalchemy.ext.asyncio import AsyncSession

from src.config import settings
from src.db.session import get_db

log = structlog.get_logger()
router = APIRouter()

_GMAIL_SCOPES = [
    "https://www.googleapis.com/auth/gmail.readonly",
    "https://www.googleapis.com/auth/gmail.send",
    "https://www.googleapis.com/auth/gmail.modify",
]

_GMAIL_CLIENT_CONFIG = {
    "web": {
        "client_id": settings.gmail_client_id,
        "client_secret": settings.gmail_client_secret,
        "redirect_uris": [settings.gmail_redirect_uri],
        "auth_uri": "https://accounts.google.com/o/oauth2/auth",
        "token_uri": "https://oauth2.googleapis.com/token",
    }
}


@router.get("/gmail/authorize")
async def gmail_authorize() -> RedirectResponse:
    """Start Gmail OAuth — redirect operator to Google consent screen."""
    flow = Flow.from_client_config(
        _GMAIL_CLIENT_CONFIG,
        scopes=_GMAIL_SCOPES,
        redirect_uri=settings.gmail_redirect_uri,
    )
    auth_url, _ = flow.authorization_url(
        access_type="offline",
        prompt="consent",
        include_granted_scopes="true",
    )
    return RedirectResponse(url=auth_url)


@router.get("/gmail/callback")
async def gmail_callback(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    """Exchange OAuth code for tokens. Store in carrier.email_oauth.

    TODO: associate with authenticated operator → look up their carrier_id →
    store tokens, set email_provider='gmail', call provider.setup_push().
    """
    code = request.query_params.get("code")
    if not code:
        return {"error": "missing_code"}

    flow = Flow.from_client_config(
        _GMAIL_CLIENT_CONFIG,
        scopes=_GMAIL_SCOPES,
        redirect_uri=settings.gmail_redirect_uri,
    )
    flow.fetch_token(code=code)
    creds = flow.credentials

    log.info("gmail_oauth_complete")

    # Tokens to store in carrier.email_oauth (JSONB):
    tokens_to_store = {
        "access_token": creds.token,
        "refresh_token": creds.refresh_token,
        "client_id": settings.gmail_client_id,
        "client_secret": settings.gmail_client_secret,
    }

    # TODO: find carrier via session, then:
    #   carrier.email_oauth    = tokens_to_store
    #   carrier.email_provider = 'gmail'
    #   carrier.email_address  = <fetch from gmail /userinfo>
    #   await db.commit()
    #   provider = get_email_provider('gmail', tokens_to_store, None)
    #   provider.setup_push(settings.gmail_pubsub_topic)

    return {
        "status": "oauth_complete",
        "note": (
            "Store tokens in carrier.email_oauth, set email_provider='gmail', "
            "then call provider.setup_push(GMAIL_PUBSUB_TOPIC)."
        ),
        "access_token_preview": (creds.token or "")[:8] + "...",
    }


@router.get("/inbox")
async def list_inbox() -> dict[str, str]:
    """Return email threads. Week 2 implementation."""
    return {"status": "not_implemented", "phase": "week-2"}


@router.get("/approvals")
async def list_approvals() -> dict[str, str]:
    """Return approval queue items. Week 2 implementation."""
    return {"status": "not_implemented", "phase": "week-2"}
