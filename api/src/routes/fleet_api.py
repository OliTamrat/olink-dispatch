"""Fleet management — drivers, trucks and trailers, added and removed by the carrier.

Mounted under /operator. Until now drivers and trucks only arrived through a
seed script run by Olink; the dashboard and the Dispatch app could list them
but not change them.

  POST   /operator/drivers                        — add a driver (optionally text the app invite)
  PATCH  /operator/drivers/{driver_id}            — edit a driver
  DELETE /operator/drivers/{driver_id}            — remove (archive) a driver
  POST   /operator/drivers/{driver_id}/restore    — bring a removed driver back
  POST   /operator/trucks                         — add a truck
  PATCH  /operator/trucks/{truck_id}              — edit a truck
  DELETE /operator/trucks/{truck_id}              — remove (archive) a truck
  POST   /operator/trucks/{truck_id}/restore
  GET    /operator/trailers                       — list trailers
  POST   /operator/trailers                       — add a trailer
  PATCH  /operator/trailers/{trailer_id}          — edit a trailer
  DELETE /operator/trailers/{trailer_id}          — remove (archive) a trailer
  POST   /operator/trailers/{trailer_id}/restore

The lists for drivers and trucks stay in operator_api.py (GET /operator/drivers,
GET /operator/trucks) and now leave archived rows out unless asked.

Removing never deletes a row. Loads, settlements, fuel entries and IFTA miles
point at drivers and trucks, so the row stays and is stamped `archived_at`.
An archived driver can't sign in to the Driver app (driver_api and
driver_deps check the stamp) and drops out of every "who can take this load"
list. Removing is refused while the driver or truck is on a load that is
still moving, so a load never loses its driver mid-trip.

Driver sign-in looks a phone number up across every carrier, so a phone can
belong to only one active driver anywhere. Adding or restoring a driver whose
phone is already in use is refused with a plain message.
"""

import re
import uuid
from datetime import date
from decimal import Decimal
from typing import Any

import structlog
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel
from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.deps import ActiveSubscription, CurrentUser
from src.db.models import AuditLog, DeviceToken, Driver, Load, Trailer, Truck, User
from src.db.session import get_db
from src.services.settlement import PAY_TYPES
from src.utils.time import utcnow

log = structlog.get_logger()
router = APIRouter()

# A load in one of these states has a driver and truck on the road (or about
# to be). Removing either is refused until the load is reassigned or done.
ACTIVE_LOAD_STATUSES: tuple[str, ...] = (
    "booked",
    "dispatched",
    "at_pickup",
    "picked_up",
    "in_transit",
    "at_delivery",
)

EQUIPMENT_TYPES = frozenset({"dry_van", "reefer", "flatbed", "step_deck", "other"})
LANGUAGES = frozenset({"en", "es"})
US_STATES = frozenset(
    "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV "
    "NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY PR".split()
)
# Pay changes are money changes: only these roles may set a commission.
MONEY_ROLES = frozenset({"owner", "dispatcher", "accountant"})
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_VIN_RE = re.compile(r"^[A-HJ-NPR-Z0-9]{17}$")


# --------------------------------------------------------------------------- #
# Validation helpers                                                           #
# --------------------------------------------------------------------------- #


def normalize_us_phone(raw: str) -> str:
    """Return a US phone number in E.164 (+1XXXXXXXXXX), or raise 400.

    Same rules as the Driver app's sign-in lookup (driver_api._normalize_phone),
    but strict: anything that isn't a 10-digit US number is refused, because a
    driver saved with a malformed number could never receive their sign-in code.
    """
    digits = "".join(c for c in raw if c.isdigit())
    if len(digits) == 11 and digits.startswith("1"):
        digits = digits[1:]
    if len(digits) != 10 or digits[0] in "01":
        raise HTTPException(status_code=400, detail="Enter a 10-digit US phone number.")
    return f"+1{digits}"


def _clean_text(value: str | None, *, max_len: int = 200) -> str | None:
    if value is None:
        return None
    value = value.strip()
    if not value:
        return None
    if len(value) > max_len:
        raise HTTPException(status_code=400, detail=f"Keep it under {max_len} characters.")
    return value


def _required_text(value: str | None, label: str, *, max_len: int = 120) -> str:
    cleaned = _clean_text(value, max_len=max_len)
    if not cleaned:
        raise HTTPException(status_code=400, detail=f"{label} is required.")
    return cleaned


def _email(value: str | None) -> str | None:
    cleaned = _clean_text(value, max_len=254)
    if cleaned is None:
        return None
    if not _EMAIL_RE.match(cleaned):
        raise HTTPException(status_code=400, detail="That email address doesn't look right.")
    return cleaned.lower()


def _state(value: str | None, label: str) -> str | None:
    cleaned = _clean_text(value, max_len=2)
    if cleaned is None:
        return None
    cleaned = cleaned.upper()
    if cleaned not in US_STATES:
        raise HTTPException(status_code=400, detail=f"{label} must be a two-letter US state.")
    return cleaned


def _date(value: str | None, label: str) -> date | None:
    if value is None or not value.strip():
        return None
    try:
        return date.fromisoformat(value.strip()[:10])
    except ValueError as exc:
        raise HTTPException(
            status_code=400, detail=f"{label} must be a date (YYYY-MM-DD)."
        ) from exc


def _year(value: int | None) -> int | None:
    if value is None:
        return None
    if value < 1950 or value > date.today().year + 2:
        raise HTTPException(status_code=400, detail="Year doesn't look right.")
    return value


def _vin(value: str | None) -> str | None:
    cleaned = _clean_text(value, max_len=17)
    if cleaned is None:
        return None
    cleaned = cleaned.upper().replace(" ", "")
    if not _VIN_RE.match(cleaned):
        raise HTTPException(
            status_code=400,
            detail="A VIN is 17 letters and numbers (no I, O or Q).",
        )
    return cleaned


def _equipment(value: str | None) -> str | None:
    if value is None or not value.strip():
        return None
    if value not in EQUIPMENT_TYPES:
        raise HTTPException(
            status_code=400,
            detail=f"Type must be one of: {', '.join(sorted(EQUIPMENT_TYPES))}.",
        )
    return value


def _uuid(value: str, label: str = "id") -> uuid.UUID:
    try:
        return uuid.UUID(value)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"Invalid {label}") from exc


def _iso(d: date | None) -> str | None:
    return d.isoformat() if d else None


def _audit(
    carrier_id: uuid.UUID,
    user: User,
    action: str,
    entity_type: str,
    entity_id: uuid.UUID,
    metadata: dict[str, Any] | None = None,
) -> AuditLog:
    return AuditLog(
        carrier_id=carrier_id,
        actor=f"user:{user.id}",
        action=action,
        entity_type=entity_type,
        entity_id=str(entity_id),
        log_metadata=metadata or {},
    )


async def _active_load_number(
    db: AsyncSession,
    carrier_id: uuid.UUID,
    *,
    driver_id: uuid.UUID | None = None,
    truck_id: uuid.UUID | None = None,
) -> str | None:
    """Load number (or a short id) of a moving load on this driver or truck, if any."""
    stmt = select(Load.id, Load.load_number).where(
        Load.carrier_id == carrier_id, Load.status.in_(ACTIVE_LOAD_STATUSES)
    )
    if driver_id is not None:
        stmt = stmt.where(Load.assigned_driver_id == driver_id)
    if truck_id is not None:
        stmt = stmt.where(Load.assigned_truck_id == truck_id)
    row = (await db.execute(stmt.limit(1))).first()
    if row is None:
        return None
    load_id, load_number = row
    return load_number or str(load_id)[:8]


# --------------------------------------------------------------------------- #
# Serializers (shared with the list endpoints in operator_api.py)              #
# --------------------------------------------------------------------------- #


def driver_fleet_fields(d: Driver) -> dict[str, Any]:
    """Fields the add/edit form and the removed list need, beyond the list's own."""
    return {
        "medical_card_expiry": _iso(d.medical_card_expiry),
        "notes": d.notes,
        "archived_at": d.archived_at.isoformat() if d.archived_at else None,
        "has_app_account": d.user_id is not None or d.sms_consent_at is not None,
        "pay_type": d.pay_type or "dispatch_fee",
        "pay_rate": float(d.pay_rate) if d.pay_rate is not None else None,
        "fuel_from_pay": d.fuel_from_pay,
    }


def truck_out(t: Truck, driver_name: str | None = None) -> dict[str, Any]:
    return {
        "id": str(t.id),
        "unit_number": t.unit_number,
        "vin": t.vin,
        "plate": t.plate,
        "plate_state": t.plate_state,
        "trailer_type": t.trailer_type,
        "year": t.year,
        "make": t.make,
        "model": t.model,
        "gross_weight_lbs": t.gross_weight_lbs,
        "eld_provider": t.eld_provider,
        "current_driver_id": str(t.current_driver_id) if t.current_driver_id else None,
        "current_driver_name": driver_name,
        "registration_expiry": _iso(t.registration_expiry),
        "inspection_due": _iso(t.inspection_due),
        "notes": t.notes,
        "archived_at": t.archived_at.isoformat() if t.archived_at else None,
    }


def trailer_out(t: Trailer, truck_unit: str | None = None) -> dict[str, Any]:
    return {
        "id": str(t.id),
        "unit_number": t.unit_number,
        "trailer_type": t.trailer_type,
        "length_ft": t.length_ft,
        "vin": t.vin,
        "plate": t.plate,
        "plate_state": t.plate_state,
        "year": t.year,
        "make": t.make,
        "registration_expiry": _iso(t.registration_expiry),
        "inspection_due": _iso(t.inspection_due),
        "current_truck_id": str(t.current_truck_id) if t.current_truck_id else None,
        "current_truck_unit": truck_unit,
        "notes": t.notes,
        "archived_at": t.archived_at.isoformat() if t.archived_at else None,
    }


def _driver_out(d: Driver) -> dict[str, Any]:
    return {
        "id": str(d.id),
        "full_name": d.full_name,
        "phone": d.phone,
        "email": d.email,
        "status": d.status,
        "preferred_language": d.preferred_language,
        "cdl_number": d.cdl_number,
        "cdl_state": d.cdl_state,
        "cdl_expiry": _iso(d.cdl_expiry),
        "commission_rate": float(d.commission_rate) if d.commission_rate is not None else None,
        "tax_id_type": d.tax_id_type,
        "tax_id_last4": d.tax_id_last4,
        **driver_fleet_fields(d),
    }


# --------------------------------------------------------------------------- #
# Drivers                                                                      #
# --------------------------------------------------------------------------- #


class DriverIn(BaseModel):
    full_name: str
    phone: str
    email: str | None = None
    cdl_number: str | None = None
    cdl_state: str | None = None
    cdl_expiry: str | None = None
    medical_card_expiry: str | None = None
    preferred_language: str = "en"
    commission_rate: float | None = None
    pay_type: str = "dispatch_fee"
    pay_rate: float | None = None
    fuel_from_pay: bool | None = None
    notes: str | None = None
    send_invite: bool = False


class DriverPatch(BaseModel):
    full_name: str | None = None
    phone: str | None = None
    email: str | None = None
    cdl_number: str | None = None
    cdl_state: str | None = None
    cdl_expiry: str | None = None
    medical_card_expiry: str | None = None
    preferred_language: str | None = None
    commission_rate: float | None = None
    pay_type: str | None = None
    pay_rate: float | None = None
    fuel_from_pay: bool | None = None
    notes: str | None = None


PAY_FIELDS = ("commission_rate", "pay_type", "pay_rate", "fuel_from_pay")
# Highest sensible rate for each pay type, to catch a slip of the keyboard
# (a percent over 100, $65 a mile instead of $0.65).
_PAY_RATE_MAX = {"percent": 100, "per_mile": 20, "salary": 100_000}


def _pay_type(value: str | None) -> str:
    kind = (value or "dispatch_fee").strip()
    if kind not in PAY_TYPES:
        raise HTTPException(
            status_code=400,
            detail="Pay type must be dispatch fee, percent of the load, per mile or salary.",
        )
    return kind


def _pay_rate(kind: str, value: float | None) -> Decimal | None:
    if value is None or kind == "dispatch_fee":
        return None
    top = _PAY_RATE_MAX[kind]
    if value < 0 or value > top:
        what = {
            "percent": "A percent of the load must be between 0 and 100.",
            "per_mile": "A per-mile rate must be between $0 and $20 a mile.",
            "salary": "A weekly salary must be between $0 and $100,000.",
        }[kind]
        raise HTTPException(status_code=400, detail=what)
    return Decimal(str(round(value, 4)))


def _commission(value: float | None) -> Decimal | None:
    if value is None:
        return None
    if value < 0 or value > 100:
        raise HTTPException(status_code=400, detail="Commission must be between 0 and 100 percent.")
    return Decimal(str(round(value, 2)))


def _language(value: str) -> str:
    if value not in LANGUAGES:
        raise HTTPException(
            status_code=400, detail="Language must be English (en) or Spanish (es)."
        )
    return value


async def _phone_taken(
    db: AsyncSession, phone: str, *, except_driver: uuid.UUID | None = None
) -> bool:
    """Is this phone on another active driver, at any carrier?

    Driver sign-in finds the driver by phone alone, so two active drivers with
    one phone would make sign-in fail for both. The check deliberately crosses
    carriers and only answers yes/no, never whose number it is.
    """
    # Same cross-carrier lookup as the Driver app's sign-in (driver_api.send_code).
    stmt = (
        select(func.count())
        .select_from(Driver)
        .where(Driver.phone == phone, Driver.archived_at.is_(None))
    )
    if except_driver is not None:
        stmt = stmt.where(Driver.id != except_driver)
    count = (await db.execute(stmt)).scalar_one()
    return bool(count)


async def _get_driver(db: AsyncSession, carrier_id: uuid.UUID, driver_id: str) -> Driver:
    row = await db.execute(
        select(Driver).where(
            Driver.id == _uuid(driver_id, "driver id"), Driver.carrier_id == carrier_id
        )
    )
    driver = row.scalar_one_or_none()
    if driver is None:
        raise HTTPException(status_code=404, detail="Driver not found")
    return driver


def _role(request: Request) -> str | None:
    return getattr(request.state, "role", None)


@router.post("/drivers", status_code=201)
async def create_driver(
    body: DriverIn,
    request: Request,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Add a driver. With send_invite, text them the Driver app link right away."""
    user, carrier_id = current
    pay_sent = (
        body.commission_rate is not None
        or body.pay_type != "dispatch_fee"
        or body.pay_rate is not None
        or body.fuel_from_pay is not None
    )
    if pay_sent and _role(request) not in MONEY_ROLES:
        raise HTTPException(
            status_code=403, detail="Your role can't set driver pay. Leave the pay fields empty."
        )
    pay_type = _pay_type(body.pay_type)

    phone = normalize_us_phone(body.phone)
    driver = Driver(
        carrier_id=carrier_id,
        full_name=_required_text(body.full_name, "Name"),
        phone=phone,
        email=_email(body.email),
        cdl_number=_clean_text(body.cdl_number, max_len=40),
        cdl_state=_state(body.cdl_state, "CDL state"),
        cdl_expiry=_date(body.cdl_expiry, "CDL expiry"),
        medical_card_expiry=_date(body.medical_card_expiry, "Medical card expiry"),
        preferred_language=_language(body.preferred_language),
        commission_rate=_commission(body.commission_rate),
        pay_type=pay_type,
        pay_rate=_pay_rate(pay_type, body.pay_rate),
        fuel_from_pay=body.fuel_from_pay,
        notes=_clean_text(body.notes, max_len=2000),
        status="available",
    )
    if await _phone_taken(db, phone):
        raise HTTPException(
            status_code=409,
            detail="That phone number already belongs to a driver. Each driver signs in with their own number.",
        )
    db.add(driver)
    await db.flush()
    db.add(
        _audit(carrier_id, user, "driver_created", "driver", driver.id, {"name": driver.full_name})
    )
    await db.commit()
    await db.refresh(driver)
    log.info("driver_created", carrier_id=str(carrier_id), driver_id=str(driver.id))

    out = _driver_out(driver)
    out["invite"] = "not_sent"
    if body.send_invite:
        out["invite"] = await _send_invite(driver, current, db)
    return out


async def _send_invite(driver: Driver, current: tuple[User, uuid.UUID], db: AsyncSession) -> str:
    """Text the app invite; the driver is already saved, so a failed text is reported, not raised."""
    from src.routes.operator_api import invite_driver

    try:
        await invite_driver(str(driver.id), current, db)
        return "sent"
    except HTTPException as exc:
        log.warning(
            "driver_invite_after_create_failed", driver_id=str(driver.id), status=exc.status_code
        )
        return "failed"


@router.patch("/drivers/{driver_id}")
async def update_driver(
    driver_id: str,
    body: DriverPatch,
    request: Request,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Edit a driver. Only the fields sent change; send null to clear an optional one."""
    user, carrier_id = current
    driver = await _get_driver(db, carrier_id, driver_id)
    sent = body.model_fields_set
    changed: list[str] = []

    if sent & set(PAY_FIELDS) and _role(request) not in MONEY_ROLES:
        raise HTTPException(status_code=403, detail="Your role can't change driver pay.")

    if "full_name" in sent:
        driver.full_name = _required_text(body.full_name, "Name")
        changed.append("full_name")
    if "phone" in sent:
        phone = normalize_us_phone(body.phone or "")
        if phone != driver.phone:
            if driver.archived_at is None and await _phone_taken(
                db, phone, except_driver=driver.id
            ):
                raise HTTPException(
                    status_code=409,
                    detail="That phone number already belongs to a driver. Each driver signs in with their own number.",
                )
            driver.phone = phone
            # A new number hasn't agreed to texts yet; the next invite asks again.
            driver.sms_consent_at = None
            driver.sms_opted_out = False
            changed.append("phone")
    if "email" in sent:
        driver.email = _email(body.email)
        changed.append("email")
    if "cdl_number" in sent:
        driver.cdl_number = _clean_text(body.cdl_number, max_len=40)
        changed.append("cdl_number")
    if "cdl_state" in sent:
        driver.cdl_state = _state(body.cdl_state, "CDL state")
        changed.append("cdl_state")
    if "cdl_expiry" in sent:
        driver.cdl_expiry = _date(body.cdl_expiry, "CDL expiry")
        changed.append("cdl_expiry")
    if "medical_card_expiry" in sent:
        driver.medical_card_expiry = _date(body.medical_card_expiry, "Medical card expiry")
        changed.append("medical_card_expiry")
    if "preferred_language" in sent:
        driver.preferred_language = _language(body.preferred_language or "en")
        changed.append("preferred_language")
    if "commission_rate" in sent:
        driver.commission_rate = _commission(body.commission_rate)
        changed.append("commission_rate")
    if "pay_type" in sent:
        new_type = _pay_type(body.pay_type)
        if new_type != driver.pay_type and "pay_rate" not in sent:
            # The old rate meant something else: a percent is not dollars a mile.
            driver.pay_rate = None
        driver.pay_type = new_type
        changed.append("pay_type")
    if "pay_rate" in sent:
        driver.pay_rate = _pay_rate(driver.pay_type or "dispatch_fee", body.pay_rate)
        changed.append("pay_rate")
    if "fuel_from_pay" in sent:
        driver.fuel_from_pay = body.fuel_from_pay
        changed.append("fuel_from_pay")
    if "notes" in sent:
        driver.notes = _clean_text(body.notes, max_len=2000)
        changed.append("notes")

    if changed:
        db.add(_audit(carrier_id, user, "driver_updated", "driver", driver.id, {"fields": changed}))
        await db.commit()
        await db.refresh(driver)
    return _driver_out(driver)


@router.delete("/drivers/{driver_id}")
async def archive_driver(
    driver_id: str,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Remove a driver. Keeps their loads and pay; signs them out of the Driver app."""
    user, carrier_id = current
    driver = await _get_driver(db, carrier_id, driver_id)
    if driver.archived_at is not None:
        return _driver_out(driver)

    moving = await _active_load_number(db, carrier_id, driver_id=driver.id)
    if moving:
        raise HTTPException(
            status_code=409,
            detail=f"This driver is on load {moving}. Reassign it or finish it first.",
        )

    driver.archived_at = utcnow()
    driver.archived_by_user_id = user.id
    driver.status = "off_duty"
    # Unhook from any truck, and stop push notifications to their phone.
    await db.execute(
        update(Truck)
        .where(Truck.carrier_id == carrier_id, Truck.current_driver_id == driver.id)
        .values(current_driver_id=None)
    )
    await db.execute(
        delete(DeviceToken).where(
            DeviceToken.carrier_id == carrier_id, DeviceToken.driver_id == driver.id
        )
    )
    db.add(
        _audit(carrier_id, user, "driver_archived", "driver", driver.id, {"name": driver.full_name})
    )
    await db.commit()
    await db.refresh(driver)
    log.info("driver_archived", carrier_id=str(carrier_id), driver_id=str(driver.id))
    return _driver_out(driver)


@router.post("/drivers/{driver_id}/restore")
async def restore_driver(
    driver_id: str,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Bring back a removed driver, as available."""
    user, carrier_id = current
    driver = await _get_driver(db, carrier_id, driver_id)
    if driver.archived_at is None:
        return _driver_out(driver)
    if await _phone_taken(db, driver.phone, except_driver=driver.id):
        raise HTTPException(
            status_code=409,
            detail="Another driver now uses this phone number. Change the number, then restore.",
        )
    driver.archived_at = None
    driver.archived_by_user_id = None
    driver.status = "available"
    db.add(_audit(carrier_id, user, "driver_restored", "driver", driver.id, {}))
    await db.commit()
    await db.refresh(driver)
    return _driver_out(driver)


# --------------------------------------------------------------------------- #
# Trucks                                                                       #
# --------------------------------------------------------------------------- #


class TruckIn(BaseModel):
    unit_number: str
    vin: str | None = None
    plate: str | None = None
    plate_state: str | None = None
    trailer_type: str | None = None
    year: int | None = None
    make: str | None = None
    model: str | None = None
    current_driver_id: str | None = None
    registration_expiry: str | None = None
    inspection_due: str | None = None
    notes: str | None = None


class TruckPatch(BaseModel):
    unit_number: str | None = None
    vin: str | None = None
    plate: str | None = None
    plate_state: str | None = None
    trailer_type: str | None = None
    year: int | None = None
    make: str | None = None
    model: str | None = None
    current_driver_id: str | None = None
    registration_expiry: str | None = None
    inspection_due: str | None = None
    notes: str | None = None


async def _unit_taken(
    db: AsyncSession,
    model: type[Truck] | type[Trailer],
    carrier_id: uuid.UUID,
    unit: str,
    except_id: uuid.UUID | None = None,
) -> bool:
    stmt = (
        select(func.count())
        .select_from(model)
        .where(
            model.carrier_id == carrier_id,
            func.lower(model.unit_number) == unit.lower(),
            model.archived_at.is_(None),
        )
    )
    if except_id is not None:
        stmt = stmt.where(model.id != except_id)
    return bool((await db.execute(stmt)).scalar_one())


async def _assignable_driver(
    db: AsyncSession, carrier_id: uuid.UUID, driver_id: str | None, truck_id: uuid.UUID | None
) -> Driver | None:
    """An active driver of this carrier, unhooked from any other truck."""
    if not driver_id:
        return None
    driver = await _get_driver(db, carrier_id, driver_id)
    if driver.archived_at is not None:
        raise HTTPException(status_code=400, detail="That driver has been removed.")
    stmt = update(Truck).where(Truck.carrier_id == carrier_id, Truck.current_driver_id == driver.id)
    if truck_id is not None:
        stmt = stmt.where(Truck.id != truck_id)
    await db.execute(stmt.values(current_driver_id=None))
    return driver


async def _get_truck(db: AsyncSession, carrier_id: uuid.UUID, truck_id: str) -> Truck:
    row = await db.execute(
        select(Truck).where(Truck.id == _uuid(truck_id, "truck id"), Truck.carrier_id == carrier_id)
    )
    truck = row.scalar_one_or_none()
    if truck is None:
        raise HTTPException(status_code=404, detail="Truck not found")
    return truck


async def _truck_out(db: AsyncSession, t: Truck) -> dict[str, Any]:
    name = None
    if t.current_driver_id:
        name = (
            await db.execute(select(Driver.full_name).where(Driver.id == t.current_driver_id))
        ).scalar_one_or_none()
    return truck_out(t, name)


@router.post("/trucks", status_code=201)
async def create_truck(
    body: TruckIn,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    user, carrier_id = current
    unit = _required_text(body.unit_number, "Unit number", max_len=30)
    if await _unit_taken(db, Truck, carrier_id, unit):
        raise HTTPException(status_code=409, detail=f"You already have a truck numbered {unit}.")
    driver = await _assignable_driver(db, carrier_id, body.current_driver_id, None)
    truck = Truck(
        carrier_id=carrier_id,
        unit_number=unit,
        vin=_vin(body.vin),
        plate=_clean_text(body.plate, max_len=12),
        plate_state=_state(body.plate_state, "Plate state"),
        trailer_type=_equipment(body.trailer_type),
        year=_year(body.year),
        make=_clean_text(body.make, max_len=40),
        model=_clean_text(body.model, max_len=40),
        current_driver_id=driver.id if driver else None,
        registration_expiry=_date(body.registration_expiry, "Registration expiry"),
        inspection_due=_date(body.inspection_due, "Inspection due"),
        notes=_clean_text(body.notes, max_len=2000),
    )
    db.add(truck)
    await db.flush()
    db.add(_audit(carrier_id, user, "truck_created", "truck", truck.id, {"unit": unit}))
    await db.commit()
    await db.refresh(truck)
    return await _truck_out(db, truck)


@router.patch("/trucks/{truck_id}")
async def update_truck(
    truck_id: str,
    body: TruckPatch,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    user, carrier_id = current
    truck = await _get_truck(db, carrier_id, truck_id)
    sent = body.model_fields_set
    changed: list[str] = []

    if "unit_number" in sent:
        unit = _required_text(body.unit_number, "Unit number", max_len=30)
        if unit.lower() != truck.unit_number.lower() and await _unit_taken(
            db, Truck, carrier_id, unit, truck.id
        ):
            raise HTTPException(
                status_code=409, detail=f"You already have a truck numbered {unit}."
            )
        truck.unit_number = unit
        changed.append("unit_number")
    if "vin" in sent:
        truck.vin = _vin(body.vin)
        changed.append("vin")
    if "plate" in sent:
        truck.plate = _clean_text(body.plate, max_len=12)
        changed.append("plate")
    if "plate_state" in sent:
        truck.plate_state = _state(body.plate_state, "Plate state")
        changed.append("plate_state")
    if "trailer_type" in sent:
        truck.trailer_type = _equipment(body.trailer_type)
        changed.append("trailer_type")
    if "year" in sent:
        truck.year = _year(body.year)
        changed.append("year")
    if "make" in sent:
        truck.make = _clean_text(body.make, max_len=40)
        changed.append("make")
    if "model" in sent:
        truck.model = _clean_text(body.model, max_len=40)
        changed.append("model")
    if "current_driver_id" in sent:
        if truck.archived_at is not None and body.current_driver_id:
            raise HTTPException(
                status_code=400, detail="Restore this truck before giving it a driver."
            )
        driver = await _assignable_driver(db, carrier_id, body.current_driver_id, truck.id)
        truck.current_driver_id = driver.id if driver else None
        changed.append("current_driver_id")
    if "registration_expiry" in sent:
        truck.registration_expiry = _date(body.registration_expiry, "Registration expiry")
        changed.append("registration_expiry")
    if "inspection_due" in sent:
        truck.inspection_due = _date(body.inspection_due, "Inspection due")
        changed.append("inspection_due")
    if "notes" in sent:
        truck.notes = _clean_text(body.notes, max_len=2000)
        changed.append("notes")

    if changed:
        db.add(_audit(carrier_id, user, "truck_updated", "truck", truck.id, {"fields": changed}))
        await db.commit()
        await db.refresh(truck)
    return await _truck_out(db, truck)


@router.delete("/trucks/{truck_id}")
async def archive_truck(
    truck_id: str,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    user, carrier_id = current
    truck = await _get_truck(db, carrier_id, truck_id)
    if truck.archived_at is None:
        moving = await _active_load_number(db, carrier_id, truck_id=truck.id)
        if moving:
            raise HTTPException(
                status_code=409,
                detail=f"This truck is on load {moving}. Reassign it or finish it first.",
            )
        truck.archived_at = utcnow()
        truck.current_driver_id = None
        await db.execute(
            update(Trailer)
            .where(Trailer.carrier_id == carrier_id, Trailer.current_truck_id == truck.id)
            .values(current_truck_id=None)
        )
        db.add(
            _audit(
                carrier_id, user, "truck_archived", "truck", truck.id, {"unit": truck.unit_number}
            )
        )
        await db.commit()
        await db.refresh(truck)
    return await _truck_out(db, truck)


@router.post("/trucks/{truck_id}/restore")
async def restore_truck(
    truck_id: str,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    user, carrier_id = current
    truck = await _get_truck(db, carrier_id, truck_id)
    if truck.archived_at is not None:
        if await _unit_taken(db, Truck, carrier_id, truck.unit_number, truck.id):
            raise HTTPException(
                status_code=409,
                detail=f"Another truck is now numbered {truck.unit_number}. Renumber one first.",
            )
        truck.archived_at = None
        db.add(_audit(carrier_id, user, "truck_restored", "truck", truck.id, {}))
        await db.commit()
        await db.refresh(truck)
    return await _truck_out(db, truck)


# --------------------------------------------------------------------------- #
# Trailers                                                                     #
# --------------------------------------------------------------------------- #


class TrailerIn(BaseModel):
    unit_number: str
    trailer_type: str | None = None
    length_ft: int | None = None
    vin: str | None = None
    plate: str | None = None
    plate_state: str | None = None
    year: int | None = None
    make: str | None = None
    registration_expiry: str | None = None
    inspection_due: str | None = None
    current_truck_id: str | None = None
    notes: str | None = None


class TrailerPatch(BaseModel):
    unit_number: str | None = None
    trailer_type: str | None = None
    length_ft: int | None = None
    vin: str | None = None
    plate: str | None = None
    plate_state: str | None = None
    year: int | None = None
    make: str | None = None
    registration_expiry: str | None = None
    inspection_due: str | None = None
    current_truck_id: str | None = None
    notes: str | None = None


def _length(value: int | None) -> int | None:
    if value is None:
        return None
    if value < 10 or value > 60:
        raise HTTPException(
            status_code=400, detail="Trailer length should be between 10 and 60 feet."
        )
    return value


async def _hook_truck(
    db: AsyncSession, carrier_id: uuid.UUID, truck_id: str | None, trailer_id: uuid.UUID | None
) -> Truck | None:
    """An active truck of this carrier; any other trailer on it is unhooked."""
    if not truck_id:
        return None
    truck = await _get_truck(db, carrier_id, truck_id)
    if truck.archived_at is not None:
        raise HTTPException(status_code=400, detail="That truck has been removed.")
    stmt = update(Trailer).where(
        Trailer.carrier_id == carrier_id, Trailer.current_truck_id == truck.id
    )
    if trailer_id is not None:
        stmt = stmt.where(Trailer.id != trailer_id)
    await db.execute(stmt.values(current_truck_id=None))
    return truck


async def _get_trailer(db: AsyncSession, carrier_id: uuid.UUID, trailer_id: str) -> Trailer:
    row = await db.execute(
        select(Trailer).where(
            Trailer.id == _uuid(trailer_id, "trailer id"), Trailer.carrier_id == carrier_id
        )
    )
    trailer = row.scalar_one_or_none()
    if trailer is None:
        raise HTTPException(status_code=404, detail="Trailer not found")
    return trailer


async def _trailer_out(db: AsyncSession, t: Trailer) -> dict[str, Any]:
    unit = None
    if t.current_truck_id:
        unit = (
            await db.execute(select(Truck.unit_number).where(Truck.id == t.current_truck_id))
        ).scalar_one_or_none()
    return trailer_out(t, unit)


@router.get("/trailers")
async def list_trailers(
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
    include_archived: bool = Query(False),
) -> list[dict[str, Any]]:
    _, carrier_id = current
    stmt = (
        select(Trailer, Truck.unit_number)
        .outerjoin(Truck, Truck.id == Trailer.current_truck_id)
        .where(Trailer.carrier_id == carrier_id)
        .order_by(Trailer.unit_number)
    )
    if not include_archived:
        stmt = stmt.where(Trailer.archived_at.is_(None))
    rows = (await db.execute(stmt)).all()
    return [trailer_out(t, unit) for t, unit in rows]


@router.post("/trailers", status_code=201)
async def create_trailer(
    body: TrailerIn,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    user, carrier_id = current
    unit = _required_text(body.unit_number, "Unit number", max_len=30)
    if await _unit_taken(db, Trailer, carrier_id, unit):
        raise HTTPException(status_code=409, detail=f"You already have a trailer numbered {unit}.")
    truck = await _hook_truck(db, carrier_id, body.current_truck_id, None)
    trailer = Trailer(
        carrier_id=carrier_id,
        unit_number=unit,
        trailer_type=_equipment(body.trailer_type),
        length_ft=_length(body.length_ft),
        vin=_vin(body.vin),
        plate=_clean_text(body.plate, max_len=12),
        plate_state=_state(body.plate_state, "Plate state"),
        year=_year(body.year),
        make=_clean_text(body.make, max_len=40),
        registration_expiry=_date(body.registration_expiry, "Registration expiry"),
        inspection_due=_date(body.inspection_due, "Inspection due"),
        current_truck_id=truck.id if truck else None,
        notes=_clean_text(body.notes, max_len=2000),
    )
    db.add(trailer)
    await db.flush()
    db.add(_audit(carrier_id, user, "trailer_created", "trailer", trailer.id, {"unit": unit}))
    await db.commit()
    await db.refresh(trailer)
    return await _trailer_out(db, trailer)


@router.patch("/trailers/{trailer_id}")
async def update_trailer(
    trailer_id: str,
    body: TrailerPatch,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    user, carrier_id = current
    trailer = await _get_trailer(db, carrier_id, trailer_id)
    sent = body.model_fields_set
    changed: list[str] = []

    if "unit_number" in sent:
        unit = _required_text(body.unit_number, "Unit number", max_len=30)
        if unit.lower() != trailer.unit_number.lower() and await _unit_taken(
            db, Trailer, carrier_id, unit, trailer.id
        ):
            raise HTTPException(
                status_code=409, detail=f"You already have a trailer numbered {unit}."
            )
        trailer.unit_number = unit
        changed.append("unit_number")
    if "trailer_type" in sent:
        trailer.trailer_type = _equipment(body.trailer_type)
        changed.append("trailer_type")
    if "length_ft" in sent:
        trailer.length_ft = _length(body.length_ft)
        changed.append("length_ft")
    if "vin" in sent:
        trailer.vin = _vin(body.vin)
        changed.append("vin")
    if "plate" in sent:
        trailer.plate = _clean_text(body.plate, max_len=12)
        changed.append("plate")
    if "plate_state" in sent:
        trailer.plate_state = _state(body.plate_state, "Plate state")
        changed.append("plate_state")
    if "year" in sent:
        trailer.year = _year(body.year)
        changed.append("year")
    if "make" in sent:
        trailer.make = _clean_text(body.make, max_len=40)
        changed.append("make")
    if "registration_expiry" in sent:
        trailer.registration_expiry = _date(body.registration_expiry, "Registration expiry")
        changed.append("registration_expiry")
    if "inspection_due" in sent:
        trailer.inspection_due = _date(body.inspection_due, "Inspection due")
        changed.append("inspection_due")
    if "current_truck_id" in sent:
        if trailer.archived_at is not None and body.current_truck_id:
            raise HTTPException(
                status_code=400, detail="Restore this trailer before hooking it to a truck."
            )
        truck = await _hook_truck(db, carrier_id, body.current_truck_id, trailer.id)
        trailer.current_truck_id = truck.id if truck else None
        changed.append("current_truck_id")
    if "notes" in sent:
        trailer.notes = _clean_text(body.notes, max_len=2000)
        changed.append("notes")

    if changed:
        db.add(
            _audit(carrier_id, user, "trailer_updated", "trailer", trailer.id, {"fields": changed})
        )
        await db.commit()
        await db.refresh(trailer)
    return await _trailer_out(db, trailer)


@router.delete("/trailers/{trailer_id}")
async def archive_trailer(
    trailer_id: str,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    user, carrier_id = current
    trailer = await _get_trailer(db, carrier_id, trailer_id)
    if trailer.archived_at is None:
        trailer.archived_at = utcnow()
        trailer.current_truck_id = None
        db.add(
            _audit(
                carrier_id,
                user,
                "trailer_archived",
                "trailer",
                trailer.id,
                {"unit": trailer.unit_number},
            )
        )
        await db.commit()
        await db.refresh(trailer)
    return await _trailer_out(db, trailer)


@router.post("/trailers/{trailer_id}/restore")
async def restore_trailer(
    trailer_id: str,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    user, carrier_id = current
    trailer = await _get_trailer(db, carrier_id, trailer_id)
    if trailer.archived_at is not None:
        if await _unit_taken(db, Trailer, carrier_id, trailer.unit_number, trailer.id):
            raise HTTPException(
                status_code=409,
                detail=f"Another trailer is now numbered {trailer.unit_number}. Renumber one first.",
            )
        trailer.archived_at = None
        db.add(_audit(carrier_id, user, "trailer_restored", "trailer", trailer.id, {}))
        await db.commit()
        await db.refresh(trailer)
    return await _trailer_out(db, trailer)
