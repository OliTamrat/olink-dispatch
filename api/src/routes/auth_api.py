"""Operator authentication — login + token + me.

Endpoints:
  POST /auth/token   — email + password → Bearer JWT
  GET  /auth/me      — returns current user profile + carrier info
"""

from datetime import datetime, timezone
from typing import Any

import structlog
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import OAuth2PasswordRequestForm
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.deps import CurrentUser
from src.auth.jwt import create_access_token, verify_password
from src.db.models import Carrier, User, UserRole
from src.db.session import get_db

log = structlog.get_logger()
router = APIRouter()


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int = 86400  # 24 hours in seconds
    carrier_id: str
    user_id: str
    role: str


@router.post("/token", response_model=TokenResponse)
async def login(
    form: OAuth2PasswordRequestForm = Depends(),
    db: AsyncSession = Depends(get_db),
) -> TokenResponse:
    """Exchange email + password for a Bearer JWT.

    Use the token in subsequent requests:
      Authorization: Bearer <token>
    """
    # Look up user
    result = await db.execute(select(User).where(User.email == form.username))
    user = result.scalar_one_or_none()

    if user is None or not user.hashed_password:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )
    if not verify_password(form.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account inactive")

    # Find highest-privilege role for this user (owner > dispatcher > others)
    role_priority = ["owner", "dispatcher", "driver_manager", "accountant", "read_only"]
    role_result = await db.execute(
        select(UserRole)
        .where(UserRole.user_id == user.id)
        .order_by(UserRole.granted_at.asc())
    )
    roles = role_result.scalars().all()
    if not roles:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="No carrier role assigned")

    # Pick best role
    chosen = roles[0]
    for priority_role in role_priority:
        for r in roles:
            if r.role == priority_role:
                chosen = r
                break

    # Update last_login_at
    user.last_login_at = datetime.now(timezone.utc)
    await db.commit()

    token = create_access_token(
        user_id=user.id,
        carrier_id=chosen.carrier_id,
        role=chosen.role,
    )

    log.info("operator_login", user_id=str(user.id), carrier_id=str(chosen.carrier_id))
    return TokenResponse(
        access_token=token,
        carrier_id=str(chosen.carrier_id),
        user_id=str(user.id),
        role=chosen.role,
    )


@router.get("/me")
async def get_me(
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Return current user profile and associated carrier info."""
    user, carrier_id = current

    carrier_result = await db.execute(select(Carrier).where(Carrier.id == carrier_id))
    carrier = carrier_result.scalar_one_or_none()

    return {
        "user_id": str(user.id),
        "email": user.email,
        "full_name": user.full_name,
        "carrier_id": str(carrier_id),
        "carrier_name": carrier.name if carrier else None,
        "last_login_at": user.last_login_at.isoformat() if user.last_login_at else None,
    }
