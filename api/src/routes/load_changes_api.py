"""Changing a load after it is booked: edit, cancel, stops, status and charges.

Mounted under /operator. Before this a load was written once, when it was
booked, and could only get a driver afterwards.

  PATCH  /operator/loads/{load_id}                      — edit the load's details
  POST   /operator/loads/{load_id}/cancel               — cancel, with a reason (and TONU)
  POST   /operator/loads/{load_id}/reopen               — undo a cancel
  POST   /operator/loads/{load_id}/status               — move the load to another step
  PUT    /operator/loads/{load_id}/stops                — set every stop, in order
  PATCH  /operator/loads/{load_id}/stops/{stop_id}      — record arrival / departure at a stop
  PUT    /operator/loads/{load_id}/charges              — detention, lumper and TONU

GET /operator/loads/{load_id} (operator_api.py) returns `load_detail()` from
here, so the screens get the stops and charges with the load.

Stops. A load with no `load_stops` rows is the old two-stop load; it is shown
as two stops built from `pickup_*` / `delivery_*` with ids "derived-0" and
"derived-1". The first time a stop's times are recorded (by the office, or by
the driver's status taps) the two rows are written for real. Whenever the
stops change, the first pickup and the last delivery are copied back onto the
load, so the list, reports and the Driver app keep reading the same fields.

Times. Appointment windows are wall-clock times as typed, like `pickup_time`
always was. Arrival and departure are moments: a value with a UTC offset is
converted to UTC, and a value without one is taken as UTC already. Detention
only ever subtracts two of these, so the carrier's time zone doesn't matter.

Detention is the hours at a stop past the free time (2 hours unless the load
says otherwise), times the hourly rate. If the office types a total
(`detention_amount`) that wins, because brokers often agree a different figure.
"""

import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal, InvalidOperation
from typing import Any

import structlog
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.deps import ActiveSubscription
from src.db.models import AuditLog, Driver, Invoice, Load, LoadStop
from src.db.session import get_db
from src.integrations.push import notify_devices
from src.routes.sse_api import broadcast
from src.services.brokers import broker_for_load
from src.utils.time import utcnow

log = structlog.get_logger()
router = APIRouter()

# The steps of a load, in order. "cancelled" is set only by the cancel route.
STATUS_ORDER: tuple[str, ...] = (
    "offered",
    "booked",
    "dispatched",
    "at_pickup",
    "picked_up",
    "in_transit",
    "at_delivery",
    "delivered",
)
# From "dispatched" on, someone has to be driving it.
_NEEDS_DRIVER = frozenset(STATUS_ORDER[STATUS_ORDER.index("dispatched"):])
LUMPER_PAYERS = frozenset({"driver", "carrier", "broker", "shipper"})
# Invoices past draft are in the broker's or factor's hands: void them first.
_LOCKED_INVOICE = ("submitted", "factored", "paid")
DEFAULT_FREE_HOURS = Decimal("2")
MAX_STOPS = 20
# Phones and office clocks drift; a time a few minutes ahead is still fine.
_FUTURE_SLACK = timedelta(minutes=10)
_MAX_MONEY = Decimal("100000")


# --------------------------------------------------------------------------- #
# Parsing                                                                      #
# --------------------------------------------------------------------------- #


def _uuid(value: str, what: str = "Load") -> uuid.UUID:
    try:
        return uuid.UUID(value)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=f"{what} not found") from e


def parse_wall_time(value: str | None, field: str) -> datetime | None:
    """An appointment time as typed. Any offset is dropped, keeping the clock time."""
    if value is None or str(value).strip() == "":
        return None
    try:
        return datetime.fromisoformat(str(value).strip().replace("Z", "+00:00")).replace(tzinfo=None)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=f"{field}: use a date and time like 2027-01-15T08:00.") from e


def parse_moment(value: str | None, field: str) -> datetime | None:
    """An arrival or departure: converted to naive UTC."""
    if value is None or str(value).strip() == "":
        return None
    try:
        dt = datetime.fromisoformat(str(value).strip().replace("Z", "+00:00"))
    except ValueError as e:
        raise HTTPException(status_code=400, detail=f"{field}: use a date and time like 2027-01-15T08:00.") from e
    if dt.tzinfo is not None:
        dt = dt.astimezone(UTC).replace(tzinfo=None)
    return dt


def parse_money(value: Any, field: str) -> Decimal | None:
    if value is None or (isinstance(value, str) and value.strip() == ""):
        return None
    try:
        amount = Decimal(str(value)).quantize(Decimal("0.01"))
    except (InvalidOperation, ValueError) as e:
        raise HTTPException(status_code=400, detail=f"{field} must be a number.") from e
    if amount < 0 or amount > _MAX_MONEY:
        raise HTTPException(status_code=400, detail=f"{field} must be between 0 and 100,000.")
    return amount


def _text(value: Any, field: str, *, required: bool = False, limit: int = 500) -> str | None:
    if value is None:
        if required:
            raise HTTPException(status_code=400, detail=f"{field} is required.")
        return None
    s = str(value).strip()
    if not s:
        if required:
            raise HTTPException(status_code=400, detail=f"{field} is required.")
        return None
    if len(s) > limit:
        raise HTTPException(status_code=400, detail=f"{field} is too long (most {limit} characters).")
    return s


def _int_range(value: Any, field: str, lo: int, hi: int) -> int | None:
    if value is None or (isinstance(value, str) and value.strip() == ""):
        return None
    try:
        n = int(value)
    except (TypeError, ValueError) as e:
        raise HTTPException(status_code=400, detail=f"{field} must be a whole number.") from e
    if n < lo or n > hi:
        raise HTTPException(status_code=400, detail=f"{field} must be between {lo:,} and {hi:,}.")
    return n


def _iso(dt: datetime | None) -> str | None:
    return dt.isoformat() if dt else None


def _num(d: Decimal | None) -> float | None:
    return float(d) if d is not None else None


# --------------------------------------------------------------------------- #
# Stops and charges                                                            #
# --------------------------------------------------------------------------- #


async def stored_stops(db: AsyncSession, load: Load) -> list[LoadStop]:
    res = await db.execute(
        select(LoadStop)
        .where(LoadStop.load_id == load.id, LoadStop.carrier_id == load.carrier_id)
        .order_by(LoadStop.seq)
    )
    return list(res.scalars().all())


def _derived_stops(load: Load) -> list[dict[str, Any]]:
    """The old two-stop load, shown as stops. Nothing is written."""
    out: list[dict[str, Any]] = []
    if load.pickup_location:
        out.append({
            "id": "derived-0", "seq": 0, "kind": "pickup", "location": load.pickup_location,
            "appt_start": _iso(load.pickup_time), "appt_end": None,
            "reference": load.pickup_number, "contact_phone": None, "notes": None,
            "arrived_at": None, "departed_at": None, "derived": True,
        })
    if load.delivery_location:
        out.append({
            "id": "derived-1", "seq": len(out), "kind": "delivery", "location": load.delivery_location,
            "appt_start": _iso(load.delivery_time), "appt_end": None,
            "reference": load.delivery_number, "contact_phone": None, "notes": None,
            "arrived_at": None, "departed_at": None, "derived": True,
        })
    return out


def stop_out(s: LoadStop) -> dict[str, Any]:
    return {
        "id": str(s.id),
        "seq": s.seq,
        "kind": s.kind,
        "location": s.location,
        "appt_start": _iso(s.appt_start),
        "appt_end": _iso(s.appt_end),
        "reference": s.reference,
        "contact_phone": s.contact_phone,
        "notes": s.notes,
        "arrived_at": _iso(s.arrived_at),
        "departed_at": _iso(s.departed_at),
        "derived": False,
    }


def stops_out(load: Load, stops: list[LoadStop]) -> list[dict[str, Any]]:
    return [stop_out(s) for s in stops] if stops else _derived_stops(load)


def detention_summary(load: Load, stops: list[LoadStop]) -> dict[str, Any]:
    """Hours at each stop, the billable hours past free time, and the total."""
    free = load.detention_free_hours if load.detention_free_hours is not None else DEFAULT_FREE_HOURS
    rate = load.detention_rate
    per_stop: list[dict[str, Any]] = []
    billable_total = Decimal("0")
    for s in stops:
        if not (s.arrived_at and s.departed_at) or s.departed_at <= s.arrived_at:
            continue
        hours = (Decimal((s.departed_at - s.arrived_at).total_seconds()) / Decimal(3600)).quantize(Decimal("0.01"))
        billable = max(Decimal("0"), hours - free)
        billable_total += billable
        per_stop.append({
            "stop_id": str(s.id),
            "seq": s.seq,
            "hours_on_site": float(hours),
            "billable_hours": float(billable),
        })
    computed = (billable_total * rate).quantize(Decimal("0.01")) if rate is not None else None
    amount = load.detention_amount if load.detention_amount is not None else computed
    return {
        "rate": _num(rate),
        "free_hours": float(free),
        "free_hours_default": load.detention_free_hours is None,
        "billable_hours": float(billable_total),
        "computed_amount": _num(computed),
        "amount": _num(amount),
        "typed_in": load.detention_amount is not None,
        "per_stop": per_stop,
    }


def charges_out(load: Load, stops: list[LoadStop]) -> dict[str, Any]:
    det = detention_summary(load, stops)
    det_amount = Decimal(str(det["amount"])) if det["amount"] is not None else Decimal("0")
    lumper = load.lumper_amount or Decimal("0")
    # A lumper the carrier side paid at the dock is billed back to the broker.
    lumper_billable = lumper if load.lumper_paid_by in ("driver", "carrier") else Decimal("0")
    tonu = load.tonu_amount or Decimal("0")
    linehaul = load.rate or Decimal("0")
    if load.status == "cancelled":
        total = tonu
    else:
        total = linehaul + det_amount + lumper_billable
    return {
        "linehaul": _num(load.rate),
        "detention": det,
        "lumper_amount": _num(load.lumper_amount),
        "lumper_paid_by": load.lumper_paid_by,
        "lumper_billable": float(lumper_billable),
        "tonu_amount": _num(load.tonu_amount),
        "total_billable": float(total.quantize(Decimal("0.01"))),
    }


async def load_detail(db: AsyncSession, load: Load) -> dict[str, Any]:
    """Everything the load screen shows. GET /operator/loads/{id} returns this."""
    driver_name = None
    if load.assigned_driver_id:
        dr = await db.execute(
            select(Driver.full_name).where(
                Driver.id == load.assigned_driver_id, Driver.carrier_id == load.carrier_id
            )
        )
        driver_name = dr.scalar_one_or_none()
    stops = await stored_stops(db, load)
    inv = (
        await db.execute(
            select(Invoice)
            .where(Invoice.load_id == load.id, Invoice.carrier_id == load.carrier_id, Invoice.status != "void")
            .order_by(Invoice.created_at.desc())
        )
    ).scalars().first()
    broker = await broker_for_load(db, load)
    return {
        "id": str(load.id),
        "load_number": load.load_number,
        "status": load.status,
        "broker_name": load.broker_name,
        "broker_email": load.broker_email,
        "pickup_location": load.pickup_location,
        "pickup_time": _iso(load.pickup_time),
        "delivery_location": load.delivery_location,
        "delivery_time": _iso(load.delivery_time),
        "rate": _num(load.rate),
        "commodity": load.commodity,
        "weight_lbs": load.weight_lbs,
        "equipment_type": load.equipment_type,
        "miles": load.miles,
        "pickup_number": load.pickup_number,
        "delivery_number": load.delivery_number,
        "temperature_f": load.temperature_f,
        "driver_instructions": load.driver_instructions,
        "special_requirements": load.special_requirements,
        "driver_name": driver_name,
        "driver_id": str(load.assigned_driver_id) if load.assigned_driver_id else None,
        "truck_id": str(load.assigned_truck_id) if load.assigned_truck_id else None,
        "created_at": _iso(load.created_at),
        "updated_at": _iso(load.updated_at),
        "stops": stops_out(load, stops),
        "charges": charges_out(load, stops),
        "cancelled_at": _iso(load.cancelled_at),
        "cancel_reason": load.cancel_reason,
        "invoice": {
            "id": str(inv.id),
            "invoice_number": inv.invoice_number,
            "status": inv.status,
            "total": _num(inv.total_amount),
            "due_at": _iso(inv.due_at),
            "paid_at": _iso(inv.paid_at),
        } if inv else None,
        "broker": {
            "id": str(broker.id),
            "company_name": broker.company_name,
            "mc_number": broker.mc_number,
            "payment_terms": broker.payment_terms,
            "verification_status": broker.verification_status or "pending",
            "is_blocked": bool(broker.is_blocked) or broker.verification_status == "blocked",
            "block_reason": broker.block_reason,
            "is_preferred": bool(broker.is_preferred),
            "fmcsa_status": broker.fmcsa_status,
            "fmcsa_checked_at": _iso(broker.fmcsa_checked_at),
            "fmcsa_reasons": (broker.fmcsa_data or {}).get("reasons") or [],
        } if broker else None,
    }


def _sync_ends(load: Load, stops: list[LoadStop]) -> None:
    """Copy the first pickup and the last delivery back onto the load."""
    pickups = [s for s in stops if s.kind == "pickup"]
    deliveries = [s for s in stops if s.kind == "delivery"]
    if pickups:
        first = pickups[0]
        load.pickup_location = first.location
        load.pickup_time = first.appt_start
        if first.reference:
            load.pickup_number = first.reference
    if deliveries:
        last = deliveries[-1]
        load.delivery_location = last.location
        load.delivery_time = last.appt_start
        if last.reference:
            load.delivery_number = last.reference


async def ensure_stops(db: AsyncSession, load: Load) -> list[LoadStop]:
    """Write the two derived stops for real, if the load has none yet."""
    stops = await stored_stops(db, load)
    if stops:
        return stops
    for d in _derived_stops(load):
        s = LoadStop(
            carrier_id=load.carrier_id,
            load_id=load.id,
            seq=d["seq"],
            kind=d["kind"],
            location=d["location"],
            appt_start=load.pickup_time if d["kind"] == "pickup" else load.delivery_time,
            reference=d["reference"],
        )
        db.add(s)
        stops.append(s)
    await db.flush()
    return stops


async def stamp_stop_times(db: AsyncSession, load: Load, new_status: str, at: datetime | None = None) -> bool:
    """Record arrival and departure at the right stop when the load moves on.

    at_pickup   → the next pickup not yet arrived at gets arrived_at
    picked_up   → the pickup the truck is at gets departed_at
    at_delivery → the next delivery not yet arrived at gets arrived_at
    delivered   → the delivery the truck is at gets departed_at
    A time already recorded is never overwritten. Returns True if anything changed.
    """
    kind, field = {
        "at_pickup": ("pickup", "arrived_at"),
        "picked_up": ("pickup", "departed_at"),
        "at_delivery": ("delivery", "arrived_at"),
        "delivered": ("delivery", "departed_at"),
    }.get(new_status, (None, None))
    if kind is None:
        return False
    stops = await ensure_stops(db, load)
    when = at or utcnow()
    candidates = [s for s in stops if s.kind == kind]
    target: LoadStop | None = None
    if field == "arrived_at":
        target = next((s for s in candidates if s.arrived_at is None), None)
    else:
        target = next((s for s in candidates if s.arrived_at is not None and s.departed_at is None), None)
        if target is None and new_status == "delivered":
            # Marked delivered without an arrival being recorded: close the
            # first delivery still open, so the next one is still to come.
            target = next((s for s in candidates if s.departed_at is None), None)
    if target is None:
        return False
    setattr(target, field, when)
    return True


def deliveries_left(stops: list[LoadStop]) -> int:
    """Delivery stops the truck hasn't left yet."""
    return sum(1 for s in stops if s.kind == "delivery" and s.departed_at is None)


async def _load_for_write(db: AsyncSession, carrier_id: uuid.UUID, load_id: str) -> Load:
    res = await db.execute(
        select(Load).where(Load.id == _uuid(load_id), Load.carrier_id == carrier_id)
    )
    load = res.scalar_one_or_none()
    if not load:
        raise HTTPException(status_code=404, detail="Load not found")
    return load


def _refuse_if_cancelled(load: Load) -> None:
    if load.status == "cancelled":
        raise HTTPException(status_code=409, detail="This load is cancelled. Reopen it first to change it.")


def _audit(load: Load, user_id: uuid.UUID, action: str, meta: dict[str, Any]) -> AuditLog:
    return AuditLog(
        carrier_id=load.carrier_id,
        actor="operator",
        action=action,
        entity_type="load",
        entity_id=str(load.id),
        log_metadata={"user_id": str(user_id), "load_number": load.load_number, **meta},
    )


async def _tell_driver(db: AsyncSession, load: Load, title: str, body: str, kind: str) -> None:
    if not load.assigned_driver_id:
        return
    try:
        await notify_devices(
            db,
            load.carrier_id,
            title=title,
            body=body,
            driver_id=load.assigned_driver_id,
            data={"type": kind, "load_id": str(load.id)},
        )
        await db.commit()
    except Exception as e:  # noqa: BLE001 — a push must never undo the change
        log.warning("load_change_push_failed", load_id=str(load.id), kind=kind, error=str(e))


def _route_text(load: Load) -> str:
    return f"{load.pickup_location or 'Pickup'} → {load.delivery_location or 'Delivery'}"


# --------------------------------------------------------------------------- #
# Edit                                                                         #
# --------------------------------------------------------------------------- #

EQUIPMENT = frozenset({"dry_van", "reefer", "flatbed", "step_deck", "other"})


class LoadEdit(BaseModel):
    load_number: str | None = None
    broker_name: str | None = None
    broker_email: str | None = None
    pickup_location: str | None = None
    pickup_time: str | None = None
    delivery_location: str | None = None
    delivery_time: str | None = None
    rate: float | str | None = None
    commodity: str | None = None
    weight_lbs: int | str | None = None
    equipment_type: str | None = None
    miles: int | str | None = None
    pickup_number: str | None = None
    delivery_number: str | None = None
    temperature_f: int | str | None = None
    driver_instructions: str | None = None
    special_requirements: str | None = None


def _edit_values(body: LoadEdit) -> dict[str, Any]:
    """Validated new values for just the fields that were sent."""
    sent = body.model_fields_set
    v: dict[str, Any] = {}
    for f in ("load_number", "broker_name", "pickup_number", "delivery_number", "commodity"):
        if f in sent:
            v[f] = _text(getattr(body, f), f.replace("_", " ").capitalize(), limit=200)
    for f in ("driver_instructions", "special_requirements"):
        if f in sent:
            v[f] = _text(getattr(body, f), f.replace("_", " ").capitalize(), limit=2000)
    if "broker_email" in sent:
        email = _text(body.broker_email, "Broker email", limit=254)
        if email and ("@" not in email or " " in email):
            raise HTTPException(status_code=400, detail="Broker email doesn't look right.")
        v["broker_email"] = email.lower() if email else None
    for f, label in (("pickup_location", "Pickup"), ("delivery_location", "Delivery")):
        if f in sent:
            v[f] = _text(getattr(body, f), label, required=True, limit=300)
    if "pickup_time" in sent:
        v["pickup_time"] = parse_wall_time(body.pickup_time, "Pickup time")
    if "delivery_time" in sent:
        v["delivery_time"] = parse_wall_time(body.delivery_time, "Delivery time")
    if "rate" in sent:
        v["rate"] = parse_money(body.rate, "Rate")
    if "weight_lbs" in sent:
        v["weight_lbs"] = _int_range(body.weight_lbs, "Weight", 0, 200000)
    if "miles" in sent:
        v["miles"] = _int_range(body.miles, "Miles", 0, 10000)
    if "temperature_f" in sent:
        v["temperature_f"] = _int_range(body.temperature_f, "Temperature", -40, 100)
    if "equipment_type" in sent:
        eq = _text(body.equipment_type, "Equipment")
        if eq and eq not in EQUIPMENT:
            raise HTTPException(status_code=400, detail="Equipment must be dry van, reefer, flatbed, step deck or other.")
        v["equipment_type"] = eq
    return v


def _shown(value: Any) -> Any:
    if isinstance(value, Decimal):
        return float(value)
    if isinstance(value, datetime):
        return value.isoformat()
    return value


@router.patch("/loads/{load_id}")
async def edit_load(
    load_id: str,
    body: LoadEdit,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Change a load's details. Only the fields sent change; null clears an optional one."""
    user, carrier_id = current
    load = await _load_for_write(db, carrier_id, load_id)
    _refuse_if_cancelled(load)
    values = _edit_values(body)

    changes: dict[str, list[Any]] = {}
    for field, new in values.items():
        old = getattr(load, field)
        if old != new:
            changes[field] = [_shown(old), _shown(new)]
            setattr(load, field, new)
    if not changes:
        return await load_detail(db, load)

    # Keep stored stops in step with the ends that were edited here.
    stops = await stored_stops(db, load)
    if stops:
        pickups = [s for s in stops if s.kind == "pickup"]
        deliveries = [s for s in stops if s.kind == "delivery"]
        if pickups:
            if "pickup_location" in changes:
                pickups[0].location = load.pickup_location or pickups[0].location
            if "pickup_time" in changes:
                pickups[0].appt_start = load.pickup_time
            if "pickup_number" in changes:
                pickups[0].reference = load.pickup_number
        if deliveries:
            if "delivery_location" in changes:
                deliveries[-1].location = load.delivery_location or deliveries[-1].location
            if "delivery_time" in changes:
                deliveries[-1].appt_start = load.delivery_time
            if "delivery_number" in changes:
                deliveries[-1].reference = load.delivery_number

    db.add(_audit(load, user.id, "load_edited", {"changes": changes}))
    await db.commit()
    await db.refresh(load)
    log.info("load_edited", load_id=str(load.id), fields=sorted(changes))

    driver_facing = {"pickup_location", "pickup_time", "delivery_location", "delivery_time",
                     "pickup_number", "delivery_number", "driver_instructions", "temperature_f"}
    if load.status in _NEEDS_DRIVER and load.status != "delivered" and driver_facing & changes.keys():
        await _tell_driver(db, load, "Load updated", _route_text(load), "load_updated")
    await broadcast(carrier_id, "load_updated", {"load_id": str(load.id), "status": load.status})
    return await load_detail(db, load)


# --------------------------------------------------------------------------- #
# Cancel / reopen                                                              #
# --------------------------------------------------------------------------- #


class CancelBody(BaseModel):
    reason: str
    tonu_amount: float | str | None = None


@router.post("/loads/{load_id}/cancel")
async def cancel_load(
    load_id: str,
    body: CancelBody,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Cancel a load. It stays in the records with when, who and why."""
    user, carrier_id = current
    load = await _load_for_write(db, carrier_id, load_id)
    if load.status == "cancelled":
        raise HTTPException(status_code=409, detail="This load is already cancelled.")
    if load.status == "delivered":
        raise HTTPException(status_code=409, detail="A delivered load can't be cancelled.")
    reason = _text(body.reason, "Reason", required=True, limit=500)
    if reason and len(reason) < 3:
        raise HTTPException(status_code=400, detail="Give a short reason, so the team knows why.")
    tonu = parse_money(body.tonu_amount, "Truck order not used fee")

    inv = await db.execute(
        select(Invoice.status).where(
            Invoice.load_id == load.id,
            Invoice.carrier_id == carrier_id,
            Invoice.status.in_(_LOCKED_INVOICE),
        )
    )
    if inv.first() is not None:
        raise HTTPException(
            status_code=409,
            detail="This load has an invoice that was already sent. Void the invoice first.",
        )

    was = load.status
    load.status = "cancelled"
    load.cancelled_at = utcnow()
    load.cancelled_by_user_id = user.id
    load.cancel_reason = reason
    load.tonu_amount = tonu
    db.add(_audit(load, user.id, "load_cancelled", {"was": was, "reason": reason, "tonu_amount": _shown(tonu)}))
    await db.commit()
    await db.refresh(load)
    log.info("load_cancelled", load_id=str(load.id), was=was)

    if was in _NEEDS_DRIVER:
        await _tell_driver(db, load, "Load cancelled", _route_text(load), "load_cancelled")
    await broadcast(carrier_id, "load_updated", {"load_id": str(load.id), "status": load.status})
    return await load_detail(db, load)


@router.post("/loads/{load_id}/reopen")
async def reopen_load(
    load_id: str,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Undo a cancel. The load goes back to booked, or dispatched if it still has a driver."""
    user, carrier_id = current
    load = await _load_for_write(db, carrier_id, load_id)
    if load.status != "cancelled":
        raise HTTPException(status_code=409, detail="Only a cancelled load can be reopened.")
    driver_ok = False
    if load.assigned_driver_id:
        dr = await db.execute(
            select(Driver.archived_at).where(
                Driver.id == load.assigned_driver_id, Driver.carrier_id == carrier_id
            )
        )
        row = dr.first()
        driver_ok = row is not None and row[0] is None
        if not driver_ok:
            load.assigned_driver_id = None
    load.status = "dispatched" if driver_ok else "booked"
    db.add(_audit(load, user.id, "load_reopened", {
        "cancelled_at": _shown(load.cancelled_at), "reason": load.cancel_reason,
    }))
    load.cancelled_at = None
    load.cancelled_by_user_id = None
    load.cancel_reason = None
    load.tonu_amount = None
    await db.commit()
    await db.refresh(load)
    if driver_ok:
        await _tell_driver(db, load, "Load back on", _route_text(load), "load_assigned")
    await broadcast(carrier_id, "load_updated", {"load_id": str(load.id), "status": load.status})
    return await load_detail(db, load)


# --------------------------------------------------------------------------- #
# Status                                                                       #
# --------------------------------------------------------------------------- #


class StatusBody(BaseModel):
    status: str


@router.post("/loads/{load_id}/status")
async def set_load_status(
    load_id: str,
    body: StatusBody,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Move a load to another step, for when the driver can't tap it in the app."""
    user, carrier_id = current
    load = await _load_for_write(db, carrier_id, load_id)
    _refuse_if_cancelled(load)
    new = (body.status or "").strip()
    if new == "cancelled":
        raise HTTPException(status_code=400, detail="Use cancel, so the reason is kept.")
    if new not in STATUS_ORDER:
        raise HTTPException(status_code=400, detail="That isn't a load step.")
    if new == load.status:
        return await load_detail(db, load)
    if new in _NEEDS_DRIVER and not load.assigned_driver_id:
        raise HTTPException(status_code=409, detail="Give the load a driver first.")

    was = load.status
    load.status = new
    # Moving forward records the time at the stop; going back never erases one.
    if STATUS_ORDER.index(new) > STATUS_ORDER.index(was):
        await stamp_stop_times(db, load, new)
    db.add(_audit(load, user.id, "load_status_set", {"was": was, "now": new}))
    await db.commit()
    await db.refresh(load)
    log.info("load_status_set_by_office", load_id=str(load.id), was=was, now=new)
    await broadcast(carrier_id, "load_updated", {"load_id": str(load.id), "status": load.status})
    out = await load_detail(db, load)
    if new == "delivered":
        # With the POD already in, the invoice is drafted for the office.
        from src.services.faster_pay import maybe_draft_after_pod

        if await maybe_draft_after_pod(db, carrier_id, load.id) is not None:
            await db.refresh(load)
            out = await load_detail(db, load)
    return out


# --------------------------------------------------------------------------- #
# Stops                                                                        #
# --------------------------------------------------------------------------- #


class StopIn(BaseModel):
    id: str | None = None
    kind: str
    location: str
    appt_start: str | None = None
    appt_end: str | None = None
    reference: str | None = None
    contact_phone: str | None = None
    notes: str | None = None


class StopsBody(BaseModel):
    stops: list[StopIn]


def _check_stop(i: int, s: StopIn) -> dict[str, Any]:
    n = i + 1
    if s.kind not in ("pickup", "delivery"):
        raise HTTPException(status_code=400, detail=f"Stop {n}: choose pickup or delivery.")
    start = parse_wall_time(s.appt_start, f"Stop {n} appointment")
    end = parse_wall_time(s.appt_end, f"Stop {n} appointment end")
    if start and end and end < start:
        raise HTTPException(status_code=400, detail=f"Stop {n}: the window ends before it starts.")
    return {
        "kind": s.kind,
        "location": _text(s.location, f"Stop {n} address", required=True, limit=300),
        "appt_start": start,
        "appt_end": end,
        "reference": _text(s.reference, f"Stop {n} reference", limit=100),
        "contact_phone": _text(s.contact_phone, f"Stop {n} phone", limit=40),
        "notes": _text(s.notes, f"Stop {n} notes", limit=1000),
    }


@router.put("/loads/{load_id}/stops")
async def set_load_stops(
    load_id: str,
    body: StopsBody,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Set the load's stops, in order. Stops sent with their id keep their recorded times."""
    user, carrier_id = current
    load = await _load_for_write(db, carrier_id, load_id)
    _refuse_if_cancelled(load)
    if not body.stops:
        raise HTTPException(status_code=400, detail="A load needs at least a pickup and a delivery.")
    if len(body.stops) > MAX_STOPS:
        raise HTTPException(status_code=400, detail=f"A load can have at most {MAX_STOPS} stops.")
    clean = [_check_stop(i, s) for i, s in enumerate(body.stops)]
    if clean[0]["kind"] != "pickup":
        raise HTTPException(status_code=400, detail="The first stop has to be a pickup.")
    if clean[-1]["kind"] != "delivery":
        raise HTTPException(status_code=400, detail="The last stop has to be a delivery.")

    existing = {str(s.id): s for s in await stored_stops(db, load)}
    keep_ids = {s.id for s in body.stops if s.id and s.id in existing}
    # Drop the rows that were left out, then park the kept ones out of the way
    # of the new order so the (load, seq) unique index never clashes.
    gone = [sid for sid in existing if sid not in keep_ids]
    if gone:
        await db.execute(
            delete(LoadStop).where(
                LoadStop.id.in_([uuid.UUID(g) for g in gone]), LoadStop.carrier_id == carrier_id
            )
        )
    for sid in keep_ids:
        existing[sid].seq = 1000 + existing[sid].seq
    await db.flush()

    final: list[LoadStop] = []
    for i, (raw, c) in enumerate(zip(body.stops, clean, strict=True)):
        row = existing.get(raw.id) if raw.id and raw.id in keep_ids else None
        if row is None:
            row = LoadStop(carrier_id=carrier_id, load_id=load.id, seq=i, **c)
            db.add(row)
        else:
            row.seq = i
            for k, val in c.items():
                setattr(row, k, val)
        final.append(row)
    _sync_ends(load, final)
    db.add(_audit(load, user.id, "load_stops_set", {
        "stops": len(final),
        "pickups": sum(1 for s in final if s.kind == "pickup"),
        "deliveries": sum(1 for s in final if s.kind == "delivery"),
        "removed": len(gone),
    }))
    await db.commit()
    await db.refresh(load)

    if load.status in _NEEDS_DRIVER and load.status != "delivered":
        await _tell_driver(db, load, "Stops changed", _route_text(load), "load_updated")
    await broadcast(carrier_id, "load_updated", {"load_id": str(load.id), "status": load.status})
    return await load_detail(db, load)


class StopTimesBody(BaseModel):
    arrived_at: str | None = None
    departed_at: str | None = None
    notes: str | None = None


@router.patch("/loads/{load_id}/stops/{stop_id}")
async def record_stop_times(
    load_id: str,
    stop_id: str,
    body: StopTimesBody,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Record when the truck got to a stop and left it. Detention is worked out from these."""
    user, carrier_id = current
    load = await _load_for_write(db, carrier_id, load_id)
    _refuse_if_cancelled(load)

    if stop_id.startswith("derived-"):
        idx = stop_id.removeprefix("derived-")
        stops = await stored_stops(db, load)
        if stops:
            raise HTTPException(status_code=409, detail="The stops changed. Reload and try again.")
        stops = await ensure_stops(db, load)
        stop = next((s for s in stops if str(s.seq) == idx), None)
    else:
        sid = _uuid(stop_id, "Stop")
        res = await db.execute(
            select(LoadStop).where(
                LoadStop.id == sid, LoadStop.load_id == load.id, LoadStop.carrier_id == carrier_id
            )
        )
        stop = res.scalar_one_or_none()
    if stop is None:
        raise HTTPException(status_code=404, detail="Stop not found")

    sent = body.model_fields_set
    arrived = parse_moment(body.arrived_at, "Arrived") if "arrived_at" in sent else stop.arrived_at
    departed = parse_moment(body.departed_at, "Left") if "departed_at" in sent else stop.departed_at
    if departed and not arrived:
        raise HTTPException(status_code=400, detail="Add the arrival time before the time they left.")
    if arrived and departed and departed < arrived:
        raise HTTPException(status_code=400, detail="They can't leave before they arrived.")
    if arrived and arrived > utcnow() + _FUTURE_SLACK:
        raise HTTPException(status_code=400, detail="The arrival time is in the future.")
    if departed and departed > utcnow() + _FUTURE_SLACK:
        raise HTTPException(status_code=400, detail="The time they left is in the future.")
    before = {"arrived_at": _shown(stop.arrived_at), "departed_at": _shown(stop.departed_at)}
    stop.arrived_at = arrived
    stop.departed_at = departed
    if "notes" in sent:
        stop.notes = _text(body.notes, "Notes", limit=1000)
    db.add(_audit(load, user.id, "load_stop_times_set", {
        "stop_seq": stop.seq, "before": before,
        "after": {"arrived_at": _shown(arrived), "departed_at": _shown(departed)},
    }))
    await db.commit()
    await db.refresh(load)
    await broadcast(carrier_id, "load_updated", {"load_id": str(load.id), "status": load.status})
    return await load_detail(db, load)


# --------------------------------------------------------------------------- #
# Charges                                                                      #
# --------------------------------------------------------------------------- #


class ChargesBody(BaseModel):
    detention_rate: float | str | None = None
    detention_free_hours: float | str | None = None
    detention_amount: float | str | None = None
    lumper_amount: float | str | None = None
    lumper_paid_by: str | None = None
    tonu_amount: float | str | None = None


@router.put("/loads/{load_id}/charges")
async def set_load_charges(
    load_id: str,
    body: ChargesBody,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Set detention, lumper and truck-order-not-used charges. Only the fields sent change."""
    user, carrier_id = current
    load = await _load_for_write(db, carrier_id, load_id)
    sent = body.model_fields_set
    values: dict[str, Any] = {}
    if "detention_rate" in sent:
        values["detention_rate"] = parse_money(body.detention_rate, "Detention rate")
    if "detention_amount" in sent:
        values["detention_amount"] = parse_money(body.detention_amount, "Detention total")
    if "lumper_amount" in sent:
        values["lumper_amount"] = parse_money(body.lumper_amount, "Lumper")
    if "tonu_amount" in sent:
        if load.status != "cancelled" and body.tonu_amount not in (None, ""):
            raise HTTPException(status_code=400, detail="A truck order not used fee only applies to a cancelled load.")
        values["tonu_amount"] = parse_money(body.tonu_amount, "Truck order not used fee")
    if "detention_free_hours" in sent:
        fh = body.detention_free_hours
        if fh is None or (isinstance(fh, str) and fh.strip() == ""):
            values["detention_free_hours"] = None
        else:
            try:
                hours = Decimal(str(fh)).quantize(Decimal("0.01"))
            except (InvalidOperation, ValueError) as e:
                raise HTTPException(status_code=400, detail="Free time must be a number of hours.") from e
            if hours < 0 or hours > 48:
                raise HTTPException(status_code=400, detail="Free time must be between 0 and 48 hours.")
            values["detention_free_hours"] = hours
    if "lumper_paid_by" in sent:
        payer = _text(body.lumper_paid_by, "Who paid the lumper")
        if payer and payer not in LUMPER_PAYERS:
            raise HTTPException(status_code=400, detail="Who paid the lumper: driver, carrier, broker or shipper.")
        values["lumper_paid_by"] = payer
    if values.get("lumper_amount") and not (values.get("lumper_paid_by") or load.lumper_paid_by) \
            and "lumper_paid_by" not in values:
        raise HTTPException(status_code=400, detail="Say who paid the lumper.")

    changes: dict[str, list[Any]] = {}
    for f, new in values.items():
        old = getattr(load, f)
        if old != new:
            changes[f] = [_shown(old), _shown(new)]
            setattr(load, f, new)
    if changes:
        db.add(_audit(load, user.id, "load_charges_set", {"changes": changes}))
        await db.commit()
        await db.refresh(load)
        await broadcast(carrier_id, "load_updated", {"load_id": str(load.id), "status": load.status})
    return await load_detail(db, load)
