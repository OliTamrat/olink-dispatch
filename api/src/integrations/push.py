"""Expo push notifications.

Sends to registered device tokens via the Expo Push API
(https://exp.host/--/api/v2/push/send). No access token is required for basic
sends; set EXPO_ACCESS_TOKEN to enable enhanced security. Tokens Expo reports as
DeviceNotRegistered are returned so callers can prune them.
"""

from __future__ import annotations

from typing import Any

import httpx
import structlog
from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql import func

from src.config import settings
from src.db.models import DeviceToken

log = structlog.get_logger()

_EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send"
_CHUNK = 100  # Expo accepts up to 100 messages per request


def _is_expo_token(token: str) -> bool:
    return token.startswith("ExponentPushToken[") or token.startswith("ExpoPushToken[")


async def send_push(
    tokens: list[str],
    title: str,
    body: str,
    data: dict[str, Any] | None = None,
) -> list[str]:
    """Send a notification to each token.

    Returns the subset of tokens Expo reports as no longer registered, so the
    caller can delete them. Never raises — push failures must not break the
    request that triggered them.
    """
    valid = [t for t in dict.fromkeys(tokens) if _is_expo_token(t)]
    if not valid:
        return []

    headers = {"Content-Type": "application/json", "Accept": "application/json"}
    if settings.expo_access_token:
        headers["Authorization"] = f"Bearer {settings.expo_access_token}"

    dead: list[str] = []
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            for i in range(0, len(valid), _CHUNK):
                chunk = valid[i : i + _CHUNK]
                messages = [
                    {
                        "to": t,
                        "title": title,
                        "body": body,
                        "sound": "default",
                        "data": data or {},
                    }
                    for t in chunk
                ]
                resp = await client.post(_EXPO_PUSH_URL, json=messages, headers=headers)
                if resp.status_code != 200:
                    log.error("expo_push_error", status=resp.status_code, body=resp.text[:200])
                    continue
                receipts = resp.json().get("data", [])
                for token, receipt in zip(chunk, receipts, strict=False):
                    if receipt.get("status") == "error":
                        details = receipt.get("details") or {}
                        if details.get("error") == "DeviceNotRegistered":
                            dead.append(token)
                        log.warning(
                            "expo_push_ticket_error",
                            token=token[:24],
                            message=receipt.get("message"),
                        )
        log.info("push_sent", count=len(valid), dead=len(dead))
    except Exception as e:  # noqa: BLE001 — never let a push break the caller
        log.error("push_send_failed", error=str(e))
    return dead


async def notify_devices(
    db: AsyncSession,
    carrier_id: Any,
    title: str,
    body: str,
    *,
    driver_id: Any | None = None,
    operator: bool = False,
    data: dict[str, Any] | None = None,
    prune: bool = True,
) -> None:
    """Fetch the relevant device tokens for a carrier and push to them.

    Target either a single driver (driver_id) or all operator devices for the
    carrier (operator=True). Always filters by carrier_id for multi-tenancy.

    prune=False skips the dead-token delete — used in the Gmail webhook path,
    which is sensitive to extra writes inside its transaction. The caller is
    responsible for committing when prune deletes rows.
    """
    q = select(DeviceToken.token).where(DeviceToken.carrier_id == carrier_id)
    if driver_id is not None:
        q = q.where(DeviceToken.driver_id == driver_id)
    elif operator:
        q = q.where(DeviceToken.role == "operator")
    else:
        return

    tokens = list((await db.execute(q)).scalars().all())
    if not tokens:
        return

    dead = await send_push(tokens, title, body, data)

    # prune=False (webhook path) does no DB writes at all — just read + send.
    if not prune:
        return

    # Mark the surviving tokens as recently used; drop the dead ones.
    live = [t for t in tokens if t not in dead]
    if live:
        await db.execute(
            update(DeviceToken).where(DeviceToken.token.in_(live)).values(last_used_at=func.now())
        )
    if dead:
        await db.execute(delete(DeviceToken).where(DeviceToken.token.in_(dead)))
