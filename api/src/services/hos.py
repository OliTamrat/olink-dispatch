"""Hours-of-Service clocks — pure, no I/O.

HOS is a federal record. A driver who runs past a limit faces an out-of-service
order and the carrier faces a fine, so a clock shown in this product has to come
from an ELD, not from an inference. Nothing here derives hours from app taps,
duty toggles or load statuses: when there is no ELD reading, `unavailable()`
returns clocks of None with a reason, and every surface renders that instead of
a number.

Limits are FMCSA property-carrying rules (49 CFR 395.3):
  - 11 hours driving after 10 consecutive hours off duty
  - 14-hour on-duty window, which does not pause for breaks
  - 30-minute break required after 8 cumulative hours of driving
  - 60 hours / 7 days or 70 hours / 8 days, by the carrier's cycle
"""

from dataclasses import asdict, dataclass
from datetime import datetime
from typing import Any

__all__ = [
    "DRIVE_LIMIT_MIN", "SHIFT_LIMIT_MIN", "BREAK_LIMIT_MIN",
    "CYCLE_LIMIT_MIN", "HosClocks", "Severity",
    "from_eld_payload", "unavailable", "severity_for",
]

DRIVE_LIMIT_MIN = 11 * 60          # 660
SHIFT_LIMIT_MIN = 14 * 60          # 840
BREAK_LIMIT_MIN = 30               # required break length
CYCLE_LIMIT_MIN = {"60_7": 60 * 60, "70_8": 70 * 60}

Severity = str  # 'ok' | 'warning' | 'critical' | 'violation' | 'unknown'


def severity_for(remaining_min: int | None) -> Severity:
    """How close a clock is to running out.

    The bands are chosen for a dispatcher deciding whether to assign a load:
    under two hours the driver probably cannot finish one, under one hour they
    need to be planning a stop, and at or below zero they must not drive.
    """
    if remaining_min is None:
        return "unknown"
    if remaining_min <= 0:
        return "violation"
    if remaining_min < 60:
        return "critical"
    if remaining_min < 120:
        return "warning"
    return "ok"


@dataclass
class HosClocks:
    """A driver's clocks, or an explicit absence of them."""

    source: str                       # 'eld' | 'none'
    duty_status: str | None = None    # driving | on_duty | sleeper | off_duty
    drive_remaining_min: int | None = None
    shift_remaining_min: int | None = None
    cycle_remaining_min: int | None = None
    break_remaining_min: int | None = None
    updated_at: datetime | None = None
    provider: str | None = None
    #: Why the clocks are absent. None when source == 'eld'.
    reason: str | None = None

    @property
    def severity(self) -> Severity:
        """The worst of the clocks — a driver is limited by whichever runs out first."""
        order = {"unknown": -1, "ok": 0, "warning": 1, "critical": 2, "violation": 3}
        worst = "unknown"
        for value in (
            self.drive_remaining_min,
            self.shift_remaining_min,
            self.cycle_remaining_min,
        ):
            s = severity_for(value)
            if s != "unknown" and order[s] > order[worst]:
                worst = s
        return worst

    @property
    def can_drive(self) -> bool | None:
        """None when unknown — never guess that a driver is legal to roll."""
        if self.source != "eld":
            return None
        return self.severity != "violation"

    def to_dict(self) -> dict[str, Any]:
        d = asdict(self)
        d["updated_at"] = self.updated_at.isoformat() if self.updated_at else None
        d["severity"] = self.severity
        d["can_drive"] = self.can_drive
        d["limits"] = {
            "drive_min": DRIVE_LIMIT_MIN,
            "shift_min": SHIFT_LIMIT_MIN,
            "break_min": BREAK_LIMIT_MIN,
        }
        return d


def unavailable(reason: str) -> HosClocks:
    """No ELD reading. Every clock stays None; the reason is shown instead."""
    return HosClocks(source="none", reason=reason)


def _clamp(value: Any, limit: int) -> int | None:
    """Coerce a provider value to a sane minute count, or None."""
    if value is None:
        return None
    try:
        n = int(value)
    except (TypeError, ValueError):
        return None
    # Providers occasionally send negatives for an overrun and absurd highs on a
    # fresh cycle; neither should render as a number a dispatcher acts on.
    return max(0, min(n, limit))


def from_eld_payload(
    payload: dict[str, Any],
    *,
    updated_at: datetime | None = None,
    provider: str | None = None,
) -> HosClocks:
    """Build clocks from a synced ELD duty-status event.

    Unknown or unparseable values stay None rather than defaulting to a full
    clock, which would read as "plenty of hours left" precisely when the data
    is missing.
    """
    cycle_limit = CYCLE_LIMIT_MIN["70_8"]
    return HosClocks(
        source="eld",
        duty_status=payload.get("duty_status"),
        drive_remaining_min=_clamp(payload.get("drive_remaining_min"), DRIVE_LIMIT_MIN),
        shift_remaining_min=_clamp(payload.get("shift_remaining_min"), SHIFT_LIMIT_MIN),
        cycle_remaining_min=_clamp(payload.get("cycle_remaining_min"), cycle_limit),
        break_remaining_min=_clamp(payload.get("break_remaining_min"), BREAK_LIMIT_MIN),
        updated_at=updated_at,
        provider=provider,
    )
