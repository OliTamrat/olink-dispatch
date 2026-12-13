"""FastAPI dependency for driver-authenticated routes."""

import uuid
from typing import Annotated

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.jwt import decode_access_token
from src.db.models import Driver
from src.db.session import get_db

_bearer = HTTPBearer(auto_error=True)


async def get_current_driver(
    credentials: Annotated[HTTPAuthorizationCredentials, Depends(_bearer)],
    db: AsyncSession = Depends(get_db),
) -> tuple[Driver, uuid.UUID]:
    """Decode Bearer token → return (Driver, carrier_id).

    Raises 401 for missing/invalid/expired tokens or if role != 'driver'.
    """
    exc = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid or expired driver token",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = decode_access_token(credentials.credentials)
        if payload.get("role") != "driver":
            raise exc
        driver_id_str: str | None = payload.get("sub")
        carrier_id_str: str | None = payload.get("carrier_id")
        if not driver_id_str or not carrier_id_str:
            raise exc
        driver_uuid = uuid.UUID(driver_id_str)
        carrier_uuid = uuid.UUID(carrier_id_str)
    except (JWTError, ValueError):
        raise exc

    # A token whose driver no longer exists (deleted, or re-created with a new
    # id) or who has moved to another carrier is a dead session, not a missing
    # resource. It used to answer 404 on every route, which the app could not
    # tell apart from "no data": every screen showed zeros and the driver was
    # never sent back to sign in. 401 does both.
    result = await db.execute(
        select(Driver).where(Driver.id == driver_uuid, Driver.carrier_id == carrier_uuid)
    )
    driver = result.scalar_one_or_none()
    # A driver the carrier removed is signed out the same way.
    if driver is None or driver.archived_at is not None:
        raise exc

    return driver, carrier_uuid


CurrentDriver = Annotated[tuple[Driver, uuid.UUID], Depends(get_current_driver)]
