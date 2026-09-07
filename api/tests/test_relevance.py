"""Unit tests for the inbound relevance gate.

Tuned against 1,024 real inbound emails from two mailboxes: a pilot carrier's
dispatch inbox and a personal Gmail that was wired up for testing. The rules
below are the ones that measurement forced, so each test names the real email
that motivated it.

The asymmetry matters and is asserted here: a missed broker is a lost load, an
extra queued newsletter is a click. When in doubt the gate lets mail through.
"""

from src.services.relevance import assess

# --------------------------------------------------------------------------- #
# Real freight must always survive                                             #
# --------------------------------------------------------------------------- #

def test_plain_load_offer_is_processed() -> None:
    v = assess("Load offer Baltimore MD to Columbus OH Friday", "Dry van, 42k lbs.")
    assert v.relevant
    assert v.rule == "freight"


def test_lane_only_offer_survives_without_freight_vocabulary() -> None:
    """A real load offer arrived as a forward with nothing but a lane and 'V/R'.

    Vocabulary alone threw it away, which is exactly the failure that loses a
    load, so the city/state pair is itself a strong signal.
    """
    v = assess("Fwd: Newburgh, NY - Leonardtown, MD V/R", "")
    assert v.relevant, v.reason


def test_carrier_admin_is_dispatch_work() -> None:
    """Compliance and insurance mail reached the pilot and a human answered it."""
    assert assess("Fwd: Traffic Tech Inc. - ELD Connection Request", "").relevant
    assert assess("DECLARATION PAGE GEICO:0544018", "").relevant
    assert assess("Carrier packet request", "Send your MC number and W9.").relevant


def test_broker_on_gmail_is_not_penalised_for_the_domain() -> None:
    """Three of the pilot's real load offers came from ordinary gmail addresses.

    Sender reputation can never be the deciding rule.
    """
    v = assess("Load offer", "Chicago to Dallas, dry van, need a truck Monday",
               "sarah.dispatch@gmail.com")
    assert v.relevant


def test_freight_from_a_marketing_platform_still_gets_through() -> None:
    """Bulk markers only sink mail that has no strong freight term."""
    v = assess(
        "Rate confirmation attached",
        "Please sign the rate confirmation.\nUnsubscribe from these emails.",
        "loads@brokerage.com",
    )
    assert v.relevant


# --------------------------------------------------------------------------- #
# Junk must not reach the model                                                #
# --------------------------------------------------------------------------- #

def test_no_reply_sender_is_dropped_however_it_reads() -> None:
    """Replying to a no-reply mailbox is useless by definition, not a guess."""
    v = assess("Load offer Chicago IL to Dallas TX", "dry van reefer flatbed",
               "donotreply@jobalert.indeed.com")
    assert not v.relevant
    assert v.rule == "no_reply_sender"


def test_ordinary_consumer_mail_is_dropped() -> None:
    for subject in (
        "Prime Day 2026 is wrapping up",
        "Dutton Ranch is now streaming on Paramount+",
        "Your Daily Digest for Tue, 5/19 is ready",
        "Enjoy Ebook Discounts This Week!",
    ):
        v = assess(subject, "", "hello@example.com")
        assert not v.relevant, f"{subject} should not reach the model: {v.reason}"


def test_newsletter_that_merely_says_dispatch_or_trailer_is_dropped() -> None:
    """'Trailer' is a film trailer and 'dispatcher' is an event dispatcher.

    Treating those as strong freight signal kept 20+ newsletters alive on a
    real inbox.
    """
    v = assess("Reveal Trailer is Live Now", "Watch the trailer.\nUnsubscribe")
    assert not v.relevant
    v = assess("The Output #001: the coding part of the ML job",
               "the event dispatcher pattern\nUnsubscribe")
    assert not v.relevant


def test_job_alert_mentioning_delivery_and_miles_is_dropped() -> None:
    v = assess(
        "All Reston, VA Lead Abinitio Developer jobs",
        "Great benefits, insurance, 10 miles from you. Unsubscribe here.",
        "alerts@jobs.example.com",
    )
    assert not v.relevant


# --------------------------------------------------------------------------- #
# The substring bug, locked shut                                               #
# --------------------------------------------------------------------------- #

def test_terms_match_whole_words_only() -> None:
    """The first version matched substrings.

    "bol" hit inside "symbol", "ftl"/"ltl" inside unrelated words, "eta" inside
    "beta" and "details", "van" inside "relevant". That single mistake produced
    113 false positives out of 123 on a real inbox.
    """
    v = assess(
        "Quarterly update",
        "The symbol was relevant to the beta details of our advance planning.",
        "team@example.com",
    )
    assert not v.relevant, v.reason


def test_two_medium_terms_are_needed_and_one_is_not_enough() -> None:
    assert not assess("Your delivery is on its way", "", "a@b.com").relevant
    assert assess("Truck and driver needed", "load pickup", "a@b.com").relevant


# --------------------------------------------------------------------------- #
# Contract                                                                     #
# --------------------------------------------------------------------------- #

def test_every_verdict_explains_itself() -> None:
    """A silent drop is unauditable — the reason is what makes it reviewable."""
    for subject, body, sender in (
        ("Load offer", "dry van", "a@b.com"),
        ("Prime Day", "", "noreply@amazon.com"),
        ("Nothing here", "", "x@y.com"),
    ):
        v = assess(subject, body, sender)
        assert v.reason and v.rule


def test_empty_input_is_not_freight_and_does_not_raise() -> None:
    v = assess(None, None, None)
    assert not v.relevant
