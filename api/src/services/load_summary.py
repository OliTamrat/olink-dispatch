"""Loads summary for the mobile Loads screen (ADR-0020).

Today / week / month: gross, rate per mile and load count for delivered
loads, each against the same stretch of the previous period, plus the
carrier's lanes ranked by rate per mile.

Every number here is computed from the carrier's own loads. The Olink brief
(a later step) is written *around* these figures by a model and may not
invent any of its own — so this module is the single place they come from.

The maths is pure (`summarize`) so it is tested without a database; the route
only fetches rows and hands them over.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any, Literal

Period = Literal["today", "week", "month"]
PERIODS: tuple[Period, ...] = ("today", "week", "month")

DELIVERED = frozenset({"delivered", "completed", "invoiced", "paid"})
ON_THE_ROAD = frozenset({"dispatched", "at_pickup", "picked_up", "in_transit", "at_delivery"})
LANE_WINDOW_DAYS = 90


@dataclass(frozen=True)
class LoadRow:
    status: str
    rate: Decimal | None
    miles: int | None
    pickup_location: str | None
    delivery_location: str | None
    pickup_time: datetime | None
    delivery_time: datetime | None
    assigned_driver_id: object | None


def period_window(period: Period, now: datetime) -> tuple[datetime, datetime, datetime, datetime]:
    """(start, end, prev_start, prev_end) — the current period to date, and
    the same elapsed stretch of the period before, so Tuesday morning is
    compared with last Tuesday morning, not with a whole finished week."""
    day = now.replace(hour=0, minute=0, second=0, microsecond=0)
    if period == "today":
        start = day
        prev_start = day - timedelta(days=1)
    elif period == "week":
        start = day - timedelta(days=day.weekday())  # Monday
        prev_start = start - timedelta(days=7)
    else:
        start = day.replace(day=1)
        prev_month_end = start - timedelta(days=1)
        prev_start = prev_month_end.replace(day=1)
    elapsed = now - start
    prev_end = min(prev_start + elapsed, start)
    return start, now, prev_start, prev_end


def _naive(d: datetime | None) -> datetime | None:
    """TIMESTAMPTZ columns come back timezone-aware in production while the
    code works in naive UTC (src/utils/time.py); compare like with like."""
    if d is None or d.tzinfo is None:
        return d
    return d.astimezone(UTC).replace(tzinfo=None)


def _done_at(r: LoadRow) -> datetime | None:
    return _naive(r.delivery_time or r.pickup_time)


def _money(d: Decimal | None) -> Decimal:
    return d if d is not None else Decimal(0)


def _totals(rows: list[LoadRow]) -> dict[str, Any]:
    gross = sum((_money(r.rate) for r in rows), Decimal(0))
    paired = [r for r in rows if r.rate is not None and r.miles]
    paired_gross = sum((_money(r.rate) for r in paired), Decimal(0))
    miles = sum(r.miles or 0 for r in rows)
    paired_miles = sum(r.miles or 0 for r in paired)
    rpm = (paired_gross / paired_miles).quantize(Decimal("0.01")) if paired_miles else None
    return {
        "gross": float(gross),
        "loads": len(rows),
        "miles": miles,
        "rate_per_mile": float(rpm) if rpm is not None else None,
    }


def _place(loc: str | None) -> str:
    """'1200 S Charles St, Baltimore, MD 21230' → 'Baltimore, MD'; 'Baltimore MD' stays."""
    if not loc:
        return "?"
    parts = [p.strip() for p in loc.split(",") if p.strip()]
    if len(parts) >= 3:
        parts = parts[-2:]
    if len(parts) == 2:
        state = parts[1].split()[0] if parts[1].split() else parts[1]
        return f"{parts[0]}, {state}"
    return parts[0] if parts else "?"


def _lanes(rows: list[LoadRow], limit: int = 3) -> list[dict[str, Any]]:
    by_lane: dict[str, list[LoadRow]] = {}
    for r in rows:
        if r.rate is None or not r.miles:
            continue
        by_lane.setdefault(
            f"{_place(r.pickup_location)} → {_place(r.delivery_location)}", []
        ).append(r)
    lanes = []
    for name, lane_rows in by_lane.items():
        t = _totals(lane_rows)
        lanes.append(
            {
                "lane": name,
                "loads": t["loads"],
                "gross": t["gross"],
                "rate_per_mile": t["rate_per_mile"],
            }
        )
    lanes.sort(key=lambda x: (x["rate_per_mile"] or 0, x["loads"]), reverse=True)
    return lanes[:limit]


def _delta(cur: float | None, prev: float | None) -> float | None:
    if cur is None or prev is None:
        return None
    return round(cur - prev, 2)


def summarize(rows: list[LoadRow], period: Period, now: datetime) -> dict[str, Any]:
    start, end, prev_start, prev_end = period_window(period, now)
    delivered = [r for r in rows if r.status in DELIVERED and _done_at(r) is not None]
    cur = [r for r in delivered if start <= _done_at(r) <= end]  # type: ignore[operator]
    prev = [r for r in delivered if prev_start <= _done_at(r) < prev_end]  # type: ignore[operator]
    c, p = _totals(cur), _totals(prev)
    lane_since = now - timedelta(days=LANE_WINDOW_DAYS)
    needs_driver = [r for r in rows if r.status == "booked" and r.assigned_driver_id is None]
    return {
        "period": period,
        "start": start.isoformat(),
        "end": end.isoformat(),
        "current": c,
        "previous": p,
        "change": {
            "gross": _delta(c["gross"], p["gross"]),
            "loads": c["loads"] - p["loads"],
            "rate_per_mile": _delta(c["rate_per_mile"], p["rate_per_mile"]),
        },
        "lanes": _lanes([r for r in delivered if _done_at(r) >= lane_since]),  # type: ignore[operator]
        "on_the_road": sum(1 for r in rows if r.status in ON_THE_ROAD),
        "needs_driver": len(needs_driver),
    }
