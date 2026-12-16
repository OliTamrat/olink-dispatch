"""Gmail watch management — setup and renewal.

Gmail Pub/Sub watches expire after 7 days. Two endpoints:

  POST /gmail/watch/{carrier_id}
      Restart one carrier's watch by hand. Connect Gmail already starts it.

  POST /gmail/watch/renew-all
      Renews every watch: after each API deploy and daily from
      subscription-cron.yml.

Both need the shared X-Cron-Secret header, checked in constant time and
refused when no secret is set. The single-carrier route used to take any
carrier id from anyone.
"""

import uuid
from typing import Any

import structlog
from fastapi import APIRouter, Depends, Header, HTTPException
from googleapiclient.discovery import build  # type: ignore[import-untyped]
from google.oauth2.credentials import Credentials  # type: ignore[import-untyped]
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.db.models import Carrier
from src.db.session import get_db
from src.routes.cron_api import _require_cron_secret

log = structlog.get_logger()
router = APIRouter()

GMAIL_PUBSUB_TOPIC = "projects/olink-dispatch/topics/gmail-push"


def _gmail_service(oauth_tokens: dict[str, Any]):  # type: ignore[return]
    """Build an authenticated Gmail API service from stored tokens."""
    creds = Credentials(
        token=oauth_tokens.get("access_token"),
        refresh_token=oauth_tokens.get("refresh_token"),
        token_uri=oauth_tokens.get("token_uri", "https://oauth2.googleapis.com/token"),
        client_id=oauth_tokens.get("client_id"),
        client_secret=oauth_tokens.get("client_secret"),
        scopes=oauth_tokens.get("scopes"),
    )
    return build("gmail", "v1", credentials=creds)


async def _watch_carrier(carrier: Carrier) -> dict[str, Any]:
    """Call Gmail watch() for one carrier and return the API response."""
    if carrier.email_oauth is None:
        raise ValueError(f"carrier {carrier.id} has no email_oauth")

    service = _gmail_service(carrier.email_oauth)
    response: dict[str, Any] = (
        service.users()
        .watch(
            userId="me",
            body={
                "topicName": GMAIL_PUBSUB_TOPIC,
                "labelIds": ["INBOX"],
                "labelFilterBehavior": "INCLUDE",
            },
        )
        .execute()
    )
    log.info(
        "gmail_watch_set",
        carrier_id=str(carrier.id),
        expiration=response.get("expiration"),
        history_id=response.get("historyId"),
    )
    return response


# ---------------------------------------------------------------------------
# Renew watches for ALL carriers (cron — runs every 6 days)
# MUST be defined before /watch/{carrier_id} so FastAPI matches it first.
# ---------------------------------------------------------------------------


@router.post("/watch/renew-all")
async def renew_all_watches(
    x_cron_secret: str = Header(alias="X-Cron-Secret"),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Renew Gmail watches for every carrier that has OAuth tokens.

    Called by Cloud Scheduler every 6 days.
    Requires header  X-Cron-Secret: <settings.cron_secret>.
    """
    _require_cron_secret(x_cron_secret)

    result = await db.execute(
        select(Carrier).where(Carrier.email_oauth.isnot(None))
    )
    carriers = result.scalars().all()

    renewed: list[str] = []
    failed: list[str] = []

    for carrier in carriers:
        try:
            await _watch_carrier(carrier)
            renewed.append(str(carrier.id))
        except Exception as e:
            log.error("gmail_watch_renew_error", carrier_id=str(carrier.id), error=str(e))
            failed.append(str(carrier.id))

    log.info("gmail_watch_renewal_done", renewed=len(renewed), failed=len(failed))
    return {"status": "ok", "renewed": renewed, "failed": failed}


# ---------------------------------------------------------------------------
# Setup watch for a single carrier
# ---------------------------------------------------------------------------


@router.post("/watch/{carrier_id}")
async def setup_watch(
    carrier_id: str,
    x_cron_secret: str = Header(alias="X-Cron-Secret"),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Start a Gmail Pub/Sub watch for the given carrier."""
    _require_cron_secret(x_cron_secret)
    try:
        carrier_uuid = uuid.UUID(carrier_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid carrier_id")

    result = await db.execute(select(Carrier).where(Carrier.id == carrier_uuid))
    carrier = result.scalar_one_or_none()
    if carrier is None:
        raise HTTPException(status_code=404, detail="Carrier not found")
    if carrier.email_oauth is None:
        raise HTTPException(status_code=400, detail="Carrier has no Gmail sign-in. Use Settings > Connections > Connect Gmail.")

    try:
        watch_resp = await _watch_carrier(carrier)
    except Exception as e:
        log.error("gmail_watch_error", carrier_id=carrier_id, error=str(e))
        raise HTTPException(status_code=502, detail="Gmail watch failed") from None

    return {"status": "ok", "carrier_id": carrier_id, "watch": watch_resp}
