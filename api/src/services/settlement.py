"""Settlement arithmetic — pure, no I/O.

A settlement decides what a real person is paid, so none of it is generated.
Every figure here comes from carrier data the caller has already fetched: the
driver's own negotiated commission rate, their actual fleet-card fuel, and the
recurring charges the operator configured. This module only arranges them.

Order is fixed and deliberate: the dispatch fee comes off gross first, then
fuel, then every configured expense. What remains is the driver's net.

Drivers are paid one of four ways (`Driver.pay_type`, migration 0043):

  dispatch_fee   load pay minus the driver's own dispatch fee rate. The
                 owner-operator model, and every driver's pay before 0043.
  percent        a share of each load's pay (pay_rate is the percent).
  per_mile       loaded miles times pay_rate dollars a mile.
  salary         pay_rate dollars a week, prorated by day for other periods.

For the last three the driver's pay is worked out first and the deductions come
off it. Fleet-card fuel comes out of pay only where `fuel_comes_from_pay` says
so: by default for dispatch-fee drivers and never for the others, whose fuel
the carrier pays.
"""

from dataclasses import dataclass, field
from decimal import Decimal
from typing import Any

__all__ = [
    "PAY_TYPES",
    "SettlementBreakdown",
    "build_breakdown",
    "fuel_comes_from_pay",
    "load_pay",
    "pay_label",
    "resolve_recurring",
]

PAY_TYPES = ("dispatch_fee", "percent", "per_mile", "salary")


def fuel_comes_from_pay(pay_type: str | None, fuel_from_pay: bool | None) -> bool:
    """Does fleet-card fuel come out of this driver's pay?

    The owner's own choice wins. Without one, a dispatch-fee driver (an
    owner-operator) pays their fuel back and a company driver does not.
    """
    if fuel_from_pay is not None:
        return bool(fuel_from_pay)
    return (pay_type or "dispatch_fee") == "dispatch_fee"


def load_pay(
    pay_type: str | None, pay_rate: Decimal | float | None, rate: float, miles: int | None
) -> float:
    """What one load pays the driver, before fuel and deductions.

    A dispatch-fee driver earns the load's pay (the fee is a deduction). A
    salaried driver earns nothing per load. With no rate on file the load pays
    nothing, and build_breakdown warns about it.
    """
    kind = pay_type or "dispatch_fee"
    if kind == "dispatch_fee":
        return round(float(rate or 0), 2)
    if kind == "salary" or pay_rate is None:
        return 0.0
    if kind == "percent":
        return round(float(rate or 0) * float(pay_rate) / 100, 2)
    if kind == "per_mile":
        return round((miles or 0) * float(pay_rate), 2)
    return 0.0


def pay_label(pay_type: str | None, pay_rate: Decimal | float | None) -> str | None:
    """A short plain description of how the driver is paid, for statements."""
    kind = pay_type or "dispatch_fee"
    if kind == "dispatch_fee" or pay_rate is None:
        return None
    r = float(pay_rate)
    if kind == "percent":
        return f"{r:.4g}% of load pay"
    if kind == "per_mile":
        return f"${r:,.2f} a mile"
    if kind == "salary":
        return f"${r:,.2f} a week"
    return None


@dataclass
class SettlementBreakdown:
    deductions: list[dict[str, Any]] = field(default_factory=list)
    dispatch_fee: float = 0.0
    dispatch_fee_rate: float | None = None
    total_expenses: float = 0.0
    net_pay: float = 0.0
    warnings: list[str] = field(default_factory=list)
    # What the driver earned before fuel and deductions. For a dispatch-fee
    # driver it is the loads' pay (the fee is one of the deductions).
    pay: float = 0.0
    pay_type: str = "dispatch_fee"
    pay_rate: float | None = None
    fuel_deducted: bool = True


def resolve_recurring(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Collapse carrier-wide and driver-specific recurring charges.

    A driver-specific row replaces the carrier-wide row sharing its label, so an
    individual can be put on a different trailer rent without duplicating the
    line. Comparison is case-insensitive on the trimmed label.

    Each row is a dict with at least ``label``, ``amount`` and ``driver_id``.
    Returns them sorted by label so a settlement reads the same way every time.
    """
    by_label: dict[str, dict[str, Any]] = {}
    for row in rows:
        key = str(row.get("label", "")).strip().lower()
        if not key:
            continue
        # Driver-specific wins over carrier-wide; otherwise first one seen.
        if key not in by_label or row.get("driver_id") is not None:
            by_label[key] = row
    return sorted(by_label.values(), key=lambda r: str(r["label"]).lower())


def build_breakdown(
    *,
    gross: float,
    commission_rate: Decimal | float | None,
    fuel_total: float = 0.0,
    fuel_count: int = 0,
    fuel_gallons: float = 0.0,
    recurring: list[dict[str, Any]] | None = None,
    pay_type: str | None = "dispatch_fee",
    pay_rate: Decimal | float | None = None,
    loads: list[tuple[float, int | None]] | None = None,
    period_days: int = 7,
    fuel_from_pay: bool | None = None,
) -> SettlementBreakdown:
    """Assemble the deduction waterfall and the resulting net pay.

    ``commission_rate`` is a percentage (9 means 9%). When it is None the driver
    has no rate on file: no fee is charged and a warning is raised, rather than
    silently applying someone else's percentage. Dispatch rates differ per driver
    by seniority and experience, so there is no safe default to fall back on.

    For a driver paid a percent, by the mile or a salary, ``loads`` is each
    load's (pay, miles) and ``pay`` is worked out from it; ``gross`` is then
    only the loads' total. A missing pay rate pays nothing and warns, for the
    same reason a missing fee rate charges nothing.
    """
    kind = pay_type or "dispatch_fee"
    if kind != "dispatch_fee":
        return _company_breakdown(
            kind=kind,
            gross=gross,
            pay_rate=pay_rate,
            loads=loads,
            period_days=period_days,
            fuel_total=fuel_total,
            fuel_count=fuel_count,
            fuel_gallons=fuel_gallons,
            recurring=recurring,
            fuel_from_pay=fuel_from_pay,
        )

    out = SettlementBreakdown()
    out.pay = round(gross, 2)
    expenses = list(recurring or [])
    take_fuel = fuel_comes_from_pay(kind, fuel_from_pay)
    if not take_fuel:
        out.fuel_deducted = False

    # --- dispatch fee, off gross, first ---
    if commission_rate is None:
        out.warnings.append(
            "No dispatch fee rate is set for this driver, so no fee was applied. "
            "Set their commission rate to charge one."
        )
    else:
        rate = float(commission_rate)
        out.dispatch_fee_rate = rate
        out.dispatch_fee = round(gross * rate / 100, 2)
        if out.dispatch_fee > 0:
            out.deductions.append(
                {
                    "id": "dispatch_fee",
                    "label": f"Dispatch Fee ({rate:.4g}% of gross)",
                    "amount": out.dispatch_fee,
                }
            )

    # --- actual fleet-card fuel ---
    fuel_taken = _add_fuel(out, take_fuel, fuel_total, fuel_count, fuel_gallons)

    # --- configured recurring expenses ---
    out.deductions.extend(expenses)
    if not expenses:
        out.warnings.append(
            "No recurring deductions are configured for this carrier, so none "
            "were applied beyond the dispatch fee and fuel."
        )

    out.total_expenses = round(sum(float(e["amount"]) for e in expenses), 2)
    out.net_pay = round(gross - out.dispatch_fee - fuel_taken - out.total_expenses, 2)
    return out


def _add_fuel(
    out: SettlementBreakdown, take: bool, fuel_total: float, count: int, gallons: float
) -> float:
    """Add the fleet-card fuel line when fuel comes out of pay. Returns what was taken."""
    if not take or fuel_total <= 0:
        return 0.0
    out.deductions.append(
        {
            "id": "fuel_actual",
            "label": f"Fuel — fleet card ({count} purchase(s), {gallons:,.1f} gal)",
            "amount": fuel_total,
        }
    )
    return fuel_total


def _company_breakdown(
    *,
    kind: str,
    gross: float,
    pay_rate: Decimal | float | None,
    loads: list[tuple[float, int | None]] | None,
    period_days: int,
    fuel_total: float,
    fuel_count: int,
    fuel_gallons: float,
    recurring: list[dict[str, Any]] | None,
    fuel_from_pay: bool | None,
) -> SettlementBreakdown:
    """Percent, per-mile and salaried drivers: pay first, then deductions."""
    out = SettlementBreakdown(pay_type=kind)
    out.pay_rate = float(pay_rate) if pay_rate is not None else None
    expenses = list(recurring or [])
    rows = loads if loads is not None else [(gross, None)]

    if pay_rate is None:
        out.warnings.append(
            "No pay rate is set for this driver, so their pay is $0. "
            "Set their pay rate to pay them."
        )
    elif kind == "salary":
        days = max(period_days, 0)
        weekly = float(pay_rate)
        out.pay = round(weekly if days == 7 else weekly * days / 7, 2)
    else:
        out.pay = round(sum(load_pay(kind, pay_rate, r, m) for r, m in rows), 2)
        if kind == "per_mile":
            no_miles = sum(1 for r, m in rows if not m)
            if no_miles and loads is not None:
                out.warnings.append(
                    f"{no_miles} load(s) have no miles, so they pay nothing by the mile. "
                    "Add the miles to pay for them."
                )

    take_fuel = fuel_comes_from_pay(kind, fuel_from_pay)
    out.fuel_deducted = take_fuel
    fuel_taken = _add_fuel(out, take_fuel, fuel_total, fuel_count, fuel_gallons)

    out.deductions.extend(expenses)
    out.total_expenses = round(sum(float(e["amount"]) for e in expenses), 2)
    out.net_pay = round(out.pay - fuel_taken - out.total_expenses, 2)
    return out
