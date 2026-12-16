"""Load board connections: which boards Find loads can search for this carrier.

GET    /operator/loadboards             every board, connected or not, and why
PUT    /operator/loadboards/truckstop   save the carrier's Truckstop login (owner only)
DELETE /operator/loadboards/truckstop   remove it (owner only)

The Truckstop login is the carrier's own: its Truckstop user name and
password, and the integration ID Truckstop issued for it. It is stored
encrypted (carriers.truckstop_login_encrypted) and the password is never sent
back. Saving it does not contact Truckstop; the first search does, and only
while the `loadboard_truckstop_enabled` switch is on.
"""

from __future__ import annotations

from typing import Any

import structlog
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.deps import CurrentUser
from src.config import settings
from src.db.models import AuditLog, Carrier
from src.db.session import get_db
from src.integrations.loadboards import board_statuses
from src.integrations.loadboards_truckstop import (
    TruckstopLogin,
    encrypt_login,
    login_from_carrier,
)
from src.services.encryption import encryption_ready

log = structlog.get_logger()
router = APIRouter()


class TruckstopLoginIn(BaseModel):
    username: str = Field(min_length=1, max_length=128)
    password: str = Field(min_length=1, max_length=256)
    integration_id: str | None = Field(default=None, max_length=20)


def _save_available() -> bool:
    """Off in production until a real encryption key is set."""
    return settings.env != "production" or encryption_ready()


def loadboards_status(carrier: Carrier) -> dict[str, Any]:
    login = login_from_carrier(carrier)
    return {
        "boards": [b.as_dict() for b in board_statuses(truckstop_login=login is not None)],
        "truckstop": {
            "enabled": bool(settings.loadboard_truckstop_enabled),
            "saved": login is not None,
            # The user name tells the owner which login is saved; the password never leaves.
            "username": login.username if login else None,
            "integration_id": login.integration_id if login else None,
            "available": _save_available(),
            "integration_id_needed": not settings.truckstop_integration_id,
        },
    }


async def _carrier(db: AsyncSession, carrier_id: Any) -> Carrier:
    result = await db.execute(select(Carrier).where(Carrier.id == carrier_id))
    carrier = result.scalar_one_or_none()
    if carrier is None:
        raise HTTPException(status_code=404, detail="Carrier not found")
    return carrier


@router.get("/loadboards")
async def get_loadboards(
    current: CurrentUser, db: AsyncSession = Depends(get_db)
) -> dict[str, Any]:
    _, carrier_id = current
    return loadboards_status(await _carrier(db, carrier_id))


@router.put("/loadboards/truckstop")
async def save_truckstop_login(
    body: TruckstopLoginIn, current: CurrentUser, db: AsyncSession = Depends(get_db)
) -> dict[str, Any]:
    user, carrier_id = current
    if not _save_available():
        # Never keep a Truckstop password in plain text.
        log.error("truckstop_login_no_encryption_key")
        raise HTTPException(
            status_code=503, detail="Saving a Truckstop login isn't available yet."
        )
    integration_id = (body.integration_id or "").strip() or settings.truckstop_integration_id
    if not integration_id:
        raise HTTPException(
            status_code=400, detail="Add the integration ID Truckstop gave you."
        )
    try:
        login = TruckstopLogin(
            username=body.username.strip(),
            password=body.password,
            integration_id=integration_id.strip(),
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from None

    carrier = await _carrier(db, carrier_id)
    carrier.truckstop_login_encrypted = encrypt_login(login)
    db.add(AuditLog(
        carrier_id=carrier_id,
        actor=str(getattr(user, "id", "") or ""),
        action="truckstop_login_saved",
        entity_type="carrier",
        entity_id=str(carrier_id),
        log_metadata={"username": login.username},
    ))
    await db.commit()
    log.info("truckstop_login_saved", carrier_id=str(carrier_id))
    return loadboards_status(carrier)


@router.delete("/loadboards/truckstop")
async def clear_truckstop_login(
    current: CurrentUser, db: AsyncSession = Depends(get_db)
) -> dict[str, Any]:
    user, carrier_id = current
    carrier = await _carrier(db, carrier_id)
    if not carrier.truckstop_login_encrypted:
        raise HTTPException(status_code=409, detail="No Truckstop login is saved.")
    carrier.truckstop_login_encrypted = None
    db.add(AuditLog(
        carrier_id=carrier_id,
        actor=str(getattr(user, "id", "") or ""),
        action="truckstop_login_removed",
        entity_type="carrier",
        entity_id=str(carrier_id),
        log_metadata={},
    ))
    await db.commit()
    log.info("truckstop_login_removed", carrier_id=str(carrier_id))
    return loadboards_status(carrier)
