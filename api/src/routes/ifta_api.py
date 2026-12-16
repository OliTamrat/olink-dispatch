"""IFTA (International Fuel Tax Agreement) quarterly filing API.

Endpoints:
  GET  /operator/ifta/calculate     — compute per-state breakdown for a quarter
  POST /operator/ifta/returns       — save/file a quarterly return
  GET  /operator/ifta/returns       — list all returns
  GET  /operator/ifta/returns/{id}  — detail with line items
"""

import uuid
from datetime import date
from decimal import Decimal
from typing import Any

import structlog
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.deps import CurrentUser
from src.db.models import (
    Driver,
    DriverStateMileage,
    FuelTransaction,
    IftaReturn,
    IftaTaxRate,
    Truck,
)
from src.db.session import get_db
from src.utils.time import utcnow

log = structlog.get_logger()

router = APIRouter()


# ── Quarter helpers ──

def _current_quarter() -> str:
    today = date.today()
    q = (today.month - 1) // 3 + 1
    return f"{today.year}-Q{q}"


def _quarter_date_range(quarter: str) -> tuple[date, date]:
    """Return (start, end) dates for a quarter like '2026-Q2'."""
    year, q = int(quarter[:4]), int(quarter[-1])
    start_month = (q - 1) * 3 + 1
    start = date(year, start_month, 1)
    if q == 4:
        end = date(year + 1, 1, 1)
    else:
        end = date(year, start_month + 3, 1)
    return start, end


def _quarter_deadline(quarter: str) -> str:
    """Filing deadline for a quarter."""
    year, q = int(quarter[:4]), int(quarter[-1])
    deadlines = {1: f"{year}-04-30", 2: f"{year}-07-31", 3: f"{year}-10-31", 4: f"{year + 1}-01-31"}
    return deadlines[q]


# ── Pydantic schemas ──

class StateLineItem(BaseModel):
    state: str
    miles: float
    gallons_consumed: float
    gallons_purchased: float
    net_taxable_gallons: float
    tax_rate: float
    surcharge: float
    tax_due: float


class IftaReadiness(BaseModel):
    """Whether the inputs exist to trust the numbers above.

    A quarter with no mileage and no published rates still computes cleanly and
    returns $0 due. That is not a filing — it is an empty form, and filing it
    would misreport. Callers must surface `blockers` rather than the total.
    """

    complete: bool
    has_mileage: bool
    has_fuel: bool
    states_missing_rates: list[str]
    blockers: list[str]


class IftaCalculation(BaseModel):
    quarter: str
    deadline: str
    total_miles: float
    total_gallons: float
    fleet_mpg: float
    net_tax_due: float
    states: list[StateLineItem]
    readiness: IftaReadiness


class ReturnOut(BaseModel):
    id: str
    quarter: str
    status: str
    total_miles: float
    total_gallons: float
    fleet_mpg: float
    net_tax_due: float
    line_items: list[dict[str, Any]]
    created_at: str
    filed_at: str | None


class ReturnCreate(BaseModel):
    quarter: str
    status: str = "draft"  # draft or filed


# ── Routes ──

@router.get("/ifta/calculate", response_model=IftaCalculation)
async def calculate_ifta(
    current: CurrentUser,
    quarter: str = Query(default=None, description="e.g. 2026-Q2"),
    db: AsyncSession = Depends(get_db),
) -> IftaCalculation:
    """Calculate IFTA per-state breakdown for a quarter."""
    user, carrier_id = current
    q = quarter or _current_quarter()
    start, end = _quarter_date_range(q)

    # 1. Get miles per state from driver_state_mileage
    miles_q = await db.execute(
        select(DriverStateMileage.state, func.sum(DriverStateMileage.miles))
        .where(
            DriverStateMileage.carrier_id == carrier_id,
            DriverStateMileage.quarter == q,
        )
        .group_by(DriverStateMileage.state)
    )
    miles_by_state: dict[str, float] = {row[0]: float(row[1]) for row in miles_q.all()}

    # 2. Get fuel purchased per state from fuel_transactions
    fuel_q = await db.execute(
        select(FuelTransaction.location_state, func.sum(FuelTransaction.gallons))
        .where(
            FuelTransaction.carrier_id == carrier_id,
            FuelTransaction.transacted_at >= start,
            FuelTransaction.transacted_at < end,
            FuelTransaction.location_state.isnot(None),
            FuelTransaction.gallons.isnot(None),
        )
        .group_by(FuelTransaction.location_state)
    )
    fuel_by_state: dict[str, float] = {row[0]: float(row[1]) for row in fuel_q.all()}

    # 3. Get tax rates for this quarter
    rates_q = await db.execute(
        select(IftaTaxRate).where(IftaTaxRate.quarter == q)
    )
    rates: dict[str, tuple[float, float]] = {}
    for r in rates_q.scalars().all():
        rates[r.state] = (float(r.diesel_rate), float(r.surcharge))

    # 4. Calculate
    all_states = set(list(miles_by_state.keys()) + list(fuel_by_state.keys()))
    total_miles = sum(miles_by_state.values())
    total_gallons = sum(fuel_by_state.values())
    fleet_mpg = round(total_miles / total_gallons, 2) if total_gallons > 0 else 0

    line_items: list[StateLineItem] = []
    net_tax_total = 0.0

    for state in sorted(all_states):
        st_miles = miles_by_state.get(state, 0)
        gal_consumed = round(st_miles / fleet_mpg, 3) if fleet_mpg > 0 else 0
        gal_purchased = fuel_by_state.get(state, 0)
        net_taxable = round(gal_consumed - gal_purchased, 3)
        rate, surcharge = rates.get(state, (0, 0))
        tax_due = round(net_taxable * (rate + surcharge), 2)
        net_tax_total += tax_due

        line_items.append(StateLineItem(
            state=state,
            miles=round(st_miles, 2),
            gallons_consumed=round(gal_consumed, 3),
            gallons_purchased=round(gal_purchased, 3),
            net_taxable_gallons=round(net_taxable, 3),
            tax_rate=rate,
            surcharge=surcharge,
            tax_due=tax_due,
        ))

    # A clean $0 is indistinguishable from a correct $0 unless the gaps are
    # named, so say exactly which inputs are missing.
    missing_rates = sorted(st for st in all_states if st not in rates)
    blockers: list[str] = []
    if not miles_by_state:
        blockers.append(
            f"No state mileage recorded for {q}. Miles per state drive the whole "
            f"calculation — without them every line reads zero."
        )
    if not fuel_by_state:
        blockers.append(
            f"No fuel purchases with a state recorded for {q}."
        )
    if missing_rates:
        blockers.append(
            "No published tax rate on file for: "
            + ", ".join(missing_rates)
            + f". Enter the {q} rates from iftach.org before filing."
        )

    readiness = IftaReadiness(
        complete=not blockers,
        has_mileage=bool(miles_by_state),
        has_fuel=bool(fuel_by_state),
        states_missing_rates=missing_rates,
        blockers=blockers,
    )

    return IftaCalculation(
        quarter=q,
        deadline=_quarter_deadline(q),
        total_miles=round(total_miles, 2),
        total_gallons=round(total_gallons, 3),
        fleet_mpg=fleet_mpg,
        net_tax_due=round(net_tax_total, 2),
        states=line_items,
        readiness=readiness,
    )


@router.post("/ifta/returns", response_model=ReturnOut)
async def create_return(
    body: ReturnCreate,
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> ReturnOut:
    """Save or file a quarterly IFTA return (runs calculation automatically)."""
    user, carrier_id = current

    # Run calculation first
    calc = await calculate_ifta(current=current, quarter=body.quarter, db=db)

    # Upsert return
    existing_q = await db.execute(
        select(IftaReturn).where(
            IftaReturn.carrier_id == carrier_id,
            IftaReturn.quarter == body.quarter,
        )
    )
    existing = existing_q.scalar_one_or_none()

    items = [s.model_dump() for s in calc.states]

    # Filing is a legal declaration. A quarter with no mileage or no published
    # rates computes to $0 and would submit cleanly, so refuse rather than let
    # an empty form go out under the carrier's name.
    if body.status == "filed" and not calc.readiness.complete:
        raise HTTPException(
            status_code=400,
            detail=(
                "Cannot file an incomplete return: "
                + " ".join(calc.readiness.blockers)
            ),
        )

    if existing:
        existing.status = body.status
        existing.total_miles = Decimal(str(calc.total_miles))
        existing.total_gallons = Decimal(str(calc.total_gallons))
        existing.fleet_mpg = Decimal(str(calc.fleet_mpg))
        existing.net_tax_due = Decimal(str(calc.net_tax_due))
        existing.line_items = items
        if body.status == "filed":
            existing.filed_at = utcnow()
        ret = existing
    else:
        ret = IftaReturn(
            carrier_id=carrier_id,
            quarter=body.quarter,
            status=body.status,
            total_miles=Decimal(str(calc.total_miles)),
            total_gallons=Decimal(str(calc.total_gallons)),
            fleet_mpg=Decimal(str(calc.fleet_mpg)),
            net_tax_due=Decimal(str(calc.net_tax_due)),
            line_items=items,
            filed_at=utcnow() if body.status == "filed" else None,
        )
        db.add(ret)

    await db.commit()
    await db.refresh(ret)

    return ReturnOut(
        id=str(ret.id),
        quarter=ret.quarter,
        status=ret.status,
        total_miles=float(ret.total_miles),
        total_gallons=float(ret.total_gallons),
        fleet_mpg=float(ret.fleet_mpg),
        net_tax_due=float(ret.net_tax_due),
        line_items=ret.line_items,
        created_at=ret.created_at.isoformat(),
        filed_at=ret.filed_at.isoformat() if ret.filed_at else None,
    )


@router.get("/ifta/returns", response_model=list[ReturnOut])
async def list_returns(
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> list[ReturnOut]:
    """List all IFTA returns for this carrier."""
    user, carrier_id = current
    result = await db.execute(
        select(IftaReturn)
        .where(IftaReturn.carrier_id == carrier_id)
        .order_by(IftaReturn.quarter.desc())
    )
    return [
        ReturnOut(
            id=str(r.id),
            quarter=r.quarter,
            status=r.status,
            total_miles=float(r.total_miles),
            total_gallons=float(r.total_gallons),
            fleet_mpg=float(r.fleet_mpg),
            net_tax_due=float(r.net_tax_due),
            line_items=r.line_items,
            created_at=r.created_at.isoformat(),
            filed_at=r.filed_at.isoformat() if r.filed_at else None,
        )
        for r in result.scalars().all()
    ]


@router.get("/ifta/returns/{return_id}", response_model=ReturnOut)
async def get_return(
    return_id: str,
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> ReturnOut:
    """Get a single IFTA return with full line items."""
    user, carrier_id = current
    result = await db.execute(
        select(IftaReturn).where(
            IftaReturn.id == uuid.UUID(return_id),
            IftaReturn.carrier_id == carrier_id,
        )
    )
    r = result.scalar_one_or_none()
    if not r:
        raise HTTPException(status_code=404, detail="IFTA return not found")

    return ReturnOut(
        id=str(r.id),
        quarter=r.quarter,
        status=r.status,
        total_miles=float(r.total_miles),
        total_gallons=float(r.total_gallons),
        fleet_mpg=float(r.fleet_mpg),
        net_tax_due=float(r.net_tax_due),
        line_items=r.line_items,
        created_at=r.created_at.isoformat(),
        filed_at=r.filed_at.isoformat() if r.filed_at else None,
    )


# ---------------------------------------------------------------------------
# Reference data — the inputs the calculation cannot invent
# ---------------------------------------------------------------------------


class TaxRateIn(BaseModel):
    quarter: str
    state: str
    diesel_rate: float
    surcharge: float = 0.0


@router.get("/ifta/tax-rates")
async def list_tax_rates(
    current: CurrentUser,
    quarter: str | None = None,
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    """Published per-state diesel rates on file, optionally for one quarter.

    Rates are set by each jurisdiction and published quarterly at iftach.org.
    They are reference data, not carrier data, so they are not tenant-scoped —
    but only an authenticated operator can read them.
    """
    _ = current
    stmt = select(IftaTaxRate)
    if quarter:
        stmt = stmt.where(IftaTaxRate.quarter == quarter)
    result = await db.execute(stmt.order_by(IftaTaxRate.quarter, IftaTaxRate.state))
    return [
        {
            "quarter": r.quarter,
            "state": r.state,
            "diesel_rate": float(r.diesel_rate),
            "surcharge": float(r.surcharge),
        }
        for r in result.scalars().all()
    ]


@router.put("/ifta/tax-rates")
async def upsert_tax_rate(
    body: TaxRateIn,
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Record a published rate for a state and quarter.

    Deliberately manual. These figures come from the jurisdictions and are wrong
    if guessed — a wrong rate produces a wrong tax filing — so nothing here
    derives or defaults them.
    """
    _ = current
    state = body.state.strip().upper()
    if len(state) != 2:
        raise HTTPException(status_code=400, detail="State must be a 2-letter code")
    if body.diesel_rate < 0 or body.surcharge < 0:
        raise HTTPException(status_code=400, detail="Rates cannot be negative")

    existing = await db.execute(
        select(IftaTaxRate).where(
            IftaTaxRate.quarter == body.quarter, IftaTaxRate.state == state
        )
    )
    row = existing.scalar_one_or_none()
    if row:
        row.diesel_rate = Decimal(str(body.diesel_rate))
        row.surcharge = Decimal(str(body.surcharge))
    else:
        row = IftaTaxRate(
            quarter=body.quarter,
            state=state,
            diesel_rate=Decimal(str(body.diesel_rate)),
            surcharge=Decimal(str(body.surcharge)),
        )
        db.add(row)
    await db.commit()
    log.info("ifta_rate_saved", quarter=body.quarter, state=state)
    return {"quarter": body.quarter, "state": state, "diesel_rate": body.diesel_rate,
            "surcharge": body.surcharge}


class StateMileageIn(BaseModel):
    driver_id: str
    quarter: str
    state: str
    miles: float
    truck_id: str | None = None


@router.get("/ifta/mileage")
async def list_state_mileage(
    current: CurrentUser,
    quarter: str | None = None,
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    """Per-driver, per-state miles recorded for a quarter."""
    _, carrier_id = current
    stmt = select(DriverStateMileage).where(DriverStateMileage.carrier_id == carrier_id)
    if quarter:
        stmt = stmt.where(DriverStateMileage.quarter == quarter)
    result = await db.execute(
        stmt.order_by(DriverStateMileage.quarter, DriverStateMileage.state)
    )
    return [
        {
            "id": str(r.id),
            "driver_id": str(r.driver_id),
            "quarter": r.quarter,
            "state": r.state,
            "miles": float(r.miles),
        }
        for r in result.scalars().all()
    ]


@router.put("/ifta/mileage")
async def upsert_state_mileage(
    body: StateMileageIn,
    current: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Record miles a driver ran in one state during a quarter.

    Nothing writes this table automatically yet. IFTA mileage is an auditable
    record, and deriving it from GPS breadcrumbs would produce an estimate that
    looks like a measurement, so it is entered rather than inferred until a
    trip-log source exists.
    """
    _, carrier_id = current
    state = body.state.strip().upper()
    if len(state) != 2:
        raise HTTPException(status_code=400, detail="State must be a 2-letter code")
    if body.miles < 0:
        raise HTTPException(status_code=400, detail="Miles cannot be negative")

    try:
        driver_uuid = uuid.UUID(body.driver_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid driver_id") from None

    owned = await db.execute(
        select(Driver.id).where(Driver.id == driver_uuid, Driver.carrier_id == carrier_id)
    )
    if not owned.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Driver not found")

    truck_uuid: uuid.UUID | None = None
    if body.truck_id:
        try:
            truck_uuid = uuid.UUID(body.truck_id)
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid truck_id") from None
        truck_owned = await db.execute(
            select(Truck.id).where(Truck.id == truck_uuid, Truck.carrier_id == carrier_id)
        )
        if not truck_owned.scalar_one_or_none():
            raise HTTPException(status_code=404, detail="Truck not found")

    existing = await db.execute(
        select(DriverStateMileage).where(
            DriverStateMileage.carrier_id == carrier_id,
            DriverStateMileage.driver_id == driver_uuid,
            DriverStateMileage.quarter == body.quarter,
            DriverStateMileage.state == state,
        )
    )
    row = existing.scalar_one_or_none()
    if row:
        row.miles = Decimal(str(round(body.miles, 2)))
    else:
        row = DriverStateMileage(
            carrier_id=carrier_id,
            driver_id=driver_uuid,
            truck_id=truck_uuid,
            quarter=body.quarter,
            state=state,
            miles=Decimal(str(round(body.miles, 2))),
        )
        db.add(row)
    await db.commit()
    log.info("ifta_mileage_saved", quarter=body.quarter, state=state)
    return {"driver_id": body.driver_id, "quarter": body.quarter, "state": state,
            "miles": round(body.miles, 2)}
