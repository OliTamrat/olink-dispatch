"""Unit tests for settlement arithmetic (offline, pure).

These guard the money. A settlement decides what a driver is actually paid, so
the waterfall order, the per-driver rate, and the refusal to invent a fee when
none is on file are all asserted here.
"""

from decimal import Decimal

from src.services.settlement import build_breakdown, resolve_recurring


def test_dispatch_fee_comes_off_gross_first() -> None:
    b = build_breakdown(
        gross=10_000.0,
        commission_rate=Decimal("9.00"),
        fuel_total=1_000.0,
        fuel_count=2,
        fuel_gallons=250.0,
        recurring=[{"id": "r1", "label": "Trailer Rental", "amount": 300.0}],
    )
    assert b.deductions[0]["id"] == "dispatch_fee"
    assert b.deductions[1]["id"] == "fuel_actual"
    assert b.deductions[2]["label"] == "Trailer Rental"
    assert b.dispatch_fee == 900.0                      # 9% of gross, not of net
    assert b.net_pay == 10_000 - 900 - 1_000 - 300


def test_rate_is_per_driver_not_a_house_default() -> None:
    """Seniority sets the rate — 7% and 9% must produce different fees."""
    senior = build_breakdown(gross=10_000.0, commission_rate=Decimal("7.00"))
    junior = build_breakdown(gross=10_000.0, commission_rate=Decimal("9.00"))
    assert senior.dispatch_fee == 700.0
    assert junior.dispatch_fee == 900.0
    assert senior.net_pay > junior.net_pay


def test_missing_rate_charges_nothing_and_warns() -> None:
    """With no rate on file we must not guess — an invented fee is stolen pay."""
    b = build_breakdown(gross=10_000.0, commission_rate=None)
    assert b.dispatch_fee == 0.0
    assert b.dispatch_fee_rate is None
    assert not any(d["id"] == "dispatch_fee" for d in b.deductions)
    assert any("no fee was applied" in w for w in b.warnings)
    assert b.net_pay == 10_000.0


def test_fractional_rate_is_rounded_to_cents() -> None:
    b = build_breakdown(gross=7_920.0, commission_rate=Decimal("9.00"))
    assert b.dispatch_fee == 712.80


def test_no_fuel_means_no_fuel_line() -> None:
    b = build_breakdown(gross=5_000.0, commission_rate=Decimal("9.00"), fuel_total=0.0)
    assert not any(d["id"] == "fuel_actual" for d in b.deductions)
    assert b.net_pay == 5_000 - 450


def test_empty_recurring_warns_rather_than_inventing() -> None:
    b = build_breakdown(gross=5_000.0, commission_rate=Decimal("9.00"), recurring=[])
    assert b.total_expenses == 0.0
    assert any("No recurring deductions are configured" in w for w in b.warnings)
    # Nothing beyond the fee — no generated insurance/escrow/rental lines.
    assert [d["id"] for d in b.deductions] == ["dispatch_fee"]


def test_net_never_double_counts_fuel() -> None:
    b = build_breakdown(
        gross=1_000.0,
        commission_rate=Decimal("10.00"),
        fuel_total=200.0,
        fuel_count=1,
        fuel_gallons=50.0,
        recurring=[],
    )
    assert b.net_pay == 1_000 - 100 - 200
    assert sum(d["amount"] for d in b.deductions) == 300.0


def test_driver_specific_recurring_overrides_carrier_wide() -> None:
    rows = [
        {"id": "c1", "label": "Trailer Rental", "amount": 300.0, "driver_id": None},
        {"id": "d1", "label": "trailer rental", "amount": 150.0, "driver_id": "drv-1"},
        {"id": "c2", "label": "Maintenance Escrow", "amount": 150.0, "driver_id": None},
    ]
    resolved = resolve_recurring(rows)
    assert len(resolved) == 2
    trailer = next(r for r in resolved if r["label"].lower() == "trailer rental")
    assert trailer["amount"] == 150.0            # driver's own rent wins
    assert trailer["id"] == "d1"


def test_resolve_recurring_is_sorted_and_skips_blank_labels() -> None:
    rows = [
        {"id": "b", "label": "Zeta", "amount": 1.0, "driver_id": None},
        {"id": "a", "label": "Alpha", "amount": 2.0, "driver_id": None},
        {"id": "x", "label": "   ", "amount": 3.0, "driver_id": None},
    ]
    resolved = resolve_recurring(rows)
    assert [r["label"] for r in resolved] == ["Alpha", "Zeta"]
