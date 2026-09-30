"""Office-staff pay stub math — pure functions, no database.

A stub is a list of lines. Earnings kinds add to gross; `deduction` subtracts.
The server recomputes every amount it can derive (hours × rate, base × percent)
and every total, so a stub's numbers never depend on client-side arithmetic.

Olink records what a contractor earned. It does not withhold tax or move money.
"""

from collections.abc import Iterable
from datetime import date
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from typing import Any

__all__ = [
    "DEDUCTION_KINDS",
    "EARNING_KINDS",
    "LINE_KINDS",
    "StubError",
    "money",
    "normalize_lines",
    "salary_for_period",
    "totals",
]

EARNING_KINDS = frozenset({"salary", "hourly", "commission", "bonus", "reimbursement"})
DEDUCTION_KINDS = frozenset({"deduction"})
LINE_KINDS = EARNING_KINDS | DEDUCTION_KINDS

DEFAULT_LABELS = {
    "salary": "Weekly salary",
    "hourly": "Hourly pay",
    "commission": "Dispatch commission",
    "bonus": "Bonus",
    "reimbursement": "Reimbursement",
    "deduction": "Deduction",
}

_CENT = Decimal("0.01")
_MAX_AMOUNT = Decimal("1000000")


class StubError(ValueError):
    """A line or stub the server refuses to store. The message is user-facing."""


def money(value: Decimal) -> Decimal:
    return value.quantize(_CENT, rounding=ROUND_HALF_UP)


def _dec(value: Any, field: str, kind: str) -> Decimal | None:
    if value is None or value == "":
        return None
    try:
        d = Decimal(str(value))
    except (InvalidOperation, ValueError) as err:
        raise StubError(f"{kind}: {field} must be a number") from err
    if not d.is_finite() or d < 0:
        raise StubError(f"{kind}: {field} can't be negative")
    if d > _MAX_AMOUNT:
        raise StubError(f"{kind}: {field} is too large")
    return d


def salary_for_period(weekly_salary: Decimal, start: date, end: date) -> Decimal:
    """Weekly salary for the period; prorated by day if it isn't exactly 7 days."""
    days = (end - start).days + 1
    if days == 7:
        return money(weekly_salary)
    return money(weekly_salary * Decimal(days) / Decimal(7))


def normalize_lines(raw_lines: Iterable[dict[str, Any]]) -> list[dict[str, Any]]:
    """Validate lines and derive amounts. Returns JSON-ready dicts."""
    out: list[dict[str, Any]] = []
    for raw in raw_lines:
        kind = str(raw.get("kind", "")).strip()
        if kind not in LINE_KINDS:
            raise StubError(f"Unknown line type '{kind}'")
        label = str(raw.get("label") or "").strip() or DEFAULT_LABELS[kind]
        quantity = _dec(raw.get("quantity"), "quantity", kind)
        rate = _dec(raw.get("rate"), "rate", kind)

        if kind == "hourly":
            if quantity is None or rate is None:
                raise StubError("Hourly pay needs hours and an hourly rate")
            amount = money(quantity * rate)
        elif kind == "commission":
            if quantity is None or rate is None:
                raise StubError("Commission needs a load total and a percentage")
            if rate > 100:
                raise StubError("Commission percentage can't be over 100")
            amount = money(quantity * rate / Decimal(100))
        else:
            given = _dec(raw.get("amount"), "amount", kind)
            amount = money(given or Decimal(0))

        line: dict[str, Any] = {
            "kind": kind,
            "label": label[:120],
            "quantity": float(quantity) if quantity is not None else None,
            "rate": float(rate) if rate is not None else None,
            "amount": float(amount),
        }
        load_ids = raw.get("load_ids")
        if kind == "commission" and isinstance(load_ids, list):
            line["load_ids"] = [str(x) for x in load_ids][:500]
        out.append(line)
    if not out:
        raise StubError("Add at least one line")
    return out


def totals(lines: Iterable[dict[str, Any]]) -> tuple[Decimal, Decimal, Decimal]:
    """(gross, deductions, net) from normalized lines. Refuses a negative net."""
    gross = Decimal(0)
    deductions = Decimal(0)
    for line in lines:
        amount = Decimal(str(line["amount"]))
        if line["kind"] in DEDUCTION_KINDS:
            deductions += amount
        else:
            gross += amount
    gross, deductions = money(gross), money(deductions)
    net = gross - deductions
    if net < 0:
        raise StubError("Deductions are larger than earnings")
    return gross, deductions, net
