"""Renewal dates the carrier has to keep up with — pure, no I/O.

CDLs, medical cards, truck and trailer registrations, annual inspections, the
carrier's insurance policy and the next service on each truck or trailer. Each
date is one the carrier entered; a missing date is reported as missing, never
guessed.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from typing import Any

__all__ = [
    "MISSING_MATTERS",
    "REMIND_AT",
    "SOON_DAYS",
    "Renewal",
    "due_for_reminder",
    "reminder_text",
    "sort_key",
    "state_for",
]

# A date this many days away or closer counts as coming up soon.
SOON_DAYS = 30
# Days before the date when the office gets a push: a month, two weeks, a week,
# the day before and the day itself. Past the date, once a week until it is fixed.
REMIND_AT = frozenset({30, 14, 7, 1, 0})
# Dates worth flagging when nothing is on file. Inspections and trailer
# registrations are left out: many carriers don't track them here.
MISSING_MATTERS = frozenset({"cdl", "medical_card", "registration_truck", "insurance"})

_ORDER = {"overdue": 0, "soon": 1, "missing": 2, "later": 3}

# Plain words for each kind, used in the push text (the screens translate their own).
_KIND_WORDS = {
    "cdl": "CDL",
    "medical_card": "Medical card",
    "registration_truck": "Registration",
    "registration_trailer": "Registration",
    "inspection_truck": "Annual inspection",
    "inspection_trailer": "Annual inspection",
    "insurance": "Insurance",
    "maintenance": "Service",
}


@dataclass
class Renewal:
    kind: str  # cdl | medical_card | registration_truck | ... | maintenance
    subject_type: str  # driver | truck | trailer | carrier
    subject_id: str
    subject: str  # driver name, unit number or carrier name
    due_on: date | None
    service: str | None = None  # maintenance only
    record_id: str | None = None  # maintenance only

    def days_left(self, today: date) -> int | None:
        return (self.due_on - today).days if self.due_on else None

    def out(self, today: date) -> dict[str, Any]:
        left = self.days_left(today)
        return {
            "key": f"{self.kind}:{self.subject_id}:{self.service or ''}",
            "kind": self.kind,
            "subject_type": self.subject_type,
            "subject_id": self.subject_id,
            "subject": self.subject,
            "service": self.service,
            "record_id": self.record_id,
            "due_on": self.due_on.isoformat() if self.due_on else None,
            "days_left": left,
            "state": state_for(left),
        }


def state_for(days_left: int | None) -> str:
    if days_left is None:
        return "missing"
    if days_left < 0:
        return "overdue"
    if days_left <= SOON_DAYS:
        return "soon"
    return "later"


def sort_key(item: dict[str, Any]) -> tuple[int, int, str]:
    left = item["days_left"]
    return (_ORDER[item["state"]], left if left is not None else 0, item["subject"].lower())


def due_for_reminder(days_left: int | None) -> bool:
    """True on the days the office should get a push about this date."""
    if days_left is None:
        return False
    if days_left < 0:
        return (-days_left) % 7 == 0
    return days_left in REMIND_AT


def _when(days_left: int) -> str:
    if days_left < 0:
        n = -days_left
        return f"overdue by {n} day{'s' if n != 1 else ''}"
    if days_left == 0:
        return "due today"
    if days_left == 1:
        return "due tomorrow"
    return f"due in {days_left} days"


def reminder_text(items: list[dict[str, Any]]) -> tuple[str, str]:
    """Title and body of one push covering every date due for a reminder today."""
    items = sorted(items, key=lambda i: (i["days_left"], i["subject"].lower()))
    lines = []
    for it in items[:2]:
        what = _KIND_WORDS.get(it["kind"], "Renewal")
        lines.append(f"{what} for {it['subject']} {_when(it['days_left'])}")
    rest = len(items) - len(lines)
    body = ". ".join(lines) + (f", and {rest} more." if rest else ".")
    overdue = any(i["days_left"] < 0 for i in items)
    title = (
        "Renewal overdue"
        if overdue and len(items) == 1
        else ("Renewals need you" if len(items) > 1 else "Renewal coming up")
    )
    return title, body
