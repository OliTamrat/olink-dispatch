"""Unit tests for the subscription plan catalog (offline, pure)."""

from src.services.plans import PLANS, all_plans, is_valid_tier, plan_for_tier


def test_all_plans_returns_copies() -> None:
    plans = all_plans()
    assert len(plans) == len(PLANS)
    plans[0]["name"] = "MUTATED"
    assert PLANS[0]["name"] != "MUTATED"  # source catalog untouched


def test_plan_for_tier() -> None:
    starter = plan_for_tier("starter")
    assert starter is not None
    assert starter["monthly_price"] == 99
    # Annual is priced at ~2 months free (10× monthly).
    assert starter["yearly_price"] == starter["monthly_price"] * 10
    assert plan_for_tier("trial") is None
    assert plan_for_tier("bogus") is None


def test_is_valid_tier() -> None:
    assert is_valid_tier("starter") is True
    assert is_valid_tier("growth") is True
    assert is_valid_tier("enterprise") is True
    assert is_valid_tier("trial") is False   # trial is not a selectable paid plan
    assert is_valid_tier("bogus") is False


def test_every_plan_has_required_fields() -> None:
    for p in PLANS:
        assert p["id"] and p["name"] and p["truck_range"]
        assert p["monthly_price"] > 0 and p["yearly_price"] > 0
        assert isinstance(p["features"], list) and p["features"]
