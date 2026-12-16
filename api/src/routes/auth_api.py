"""Operator authentication — login + token + me.

Endpoints:
  POST /auth/token   — email + password → Bearer JWT
  GET  /auth/me      — returns current user profile, role + carrier info
  (Staff invite preview/accept live in team_api.py, also under /auth.)
"""

from datetime import datetime
from typing import Any

import structlog
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordRequestForm
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.deps import CurrentUser
from src.auth.jwt import create_access_token, hash_password, verify_password
from src.auth.roles import OFFICE_ROLES, effective_role
from src.db.models import AuditLog, Carrier, User, UserRole
from src.db.session import get_db
from src.middleware.ratelimit import RateLimit
from src.services.carrier_email import ADDRESS_IN_USE, address_taken
from src.services.plans import is_valid_tier
from src.services.subscription import trial_end
from src.utils.time import utcnow

log = structlog.get_logger()
router = APIRouter()


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int = 86400  # 24 hours in seconds
    carrier_id: str
    user_id: str
    role: str


class RegisterBody(BaseModel):
    # Carrier info
    company_name: str
    mc_number: str = ""
    dot_number: str = ""
    dispatch_email: str          # Gmail/Outlook address the carrier uses for broker emails
    # User (owner) info
    full_name: str
    email: str                   # login email (may differ from dispatch_email)
    phone: str = ""
    password: str
    # Chosen plan — 'trial' (default) or a paid tier (starter/growth/enterprise).
    # Selecting a paid tier only records intent; billing turns on when the carrier
    # completes Stripe Checkout, so signup never charges a card.
    subscription_tier: str = "trial"
    # The Terms and Privacy version the owner ticked to agree to (e.g. "2026-12-16").
    # Older app builds don't send it, so it stays optional; when sent it is
    # kept in the audit log as the record of who agreed to which version.
    accepted_terms: str | None = Field(default=None, max_length=20)


@router.post(
    "/token",
    response_model=TokenResponse,
    # Caps password guessing.
    dependencies=[Depends(RateLimit("login", times=10, seconds=300))],
)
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

    # Pick the highest-privilege office role (owner > dispatcher > …). Driver
    # roles are excluded — drivers log in through /driver/auth, not here.
    role_result = await db.execute(
        select(UserRole)
        .where(UserRole.user_id == user.id, UserRole.role.in_(list(OFFICE_ROLES)))
        .order_by(UserRole.granted_at.asc())
    )
    roles = role_result.scalars().all()
    best = effective_role(r.role for r in roles)
    if best is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="No carrier role assigned"
        )
    chosen = next(r for r in roles if r.role == best)

    # Update last_login_at
    user.last_login_at = datetime.utcnow()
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
    request: Request,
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
        "phone": user.phone,
        "carrier_id": str(carrier_id),
        "carrier_name": carrier.name if carrier else None,
        # Office role on this carrier (owner/dispatcher/…) — the UI hides actions it can't take.
        "role": getattr(request.state, "role", None),
        "last_login_at": user.last_login_at.isoformat() if user.last_login_at else None,
    }


@router.post(
    "/register",
    response_model=TokenResponse,
    status_code=201,
    # Each signup creates a carrier on a trial; caps scripted signups from one caller.
    dependencies=[Depends(RateLimit("register", times=5, seconds=3600))],
)
async def register(
    body: RegisterBody,
    db: AsyncSession = Depends(get_db),
) -> TokenResponse:
    """Self-serve carrier onboarding — create Carrier + owner User in one step.

    Returns a Bearer JWT so the operator is logged in immediately after signup.
    """
    # Check email not already taken
    existing = await db.execute(select(User).where(User.email == body.email))
    if existing.scalar_one_or_none():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    if len(body.password) < 8:
        raise HTTPException(status_code=400, detail="Password must be at least 8 characters.")

    # Gmail's push names only the mailbox, so one address may belong to one carrier.
    dispatch_email = body.dispatch_email.strip()
    if await address_taken(db, dispatch_email):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=ADDRESS_IN_USE)

    # Self-serve signup ALWAYS starts on 'trial'. The plan a user picks on the
    # register page is only an intent hint (validated for sanity, then used by the
    # UI to pre-select checkout) — it must NOT grant a paid tier without payment.
    # Stripe (via the webhook) is the sole authority for a paid subscription_tier;
    # otherwise anyone could self-register as "enterprise" for free.
    intended = body.subscription_tier or "trial"
    if intended != "trial" and not is_valid_tier(intended):
        raise HTTPException(status_code=400, detail=f"Unknown plan '{intended}'.")

    # Create carrier
    carrier = Carrier(
        name=body.company_name,
        mc_number=body.mc_number or None,
        dot_number=body.dot_number or None,
        contact_email=body.email,
        contact_phone=body.phone or None,
        email_address=dispatch_email,
        email_provider="gmail",
        subscription_tier="trial",
        isolation_tier="starter",
        # 7-day free trial (ADR-0018): the daily cron reminds them 2 days out and
        # locks the account when it ends unless they have checked out a plan.
        subscription_status="active",
        subscription_current_period_end=trial_end(utcnow()),
        subscription_enforced=True,
    )
    db.add(carrier)
    await db.flush()  # assigns carrier.id

    # Create owner user
    user = User(
        email=body.email,
        full_name=body.full_name,
        phone=body.phone or None,
        hashed_password=hash_password(body.password),
        is_active=True,
    )
    db.add(user)
    await db.flush()  # assigns user.id

    # Assign owner role
    db.add(UserRole(user_id=user.id, carrier_id=carrier.id, role="owner"))
    if body.accepted_terms:
        db.add(AuditLog(
            carrier_id=carrier.id,
            actor=f"user:{user.id}",
            action="terms_accepted",
            entity_type="user",
            entity_id=str(user.id),
            log_metadata={"version": body.accepted_terms, "documents": ["terms", "privacy"]},
        ))
    await db.commit()

    log.info("carrier_registered", carrier_id=str(carrier.id), user_id=str(user.id))

    token = create_access_token(user_id=user.id, carrier_id=carrier.id, role="owner")
    return TokenResponse(
        access_token=token,
        carrier_id=str(carrier.id),
        user_id=str(user.id),
        role="owner",
    )


class ProfileUpdate(BaseModel):
    full_name: str | None = None
    phone: str | None = None


@router.patch("/me")
async def update_me(
    body: ProfileUpdate,
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Update the signed-in user's own name and phone. Email is the login and stays fixed."""
    user, carrier_id = current
    changed: list[str] = []
    if body.full_name is not None:
        name = body.full_name.strip()
        if not name:
            raise HTTPException(status_code=422, detail="Name cannot be empty")
        if name != user.full_name:
            user.full_name = name
            changed.append("full_name")
    if body.phone is not None:
        phone = body.phone.strip() or None
        if phone != user.phone:
            user.phone = phone
            changed.append("phone")
    if changed:
        db.add(AuditLog(
            carrier_id=carrier_id,
            actor=f"user:{user.id}",
            action="profile_updated",
            entity_type="user",
            entity_id=str(user.id),
            log_metadata={"fields": changed},
        ))
        await db.commit()
    return {"full_name": user.full_name, "phone": user.phone, "changed": changed}


class PasswordChange(BaseModel):
    current_password: str
    new_password: str


@router.post(
    "/me/password",
    status_code=204,
    dependencies=[Depends(RateLimit("password_change", times=5, seconds=300))],
)
async def change_password(
    body: PasswordChange,
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> None:
    """Change the signed-in user's password; the current one must be supplied."""
    user, carrier_id = current
    if not user.hashed_password or not verify_password(body.current_password, user.hashed_password):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    if len(body.new_password) < 8:
        raise HTTPException(status_code=422, detail="New password must be at least 8 characters")
    if body.new_password == body.current_password:
        raise HTTPException(
            status_code=422, detail="New password must be different from the current one"
        )
    user.hashed_password = hash_password(body.new_password)
    db.add(AuditLog(
        carrier_id=carrier_id,
        actor=f"user:{user.id}",
        action="password_changed",
        entity_type="user",
        entity_id=str(user.id),
        log_metadata={},
    ))
    await db.commit()
    log.info("password_changed", user_id=str(user.id))
