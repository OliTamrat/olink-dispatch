"""Unit tests for the operator activity feed renderer.

`_render_activity` is pure — it maps an AuditLog row to a feed item — so these
run offline without Postgres (mirrors the rest of the suite).
"""

from datetime import UTC, datetime

from src.db.models import AuditLog
from src.routes.operator_api import _render_activity


def _log(**kw) -> AuditLog:
    """Build a bare AuditLog instance (no session) for rendering."""
    defaults = dict(
        id=1,
        carrier_id=None,
        actor="operator",
        action=None,
        entity_type=None,
        entity_id=None,
        log_metadata=None,
        created_at=datetime(2026, 6, 24, 12, 0, tzinfo=UTC),
    )
    defaults.update(kw)
    return AuditLog(**defaults)


def test_known_action_gets_friendly_label() -> None:
    item = _render_activity(_log(action="approval_approved"))
    assert item["label"] == "Approved an AI draft reply"
    assert item["kind"] == "approval"
    assert item["created_at"] == "2026-06-24T12:00:00+00:00"


def test_unknown_action_falls_back_to_humanised_string() -> None:
    # A newly-logged action must still surface, not vanish.
    item = _render_activity(_log(action="brand_new_event"))
    assert item["label"] == "Brand new event"
    assert item["kind"] == "event"


def test_counter_offer_detail_formats_currency() -> None:
    item = _render_activity(
        _log(action="counter_offer_drafted", log_metadata={"counter_rate": 2500})
    )
    assert item["detail"] == "Countered at $2,500"
    assert item["kind"] == "rate"


def test_counter_offer_bad_rate_is_tolerated() -> None:
    item = _render_activity(
        _log(action="counter_offer_drafted", log_metadata={"counter_rate": "abc"})
    )
    assert item["detail"] is None  # never raises on malformed metadata


def test_approval_detail_uses_intent() -> None:
    item = _render_activity(
        _log(action="approval_rejected", log_metadata={"intent": "load_offer"})
    )
    assert item["detail"] == "load offer"


def test_empty_action_is_safe() -> None:
    item = _render_activity(_log(action=None, log_metadata=None))
    assert item["label"] == "Activity"
    assert item["detail"] is None
    assert item["kind"] == "event"
