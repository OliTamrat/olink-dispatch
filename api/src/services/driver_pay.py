"""The driver's own pay week, estimated the way the office will settle it.

Pure, no I/O. The figures use the same waterfall as a settlement
(services.settlement.build_breakdown): the driver's pay by their own pay type
(dispatch fee off gross, a percent, by the mile or a salary), fleet-card fuel
where it comes out of their pay, then the carrier's recurring deductions. The Pay tab's
hero number and its week-over-week line both come from here, so the app never
does pay arithmetic of its own and never assumes a fee rate.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Any

from src.services.settlement import build_breakdown

# Load statuses that count toward a week's pay: assigned and not cancelled.
PAYABLE_STATUSES = frozenset(
    {"dispatched", "at_pickup", "picked_up", "in_transit", "at_delivery", "delivered"}
)


def week_bounds(today: date) -> tuple[date, date]:
    """Monday..Sunday of the week containing `today`."""
    start = today - timedelta(days=today.weekday())
    return start, start + timedelta(days=6)


def naive_range(start: date, end: date) -> tuple[datetime, datetime]:
    """Whole days as naive datetimes — load times are stored without a zone."""
    return (
        datetime(start.year, start.month, start.day),
        datetime(end.year, end.month, end.day, 23, 59, 59),
    )


@dataclass
class PayLoad:
    id: str
    load_number: str | None
    pickup_location: str | None
    delivery_location: str | None
    pickup_time: datetime | None
    delivery_time: datetime | None
    rate: float
    miles: int | None
    status: str


def summarize_week(
    *,
    loads: list[PayLoad],
    fuel_amounts: list[tuple[float, float]],
    commission_rate: Decimal | float | None,
    recurring: list[dict[str, Any]],
    pay_type: str | None = "dispatch_fee",
    pay_rate: Decimal | float | None = None,
    fuel_from_pay: bool | None = None,
) -> dict[str, Any]:
    """One week's estimate. `fuel_amounts` is [(amount, gallons)] of fleet-card fuel.

    `gross` is what the driver earned before deductions: the loads' pay for a
    dispatch-fee driver, or their percent, miles or salary for a company driver.
    `fuel` is only the fuel taken out of their pay.
    """
    payable = [ld for ld in loads if ld.status in PAYABLE_STATUSES]
    fuel_total = round(sum(a for a, _ in fuel_amounts), 2)
    b = build_breakdown(
        gross=round(sum(ld.rate for ld in payable), 2),
        commission_rate=commission_rate,
        fuel_total=fuel_total,
        fuel_count=len(fuel_amounts),
        fuel_gallons=round(sum(g for _, g in fuel_amounts), 3),
        recurring=recurring,
        pay_type=pay_type,
        pay_rate=pay_rate,
        loads=[(ld.rate, ld.miles) for ld in payable],
        fuel_from_pay=fuel_from_pay,
    )
    fuel_taken = fuel_total if b.fuel_deducted else 0.0
    return {
        "gross": b.pay,
        "pay_type": b.pay_type,
        "pay_rate_missing": b.pay_type != "dispatch_fee" and b.pay_rate is None,
        "dispatch_fee": b.dispatch_fee,
        "dispatch_fee_rate": b.dispatch_fee_rate,
        "fuel": fuel_taken,
        "fuel_count": len(fuel_amounts) if b.fuel_deducted else 0,
        "other_deductions": b.total_expenses,
        "net": b.net_pay,
        "loads": len(payable),
        "delivered": sum(1 for ld in payable if ld.status == "delivered"),
        "miles": sum(ld.miles or 0 for ld in payable),
    }


def pay_summary(
    *,
    today: date,
    this_week: dict[str, Any],
    last_week: dict[str, Any],
    loads: list[PayLoad],
) -> dict[str, Any]:
    start, end = week_bounds(today)
    return {
        "week_start": start.isoformat(),
        "week_end": end.isoformat(),
        # Paid the Monday after the week closes.
        "pays_on": (end + timedelta(days=1)).isoformat(),
        "this_week": this_week,
        "last_week": last_week,
        "change": round(this_week["net"] - last_week["net"], 2),
        # Only a dispatch-fee driver has a fee rate to be missing.
        "fee_rate_missing": this_week.get("pay_type", "dispatch_fee") == "dispatch_fee"
        and this_week["dispatch_fee_rate"] is None,
        "pay_rate_missing": bool(this_week.get("pay_rate_missing")),
        "week_loads": [
            {
                "id": ld.id,
                "load_number": ld.load_number,
                "pickup_location": ld.pickup_location,
                "delivery_location": ld.delivery_location,
                "pickup_time": ld.pickup_time.isoformat() if ld.pickup_time else None,
                "delivery_time": ld.delivery_time.isoformat() if ld.delivery_time else None,
                "rate": ld.rate,
                "miles": ld.miles,
                "status": ld.status,
            }
            for ld in loads
            if ld.status in PAYABLE_STATUSES
        ],
    }
