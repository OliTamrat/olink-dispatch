"""Profit per load and per truck — pure, no I/O.

Every figure comes from what the carrier entered: load pay and charges, each
driver's own dispatch fee rate, the weekly deductions configured for drivers,
factoring fees on invoices, and the truck costs and service costs the owner
typed in. Nothing is estimated from industry averages.

How a load's profit is worked out, using the same pay rule as the pay
statements (services.settlement):

  revenue        what the load earns: load pay plus detention and any other
                 billed charge, or the truck-order-not-used fee on a cancelled
                 load. A lumper billed back to the broker is passed through,
                 so it is left out on both sides.
  driver pay     by the driver's pay type, as on their statement: load pay
                 minus their dispatch fee (no rate on file: no fee), their
                 percent of the load, or loaded miles times their rate. A
                 salaried driver's salary is not split over loads; it comes off
                 at the truck level for the days in the period, like a truck
                 payment.
  deductions     the weekly deductions taken back from the driver (trailer
                 rent and the like), shared across that driver's loads in the
                 week.
  factoring      the factoring company's fee on the load's invoice.
  load costs     costs the owner tied to this one load, such as tolls.

  profit = revenue - driver pay + deductions - factoring - load costs

Fleet-card fuel taken back from a driver on the pay statement does not change
what the carrier keeps; it is reported alongside (`fuel`), not subtracted.
Fleet-card fuel for a driver whose fuel the carrier pays (company drivers, by
default) is a real cost (`fuel_cost`) and is subtracted at the truck level.
Truck costs (payments, insurance, repairs, service) come off at the truck
level, not per load.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from typing import Any

from src.services.driver_pay import PAYABLE_STATUSES
from src.services.settlement import load_pay

__all__ = [
    "CostRow",
    "SalaryRow",
    "ProfitLoad",
    "build_report",
    "cost_in_period",
    "counts_toward_profit",
]

# Days per month used to spread a monthly cost over days (12 months / 365 days).
_MONTH_DAYS = 365 / 12


@dataclass
class ProfitLoad:
    id: str
    load_number: str | None
    pickup_location: str | None
    delivery_location: str | None
    pickup_time: datetime | None
    status: str
    truck_id: str | None
    truck_unit: str | None
    driver_id: str | None
    driver_name: str | None
    miles: int | None
    linehaul: float
    extras: float = 0.0  # detention and other billed charges, lumper excluded
    tonu: float = 0.0
    fee_rate: float | None = None
    pay_type: str = "dispatch_fee"
    pay_rate: float | None = None
    factoring: float = 0.0
    load_costs: float = 0.0
    in_period: bool = True  # False: only here to share a week's deductions


@dataclass
class SalaryRow:
    driver_id: str
    driver_name: str | None
    truck_id: str | None  # the truck they drove most in the period, if any
    amount: float  # the part of the salary that falls in the period


@dataclass
class CostRow:
    truck_id: str | None
    category: str
    amount: float  # the part of the cost that falls in the period


@dataclass
class _Totals:
    loads: int = 0
    miles: int = 0
    revenue: float = 0.0
    driver_pay: float = 0.0
    deductions: float = 0.0
    factoring: float = 0.0
    load_costs: float = 0.0
    truck_costs: float = 0.0
    salaries: float = 0.0
    fuel: float = 0.0
    fuel_cost: float = 0.0
    extra: dict[str, Any] = field(default_factory=dict)

    def out(self) -> dict[str, Any]:
        profit = (
            self.revenue
            - self.driver_pay
            - self.salaries
            + self.deductions
            - self.factoring
            - self.load_costs
            - self.truck_costs
            - self.fuel_cost
        )
        return {
            "loads": self.loads,
            "miles": self.miles,
            "revenue": round(self.revenue, 2),
            "driver_pay": round(self.driver_pay, 2),
            "deductions": round(self.deductions, 2),
            "factoring": round(self.factoring, 2),
            "load_costs": round(self.load_costs, 2),
            "truck_costs": round(self.truck_costs, 2),
            "salaries": round(self.salaries, 2),
            "fuel": round(self.fuel, 2),
            "fuel_cost": round(self.fuel_cost, 2),
            "profit": round(profit, 2),
            "profit_per_mile": round(profit / self.miles, 2) if self.miles else None,
            **self.extra,
        }


def counts_toward_profit(status: str, tonu: float) -> bool:
    """A hauled load, or a cancelled one that still paid a fee."""
    return status in PAYABLE_STATUSES or (status == "cancelled" and tonu > 0)


def cost_in_period(
    *, amount: float, repeats: str, starts_on: date, ends_on: date | None, start: date, end: date
) -> float:
    """The part of a cost that falls between start and end, both days included.

    A one-off cost counts in full on the day it was paid. A weekly or monthly
    cost is spread evenly over the days it runs, so a month-long report gets
    one month of a truck payment and a week-long report gets about a quarter.
    """
    if repeats == "once":
        return round(amount, 2) if start <= starts_on <= end else 0.0
    first = max(start, starts_on)
    last = min(end, ends_on) if ends_on else end
    days = (last - first).days + 1
    if days <= 0:
        return 0.0
    per_day = amount / 7 if repeats == "weekly" else amount / _MONTH_DAYS
    return round(per_day * days, 2)


def _week(d: datetime | None) -> date | None:
    if d is None:
        return None
    day = d.date()
    return day - timedelta(days=day.weekday())


def _load_math(ld: ProfitLoad, deductions: float) -> dict[str, float]:
    cancelled = ld.status == "cancelled"
    revenue = ld.tonu if cancelled else ld.linehaul + ld.extras
    if cancelled:
        driver_pay = 0.0
    elif ld.pay_type != "dispatch_fee":
        driver_pay = load_pay(ld.pay_type, ld.pay_rate, ld.linehaul, ld.miles)
    elif ld.fee_rate is None:
        driver_pay = ld.linehaul
    else:
        driver_pay = ld.linehaul - round(ld.linehaul * ld.fee_rate / 100, 2)
    profit = revenue - driver_pay + deductions - ld.factoring - ld.load_costs
    return {
        "revenue": round(revenue, 2),
        "driver_pay": round(driver_pay, 2),
        "deductions": round(deductions, 2),
        "factoring": round(ld.factoring, 2),
        "load_costs": round(ld.load_costs, 2),
        "profit": round(profit, 2),
    }


def build_report(
    *,
    loads: list[ProfitLoad],
    weekly_deductions: dict[str, float],
    costs: list[CostRow],
    fuel_by_truck: dict[str | None, float],
    trucks: dict[str, str],
    salaries: list[SalaryRow] | None = None,
    fuel_cost_by_truck: dict[str | None, float] | None = None,
) -> dict[str, Any]:
    """Totals, one row per truck and one row per load.

    `loads` may hold loads from just outside the period (in_period False) that
    share a week with loads inside it; they only divide that week's deductions.
    `weekly_deductions` maps a driver id to the total of their weekly
    deductions. `trucks` maps truck id to unit number for every truck that
    should get a row even with no loads (any truck with costs or fuel).
    `salaries` is each salaried driver's pay for the period. `fuel_by_truck` is
    fleet-card fuel taken back from drivers; `fuel_cost_by_truck` is fleet-card
    fuel the carrier pays for.
    """
    counted = [ld for ld in loads if counts_toward_profit(ld.status, ld.tonu)]

    # Weekly deductions are shared across the driver's hauled loads that week.
    per_week: dict[tuple[str, date], int] = defaultdict(int)
    for ld in counted:
        wk = _week(ld.pickup_time)
        if ld.driver_id and wk and ld.status != "cancelled":
            per_week[(ld.driver_id, wk)] += 1

    rows: list[dict[str, Any]] = []
    total = _Totals()
    by_truck: dict[str | None, _Totals] = {}
    no_rate: dict[str, str] = {}
    no_pay_rate: dict[str, str] = {}

    def truck_bucket(tid: str | None) -> _Totals:
        if tid not in by_truck:
            by_truck[tid] = _Totals()
        return by_truck[tid]

    for ld in counted:
        if not ld.in_period:
            continue
        wk = _week(ld.pickup_time)
        share = 0.0
        if ld.driver_id and wk and ld.status != "cancelled":
            weekly = weekly_deductions.get(ld.driver_id, 0.0)
            if weekly:
                share = weekly / per_week[(ld.driver_id, wk)]
        m = _load_math(ld, share)
        if ld.status != "cancelled" and ld.driver_id:
            if ld.pay_type == "dispatch_fee" and ld.fee_rate is None:
                no_rate[ld.driver_id] = ld.driver_name or ""
            elif ld.pay_type != "dispatch_fee" and ld.pay_rate is None:
                no_pay_rate[ld.driver_id] = ld.driver_name or ""
        miles = ld.miles or 0
        rows.append(
            {
                "id": ld.id,
                "load_number": ld.load_number,
                "pickup_location": ld.pickup_location,
                "delivery_location": ld.delivery_location,
                "pickup_time": ld.pickup_time.isoformat() if ld.pickup_time else None,
                "status": ld.status,
                "truck_id": ld.truck_id,
                "truck_unit": ld.truck_unit,
                "driver_id": ld.driver_id,
                "driver_name": ld.driver_name,
                "miles": ld.miles,
                "fee_rate": ld.fee_rate,
                "pay_type": ld.pay_type,
                "pay_rate": ld.pay_rate,
                **m,
                "profit_per_mile": round(m["profit"] / miles, 2) if miles else None,
            }
        )
        for bucket in (total, truck_bucket(ld.truck_id)):
            bucket.loads += 1
            bucket.miles += miles
            bucket.revenue += m["revenue"]
            bucket.driver_pay += m["driver_pay"]
            bucket.deductions += m["deductions"]
            bucket.factoring += m["factoring"]
            bucket.load_costs += m["load_costs"]

    by_category: dict[str, float] = defaultdict(float)
    for c in costs:
        if c.amount <= 0:
            continue
        by_category[c.category] += c.amount
        total.truck_costs += c.amount
        truck_bucket(c.truck_id).truck_costs += c.amount

    for tid, amount in fuel_by_truck.items():
        if amount:
            total.fuel += amount
            truck_bucket(tid).fuel += amount

    for tid, amount in (fuel_cost_by_truck or {}).items():
        if amount:
            total.fuel_cost += amount
            truck_bucket(tid).fuel_cost += amount

    for sal in salaries or []:
        if sal.amount <= 0:
            continue
        total.salaries += sal.amount
        truck_bucket(sal.truck_id).salaries += sal.amount

    for tid in trucks:
        truck_bucket(tid)

    truck_rows = []
    for tid, bucket in by_truck.items():
        out = bucket.out()
        out["truck_id"] = tid
        out["truck_unit"] = trucks.get(tid) if tid else None
        truck_rows.append(out)
    # Trucks by unit number; loads with no truck and fleet-wide costs last.
    truck_rows.sort(key=lambda r: (r["truck_id"] is None, (r["truck_unit"] or "").lower()))
    rows.sort(key=lambda r: r["pickup_time"] or "", reverse=True)

    warnings: list[dict[str, Any]] = []
    if no_rate:
        warnings.append(
            {
                "code": "no_fee_rate",
                "drivers": sorted(n for n in no_rate.values() if n),
            }
        )
    if no_pay_rate:
        warnings.append(
            {
                "code": "no_pay_rate",
                "drivers": sorted(n for n in no_pay_rate.values() if n),
            }
        )
    no_miles = sum(1 for r in rows if not r["miles"] and r["status"] != "cancelled")
    if no_miles:
        warnings.append({"code": "no_miles", "count": no_miles})
    no_truck = sum(1 for r in rows if not r["truck_id"])
    if no_truck:
        warnings.append({"code": "no_truck", "count": no_truck})

    return {
        "totals": total.out(),
        "by_truck": truck_rows,
        "loads": rows,
        "costs_by_category": [
            {"category": k, "amount": round(v, 2)}
            for k, v in sorted(by_category.items(), key=lambda kv: -kv[1])
        ],
        "warnings": warnings,
    }
