"""Loads summary maths (ADR-0020): every figure the Loads screen and the Olink
brief show comes from here, so the arithmetic is pinned down."""

from datetime import UTC, datetime
from decimal import Decimal

from src.services.load_summary import LoadRow, _place, period_window, summarize

NOW = datetime(2026, 10, 14, 10, 0)  # a Wednesday morning


def row(
    status: str = "delivered",
    rate: float | None = 1000,
    miles: int | None = 400,
    when: datetime = datetime(2026, 10, 13, 9, 0),
    pu: str = "Baltimore, MD",
    de: str = "Columbus, OH",
    driver: object | None = "d1",
) -> LoadRow:
    return LoadRow(
        status, Decimal(str(rate)) if rate is not None else None, miles, pu, de, when, when, driver
    )


def test_week_compares_with_the_same_stretch_of_last_week() -> None:
    start, end, prev_start, prev_end = period_window("week", NOW)
    assert start == datetime(2026, 10, 12)  # Monday
    assert prev_start == datetime(2026, 10, 5)
    assert prev_end == datetime(2026, 10, 7, 10, 0)  # last Wednesday 10:00, not Sunday night


def test_month_window_and_today_window() -> None:
    assert period_window("month", NOW)[0] == datetime(2026, 10, 1)
    assert period_window("month", NOW)[2] == datetime(2026, 9, 1)
    s, _, ps, pe = period_window("today", NOW)
    assert (s, ps, pe) == (
        datetime(2026, 10, 14),
        datetime(2026, 10, 13),
        datetime(2026, 10, 13, 10, 0),
    )


def test_totals_and_rate_per_mile_only_use_loads_with_both_rate_and_miles() -> None:
    rows = [row(rate=1200, miles=400), row(rate=800, miles=None), row(rate=None, miles=300)]
    out = summarize(rows, "week", NOW)
    assert out["current"]["gross"] == 2000.0
    assert out["current"]["loads"] == 3
    assert out["current"]["rate_per_mile"] == 3.0  # 1200 / 400, the only paired load


def test_change_against_previous_period() -> None:
    rows = [row(rate=1000, miles=500), row(rate=900, miles=450, when=datetime(2026, 10, 6, 12))]
    out = summarize(rows, "week", NOW)
    assert out["previous"]["gross"] == 900.0
    assert out["change"] == {"gross": 100.0, "loads": 0, "rate_per_mile": 0.0}


def test_no_miles_means_no_rate_per_mile_rather_than_zero() -> None:
    out = summarize([row(miles=None)], "week", NOW)
    assert out["current"]["rate_per_mile"] is None
    assert out["change"]["rate_per_mile"] is None


def test_lanes_are_ranked_by_rate_per_mile() -> None:
    rows = [
        row(rate=1200, miles=400, pu="Baltimore, MD", de="Columbus, OH"),
        row(
            rate=900, miles=450, pu="1200 S Charles St, Baltimore, MD 21230", de="Atlanta, GA 30301"
        ),
    ]
    lanes = summarize(rows, "month", NOW)["lanes"]
    assert [ln["lane"] for ln in lanes] == [
        "Baltimore, MD → Columbus, OH",
        "Baltimore, MD → Atlanta, GA",
    ]
    assert lanes[0]["rate_per_mile"] == 3.0


def test_undelivered_loads_count_as_on_the_road_or_needing_a_driver() -> None:
    rows = [row(status="in_transit"), row(status="booked", driver=None), row(status="booked")]
    out = summarize(rows, "today", NOW)
    assert out["on_the_road"] == 1
    assert out["needs_driver"] == 1
    assert out["current"]["loads"] == 0


def test_place_keeps_city_and_state() -> None:
    assert _place("1200 S Charles St, Baltimore, MD 21230") == "Baltimore, MD"
    assert _place("Baltimore MD") == "Baltimore MD"
    assert _place(None) == "?"


def test_timezone_aware_times_from_postgres_are_compared_as_utc() -> None:
    aware = datetime(2026, 10, 13, 9, 0, tzinfo=UTC)
    out = summarize([row(when=aware)], "week", NOW)
    assert out["current"]["loads"] == 1
