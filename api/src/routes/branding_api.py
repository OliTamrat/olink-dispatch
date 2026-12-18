"""A carrier's own look: its logo and brand colour (src/services/branding.py).

GET    /operator/branding        the logo (a signed link) and colour, for any office role
POST   /operator/branding/logo   upload a logo (owner only)
DELETE /operator/branding/logo   remove it (owner only)
PUT    /operator/branding        set or clear the brand colour (owner only)

The logo and colour are the carrier's content. They appear on what the carrier
sends and shows as itself: its invoices, its drivers' pay statements, and the
carrier's name in the dashboard and both apps. Olink Dispatch's own screens keep
Olink's look; nothing here changes them.

Every uploaded logo is rebuilt before it is stored, which drops the metadata a
photo or design file carries, and is kept under the carrier's own folder in the
private bucket. It is shown through short-lived signed links only.
"""

from __future__ import annotations

import asyncio
import time
import uuid
from typing import Any

import structlog
from fastapi import APIRouter, Depends, HTTPException, UploadFile
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.deps import CurrentUser
from src.db.models import AuditLog, Carrier
from src.db.session import get_db
from src.integrations import storage
from src.services.branding import (
    DEFAULT_BRAND_COLOR,
    LOGO_MAX_BYTES,
    MIN_CONTRAST,
    BrandingError,
    clean_logo,
    logo_storage_path,
    normalize_brand_color,
)

log = structlog.get_logger()
router = APIRouter()

# A week: long enough that an open dashboard tab or an app left running keeps
# its logo, short enough that a removed logo stops resolving soon after.
LOGO_URL_TTL_SECONDS = 7 * 24 * 3600
# Signed links are reused until a day before they run out, so the browser and the
# apps can cache the picture, and Supabase isn't asked on every page load.
_URL_CACHE: dict[str, tuple[str, float]] = {}


async def logo_url(path: str | None) -> str | None:
    """A signed link to the carrier's logo, or None when it has none (or signing fails)."""
    if not path:
        return None
    now = time.time()
    hit = _URL_CACHE.get(path)
    if hit and hit[1] - now > 24 * 3600:
        return hit[0]
    url = await storage.signed_url(path, expires_in=LOGO_URL_TTL_SECONDS)
    if not url:
        log.warning("logo_sign_failed", path_tail=path.rsplit("/", 1)[-1])
        return None
    if len(_URL_CACHE) > 512:
        _URL_CACHE.clear()
    _URL_CACHE[path] = (url, now + LOGO_URL_TTL_SECONDS)
    return url


async def branding_fields(carrier: Carrier) -> dict[str, Any]:
    """The two fields every carrier profile response carries."""
    return {"logo_url": await logo_url(carrier.logo_path), "brand_color": carrier.brand_color}


async def _carrier(db: AsyncSession, carrier_id: uuid.UUID) -> Carrier:
    carrier = (await db.execute(select(Carrier).where(Carrier.id == carrier_id))).scalar_one_or_none()
    if carrier is None:
        raise HTTPException(status_code=404, detail="Carrier not found")
    return carrier


async def _view(carrier: Carrier) -> dict[str, Any]:
    return {
        **(await branding_fields(carrier)),
        "has_logo": bool(carrier.logo_path),
        "default_brand_color": DEFAULT_BRAND_COLOR,
        "min_contrast": MIN_CONTRAST,
        "logo_max_bytes": LOGO_MAX_BYTES,
    }


def _audit(user: Any, carrier_id: uuid.UUID, action: str, meta: dict[str, Any]) -> AuditLog:
    return AuditLog(
        carrier_id=carrier_id,
        actor=str(getattr(user, "id", "") or ""),
        action=action,
        entity_type="carrier",
        entity_id=str(carrier_id),
        log_metadata=meta,
    )


@router.get("/branding")
async def get_branding(current: CurrentUser, db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    _, carrier_id = current
    return await _view(await _carrier(db, carrier_id))


class BrandingIn(BaseModel):
    # Blank or null puts Olink Dispatch's violet back.
    brand_color: str | None = None


@router.put("/branding")
async def set_branding(
    body: BrandingIn, current: CurrentUser, db: AsyncSession = Depends(get_db)
) -> dict[str, Any]:
    user, carrier_id = current
    try:
        color = normalize_brand_color(body.brand_color)
    except BrandingError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    carrier = await _carrier(db, carrier_id)
    carrier.brand_color = color
    db.add(_audit(user, carrier_id, "brand_color_set", {"brand_color": color}))
    await db.commit()
    log.info("brand_color_set", carrier_id=str(carrier_id), default=color is None)
    return await _view(carrier)


@router.post("/branding/logo")
async def upload_logo(
    file: UploadFile, current: CurrentUser, db: AsyncSession = Depends(get_db)
) -> dict[str, Any]:
    user, carrier_id = current
    data = await file.read(LOGO_MAX_BYTES + 1)
    try:
        # Rebuilding a big PNG takes a few seconds of pure Python: keep it off the event loop.
        logo = await asyncio.to_thread(clean_logo, data)
    except BrandingError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e

    carrier = await _carrier(db, carrier_id)
    path = logo_storage_path(carrier_id, logo)
    if not await storage.upload_object(path, logo.data, logo.content_type):
        log.error("logo_upload_failed", carrier_id=str(carrier_id))
        raise HTTPException(status_code=502, detail="The logo couldn't be saved. Please try again.")

    old = carrier.logo_path
    carrier.logo_path = path
    db.add(_audit(user, carrier_id, "logo_uploaded", {
        "content_type": logo.content_type, "width": logo.width, "height": logo.height,
        "size_bytes": len(logo.data),
    }))
    await db.commit()
    if old and old != path and old.startswith(f"{carrier_id}/"):
        await storage.delete_object(old)  # best effort; the row no longer points at it
        _URL_CACHE.pop(old, None)
    log.info("logo_uploaded", carrier_id=str(carrier_id), width=logo.width, height=logo.height)
    return await _view(carrier)


@router.delete("/branding/logo")
async def remove_logo(current: CurrentUser, db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    user, carrier_id = current
    carrier = await _carrier(db, carrier_id)
    old = carrier.logo_path
    carrier.logo_path = None
    db.add(_audit(user, carrier_id, "logo_removed", {}))
    await db.commit()
    if old and old.startswith(f"{carrier_id}/"):
        await storage.delete_object(old)
        _URL_CACHE.pop(old, None)
    log.info("logo_removed", carrier_id=str(carrier_id))
    return await _view(carrier)
