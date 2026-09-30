"""Office-staff team management and invite acceptance.

Owner-facing (mounted under /operator; write access is owner-only via
src/auth/roles.py WRITE_POLICY, reads are open to every office role):
  GET    /operator/team                              — members + pending invites
  POST   /operator/team/invites                      — invite an employee by email
  POST   /operator/team/invites/{invite_id}/resend   — new link, new 7-day expiry
  DELETE /operator/team/invites/{invite_id}          — revoke a pending invite
  PATCH  /operator/team/members/{user_id}            — change a member's role
  DELETE /operator/team/members/{user_id}            — remove a member from the carrier

Public (mounted under /auth — the invitee has no account yet):
  GET    /auth/invites/{token}   — what the invite is for (carrier, role, email)
  POST   /auth/accept-invite     — set a password (or confirm an existing one), join

Guards: an owner can't change or remove themselves, and the last owner can't be
demoted or removed, so a carrier is never left without someone who can manage it.
"""

import uuid
from datetime import datetime
from typing import Any

import structlog
from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.deps import CurrentUser
from src.auth.jwt import create_access_token, hash_password, verify_password
from src.auth.roles import OFFICE_ROLES, ROLE_PRIORITY, effective_role
from src.db.models import AuditLog, Carrier, StaffInvite, User, UserRole
from src.db.session import get_db, set_tenant_id
from src.middleware.ratelimit import RateLimit
from src.routes.auth_api import TokenResponse
from src.services.team import (
    INVITE_TTL,
    hash_token,
    invite_url,
    new_invite_token,
    normalize_email,
    parse_token_carrier,
    send_invite_email,
)
from src.utils.time import utcnow

log = structlog.get_logger()
router = APIRouter()
public_router = APIRouter()


# --------------------------------------------------------------------------- #
# Schemas                                                                      #
# --------------------------------------------------------------------------- #


class InviteBody(BaseModel):
    email: str
    full_name: str
    role: str


class RoleBody(BaseModel):
    role: str


class AcceptBody(BaseModel):
    token: str
    password: str
    full_name: str = ""


# --------------------------------------------------------------------------- #
# Helpers                                                                      #
# --------------------------------------------------------------------------- #


def _validate_role(role: str) -> str:
    if role not in OFFICE_ROLES:
        raise HTTPException(
            status_code=400,
            detail=f"Unknown role '{role}'. Use one of: {', '.join(sorted(OFFICE_ROLES))}.",
        )
    return role


def _is_pending(invite: StaffInvite, now: datetime) -> bool:
    return invite.accepted_at is None and invite.revoked_at is None and invite.expires_at > now


def _invite_out(invite: StaffInvite, now: datetime) -> dict[str, Any]:
    return {
        "id": str(invite.id),
        "email": invite.email,
        "full_name": invite.full_name,
        "role": invite.role,
        "created_at": invite.created_at.isoformat() if invite.created_at else None,
        "expires_at": invite.expires_at.isoformat(),
        "expired": invite.expires_at <= now,
    }


def _audit(
    carrier_id: uuid.UUID,
    actor: User | None,
    action: str,
    entity_type: str,
    entity_id: uuid.UUID,
    metadata: dict[str, Any],
) -> AuditLog:
    return AuditLog(
        carrier_id=carrier_id,
        actor=f"user:{actor.id}" if actor else "invitee",
        action=action,
        entity_type=entity_type,
        entity_id=str(entity_id),
        log_metadata=metadata,
    )


async def _member_roles(db: AsyncSession, carrier_id: uuid.UUID) -> dict[uuid.UUID, str]:
    """user_id → effective office role for everyone on the carrier's team."""
    rows = await db.execute(
        select(UserRole.user_id, UserRole.role).where(UserRole.carrier_id == carrier_id)
    )
    held: dict[uuid.UUID, list[str]] = {}
    for user_id, role in rows.all():
        held.setdefault(user_id, []).append(role)
    out: dict[uuid.UUID, str] = {}
    for user_id, roles in held.items():
        role = effective_role(roles)
        if role is not None:
            out[user_id] = role
    return out


async def _get_invite(db: AsyncSession, carrier_id: uuid.UUID, invite_id: uuid.UUID) -> StaffInvite:
    result = await db.execute(
        select(StaffInvite).where(
            StaffInvite.id == invite_id,
            StaffInvite.carrier_id == carrier_id,
        )
    )
    invite = result.scalar_one_or_none()
    if invite is None:
        raise HTTPException(status_code=404, detail="Invite not found")
    return invite


async def _carrier_name(db: AsyncSession, carrier_id: uuid.UUID) -> str:
    result = await db.execute(select(Carrier.name).where(Carrier.id == carrier_id))
    return result.scalar_one_or_none() or "your carrier"


async def _guard_member_change(
    db: AsyncSession, carrier_id: uuid.UUID, actor: User, target_id: uuid.UUID, new_role: str | None
) -> str:
    """Validate a role change (new_role) or removal (None). Returns the target's current role."""
    if target_id == actor.id:
        raise HTTPException(
            status_code=400,
            detail="You can't change or remove your own access. Ask another owner.",
        )
    members = await _member_roles(db, carrier_id)
    current = members.get(target_id)
    if current is None:
        raise HTTPException(status_code=404, detail="Team member not found")
    owners = [uid for uid, role in members.items() if role == "owner"]
    if current == "owner" and new_role != "owner" and len(owners) <= 1:
        raise HTTPException(status_code=400, detail="A carrier must keep at least one owner.")
    return current


# --------------------------------------------------------------------------- #
# Owner-facing routes                                                          #
# --------------------------------------------------------------------------- #


@router.get("/team")
async def get_team(
    request: Request,
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Everyone on this carrier's office team, plus invites still outstanding."""
    user, carrier_id = current
    now = utcnow()

    members = await _member_roles(db, carrier_id)
    member_list: list[dict[str, Any]] = []
    if members:
        users = await db.execute(select(User).where(User.id.in_(list(members))))
        for u in users.scalars().all():
            member_list.append({
                "user_id": str(u.id),
                "full_name": u.full_name,
                "email": u.email,
                "phone": u.phone,
                "role": members[u.id],
                "is_active": u.is_active,
                "last_login_at": u.last_login_at.isoformat() if u.last_login_at else None,
                "is_you": u.id == user.id,
            })
    order = {r: i for i, r in enumerate(ROLE_PRIORITY)}
    member_list.sort(key=lambda m: (order.get(m["role"], 99), m["full_name"].lower()))

    invites = await db.execute(
        select(StaffInvite)
        .where(
            StaffInvite.carrier_id == carrier_id,
            StaffInvite.accepted_at.is_(None),
            StaffInvite.revoked_at.is_(None),
        )
        .order_by(StaffInvite.created_at.desc())
    )
    return {
        "my_role": getattr(request.state, "role", None),
        "members": member_list,
        "invites": [_invite_out(i, now) for i in invites.scalars().all()],
    }


@router.post("/team/invites", status_code=201)
async def create_invite(
    body: InviteBody,
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Invite an office employee. Emails a single-use link valid for 7 days.

    The response includes `invite_url` so the owner can share the link another
    way if the email doesn't arrive (it is shown only here and on resend).
    """
    user, carrier_id = current
    role = _validate_role(body.role)
    email = normalize_email(body.email)
    full_name = body.full_name.strip()
    if "@" not in email or "." not in email.split("@")[-1]:
        raise HTTPException(status_code=400, detail="Enter a valid email address.")
    if not full_name:
        raise HTTPException(status_code=400, detail="Enter the employee's name.")

    # Already on the team?
    existing = await db.execute(
        select(UserRole.role)
        .join(User, User.id == UserRole.user_id)
        .where(UserRole.carrier_id == carrier_id, func.lower(User.email) == email)
    )
    if effective_role(existing.scalars().all()) is not None:
        raise HTTPException(status_code=409, detail="This person is already on your team.")

    now = utcnow()
    # A lapsed invite for the same email would block the unique pending index — retire it.
    stale = await db.execute(
        select(StaffInvite).where(
            StaffInvite.carrier_id == carrier_id,
            func.lower(StaffInvite.email) == email,
            StaffInvite.accepted_at.is_(None),
            StaffInvite.revoked_at.is_(None),
        )
    )
    for old in stale.scalars().all():
        if old.expires_at > now:
            raise HTTPException(
                status_code=409,
                detail="An invite is already pending for this email. Resend it instead.",
            )
        old.revoked_at = now

    token = new_invite_token(carrier_id)
    invite = StaffInvite(
        carrier_id=carrier_id,
        email=email,
        full_name=full_name,
        role=role,
        token_hash=hash_token(token),
        invited_by=user.id,
        expires_at=now + INVITE_TTL,
    )
    db.add(invite)
    try:
        await db.flush()
    except IntegrityError as err:
        await db.rollback()
        raise HTTPException(
            status_code=409,
            detail="An invite is already pending for this email. Resend it instead.",
        ) from err
    db.add(_audit(carrier_id, user, "staff_invited", "staff_invite", invite.id,
                  {"email": email, "role": role}))
    await db.commit()

    email_sent = await send_invite_email(
        to=email,
        full_name=full_name,
        carrier_name=await _carrier_name(db, carrier_id),
        role=role,
        inviter_name=user.full_name,
        token=token,
        expires_at=invite.expires_at,
    )
    log.info("staff_invited", carrier_id=str(carrier_id), invite_id=str(invite.id), role=role)
    return {**_invite_out(invite, now), "email_sent": email_sent, "invite_url": invite_url(token)}


@router.post("/team/invites/{invite_id}/resend")
async def resend_invite(
    invite_id: uuid.UUID,
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Issue a fresh link (the old one stops working) and a new 7-day expiry."""
    user, carrier_id = current
    invite = await _get_invite(db, carrier_id, invite_id)
    if invite.accepted_at is not None or invite.revoked_at is not None:
        raise HTTPException(status_code=409, detail="This invite is no longer pending.")

    now = utcnow()
    token = new_invite_token(carrier_id)
    invite.token_hash = hash_token(token)
    invite.expires_at = now + INVITE_TTL
    db.add(_audit(carrier_id, user, "staff_invite_resent", "staff_invite", invite.id,
                  {"email": invite.email}))
    await db.commit()

    email_sent = await send_invite_email(
        to=invite.email,
        full_name=invite.full_name,
        carrier_name=await _carrier_name(db, carrier_id),
        role=invite.role,
        inviter_name=user.full_name,
        token=token,
        expires_at=invite.expires_at,
    )
    return {**_invite_out(invite, now), "email_sent": email_sent, "invite_url": invite_url(token)}


@router.delete("/team/invites/{invite_id}")
async def revoke_invite(
    invite_id: uuid.UUID,
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    user, carrier_id = current
    invite = await _get_invite(db, carrier_id, invite_id)
    if invite.accepted_at is not None:
        raise HTTPException(status_code=409, detail="This invite was already accepted.")
    if invite.revoked_at is None:
        invite.revoked_at = utcnow()
        db.add(_audit(carrier_id, user, "staff_invite_revoked", "staff_invite", invite.id,
                      {"email": invite.email}))
        await db.commit()
    return {"status": "revoked"}


@router.patch("/team/members/{user_id}")
async def change_member_role(
    user_id: uuid.UUID,
    body: RoleBody,
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    user, carrier_id = current
    role = _validate_role(body.role)
    previous = await _guard_member_change(db, carrier_id, user, user_id, role)
    if previous == role:
        return {"user_id": str(user_id), "role": role}

    # One office role per person per carrier: replace whatever they held.
    await db.execute(
        delete(UserRole).where(
            UserRole.user_id == user_id,
            UserRole.carrier_id == carrier_id,
            UserRole.role.in_(list(OFFICE_ROLES)),
        )
    )
    db.add(UserRole(user_id=user_id, carrier_id=carrier_id, role=role, granted_by=user.id))
    db.add(_audit(carrier_id, user, "staff_role_changed", "user", user_id,
                  {"from": previous, "to": role}))
    await db.commit()
    log.info("staff_role_changed", carrier_id=str(carrier_id), user_id=str(user_id), role=role)
    return {"user_id": str(user_id), "role": role}


@router.delete("/team/members/{user_id}")
async def remove_member(
    user_id: uuid.UUID,
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    """Remove someone's office access to this carrier. Takes effect on their next request.

    Their user account is kept — they may belong to another carrier — and so is
    everything they did (audit log, approvals).
    """
    user, carrier_id = current
    previous = await _guard_member_change(db, carrier_id, user, user_id, None)
    await db.execute(
        delete(UserRole).where(
            UserRole.user_id == user_id,
            UserRole.carrier_id == carrier_id,
            UserRole.role.in_(list(OFFICE_ROLES)),
        )
    )
    db.add(_audit(carrier_id, user, "staff_removed", "user", user_id, {"role": previous}))
    await db.commit()
    log.info("staff_removed", carrier_id=str(carrier_id), user_id=str(user_id))
    return {"status": "removed"}


# --------------------------------------------------------------------------- #
# Public invite routes                                                         #
# --------------------------------------------------------------------------- #


_INVALID_INVITE = HTTPException(
    status_code=404,
    detail="This invite link is invalid or has expired. Ask your manager to send a new one.",
)


async def _load_pending_invite(db: AsyncSession, token: str) -> StaffInvite:
    carrier_id = parse_token_carrier(token)
    if carrier_id is None:
        raise _INVALID_INVITE
    await set_tenant_id(db, carrier_id)
    result = await db.execute(
        select(StaffInvite).where(
            StaffInvite.token_hash == hash_token(token),
            StaffInvite.carrier_id == carrier_id,
        )
    )
    invite = result.scalar_one_or_none()
    if invite is None or not _is_pending(invite, utcnow()):
        raise _INVALID_INVITE
    return invite


@public_router.get(
    "/invites/{token}",
    dependencies=[Depends(RateLimit("invite_lookup", times=30, seconds=300))],
)
async def preview_invite(token: str, db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    """What the accept page shows before the invitee sets a password."""
    invite = await _load_pending_invite(db, token)
    existing = await db.execute(select(User.id).where(func.lower(User.email) == invite.email))
    return {
        "email": invite.email,
        "full_name": invite.full_name,
        "role": invite.role,
        "carrier_name": await _carrier_name(db, invite.carrier_id),
        "expires_at": invite.expires_at.isoformat(),
        "has_account": existing.scalar_one_or_none() is not None,
    }


@public_router.post(
    "/accept-invite",
    response_model=TokenResponse,
    dependencies=[Depends(RateLimit("invite_accept", times=10, seconds=300))],
)
async def accept_invite(body: AcceptBody, db: AsyncSession = Depends(get_db)) -> TokenResponse:
    """Join the carrier from an invite and log straight in.

    New to Olink: creates the account with the chosen password.
    Already has an account (e.g. works for two carriers): the password must match
    that account, which proves the invitee owns it.
    """
    invite = await _load_pending_invite(db, body.token)
    carrier_id = invite.carrier_id

    result = await db.execute(select(User).where(func.lower(User.email) == invite.email))
    user = result.scalar_one_or_none()
    if user is None:
        if len(body.password) < 8:
            raise HTTPException(status_code=400, detail="Password must be at least 8 characters.")
        user = User(
            email=invite.email,
            full_name=body.full_name.strip() or invite.full_name,
            hashed_password=hash_password(body.password),
            is_active=True,
        )
        db.add(user)
        await db.flush()
    else:
        if not user.hashed_password or not verify_password(body.password, user.hashed_password):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="That password doesn't match your existing Olink account.",
            )
        if not user.is_active:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account inactive")
        held = await db.execute(
            select(UserRole.role).where(
                UserRole.user_id == user.id, UserRole.carrier_id == carrier_id
            )
        )
        if effective_role(held.scalars().all()) is not None:
            raise HTTPException(
                status_code=409, detail="You're already on this team. Log in instead."
            )

    now = utcnow()
    db.add(UserRole(user_id=user.id, carrier_id=carrier_id, role=invite.role,
                    granted_by=invite.invited_by))
    invite.accepted_at = now
    invite.accepted_user_id = user.id
    user.last_login_at = now
    db.add(_audit(carrier_id, None, "staff_invite_accepted", "user", user.id,
                  {"invite_id": str(invite.id), "role": invite.role, "email": invite.email}))
    await db.commit()

    log.info("staff_invite_accepted", carrier_id=str(carrier_id), user_id=str(user.id))
    return TokenResponse(
        access_token=create_access_token(user_id=user.id, carrier_id=carrier_id, role=invite.role),
        carrier_id=str(carrier_id),
        user_id=str(user.id),
        role=invite.role,
    )
