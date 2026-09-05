"""Settlement arithmetic — pure, no I/O.

A settlement decides what a real person is paid, so none of it is generated.
Every figure here comes from carrier data the caller has already fetched: the
driver's own negotiated commission rate, their actual fleet-card fuel, and the
recurring charges the operator configured. This module only arranges them.

Order is fixed and deliberate: the dispatch fee comes off gross first, then
fuel, then every configured expense. What remains is the driver's net.
"""

from dataclasses import dataclass, field
from decimal import Decimal
from typing import Any

__all__ = ["SettlementBreakdown", "build_breakdown", "resolve_recurring"]


@dataclass
class SettlementBreakdown:
    deductions: list[dict[str, Any]] = field(default_factory=list)
    dispatch_fee: float = 0.0
    dispatch_fee_rate: float | None = None
    total_expenses: float = 0.0
    net_pay: float = 0.0
    warnings: list[str] = field(default_factory=list)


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
) -> SettlementBreakdown:
    """Assemble the deduction waterfall and the resulting net pay.

    ``commission_rate`` is a percentage (9 means 9%). When it is None the driver
    has no rate on file: no fee is charged and a warning is raised, rather than
    silently applying someone else's percentage. Dispatch rates differ per driver
    by seniority and experience, so there is no safe default to fall back on.
    """
    out = SettlementBreakdown()
    expenses = list(recurring or [])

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
    if fuel_total > 0:
        out.deductions.append(
            {
                "id": "fuel_actual",
                "label": (
                    f"Fuel — fleet card ({fuel_count} purchase(s), "
                    f"{fuel_gallons:,.1f} gal)"
                ),
                "amount": fuel_total,
            }
        )

    # --- configured recurring expenses ---
    out.deductions.extend(expenses)
    if not expenses:
        out.warnings.append(
            "No recurring deductions are configured for this carrier, so none "
            "were applied beyond the dispatch fee and fuel."
        )

    out.total_expenses = round(sum(float(e["amount"]) for e in expenses), 2)
    out.net_pay = round(gross - out.dispatch_fee - fuel_total - out.total_expenses, 2)
    return out
