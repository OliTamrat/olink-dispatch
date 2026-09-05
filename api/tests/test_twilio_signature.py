"""The inbound SMS webhook must reject anything Twilio did not sign.

Without verification this endpoint is an unauthenticated write. Anyone who knows
a driver's phone number can POST `Body=STOP` on their behalf and cut them off
from dispatch SMS, push a fabricated GPS position into their location history, or
spend Gemini budget one request at a time.
"""

import hmac
from base64 import b64encode
from hashlib import sha1

import pytest

from src.routes.webhooks_twilio import _twilio_signature

TOKEN = "test_auth_token"  # noqa: S105 — fixture value, not a credential
URL = "https://api.example.com/webhooks/twilio/sms"
PARAMS = {"From": "+12025550001", "Body": "STOP", "MessageSid": "SM123"}


def _reference(url: str, params: dict[str, str], token: str) -> str:
    """Twilio's documented scheme, written out independently of the implementation."""
    payload = url + "".join(k + params[k] for k in sorted(params))
    return b64encode(hmac.new(token.encode(), payload.encode(), sha1).digest()).decode()


def test_signature_matches_twilios_scheme() -> None:
    assert _twilio_signature(URL, PARAMS, TOKEN) == _reference(URL, PARAMS, TOKEN)


def test_signature_changes_with_the_body() -> None:
    """A forged STOP must not carry a signature computed for other text."""
    benign = _twilio_signature(URL, {**PARAMS, "Body": "at memphis tn"}, TOKEN)
    stop = _twilio_signature(URL, PARAMS, TOKEN)
    assert benign != stop


def test_signature_changes_with_the_sender() -> None:
    """An attacker cannot reuse their own signature to act as another driver."""
    other = _twilio_signature(URL, {**PARAMS, "From": "+12025550999"}, TOKEN)
    assert other != _twilio_signature(URL, PARAMS, TOKEN)


def test_signature_changes_with_the_url() -> None:
    assert _twilio_signature(URL + "x", PARAMS, TOKEN) != _twilio_signature(URL, PARAMS, TOKEN)


def test_wrong_token_does_not_validate() -> None:
    assert _twilio_signature(URL, PARAMS, "wrong_token") != _reference(URL, PARAMS, TOKEN)


@pytest.mark.parametrize("forged", ["", "not-a-signature", "AAAA" * 7])
def test_forged_signatures_never_match(forged: str) -> None:
    assert _twilio_signature(URL, PARAMS, TOKEN) != forged


def test_param_order_does_not_change_the_signature() -> None:
    """Twilio sorts by key; dict ordering must not affect the result."""
    reordered = {k: PARAMS[k] for k in reversed(list(PARAMS))}
    assert _twilio_signature(URL, reordered, TOKEN) == _twilio_signature(URL, PARAMS, TOKEN)
