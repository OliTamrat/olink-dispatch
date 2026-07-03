"""Unit tests for Stripe webhook signature verification (offline, no network)."""

import hashlib
import hmac

from src.integrations.stripe_client import price_for_tier, verify_webhook_signature

SECRET = "whsec_test"
PAYLOAD = b'{"type":"checkout.session.completed"}'
NOW = 1_700_000_000


def _header(payload: bytes, secret: str, ts: int) -> str:
    signed = f"{ts}.".encode() + payload
    v1 = hmac.new(secret.encode(), signed, hashlib.sha256).hexdigest()
    return f"t={ts},v1={v1}"


def test_valid_signature_passes() -> None:
    hdr = _header(PAYLOAD, SECRET, NOW)
    assert verify_webhook_signature(PAYLOAD, hdr, SECRET, now=NOW) is True


def test_tampered_payload_fails() -> None:
    hdr = _header(PAYLOAD, SECRET, NOW)
    assert verify_webhook_signature(PAYLOAD + b"x", hdr, SECRET, now=NOW) is False


def test_wrong_secret_fails() -> None:
    hdr = _header(PAYLOAD, SECRET, NOW)
    assert verify_webhook_signature(PAYLOAD, hdr, "whsec_other", now=NOW) is False


def test_stale_timestamp_rejected() -> None:
    hdr = _header(PAYLOAD, SECRET, NOW - 1000)
    assert verify_webhook_signature(PAYLOAD, hdr, SECRET, now=NOW, tolerance=300) is False


def test_missing_or_incomplete_header_fails() -> None:
    assert verify_webhook_signature(PAYLOAD, "", SECRET, now=NOW) is False
    assert verify_webhook_signature(PAYLOAD, "t=1", SECRET, now=NOW) is False  # no v1
    assert verify_webhook_signature(PAYLOAD, _header(PAYLOAD, SECRET, NOW), "", now=NOW) is False


def test_any_matching_v1_signature_accepted() -> None:
    signed = f"{NOW}.".encode() + PAYLOAD
    good = hmac.new(SECRET.encode(), signed, hashlib.sha256).hexdigest()
    hdr = f"t={NOW},v1=deadbeef,v1={good}"
    assert verify_webhook_signature(PAYLOAD, hdr, SECRET, now=NOW) is True


def test_price_for_tier(monkeypatch) -> None:
    from src.config import settings
    monkeypatch.setattr(settings, "stripe_price_starter", "price_123")
    assert price_for_tier("starter") == "price_123"
    assert price_for_tier("nonexistent") is None


def test_tier_for_price(monkeypatch) -> None:
    from src.config import settings
    from src.integrations.stripe_client import tier_for_price
    monkeypatch.setattr(settings, "stripe_price_starter", "price_s_m")
    monkeypatch.setattr(settings, "stripe_price_starter_yearly", "price_s_y")
    monkeypatch.setattr(settings, "stripe_price_enterprise", "price_e_m")
    assert tier_for_price("price_s_m") == "starter"   # monthly maps
    assert tier_for_price("price_s_y") == "starter"   # yearly maps too
    assert tier_for_price("price_e_m") == "enterprise"
    assert tier_for_price("price_unknown") is None
    assert tier_for_price(None) is None
    assert tier_for_price("") is None                  # empty never matches empty config


def test_price_for_tier_yearly(monkeypatch) -> None:
    from src.config import settings
    monkeypatch.setattr(settings, "stripe_price_starter", "price_month")
    monkeypatch.setattr(settings, "stripe_price_starter_yearly", "price_year")
    monkeypatch.setattr(settings, "stripe_price_growth_yearly", "")
    assert price_for_tier("starter", "monthly") == "price_month"
    assert price_for_tier("starter", "yearly") == "price_year"
    assert price_for_tier("starter", "year") == "price_year"     # Stripe raw value
    # Falls back to None (not the monthly id) when the annual price isn't set.
    assert price_for_tier("growth", "yearly") is None
