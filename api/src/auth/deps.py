"""FastAPI dependencies for JWT-authenticated routes."""

import uuid
from typing import Annotated

import structlog
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.jwt import decode_access_token
from src.auth.roles import allowed_roles, effective_role
from src.db.models import Carrier, User, UserRole
from src.db.session import get_db, set_tenant_id
from src.services.subscription import access_blocked

log = structlog.get_logger()

_bearer = HTTPBearer(auto_error=True)


async def get_current_user(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials, Depends(_bearer)],
    db: AsyncSession = Depends(get_db),
) -> tuple[User, uuid.UUID]:
    """Decode Bearer token → return (User, carrier_id).

    Raises 401 for missing/invalid/expired tokens.
    Raises 403 if the user is inactive, no longer holds an office role on the
    token's carrier (removed from the team), or their role may not call this
    route (see src/auth/roles.py). The role is stored on `request.state.role`.

    Side effect: sets the Postgres session variable `app.current_carrier_id`
    for Row-Level Security (Phase 7). This ensures that even if application
    code has a bug and omits a carrier_id filter, RLS blocks cross-tenant
    data access at the database level.
    """
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid or expired token",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = decode_access_token(credentials.credentials)
        user_id_str: str | None = payload.get("sub")
        carrier_id_str: str | None = payload.get("carrier_id")
        if not user_id_str or not carrier_id_str:
            raise credentials_exception
        user_uuid = uuid.UUID(user_id_str)
        carrier_uuid = uuid.UUID(carrier_id_str)
    except (JWTError, ValueError):
        raise credentials_exception

    # Set RLS tenant context BEFORE any tenant-scoped queries.
    # SET LOCAL is transaction-scoped — safe with pgBouncer transaction mode.
    await set_tenant_id(db, carrier_uuid)

    result = await db.execute(select(User).where(User.id == user_uuid))
    user = result.scalar_one_or_none()
    if user is None or not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="User not found or inactive")

    # Role comes from the database, not the token, so removing someone from the
    # team or changing their role takes effect on their very next request.
    role_rows = await db.execute(
        select(UserRole.role).where(
            UserRole.user_id == user.id,
            UserRole.carrier_id == carrier_uuid,
        )
    )
    role = effective_role(role_rows.scalars().all())
    if role is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You no longer have access to this carrier.",
        )

    route = request.scope.get("route")
    path = getattr(route, "path_format", request.url.path)
    if role not in allowed_roles(request.method, path):
        log.info("role_denied", user_id=str(user.id), role=role, method=request.method, path=path)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Your role ({role}) can't do this. Ask the account owner for access.",
        )
    request.state.role = role

    return user, carrier_uuid


# Convenience alias for type hints in route functions
CurrentUser = Annotated[tuple[User, uuid.UUID], Depends(get_current_user)]


async def require_active_subscription(
    current: Annotated[tuple[User, uuid.UUID], Depends(get_current_user)],
    db: AsyncSession = Depends(get_db),
) -> tuple[User, uuid.UUID]:
    """Gate paid features behind an active subscription.

    Returns (user, carrier_id) exactly like CurrentUser, but raises
    402 Payment Required when the carrier's subscription is *enforced* AND not
    active (i.e. the cron flipped it to past_due). No-op until a carrier opts
    into enforcement (`subscription_enforced` defaults False), so it's safe to
    apply to paid write routes now without locking out the pilot.
    """
    user, carrier_uuid = current
    result = await db.execute(
        select(Carrier.subscription_enforced, Carrier.subscription_status)
        .where(Carrier.id == carrier_uuid)
    )
    row = result.one_or_none()
    if row is not None and access_blocked(row[0], row[1]):
        raise HTTPException(
            status_code=status.HTTP_402_PAYMENT_REQUIRED,
            detail="Subscription expired — renew to continue.",
        )
    return user, carrier_uuid


# Apply to paid write routes (swap for CurrentUser) when billing enforcement goes live.
ActiveSubscription = Annotated[tuple[User, uuid.UUID], Depends(require_active_subscription)]
