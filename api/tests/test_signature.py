"""Unit tests for the deterministic broker-email signature.

Every one of these locks in behaviour that a language model got wrong when it
was asked to render the signature itself.
"""

import pytest

from src.agents.signature import (
    build_signature,
    format_dot_number,
    format_mc_number,
    format_phone,
    strip_model_signature,
)

# --------------------------------------------------------------------------- #
# MC number — the defect that motivated this module                            #
# --------------------------------------------------------------------------- #

@pytest.mark.parametrize(
    "stored",
    ["MC-1219813", "MC1219813", "mc# 1219813", "1219813", " MC - 1219813 "],
)
def test_mc_number_renders_identically_however_it_was_typed(stored: str) -> None:
    """The pilot stores 'MC-1219813'. Asked to render it, the model produced
    'MC# MC-1219813' on three of five emails and 'MC# 1219813' on the other two.
    Brokers verify MC numbers on FMCSA before tendering freight.
    """
    assert format_mc_number(stored) == "1219813"


def test_signature_never_doubles_the_mc_prefix() -> None:
    sig = build_signature("Nehm Trucking", mc_number="MC-1219813")
    assert "MC# 1219813" in sig
    assert "MC# MC-" not in sig


def test_missing_number_omits_the_line_rather_than_labelling_nothing() -> None:
    sig = build_signature("Nehm Trucking", mc_number=None, dot_number=None)
    assert "MC#" not in sig
    assert "DOT#" not in sig
    assert sig.splitlines()[-1] == "Nehm Trucking Dispatch"


def test_mc_and_dot_share_a_line_because_brokers_check_both() -> None:
    sig = build_signature("Nehm Trucking", mc_number="MC-1219813", dot_number="3596118")
    assert "MC# 1219813 | DOT# 3596118" in sig


# --------------------------------------------------------------------------- #
# Phone — stored for Twilio, rendered for a human                              #
# --------------------------------------------------------------------------- #

def test_e164_is_rendered_the_way_a_broker_reads_it() -> None:
    assert format_phone("+12025550161") == "(202) 555-0161"
    assert format_phone("2025550161") == "(202) 555-0161"
    assert format_phone("202-555-0161") == "(202) 555-0161"


def test_a_number_that_is_not_us_ten_digits_is_passed_through_unmangled() -> None:
    assert format_phone("+44 20 7946 0958") == "+44 20 7946 0958"
    assert format_phone(None) is None


def test_dot_number_keeps_only_digits() -> None:
    assert format_dot_number("DOT 3596118") == "3596118"
    assert format_dot_number(None) is None


# --------------------------------------------------------------------------- #
# Replacing whatever the model signed                                          #
# --------------------------------------------------------------------------- #

def test_model_signoff_is_removed() -> None:
    text = (
        "Dear Freight Team,\n\n"
        "Truck is available — please send the rate confirmation for our review.\n\n"
        "Best regards,\n"
        "Nehm Trucking Dispatch\n"
        "MC# MC-1219813\n"
        "+12025550161"
    )
    body = strip_model_signature(text)
    assert body.endswith("for our review.")
    assert "MC#" not in body
    assert "Best regards" not in body


def test_a_body_sentence_starting_with_thank_you_is_not_truncated() -> None:
    """'Thank you' opens most of these emails. Only a standalone sign-off line
    ends the body — matching it mid-sentence would delete the reply.
    """
    text = (
        "Dear Team,\n\nThank you for the load offer. We are interested."
        "\n\nBest regards,\nX Dispatch"
    )
    body = strip_model_signature(text)
    assert "Thank you for the load offer. We are interested." in body


def test_text_without_a_signoff_is_returned_whole() -> None:
    text = "Dear Team,\n\nWe received your message."
    assert strip_model_signature(text) == text


def test_signature_is_byte_identical_across_calls() -> None:
    """The whole point: one carrier, one signature, every email."""
    a = build_signature("Nehm Trucking", "MC-1219813", "3596118", "+12025550161")
    b = build_signature("Nehm Trucking", "MC-1219813", "3596118", "+12025550161")
    assert a == b
    assert a == (
        "Best regards,\n"
        "Nehm Trucking Dispatch\n"
        "MC# 1219813 | DOT# 3596118\n"
        "(202) 555-0161"
    )
