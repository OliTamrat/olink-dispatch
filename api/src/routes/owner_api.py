"""Owner tools — profit, truck costs, the maintenance log and renewal dates.

Mounted under /operator.

  GET    /operator/profit                       — profit per load and per truck for a period
  GET    /operator/truck-costs                  — costs the owner entered
  POST   /operator/truck-costs                  — add a cost (once, weekly or monthly)
  PATCH  /operator/truck-costs/{cost_id}        — change a cost
  DELETE /operator/truck-costs/{cost_id}        — delete a cost
  GET    /operator/maintenance                  — the service log
  POST   /operator/maintenance                  — record a service on a truck or trailer
  PATCH  /operator/maintenance/{record_id}      — change a service record
  DELETE /operator/maintenance/{record_id}      — delete a service record
  GET    /operator/renewals                     — every renewal date, soonest first
  PATCH  /operator/carrier/insurance            — set when the carrier's insurance runs out

Profit and truck costs are the owner's books, so only the owner and the
accountant can see them (READ_POLICY in auth/roles.py). The arithmetic lives in
services/owner_profit.py and services/renewals.py so it can be tested without a
database.
"""

from __future__ import annotations

import uuid
from collections import defaultdict
from datetime import date, datetime, timedelta
from decimal import Decimal, InvalidOperation
from typing import Any

import structlog
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.deps import ActiveSubscription, CurrentUser
from src.db.models import (
    MAINTENANCE_SERVICES,
    TRUCK_COST_CATEGORIES,
    AuditLog,
    Carrier,
    Driver,
    FuelTransaction,
    Invoice,
    Load,
    LoadStop,
    MaintenanceRecord,
    RecurringDeduction,
    Trailer,
    Truck,
    TruckCost,
    User,
)
from src.db.session import get_db
from src.routes.load_changes_api import charges_out
from src.services.driver_pay import PAYABLE_STATUSES
from src.services.invoice_pdf import invoice_total
from src.services.owner_profit import (
    CostRow,
    ProfitLoad,
    SalaryRow,
    build_report,
    cost_in_period,
)
from src.services.renewals import MISSING_MATTERS, Renewal, sort_key
from src.services.settlement import fuel_comes_from_pay, resolve_recurring
from src.utils.time import local_today

log = structlog.get_logger()
router = APIRouter()

REPEATS = frozenset({"once", "weekly", "monthly"})
MAX_PERIOD_DAYS = 400
MAX_AMOUNT = Decimal("1000000")


# --------------------------------------------------------------------------- #
# Helpers                                                                      #
# --------------------------------------------------------------------------- #


def _uuid(value: str | None, label: str) -> uuid.UUID:
    try:
        return uuid.UUID(str(value))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"Invalid {label}") from exc


def _day(value: str | None, label: str, *, required: bool = False) -> date | None:
    if value is None or not str(value).strip():
        if required:
            raise HTTPException(status_code=400, detail=f"{label} is required.")
        return None
    try:
        return date.fromisoformat(str(value).strip()[:10])
    except ValueError as exc:
        raise HTTPException(
            status_code=400, detail=f"{label} must be a date (YYYY-MM-DD)."
        ) from exc


def _text(value: str | None, label: str, *, limit: int = 200) -> str | None:
    if value is None:
        return None
    value = value.strip()
    if not value:
        return None
    if len(value) > limit:
        raise HTTPException(status_code=400, detail=f"{label}: keep it under {limit} characters.")
    return value


def _money(value: Any, label: str, *, allow_zero: bool = False) -> Decimal:
    try:
        amount = Decimal(str(value)).quantize(Decimal("0.01"))
    except (InvalidOperation, ValueError) as exc:
        raise HTTPException(status_code=400, detail=f"{label} must be a number.") from exc
    if amount < 0 or (amount == 0 and not allow_zero):
        raise HTTPException(status_code=400, detail=f"{label} must be more than zero.")
    if amount >= MAX_AMOUNT:
        raise HTTPException(status_code=400, detail=f"{label} looks too large.")
    return amount


def _miles(value: Any, label: str) -> int | None:
    if value is None or value == "":
        return None
    try:
        n = int(value)
    except (TypeError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=f"{label} must be a whole number.") from exc
    if n < 0 or n > 5_000_000:
        raise HTTPException(status_code=400, detail=f"{label} doesn't look right.")
    return n


def _num(d: Decimal | None) -> float | None:
    return float(d) if d is not None else None


def _audit(
    carrier_id: uuid.UUID,
    user: User,
    action: str,
    entity_type: str,
    entity_id: uuid.UUID,
    meta: dict[str, Any] | None = None,
) -> AuditLog:
    return AuditLog(
        carrier_id=carrier_id,
        actor=f"user:{user.id}",
        action=action,
        entity_type=entity_type,
        entity_id=str(entity_id),
        log_metadata=meta or {},
    )


async def _carrier_today(db: AsyncSession, carrier_id: uuid.UUID) -> tuple[Carrier, date]:
    carrier = (
        await db.execute(select(Carrier).where(Carrier.id == carrier_id))
    ).scalar_one_or_none()
    if carrier is None:
        raise HTTPException(status_code=404, detail="Carrier not found")
    try:
        today = local_today(carrier.timezone)
    except Exception:  # noqa: BLE001 — a bad zone name falls back to New York
        today = local_today(None)
    return carrier, today


async def _truck(db: AsyncSession, carrier_id: uuid.UUID, truck_id: str | None) -> Truck | None:
    if not truck_id:
        return None
    row = (
        await db.execute(
            select(Truck).where(
                Truck.id == _uuid(truck_id, "truck id"), Truck.carrier_id == carrier_id
            )
        )
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="Truck not found")
    return row


async def _trailer(
    db: AsyncSession, carrier_id: uuid.UUID, trailer_id: str | None
) -> Trailer | None:
    if not trailer_id:
        return None
    row = (
        await db.execute(
            select(Trailer).where(
                Trailer.id == _uuid(trailer_id, "trailer id"), Trailer.carrier_id == carrier_id
            )
        )
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="Trailer not found")
    return row


async def _load(db: AsyncSession, carrier_id: uuid.UUID, load_id: str | None) -> Load | None:
    if not load_id:
        return None
    row = (
        await db.execute(
            select(Load).where(Load.id == _uuid(load_id, "load id"), Load.carrier_id == carrier_id)
        )
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="Load not found")
    return row


def _period(start: str | None, end: str | None, today: date) -> tuple[date, date]:
    s = _day(start, "Start date") or today.replace(day=1)
    e = _day(end, "End date") or today
    if e < s:
        raise HTTPException(status_code=400, detail="The end date is before the start date.")
    if (e - s).days > MAX_PERIOD_DAYS:
        raise HTTPException(status_code=400, detail="Pick a period of about a year or less.")
    return s, e


def _naive(d: date, *, end: bool = False) -> datetime:
    return datetime(d.year, d.month, d.day, 23, 59, 59) if end else datetime(d.year, d.month, d.day)


# --------------------------------------------------------------------------- #
# Profit                                                                       #
# --------------------------------------------------------------------------- #


@router.get("/profit")
async def profit_report(
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
    start: str | None = Query(None),
    end: str | None = Query(None),
) -> dict[str, Any]:
    """Profit per load and per truck for a period (loads by pickup date, as on pay statements)."""
    _, carrier_id = current
    _, today = await _carrier_today(db, carrier_id)
    s, e = _period(start, end, today)
    # Whole weeks around the period, so a week's deductions are shared across
    # every load that week, including loads just outside the period.
    ws = s - timedelta(days=s.weekday())
    we = e + timedelta(days=6 - e.weekday())

    loads = list(
        (
            await db.execute(
                select(Load).where(
                    Load.carrier_id == carrier_id,
                    Load.pickup_time >= _naive(ws),
                    Load.pickup_time <= _naive(we, end=True),
                    Load.status.in_([*PAYABLE_STATUSES, "cancelled"]),
                )
            )
        )
        .scalars()
        .all()
    )
    load_ids = [ld.id for ld in loads]

    trucks = {
        t.id: t.unit_number
        for t in (await db.execute(select(Truck).where(Truck.carrier_id == carrier_id)))
        .scalars()
        .all()
    }
    driver_ids = {ld.assigned_driver_id for ld in loads if ld.assigned_driver_id}
    # Every driver, not only those with loads: a salaried driver is paid in a week
    # with no loads, and fuel bought by any driver may be the carrier's cost.
    drivers: dict[uuid.UUID, Driver] = {
        d.id: d
        for d in (await db.execute(select(Driver).where(Driver.carrier_id == carrier_id)))
        .scalars()
        .all()
    }

    invoices: dict[uuid.UUID, Invoice] = {}
    stops: dict[uuid.UUID, list[LoadStop]] = defaultdict(list)
    load_costs: dict[uuid.UUID, float] = defaultdict(float)
    if load_ids:
        for inv in (
            (
                await db.execute(
                    select(Invoice)
                    .where(
                        Invoice.carrier_id == carrier_id,
                        Invoice.load_id.in_(load_ids),
                        Invoice.status != "void",
                    )
                    .order_by(Invoice.created_at)
                )
            )
            .scalars()
            .all()
        ):
            invoices[inv.load_id] = inv  # newest wins
        for st in (
            (
                await db.execute(
                    select(LoadStop)
                    .where(LoadStop.carrier_id == carrier_id, LoadStop.load_id.in_(load_ids))
                    .order_by(LoadStop.seq)
                )
            )
            .scalars()
            .all()
        ):
            stops[st.load_id].append(st)
        for c in (
            (
                await db.execute(
                    select(TruckCost).where(
                        TruckCost.carrier_id == carrier_id, TruckCost.load_id.in_(load_ids)
                    )
                )
            )
            .scalars()
            .all()
        ):
            load_costs[c.load_id] += float(c.amount)

    rows: list[ProfitLoad] = []
    for ld in loads:
        rate = float(ld.rate or 0)
        inv = invoices.get(ld.id)
        factoring = 0.0
        if inv is not None:
            total = inv.total_amount if inv.total_amount is not None else invoice_total(inv)
            revenue = float(total) - float(inv.lumper_amount or 0)
            if inv.factoring_fee_pct is not None and (inv.status == "factored" or inv.factored_at):
                factoring = round(float(total) * float(inv.factoring_fee_pct) / 100, 2)
        else:
            ch = charges_out(ld, stops.get(ld.id, []))
            revenue = ch["total_billable"] - ch["lumper_billable"]
        cancelled = ld.status == "cancelled"
        driver = drivers.get(ld.assigned_driver_id) if ld.assigned_driver_id else None
        pickup_day = ld.pickup_time.date() if ld.pickup_time else None
        rows.append(
            ProfitLoad(
                id=str(ld.id),
                load_number=ld.load_number,
                pickup_location=ld.pickup_location,
                delivery_location=ld.delivery_location,
                pickup_time=ld.pickup_time,
                status=ld.status,
                truck_id=str(ld.assigned_truck_id) if ld.assigned_truck_id else None,
                truck_unit=trucks.get(ld.assigned_truck_id) if ld.assigned_truck_id else None,
                driver_id=str(driver.id) if driver else None,
                driver_name=driver.full_name if driver else None,
                miles=ld.miles,
                linehaul=0.0 if cancelled else rate,
                extras=0.0 if cancelled else revenue - rate,
                tonu=revenue if cancelled else 0.0,
                fee_rate=float(driver.commission_rate)
                if driver and driver.commission_rate is not None
                else None,
                pay_type=(driver.pay_type or "dispatch_fee") if driver else "dispatch_fee",
                pay_rate=float(driver.pay_rate) if driver and driver.pay_rate is not None else None,
                factoring=factoring,
                load_costs=round(load_costs.get(ld.id, 0.0), 2),
                in_period=bool(pickup_day and s <= pickup_day <= e),
            )
        )

    # Weekly deductions per driver: carrier-wide rows plus the driver's own.
    rec_rows = [
        {
            "label": r.label,
            "amount": float(r.amount),
            "driver_id": str(r.driver_id) if r.driver_id else None,
        }
        for r in (
            await db.execute(
                select(RecurringDeduction).where(
                    RecurringDeduction.carrier_id == carrier_id, RecurringDeduction.active.is_(True)
                )
            )
        )
        .scalars()
        .all()
    ]
    weekly: dict[str, float] = {}
    for did in driver_ids:
        mine = [r for r in rec_rows if r["driver_id"] in (None, str(did))]
        weekly[str(did)] = round(sum(r["amount"] for r in resolve_recurring(mine)), 2)

    # Costs that fall in the period (costs tied to a load were counted with the load).
    costs: list[CostRow] = []
    for c in (
        (
            await db.execute(
                select(TruckCost).where(
                    TruckCost.carrier_id == carrier_id,
                    TruckCost.load_id.is_(None),
                    TruckCost.starts_on <= e,
                    or_(TruckCost.ends_on.is_(None), TruckCost.ends_on >= s),
                )
            )
        )
        .scalars()
        .all()
    ):
        amount = cost_in_period(
            amount=float(c.amount),
            repeats=c.repeats,
            starts_on=c.starts_on,
            ends_on=c.ends_on,
            start=s,
            end=e,
        )
        costs.append(
            CostRow(
                truck_id=str(c.truck_id) if c.truck_id else None, category=c.category, amount=amount
            )
        )
    for m in (
        (
            await db.execute(
                select(MaintenanceRecord).where(
                    MaintenanceRecord.carrier_id == carrier_id,
                    MaintenanceRecord.cost.is_not(None),
                    MaintenanceRecord.performed_on >= s,
                    MaintenanceRecord.performed_on <= e,
                )
            )
        )
        .scalars()
        .all()
    ):
        # A trailer's service is a fleet cost: trailers move between trucks.
        costs.append(
            CostRow(
                truck_id=str(m.truck_id) if m.truck_id else None,
                category="maintenance",
                amount=float(m.cost or 0),
            )
        )

    # Fleet-card fuel: taken back from the driver on their statement (reported
    # alongside), or paid by the carrier for a driver whose fuel doesn't come
    # out of their pay (a cost). Fuel with no driver is reported as before.
    fuel: dict[str | None, float] = defaultdict(float)
    fuel_cost: dict[str | None, float] = defaultdict(float)
    for truck_id, fuel_driver_id, amount in (
        await db.execute(
            select(
                FuelTransaction.truck_id, FuelTransaction.driver_id, FuelTransaction.amount
            ).where(
                FuelTransaction.carrier_id == carrier_id,
                FuelTransaction.fleet_card.is_(True),
                FuelTransaction.transacted_at >= _naive(s),
                FuelTransaction.transacted_at <= _naive(e, end=True),
            )
        )
    ).all():
        key = str(truck_id) if truck_id else None
        fd = drivers.get(fuel_driver_id) if fuel_driver_id else None
        if fd is not None and not fuel_comes_from_pay(fd.pay_type, fd.fuel_from_pay):
            fuel_cost[key] += float(amount or 0)
        else:
            fuel[key] += float(amount or 0)

    # Salaried drivers: the days of their weekly salary that fall in the period,
    # from the day they were added until the day they were removed.
    truck_count: dict[str, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    for r in rows:
        if r.in_period and r.driver_id and r.truck_id:
            truck_count[r.driver_id][r.truck_id] += 1
    salaries: list[SalaryRow] = []
    for d in drivers.values():
        if d.pay_type != "salary" or d.pay_rate is None:
            continue
        amount = cost_in_period(
            amount=float(d.pay_rate),
            repeats="weekly",
            starts_on=d.created_at.date() if d.created_at else s,
            ends_on=d.archived_at.date() if d.archived_at else None,
            start=s,
            end=e,
        )
        if amount <= 0:
            continue
        counts = truck_count.get(str(d.id), {})
        salaries.append(
            SalaryRow(
                driver_id=str(d.id),
                driver_name=d.full_name,
                truck_id=max(counts, key=lambda t: counts[t]) if counts else None,
                amount=amount,
            )
        )

    touched = (
        {c.truck_id for c in costs if c.truck_id and c.amount > 0}
        | {t for t in fuel if t}
        | {t for t in fuel_cost if t}
        | {sal.truck_id for sal in salaries if sal.truck_id}
    )
    report = build_report(
        loads=rows,
        weekly_deductions=weekly,
        costs=costs,
        fuel_by_truck=dict(fuel),
        fuel_cost_by_truck=dict(fuel_cost),
        salaries=salaries,
        trucks={str(k): v for k, v in trucks.items() if str(k) in touched}
        | {r.truck_id: r.truck_unit or "" for r in rows if r.truck_id and r.in_period},
    )
    report["period"] = {"start": s.isoformat(), "end": e.isoformat()}
    return report


# --------------------------------------------------------------------------- #
# Truck costs                                                                  #
# --------------------------------------------------------------------------- #


class CostIn(BaseModel):
    category: str
    amount: Any
    starts_on: str
    repeats: str = "once"
    ends_on: str | None = None
    truck_id: str | None = None
    load_id: str | None = None
    label: str | None = None
    vendor: str | None = None
    notes: str | None = None


class CostPatch(BaseModel):
    category: str | None = None
    amount: Any = None
    starts_on: str | None = None
    repeats: str | None = None
    ends_on: str | None = None
    truck_id: str | None = None
    load_id: str | None = None
    label: str | None = None
    vendor: str | None = None
    notes: str | None = None


def _category(value: str | None) -> str:
    if value not in TRUCK_COST_CATEGORIES:
        raise HTTPException(status_code=400, detail="Pick what the cost was for.")
    return value


def _repeats(value: str | None) -> str:
    if value not in REPEATS:
        raise HTTPException(status_code=400, detail="Pick once, every week or every month.")
    return value


def _check_cost(c: TruckCost) -> None:
    if c.repeats == "once":
        c.ends_on = None
    elif c.ends_on is not None and c.ends_on < c.starts_on:
        raise HTTPException(status_code=400, detail="The end date is before the start date.")
    if c.load_id is not None and c.repeats != "once":
        raise HTTPException(status_code=400, detail="A cost for one load is paid once.")


def cost_out(
    c: TruckCost, units: dict[uuid.UUID, str], loads: dict[uuid.UUID, str | None]
) -> dict[str, Any]:
    return {
        "id": str(c.id),
        "category": c.category,
        "label": c.label,
        "amount": float(c.amount),
        "repeats": c.repeats,
        "starts_on": c.starts_on.isoformat(),
        "ends_on": c.ends_on.isoformat() if c.ends_on else None,
        "truck_id": str(c.truck_id) if c.truck_id else None,
        "truck_unit": units.get(c.truck_id) if c.truck_id else None,
        "load_id": str(c.load_id) if c.load_id else None,
        "load_number": loads.get(c.load_id) if c.load_id else None,
        "vendor": c.vendor,
        "notes": c.notes,
        "created_at": c.created_at.isoformat() if c.created_at else None,
    }


async def _cost_names(
    db: AsyncSession, carrier_id: uuid.UUID, rows: list[TruckCost]
) -> tuple[dict[uuid.UUID, str], dict[uuid.UUID, str | None]]:
    truck_ids = {c.truck_id for c in rows if c.truck_id}
    load_ids = {c.load_id for c in rows if c.load_id}
    units: dict[uuid.UUID, str] = {}
    loads: dict[uuid.UUID, str | None] = {}
    if truck_ids:
        units = dict(
            (
                await db.execute(
                    select(Truck.id, Truck.unit_number).where(
                        Truck.carrier_id == carrier_id, Truck.id.in_(truck_ids)
                    )
                )
            ).all()
        )
    if load_ids:
        loads = dict(
            (
                await db.execute(
                    select(Load.id, Load.load_number).where(
                        Load.carrier_id == carrier_id, Load.id.in_(load_ids)
                    )
                )
            ).all()
        )
    return units, loads


async def _get_cost(db: AsyncSession, carrier_id: uuid.UUID, cost_id: str) -> TruckCost:
    row = (
        await db.execute(
            select(TruckCost).where(
                TruckCost.id == _uuid(cost_id, "cost id"), TruckCost.carrier_id == carrier_id
            )
        )
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="Cost not found")
    return row


@router.get("/truck-costs")
async def list_costs(
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
    start: str | None = Query(None),
    end: str | None = Query(None),
    truck_id: str | None = Query(None),
) -> dict[str, Any]:
    """Costs that fall in the period (all of them when no period is given), newest first.

    `in_period` on each row is the part of the cost that lands in the period:
    a monthly truck payment shows one month in a month-long period.
    """
    _, carrier_id = current
    q = select(TruckCost).where(TruckCost.carrier_id == carrier_id)
    s = _day(start, "Start date")
    e = _day(end, "End date")
    if s and e and e < s:
        raise HTTPException(status_code=400, detail="The end date is before the start date.")
    if e:
        q = q.where(TruckCost.starts_on <= e)
    if s:
        q = q.where(
            or_(
                and_(TruckCost.repeats == "once", TruckCost.starts_on >= s),
                and_(
                    TruckCost.repeats != "once",
                    or_(TruckCost.ends_on.is_(None), TruckCost.ends_on >= s),
                ),
            )
        )
    if truck_id:
        q = q.where(TruckCost.truck_id == _uuid(truck_id, "truck id"))
    rows = list(
        (
            await db.execute(
                q.order_by(TruckCost.starts_on.desc(), TruckCost.created_at.desc()).limit(1000)
            )
        )
        .scalars()
        .all()
    )
    units, loads = await _cost_names(db, carrier_id, rows)
    out = []
    for c in rows:
        item = cost_out(c, units, loads)
        if s and e:
            item["in_period"] = cost_in_period(
                amount=float(c.amount),
                repeats=c.repeats,
                starts_on=c.starts_on,
                ends_on=c.ends_on,
                start=s,
                end=e,
            )
        out.append(item)
    return {"costs": out, "total": round(sum(i.get("in_period", i["amount"]) for i in out), 2)}


@router.post("/truck-costs", status_code=201)
async def create_cost(
    body: CostIn, current: ActiveSubscription, db: AsyncSession = Depends(get_db)
) -> dict[str, Any]:
    user, carrier_id = current
    truck = await _truck(db, carrier_id, body.truck_id)
    load = await _load(db, carrier_id, body.load_id)
    if load is not None and truck is None and load.assigned_truck_id:
        truck_id = load.assigned_truck_id
    else:
        truck_id = truck.id if truck else None
    cost = TruckCost(
        carrier_id=carrier_id,
        truck_id=truck_id,
        load_id=load.id if load else None,
        category=_category(body.category),
        label=_text(body.label, "Description", limit=120),
        amount=_money(body.amount, "Amount"),
        repeats=_repeats(body.repeats or "once"),
        starts_on=_day(body.starts_on, "Date", required=True),
        ends_on=_day(body.ends_on, "End date"),
        vendor=_text(body.vendor, "Paid to", limit=120),
        notes=_text(body.notes, "Notes", limit=2000),
        created_by_user_id=user.id,
    )
    _check_cost(cost)
    db.add(cost)
    await db.flush()
    db.add(
        _audit(
            carrier_id,
            user,
            "truck_cost_created",
            "truck_cost",
            cost.id,
            {
                "category": cost.category,
                "amount": str(cost.amount),
                "repeats": cost.repeats,
            },
        )
    )
    await db.commit()
    await db.refresh(cost)
    units, loads = await _cost_names(db, carrier_id, [cost])
    return cost_out(cost, units, loads)


@router.patch("/truck-costs/{cost_id}")
async def update_cost(
    cost_id: str, body: CostPatch, current: ActiveSubscription, db: AsyncSession = Depends(get_db)
) -> dict[str, Any]:
    user, carrier_id = current
    cost = await _get_cost(db, carrier_id, cost_id)
    sent = body.model_fields_set
    before = {"amount": str(cost.amount), "category": cost.category, "repeats": cost.repeats}
    if "category" in sent:
        cost.category = _category(body.category)
    if "amount" in sent:
        cost.amount = _money(body.amount, "Amount")
    if "repeats" in sent:
        cost.repeats = _repeats(body.repeats)
    if "starts_on" in sent:
        cost.starts_on = _day(body.starts_on, "Date", required=True)  # type: ignore[assignment]
    if "ends_on" in sent:
        cost.ends_on = _day(body.ends_on, "End date")
    if "truck_id" in sent:
        truck = await _truck(db, carrier_id, body.truck_id)
        cost.truck_id = truck.id if truck else None
    if "load_id" in sent:
        load = await _load(db, carrier_id, body.load_id)
        cost.load_id = load.id if load else None
    if "label" in sent:
        cost.label = _text(body.label, "Description", limit=120)
    if "vendor" in sent:
        cost.vendor = _text(body.vendor, "Paid to", limit=120)
    if "notes" in sent:
        cost.notes = _text(body.notes, "Notes", limit=2000)
    _check_cost(cost)
    db.add(
        _audit(
            carrier_id,
            user,
            "truck_cost_updated",
            "truck_cost",
            cost.id,
            {
                "before": before,
                "changed": sorted(sent),
            },
        )
    )
    await db.commit()
    await db.refresh(cost)
    units, loads = await _cost_names(db, carrier_id, [cost])
    return cost_out(cost, units, loads)


@router.delete("/truck-costs/{cost_id}")
async def delete_cost(
    cost_id: str, current: ActiveSubscription, db: AsyncSession = Depends(get_db)
) -> dict[str, Any]:
    user, carrier_id = current
    cost = await _get_cost(db, carrier_id, cost_id)
    db.add(
        _audit(
            carrier_id,
            user,
            "truck_cost_deleted",
            "truck_cost",
            cost.id,
            {
                "category": cost.category,
                "amount": str(cost.amount),
                "repeats": cost.repeats,
                "starts_on": cost.starts_on.isoformat(),
                "truck_id": str(cost.truck_id) if cost.truck_id else None,
            },
        )
    )
    await db.delete(cost)
    await db.commit()
    return {"status": "deleted", "id": cost_id}


# --------------------------------------------------------------------------- #
# Maintenance log                                                              #
# --------------------------------------------------------------------------- #


class ServiceIn(BaseModel):
    service: str
    performed_on: str
    truck_id: str | None = None
    trailer_id: str | None = None
    label: str | None = None
    odometer_miles: Any = None
    cost: Any = None
    vendor: str | None = None
    notes: str | None = None
    next_due_on: str | None = None
    next_due_miles: Any = None


class ServicePatch(BaseModel):
    service: str | None = None
    performed_on: str | None = None
    truck_id: str | None = None
    trailer_id: str | None = None
    label: str | None = None
    odometer_miles: Any = None
    cost: Any = None
    vendor: str | None = None
    notes: str | None = None
    next_due_on: str | None = None
    next_due_miles: Any = None


def _service(value: str | None) -> str:
    if value not in MAINTENANCE_SERVICES:
        raise HTTPException(status_code=400, detail="Pick what service was done.")
    return value


def _check_service(r: MaintenanceRecord) -> None:
    if (r.truck_id is None) == (r.trailer_id is None):
        raise HTTPException(status_code=400, detail="Pick one truck or one trailer.")
    if r.next_due_on is not None and r.next_due_on < r.performed_on:
        raise HTTPException(
            status_code=400, detail="The next service is due before this one was done."
        )
    if (
        r.next_due_miles is not None
        and r.odometer_miles is not None
        and r.next_due_miles <= r.odometer_miles
    ):
        raise HTTPException(
            status_code=400, detail="Next service miles should be more than the odometer now."
        )


def service_out(
    r: MaintenanceRecord, trucks: dict[uuid.UUID, str], trailers: dict[uuid.UUID, str]
) -> dict[str, Any]:
    return {
        "id": str(r.id),
        "service": r.service,
        "label": r.label,
        "performed_on": r.performed_on.isoformat(),
        "truck_id": str(r.truck_id) if r.truck_id else None,
        "truck_unit": trucks.get(r.truck_id) if r.truck_id else None,
        "trailer_id": str(r.trailer_id) if r.trailer_id else None,
        "trailer_unit": trailers.get(r.trailer_id) if r.trailer_id else None,
        "odometer_miles": r.odometer_miles,
        "cost": _num(r.cost),
        "vendor": r.vendor,
        "notes": r.notes,
        "next_due_on": r.next_due_on.isoformat() if r.next_due_on else None,
        "next_due_miles": r.next_due_miles,
        "created_at": r.created_at.isoformat() if r.created_at else None,
    }


async def _unit_names(
    db: AsyncSession, carrier_id: uuid.UUID
) -> tuple[dict[uuid.UUID, str], dict[uuid.UUID, str]]:
    trucks = dict(
        (
            await db.execute(
                select(Truck.id, Truck.unit_number).where(Truck.carrier_id == carrier_id)
            )
        ).all()
    )
    trailers = dict(
        (
            await db.execute(
                select(Trailer.id, Trailer.unit_number).where(Trailer.carrier_id == carrier_id)
            )
        ).all()
    )
    return trucks, trailers


async def _get_service(
    db: AsyncSession, carrier_id: uuid.UUID, record_id: str
) -> MaintenanceRecord:
    row = (
        await db.execute(
            select(MaintenanceRecord).where(
                MaintenanceRecord.id == _uuid(record_id, "service id"),
                MaintenanceRecord.carrier_id == carrier_id,
            )
        )
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="Service record not found")
    return row


@router.get("/maintenance")
async def list_services(
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
    truck_id: str | None = Query(None),
    trailer_id: str | None = Query(None),
) -> dict[str, Any]:
    _, carrier_id = current
    q = select(MaintenanceRecord).where(MaintenanceRecord.carrier_id == carrier_id)
    if truck_id:
        q = q.where(MaintenanceRecord.truck_id == _uuid(truck_id, "truck id"))
    if trailer_id:
        q = q.where(MaintenanceRecord.trailer_id == _uuid(trailer_id, "trailer id"))
    rows = (
        (
            await db.execute(
                q.order_by(
                    MaintenanceRecord.performed_on.desc(), MaintenanceRecord.created_at.desc()
                ).limit(1000)
            )
        )
        .scalars()
        .all()
    )
    trucks, trailers = await _unit_names(db, carrier_id)
    return {"records": [service_out(r, trucks, trailers) for r in rows]}


@router.post("/maintenance", status_code=201)
async def create_service(
    body: ServiceIn, current: ActiveSubscription, db: AsyncSession = Depends(get_db)
) -> dict[str, Any]:
    user, carrier_id = current
    truck = await _truck(db, carrier_id, body.truck_id)
    trailer = await _trailer(db, carrier_id, body.trailer_id)
    rec = MaintenanceRecord(
        carrier_id=carrier_id,
        truck_id=truck.id if truck else None,
        trailer_id=trailer.id if trailer else None,
        service=_service(body.service),
        label=_text(body.label, "Description", limit=120),
        performed_on=_day(body.performed_on, "Date done", required=True),
        odometer_miles=_miles(body.odometer_miles, "Odometer"),
        cost=None if body.cost in (None, "") else _money(body.cost, "Cost", allow_zero=True),
        vendor=_text(body.vendor, "Shop", limit=120),
        notes=_text(body.notes, "Notes", limit=2000),
        next_due_on=_day(body.next_due_on, "Next service date"),
        next_due_miles=_miles(body.next_due_miles, "Next service miles"),
        created_by_user_id=user.id,
    )
    _check_service(rec)
    db.add(rec)
    await db.flush()
    db.add(
        _audit(
            carrier_id,
            user,
            "maintenance_created",
            "maintenance",
            rec.id,
            {
                "service": rec.service,
                "unit": "truck" if rec.truck_id else "trailer",
                "cost": str(rec.cost) if rec.cost is not None else None,
            },
        )
    )
    await db.commit()
    await db.refresh(rec)
    trucks, trailers = await _unit_names(db, carrier_id)
    return service_out(rec, trucks, trailers)


@router.patch("/maintenance/{record_id}")
async def update_service(
    record_id: str,
    body: ServicePatch,
    current: ActiveSubscription,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    user, carrier_id = current
    rec = await _get_service(db, carrier_id, record_id)
    sent = body.model_fields_set
    if "service" in sent:
        rec.service = _service(body.service)
    if "performed_on" in sent:
        rec.performed_on = _day(body.performed_on, "Date done", required=True)  # type: ignore[assignment]
    if "truck_id" in sent or "trailer_id" in sent:
        truck = await _truck(db, carrier_id, body.truck_id) if "truck_id" in sent else None
        trailer = await _trailer(db, carrier_id, body.trailer_id) if "trailer_id" in sent else None
        if truck is not None:
            rec.truck_id, rec.trailer_id = truck.id, None
        elif trailer is not None:
            rec.truck_id, rec.trailer_id = None, trailer.id
        else:
            raise HTTPException(status_code=400, detail="Pick one truck or one trailer.")
    if "label" in sent:
        rec.label = _text(body.label, "Description", limit=120)
    if "odometer_miles" in sent:
        rec.odometer_miles = _miles(body.odometer_miles, "Odometer")
    if "cost" in sent:
        rec.cost = None if body.cost in (None, "") else _money(body.cost, "Cost", allow_zero=True)
    if "vendor" in sent:
        rec.vendor = _text(body.vendor, "Shop", limit=120)
    if "notes" in sent:
        rec.notes = _text(body.notes, "Notes", limit=2000)
    if "next_due_on" in sent:
        rec.next_due_on = _day(body.next_due_on, "Next service date")
    if "next_due_miles" in sent:
        rec.next_due_miles = _miles(body.next_due_miles, "Next service miles")
    _check_service(rec)
    db.add(
        _audit(
            carrier_id,
            user,
            "maintenance_updated",
            "maintenance",
            rec.id,
            {"changed": sorted(sent)},
        )
    )
    await db.commit()
    await db.refresh(rec)
    trucks, trailers = await _unit_names(db, carrier_id)
    return service_out(rec, trucks, trailers)


@router.delete("/maintenance/{record_id}")
async def delete_service(
    record_id: str, current: ActiveSubscription, db: AsyncSession = Depends(get_db)
) -> dict[str, Any]:
    user, carrier_id = current
    rec = await _get_service(db, carrier_id, record_id)
    db.add(
        _audit(
            carrier_id,
            user,
            "maintenance_deleted",
            "maintenance",
            rec.id,
            {
                "service": rec.service,
                "performed_on": rec.performed_on.isoformat(),
                "cost": str(rec.cost) if rec.cost is not None else None,
            },
        )
    )
    await db.delete(rec)
    await db.commit()
    return {"status": "deleted", "id": record_id}


# --------------------------------------------------------------------------- #
# Renewals                                                                     #
# --------------------------------------------------------------------------- #


async def collect_renewals(db: AsyncSession, carrier: Carrier) -> list[Renewal]:
    """Every renewal date the carrier keeps, for active drivers, trucks and trailers."""
    cid = carrier.id
    out: list[Renewal] = []
    for d in (
        (
            await db.execute(
                select(Driver).where(Driver.carrier_id == cid, Driver.archived_at.is_(None))
            )
        )
        .scalars()
        .all()
    ):
        out.append(Renewal("cdl", "driver", str(d.id), d.full_name, d.cdl_expiry))
        out.append(Renewal("medical_card", "driver", str(d.id), d.full_name, d.medical_card_expiry))
    for t in (
        (
            await db.execute(
                select(Truck).where(Truck.carrier_id == cid, Truck.archived_at.is_(None))
            )
        )
        .scalars()
        .all()
    ):
        out.append(
            Renewal("registration_truck", "truck", str(t.id), t.unit_number, t.registration_expiry)
        )
        out.append(Renewal("inspection_truck", "truck", str(t.id), t.unit_number, t.inspection_due))
    for tl in (
        (
            await db.execute(
                select(Trailer).where(Trailer.carrier_id == cid, Trailer.archived_at.is_(None))
            )
        )
        .scalars()
        .all()
    ):
        out.append(
            Renewal(
                "registration_trailer",
                "trailer",
                str(tl.id),
                tl.unit_number,
                tl.registration_expiry,
            )
        )
        out.append(
            Renewal("inspection_trailer", "trailer", str(tl.id), tl.unit_number, tl.inspection_due)
        )
    out.append(Renewal("insurance", "carrier", str(cid), carrier.name, carrier.insurance_expiry))

    # The next service on each truck and trailer: the newest record of each
    # kind of service that names a next date.
    units, trailer_units = await _unit_names(db, cid)
    active_trucks = {
        t
        for (t,) in (
            await db.execute(
                select(Truck.id).where(Truck.carrier_id == cid, Truck.archived_at.is_(None))
            )
        ).all()
    }
    active_trailers = {
        t
        for (t,) in (
            await db.execute(
                select(Trailer.id).where(Trailer.carrier_id == cid, Trailer.archived_at.is_(None))
            )
        ).all()
    }
    latest: dict[tuple[str, str], MaintenanceRecord] = {}
    for r in (
        (
            await db.execute(
                select(MaintenanceRecord)
                .where(MaintenanceRecord.carrier_id == cid)
                .order_by(MaintenanceRecord.performed_on, MaintenanceRecord.created_at)
            )
        )
        .scalars()
        .all()
    ):
        unit = str(r.truck_id or r.trailer_id)
        latest[(unit, r.service)] = r  # oldest first, so the newest wins
    for r in latest.values():
        if r.next_due_on is None:
            continue
        if r.truck_id and r.truck_id in active_trucks:
            out.append(
                Renewal(
                    "maintenance",
                    "truck",
                    str(r.truck_id),
                    units.get(r.truck_id, ""),
                    r.next_due_on,
                    service=r.service,
                    record_id=str(r.id),
                )
            )
        elif r.trailer_id and r.trailer_id in active_trailers:
            out.append(
                Renewal(
                    "maintenance",
                    "trailer",
                    str(r.trailer_id),
                    trailer_units.get(r.trailer_id, ""),
                    r.next_due_on,
                    service=r.service,
                    record_id=str(r.id),
                )
            )
    return out


def renewal_items(renewals: list[Renewal], today: date) -> list[dict[str, Any]]:
    items = []
    for r in renewals:
        if r.due_on is None and r.kind not in MISSING_MATTERS:
            continue
        items.append(r.out(today))
    items.sort(key=sort_key)
    return items


@router.get("/renewals")
async def list_renewals(current: CurrentUser, db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    _, carrier_id = current
    carrier, today = await _carrier_today(db, carrier_id)
    items = renewal_items(await collect_renewals(db, carrier), today)
    counts = {
        k: sum(1 for i in items if i["state"] == k) for k in ("overdue", "soon", "missing", "later")
    }
    return {
        "today": today.isoformat(),
        "insurance_expiry": carrier.insurance_expiry.isoformat()
        if carrier.insurance_expiry
        else None,
        "counts": counts,
        "items": items,
    }


class InsuranceIn(BaseModel):
    insurance_expiry: str | None = None


@router.patch("/carrier/insurance")
async def set_insurance(
    body: InsuranceIn, current: ActiveSubscription, db: AsyncSession = Depends(get_db)
) -> dict[str, Any]:
    user, carrier_id = current
    carrier, _ = await _carrier_today(db, carrier_id)
    before = carrier.insurance_expiry
    carrier.insurance_expiry = _day(body.insurance_expiry, "Insurance expiry")
    db.add(
        _audit(
            carrier_id,
            user,
            "insurance_expiry_set",
            "carrier",
            carrier_id,
            {
                "before": before.isoformat() if before else None,
                "after": carrier.insurance_expiry.isoformat() if carrier.insurance_expiry else None,
            },
        )
    )
    await db.commit()
    return {
        "insurance_expiry": carrier.insurance_expiry.isoformat()
        if carrier.insurance_expiry
        else None
    }
