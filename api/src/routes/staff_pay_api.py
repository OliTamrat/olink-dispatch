"""Office-staff pay: pay setup per employee and weekly pay stubs.

Mounted under /operator. Access (src/auth/roles.py): owner + accountant manage
everyone's pay; each person sees only their own finalized stubs at /staff-pay/me.
Nobody but an owner may set or pay themselves.

  GET    /operator/staff-pay/profiles             team members + their pay setup
  PUT    /operator/staff-pay/profiles/{user_id}   create/update a pay setup
  GET    /operator/staff-pay/preview              suggested stub lines for a period
  GET    /operator/staff-pay/stubs                all stubs (optionally ?user_id=)
  POST   /operator/staff-pay/stubs                create a stub
  PUT    /operator/staff-pay/stubs/{stub_id}      edit / finalize / mark paid
  DELETE /operator/staff-pay/stubs/{stub_id}      delete a draft
  GET    /operator/staff-pay/me                   my own stubs

Olink records pay; it does not withhold tax or move money.
"""

import uuid
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from typing import Any, Literal

import structlog
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.deps import CurrentUser
from src.auth.roles import effective_role
from src.db.models import AuditLog, Load, StaffPayProfile, StaffPayStub, User, UserRole
from src.db.session import get_db
from src.services.staff_pay import (
    StubError,
    money,
    normalize_lines,
    salary_for_period,
    totals,
)
from src.services.tax_id import TaxIdType, masked
from src.services.team import ROLE_LABELS
from src.utils.time import utcnow

log = structlog.get_logger()
router = APIRouter()

MAX_PERIOD_DAYS = 31
# A load counts toward commission once it is actually moving or done.
COMMISSION_STATUSES = (
    "booked",
    "dispatched",
    "at_pickup",
    "picked_up",
    "in_transit",
    "at_delivery",
    "delivered",
)


# --------------------------------------------------------------------------- #
# Schemas                                                                      #
# --------------------------------------------------------------------------- #


class ProfileBody(BaseModel):
    worker_type: Literal["1099", "w2"] = "1099"
    weekly_salary: Decimal | None = Field(default=None, ge=0, le=1_000_000)
    hourly_rate: Decimal | None = Field(default=None, ge=0, le=10_000)
    commission_pct: Decimal | None = Field(default=None, ge=0, le=100)
    commission_scope: Literal["dispatched_by", "all_loads"] = "dispatched_by"
    notes: str | None = None
    # Last four digits only — never a full SSN/EIN.
    tax_id_type: TaxIdType | None = None
    tax_id_last4: str | None = Field(default=None, pattern=r"^\d{4}$")


class StubBody(BaseModel):
    user_id: uuid.UUID
    period_start: date
    period_end: date
    lines: list[dict[str, Any]]
    notes: str | None = None
    status: Literal["draft", "finalized"] = "draft"


class StubUpdate(BaseModel):
    period_start: date | None = None
    period_end: date | None = None
    lines: list[dict[str, Any]] | None = None
    notes: str | None = None
    status: Literal["draft", "finalized", "paid"] | None = None


# --------------------------------------------------------------------------- #
# Helpers                                                                      #
# --------------------------------------------------------------------------- #


def _f(d: Decimal | None) -> float | None:
    return float(d) if d is not None else None


def _profile_out(p: StaffPayProfile | None) -> dict[str, Any] | None:
    if p is None:
        return None
    return {
        "worker_type": p.worker_type,
        "weekly_salary": _f(p.weekly_salary),
        "hourly_rate": _f(p.hourly_rate),
        "commission_pct": _f(p.commission_pct),
        "commission_scope": p.commission_scope,
        "notes": p.notes,
        "tax_id_type": p.tax_id_type,
        "tax_id_last4": p.tax_id_last4,
    }


def _stub_out(
    s: StaffPayStub,
    ytd_to_date: float | None = None,
    position: str | None = None,
    tax_id: str | None = None,
) -> dict[str, Any]:
    return {
        "id": str(s.id),
        "user_id": str(s.user_id) if s.user_id else None,
        "employee_name": s.employee_name,
        "employee_email": s.employee_email,
        "position": s.position or position,
        # "SSN xxx-xx-1234" from the pay setup — only the last four are ever stored.
        "tax_id_masked": tax_id,
        # Paid to this person in the stub's calendar year, up to and including
        # this stub's period (only paid stubs count) — what the printed stub shows.
        "ytd_paid_to_date": ytd_to_date,
        "worker_type": s.worker_type,
        "period_start": s.period_start.isoformat(),
        "period_end": s.period_end.isoformat(),
        "lines": s.lines,
        "gross_pay": float(s.gross_pay),
        "deductions_total": float(s.deductions_total),
        "net_pay": float(s.net_pay),
        "status": s.status,
        "paid_at": s.paid_at.isoformat() if s.paid_at else None,
        "notes": s.notes,
        "created_at": s.created_at.isoformat() if s.created_at else None,
    }


async def _stubs_out(
    db: AsyncSession, carrier_id: uuid.UUID, stubs: list[StaffPayStub]
) -> list[dict[str, Any]]:
    """Serialize stubs with their running paid-this-year and a position fallback."""
    user_ids = {s.user_id for s in stubs if s.user_id is not None}
    if not user_ids:
        return [_stub_out(s) for s in stubs]
    paid = (
        await db.execute(
            select(StaffPayStub.user_id, StaffPayStub.period_end, StaffPayStub.net_pay).where(
                StaffPayStub.carrier_id == carrier_id,
                StaffPayStub.status == "paid",
                StaffPayStub.user_id.in_(list(user_ids)),
            )
        )
    ).all()
    role_rows = await db.execute(
        select(UserRole.user_id, UserRole.role).where(
            UserRole.carrier_id == carrier_id, UserRole.user_id.in_(list(user_ids))
        )
    )
    held: dict[uuid.UUID, list[str]] = {}
    for uid, role in role_rows.all():
        held.setdefault(uid, []).append(role)
    current_label = {
        uid: ROLE_LABELS.get(r, r) for uid, roles in held.items() if (r := effective_role(roles))
    }
    profiles = await db.execute(
        select(
            StaffPayProfile.user_id, StaffPayProfile.tax_id_type, StaffPayProfile.tax_id_last4
        ).where(
            StaffPayProfile.carrier_id == carrier_id, StaffPayProfile.user_id.in_(list(user_ids))
        )
    )
    tax_ids = {uid: masked(kind, last4) for uid, kind, last4 in profiles.all()}

    out = []
    for s in stubs:
        ytd: float | None = None
        if s.user_id is not None:
            ytd = float(
                sum(
                    (
                        net
                        for uid, end, net in paid
                        if uid == s.user_id
                        and end.year == s.period_end.year
                        and end <= s.period_end
                    ),
                    Decimal(0),
                )
            )
        out.append(
            _stub_out(
                s,
                ytd,
                current_label.get(s.user_id) if s.user_id else None,
                tax_ids.get(s.user_id) if s.user_id else None,
            )
        )
    return out


def _check_period(start: date, end: date) -> None:
    if end < start:
        raise HTTPException(status_code=400, detail="Period end is before period start.")
    if (end - start).days + 1 > MAX_PERIOD_DAYS:
        raise HTTPException(
            status_code=400, detail=f"A pay period can be at most {MAX_PERIOD_DAYS} days."
        )


def _guard_self(request: Request, actor: User, target_id: uuid.UUID | None) -> None:
    """Only an owner may set or pay themselves — an accountant can't raise their own pay."""
    if target_id == actor.id and getattr(request.state, "role", None) != "owner":
        raise HTTPException(status_code=403, detail="Ask the owner to handle your own pay.")


async def _team_member(db: AsyncSession, carrier_id: uuid.UUID, user_id: uuid.UUID) -> User:
    roles = await db.execute(
        select(UserRole.role).where(UserRole.user_id == user_id, UserRole.carrier_id == carrier_id)
    )
    if effective_role(roles.scalars().all()) is None:
        raise HTTPException(status_code=404, detail="Team member not found")
    user = (await db.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
    if user is None:
        raise HTTPException(status_code=404, detail="Team member not found")
    return user


async def _profile(
    db: AsyncSession, carrier_id: uuid.UUID, user_id: uuid.UUID
) -> StaffPayProfile | None:
    result = await db.execute(
        select(StaffPayProfile).where(
            StaffPayProfile.carrier_id == carrier_id, StaffPayProfile.user_id == user_id
        )
    )
    return result.scalar_one_or_none()


async def _ytd_paid(db: AsyncSession, carrier_id: uuid.UUID) -> dict[uuid.UUID, float]:
    """Net paid this calendar year per person — the running 1099-NEC figure."""
    year_start = date(utcnow().year, 1, 1)
    rows = await db.execute(
        select(StaffPayStub.user_id, func.sum(StaffPayStub.net_pay))
        .where(
            StaffPayStub.carrier_id == carrier_id,
            StaffPayStub.status == "paid",
            StaffPayStub.period_end >= year_start,
        )
        .group_by(StaffPayStub.user_id)
    )
    return {uid: float(total or 0) for uid, total in rows.all() if uid is not None}


def _audit(
    carrier_id: uuid.UUID, actor: User, action: str, entity_id: uuid.UUID, metadata: dict[str, Any]
) -> AuditLog:
    return AuditLog(
        carrier_id=carrier_id,
        actor=f"user:{actor.id}",
        action=action,
        entity_type="staff_pay",
        entity_id=str(entity_id),
        log_metadata=metadata,
    )


def _apply_lines(stub: StaffPayStub, raw_lines: list[dict[str, Any]]) -> None:
    try:
        lines = normalize_lines(raw_lines)
        gross, deductions, net = totals(lines)
    except StubError as err:
        raise HTTPException(status_code=400, detail=str(err)) from err
    stub.lines = lines
    stub.gross_pay, stub.deductions_total, stub.net_pay = gross, deductions, net


# --------------------------------------------------------------------------- #
# Profiles                                                                     #
# --------------------------------------------------------------------------- #


@router.get("/staff-pay/profiles")
async def list_profiles(
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    """Every office team member with their pay setup (null if not set) and YTD paid."""
    _, carrier_id = current
    rows = await db.execute(
        select(UserRole.user_id, UserRole.role).where(UserRole.carrier_id == carrier_id)
    )
    held: dict[uuid.UUID, list[str]] = {}
    for uid, role in rows.all():
        held.setdefault(uid, []).append(role)
    members = {uid: r for uid, roles in held.items() if (r := effective_role(roles))}
    if not members:
        return []

    users = (await db.execute(select(User).where(User.id.in_(list(members))))).scalars().all()
    profiles = (
        (await db.execute(select(StaffPayProfile).where(StaffPayProfile.carrier_id == carrier_id)))
        .scalars()
        .all()
    )
    by_user = {p.user_id: p for p in profiles}
    ytd = await _ytd_paid(db, carrier_id)
    out = [
        {
            "user_id": str(u.id),
            "full_name": u.full_name,
            "email": u.email,
            "role": members[u.id],
            "profile": _profile_out(by_user.get(u.id)),
            "ytd_paid": ytd.get(u.id, 0.0),
        }
        for u in users
    ]
    out.sort(key=lambda m: str(m["full_name"]).lower())
    return out


@router.put("/staff-pay/profiles/{user_id}")
async def upsert_profile(
    user_id: uuid.UUID,
    body: ProfileBody,
    request: Request,
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    actor, carrier_id = current
    _guard_self(request, actor, user_id)
    await _team_member(db, carrier_id, user_id)
    if body.weekly_salary is None and body.hourly_rate is None and body.commission_pct is None:
        raise HTTPException(
            status_code=400, detail="Set a weekly salary, hourly rate or commission."
        )

    profile = await _profile(db, carrier_id, user_id)
    if profile is None:
        profile = StaffPayProfile(carrier_id=carrier_id, user_id=user_id)
        db.add(profile)
    profile.worker_type = body.worker_type
    profile.weekly_salary = body.weekly_salary
    profile.hourly_rate = body.hourly_rate
    profile.commission_pct = body.commission_pct
    profile.commission_scope = body.commission_scope
    profile.notes = body.notes
    if (body.tax_id_type is None) != (body.tax_id_last4 is None):
        raise HTTPException(status_code=400, detail="Give both the ID type and its last 4 digits.")
    profile.tax_id_type = body.tax_id_type
    profile.tax_id_last4 = body.tax_id_last4
    await db.flush()
    db.add(
        _audit(
            carrier_id,
            actor,
            "staff_pay_profile_set",
            user_id,
            {
                "worker_type": body.worker_type,
                "weekly_salary": _f(body.weekly_salary),
                "hourly_rate": _f(body.hourly_rate),
                "commission_pct": _f(body.commission_pct),
                "commission_scope": body.commission_scope,
            },
        )
    )
    await db.commit()
    return _profile_out(profile) or {}


# --------------------------------------------------------------------------- #
# Preview                                                                      #
# --------------------------------------------------------------------------- #


@router.get("/staff-pay/preview")
async def preview_stub(
    current: CurrentUser,
    user_id: uuid.UUID = Query(...),
    period_start: date = Query(...),
    period_end: date = Query(...),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Suggested lines from the pay setup. Hours start at 0 for the user to fill in."""
    _, carrier_id = current
    _check_period(period_start, period_end)
    member = await _team_member(db, carrier_id, user_id)
    profile = await _profile(db, carrier_id, user_id)
    if profile is None:
        raise HTTPException(status_code=404, detail="Set up this person's pay first.")

    lines: list[dict[str, Any]] = []
    if profile.weekly_salary is not None:
        days = (period_end - period_start).days + 1
        lines.append(
            {
                "kind": "salary",
                "label": "Weekly salary" if days == 7 else f"Salary ({days} days)",
                "quantity": None,
                "rate": None,
                "amount": float(salary_for_period(profile.weekly_salary, period_start, period_end)),
            }
        )
    if profile.hourly_rate is not None:
        lines.append(
            {
                "kind": "hourly",
                "label": "Hourly pay",
                "quantity": 0.0,
                "rate": float(profile.hourly_rate),
                "amount": 0.0,
            }
        )

    loads_out: list[dict[str, Any]] = []
    if profile.commission_pct is not None:
        # A load belongs to the period by delivery date, falling back to pickup, then creation.
        start_dt = datetime.combine(period_start, time.min)
        end_dt = datetime.combine(period_end + timedelta(days=1), time.min)
        when = func.coalesce(Load.delivery_time, Load.pickup_time, Load.created_at)
        q = select(Load).where(
            Load.carrier_id == carrier_id,
            Load.status.in_(COMMISSION_STATUSES),
            Load.rate.is_not(None),
            when >= start_dt,
            when < end_dt,
        )
        if profile.commission_scope == "dispatched_by":
            q = q.where(Load.dispatched_by_user_id == user_id)
        loads = (await db.execute(q.order_by(when))).scalars().all()
        base = sum((ld.rate or Decimal(0) for ld in loads), Decimal(0))
        pct = profile.commission_pct
        lines.append(
            {
                "kind": "commission",
                "label": f"Dispatch commission ({pct.normalize():f}% of {len(loads)} loads)",
                "quantity": float(money(base)),
                "rate": float(pct),
                "amount": float(money(base * pct / Decimal(100))),
                "load_ids": [str(ld.id) for ld in loads],
            }
        )
        for ld in loads:
            d = ld.delivery_time or ld.pickup_time or ld.created_at
            loads_out.append(
                {
                    "id": str(ld.id),
                    "load_number": ld.load_number,
                    "route": f"{ld.pickup_location or '?'} → {ld.delivery_location or '?'}",
                    "date": d.date().isoformat() if d else None,
                    "status": ld.status,
                    "rate": float(ld.rate or 0),
                }
            )

    return {
        "user_id": str(member.id),
        "employee_name": member.full_name,
        "worker_type": profile.worker_type,
        "commission_scope": profile.commission_scope,
        "lines": lines,
        "loads": loads_out,
    }


# --------------------------------------------------------------------------- #
# Stubs                                                                        #
# --------------------------------------------------------------------------- #


@router.get("/staff-pay/stubs")
async def list_stubs(
    current: CurrentUser,
    user_id: uuid.UUID | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    _, carrier_id = current
    q = select(StaffPayStub).where(StaffPayStub.carrier_id == carrier_id)
    if user_id is not None:
        q = q.where(StaffPayStub.user_id == user_id)
    rows = await db.execute(
        q.order_by(StaffPayStub.period_end.desc(), StaffPayStub.created_at.desc())
    )
    return await _stubs_out(db, carrier_id, list(rows.scalars().all()))


@router.post("/staff-pay/stubs", status_code=201)
async def create_stub(
    body: StubBody,
    request: Request,
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    actor, carrier_id = current
    _guard_self(request, actor, body.user_id)
    _check_period(body.period_start, body.period_end)
    member = await _team_member(db, carrier_id, body.user_id)
    profile = await _profile(db, carrier_id, body.user_id)
    held = await db.execute(
        select(UserRole.role).where(
            UserRole.user_id == member.id, UserRole.carrier_id == carrier_id
        )
    )
    role = effective_role(held.scalars().all()) or ""

    stub = StaffPayStub(
        carrier_id=carrier_id,
        user_id=member.id,
        employee_name=member.full_name,
        employee_email=member.email,
        position=ROLE_LABELS.get(role, role),
        worker_type=profile.worker_type if profile else "1099",
        period_start=body.period_start,
        period_end=body.period_end,
        notes=body.notes,
        status=body.status,
        created_by=actor.id,
    )
    _apply_lines(stub, body.lines)
    db.add(stub)
    await db.flush()
    db.add(
        _audit(
            carrier_id,
            actor,
            "staff_pay_stub_created",
            stub.id,
            {
                "user_id": str(member.id),
                "net_pay": float(stub.net_pay),
                "status": stub.status,
                "period": f"{body.period_start}..{body.period_end}",
            },
        )
    )
    await db.commit()
    log.info("staff_pay_stub_created", carrier_id=str(carrier_id), stub_id=str(stub.id))
    [out] = await _stubs_out(db, carrier_id, [stub])
    return out


async def _get_stub(db: AsyncSession, carrier_id: uuid.UUID, stub_id: uuid.UUID) -> StaffPayStub:
    result = await db.execute(
        select(StaffPayStub).where(
            StaffPayStub.id == stub_id, StaffPayStub.carrier_id == carrier_id
        )
    )
    stub = result.scalar_one_or_none()
    if stub is None:
        raise HTTPException(status_code=404, detail="Pay stub not found")
    return stub


@router.put("/staff-pay/stubs/{stub_id}")
async def update_stub(
    stub_id: uuid.UUID,
    body: StubUpdate,
    request: Request,
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Edit a draft, finalize it, or mark it paid. A paid stub is locked."""
    actor, carrier_id = current
    stub = await _get_stub(db, carrier_id, stub_id)
    _guard_self(request, actor, stub.user_id)
    if stub.status == "paid":
        raise HTTPException(
            status_code=409, detail="This stub is marked paid and can't be changed."
        )

    editing = body.lines is not None or body.period_start is not None or body.period_end is not None
    if editing and stub.status != "draft" and body.status != "draft":
        raise HTTPException(status_code=409, detail="Move the stub back to draft to edit it.")

    if body.period_start is not None or body.period_end is not None:
        start = body.period_start or stub.period_start
        end = body.period_end or stub.period_end
        _check_period(start, end)
        stub.period_start, stub.period_end = start, end
    if body.lines is not None:
        _apply_lines(stub, body.lines)
    if body.notes is not None:
        stub.notes = body.notes

    previous = stub.status
    if body.status is not None and body.status != previous:
        stub.status = body.status
        if body.status == "paid":
            stub.paid_at = utcnow()
    db.add(
        _audit(
            carrier_id,
            actor,
            "staff_pay_stub_updated",
            stub.id,
            {
                "from": previous,
                "to": stub.status,
                "net_pay": float(stub.net_pay),
            },
        )
    )
    await db.commit()
    [out] = await _stubs_out(db, carrier_id, [stub])
    return out


@router.delete("/staff-pay/stubs/{stub_id}")
async def delete_stub(
    stub_id: uuid.UUID,
    request: Request,
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    actor, carrier_id = current
    stub = await _get_stub(db, carrier_id, stub_id)
    _guard_self(request, actor, stub.user_id)
    if stub.status != "draft":
        raise HTTPException(status_code=409, detail="Only drafts can be deleted.")
    await db.delete(stub)
    db.add(
        _audit(carrier_id, actor, "staff_pay_stub_deleted", stub_id, {"user_id": str(stub.user_id)})
    )
    await db.commit()
    return {"status": "deleted"}


@router.get("/staff-pay/me")
async def my_stubs(
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """The caller's own finalized and paid stubs. Drafts stay private to payroll."""
    user, carrier_id = current
    rows = await db.execute(
        select(StaffPayStub)
        .where(
            StaffPayStub.carrier_id == carrier_id,
            StaffPayStub.user_id == user.id,
            StaffPayStub.status.in_(("finalized", "paid")),
        )
        .order_by(StaffPayStub.period_end.desc())
    )
    ytd = await _ytd_paid(db, carrier_id)
    return {
        "stubs": await _stubs_out(db, carrier_id, list(rows.scalars().all())),
        "ytd_paid": ytd.get(user.id, 0.0),
    }
