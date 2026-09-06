"""Unit tests for HOS clocks (offline, pure).

HOS is a federal record. The tests that matter most here are the ones asserting
what the code refuses to do: never invent a clock, never imply a driver is legal
to roll when the data is missing, and never let a missing value read as a full
tank of hours.
"""

from datetime import datetime

from src.services.hos import (
    DRIVE_LIMIT_MIN,
    SHIFT_LIMIT_MIN,
    from_eld_payload,
    severity_for,
    unavailable,
)


def test_unavailable_has_no_numbers_and_says_why() -> None:
    c = unavailable("No ELD connected")
    assert c.source == "none"
    assert c.drive_remaining_min is None
    assert c.shift_remaining_min is None
    assert c.cycle_remaining_min is None
    assert c.reason == "No ELD connected"


def test_unavailable_never_claims_a_driver_can_drive() -> None:
    """Absence of data is not permission. can_drive must be None, not True."""
    assert unavailable("No ELD connected").can_drive is None
    assert unavailable("x").severity == "unknown"


def test_missing_values_stay_none_rather_than_defaulting_full() -> None:
    """A missing clock defaulting to the limit would read as 'plenty left'."""
    c = from_eld_payload({"duty_status": "driving"})
    assert c.source == "eld"
    assert c.drive_remaining_min is None
    assert c.shift_remaining_min is None
    assert c.severity == "unknown"


def test_reads_a_full_payload() -> None:
    now = datetime(2026, 9, 5, 12, 0, 0)
    c = from_eld_payload(
        {
            "duty_status": "driving",
            "drive_remaining_min": 240,
            "shift_remaining_min": 300,
            "cycle_remaining_min": 1800,
        },
        updated_at=now,
        provider="motive",
    )
    assert c.duty_status == "driving"
    assert c.drive_remaining_min == 240
    assert c.provider == "motive"
    assert c.updated_at == now
    assert c.can_drive is True


def test_severity_bands() -> None:
    assert severity_for(None) == "unknown"
    assert severity_for(0) == "violation"
    assert severity_for(-30) == "violation"      # an overrun is still a violation
    assert severity_for(45) == "critical"
    assert severity_for(90) == "warning"
    assert severity_for(300) == "ok"


def test_worst_clock_wins() -> None:
    """A driver is limited by whichever clock runs out first."""
    c = from_eld_payload({
        "drive_remaining_min": 600,   # ok
        "shift_remaining_min": 30,    # critical
        "cycle_remaining_min": 2000,  # ok
    })
    assert c.severity == "critical"


def test_violation_blocks_driving() -> None:
    c = from_eld_payload({"drive_remaining_min": 0, "shift_remaining_min": 120})
    assert c.severity == "violation"
    assert c.can_drive is False


def test_negative_provider_values_clamp_to_zero_not_below() -> None:
    """Some providers send a negative for an overrun; it must read as 0 left."""
    c = from_eld_payload({"drive_remaining_min": -45})
    assert c.drive_remaining_min == 0
    assert c.severity == "violation"


def test_absurd_values_clamp_to_the_legal_limit() -> None:
    c = from_eld_payload({"drive_remaining_min": 99999, "shift_remaining_min": 99999})
    assert c.drive_remaining_min == DRIVE_LIMIT_MIN
    assert c.shift_remaining_min == SHIFT_LIMIT_MIN


def test_unparseable_values_are_dropped_not_zeroed() -> None:
    """Zero would mean 'out of hours' — a very different claim from 'unknown'."""
    c = from_eld_payload({"drive_remaining_min": "n/a", "shift_remaining_min": None})
    assert c.drive_remaining_min is None
    assert c.shift_remaining_min is None


def test_to_dict_is_serialisable_and_carries_the_verdict() -> None:
    c = from_eld_payload(
        {"drive_remaining_min": 30}, updated_at=datetime(2026, 1, 1, 0, 0, 0)
    )
    d = c.to_dict()
    assert d["severity"] == "critical"
    assert d["can_drive"] is True
    assert d["updated_at"] == "2026-01-01T00:00:00"
    assert d["limits"]["drive_min"] == DRIVE_LIMIT_MIN
