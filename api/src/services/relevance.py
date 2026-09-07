"""Decide whether an inbound email is dispatch work at all.

A carrier's inbox is mostly not freight. On the test tenant, 983 of 988 threads
were Coinbase receipts, Indeed job alerts, Medium digests, Amazon orders and
USPS Informed Delivery — and every one of them was classified by the model and
given a drafted reply, which a human then had to reject one at a time. The
agent addressed Resend's founder as "Dear Zeno" and told Google's no-reply
address that we had no trucks available.

Nothing unsafe was ever sent: the auto-reply confidence gate held, and all 13
auto-sent replies were genuine freight. The damage was cost and a buried queue.

This module is the missing front door. It runs BEFORE classification, so junk
never costs a model call, and it is deliberately conservative in one direction:
**when in doubt, let the email through.** A missed broker is a lost load; an
extra queued email is a click. Three of this carrier's real load offers arrived
from ordinary gmail.com addresses, so sender reputation alone can never decide.

Pure and side-effect free, like `services/hos.py` and `services/settlement.py`.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

__all__ = [
    "RelevanceVerdict",
    "assess",
    "STRONG_TERMS",
    "MEDIUM_TERMS",
]


@dataclass(frozen=True)
class RelevanceVerdict:
    """Whether to process an email, and the reason — always the reason."""

    relevant: bool
    reason: str
    #: Which rule decided. Stable string, safe to group logs and metrics on.
    rule: str


# --------------------------------------------------------------------------- #
# Senders that cannot receive a reply                                          #
# --------------------------------------------------------------------------- #
# Not a heuristic: replying to a no-reply mailbox is useless by definition, so
# drafting one is wasted spend no matter how freight-like the content looks.
# A real broker who wants an answer does not write from donotreply@.
_NO_REPLY_LOCAL = re.compile(
    r"^(?:"
    r"no[-_.]?reply|do[-_.]?not[-_.]?reply|noreply\d*|"
    r"bounce[sd]?|mailer[-_.]?daemon|postmaster|"
    r"notifications?|alerts?|jobalerts?|"
    r"newsletters?|campaigns?|marketing|store[-_.]?news|updates?"
    r")$",
    re.I,
)

# --------------------------------------------------------------------------- #
# Bulk-mail markers                                                            #
# --------------------------------------------------------------------------- #
# 685 of 1,024 real inbound messages carried an unsubscribe link. On its own
# this is not disqualifying — plenty of legitimate transportation companies send
# from marketing platforms — so it only sinks an email that also lacks freight
# signal.
_BULK_MARKERS = (
    "unsubscribe",
    "view this email in your browser",
    "manage your preferences",
    "you are receiving this email because",
    "you received this email because",
    "update your email preferences",
    "opt out of",
)

# --------------------------------------------------------------------------- #
# Freight vocabulary                                                           #
# --------------------------------------------------------------------------- #
# STRONG terms are ones almost nobody outside freight writes. Any single hit is
# enough to process the email.
STRONG_TERMS = (
    "rate con", "rate confirmation", "bill of lading", "proof of delivery",
    "carrier packet", "carrier setup", "setup packet", "load offer",
    "load available", "load opportunity", "check call", "deadhead", "backhaul",
    "drayage", "reefer", "flatbed", "dry van", "step deck", "lowboy",
    "detention", "layover", "lumper", "accessorial", "linehaul", "line haul",
    "consignee", "shipper", "freight broker",
    "freight", "mc number", "mc#", "usdot", "dot number", "bol", "pod",
    "ltl", "ftl",
    "pickup number", "delivery number", "pickup #", "load #", "load#",
    "in transit", "tender", "tendered", "per mile", "tractor",
    "intermodal", "hazmat", "team drivers", "owner operator", "od permit",
    # Carrier admin is dispatch work too: compliance packets, insurance
    # declarations and ELD connection requests all reached the real pilot inbox
    # and all were answered by a human.
    "eld", "declaration page", "certificate of insurance", "carrier profile",
    "rate sheet", "fmcsa", "safer report",
)

# MEDIUM terms are common English that only suggest freight in combination.
# "truck" plus "driver" is an Indeed job alert as often as it is a broker, which
# is why two of these are required and why the no-reply rule runs first.
# "trailer" is a film trailer, "dispatch" is a news dispatch, and "dispatcher"
# is an event dispatcher in every engineering newsletter. Measured on a real
# personal inbox, those three alone kept 20+ newsletters alive as "strong"
# freight signal. Demoted: in a genuine freight email they never travel alone.
MEDIUM_TERMS = (
    "broker", "brokerage", "trailer", "dispatch", "dispatcher",
    "load", "loads", "truck", "trucking", "carrier", "shipment", "lane",
    "pickup", "pick up", "delivery", "deliver", "driver", "eta", "miles",
    "weight", "pallets", "appointment", "dock", "cdl", "axle", "van",
    "origin", "destination", "haul", "cargo", "warehouse", "bobtail",
    "insurance", "coi", "w9", "w-9", "authority", "compliance",
)

def _term_pattern(terms: tuple[str, ...]) -> re.Pattern[str]:
    """Match whole terms only.

    The first version of this module used `term in text`, so "bol" matched
    inside "symbol", "ftl" and "ltl" inside unrelated words, "eta" inside
    "beta" and "details", and "van" inside "relevant". Measured against a real
    inbox that single mistake produced 113 false positives out of 123. Lookarounds
    rather than  because several terms end in "#".
    """
    alternation = "|".join(re.escape(t) for t in sorted(terms, key=len, reverse=True))
    return re.compile(rf"(?<![a-z0-9])(?:{alternation})(?![a-z0-9])", re.I)


_STRONG_RE = _term_pattern(STRONG_TERMS)
_MEDIUM_RE = _term_pattern(MEDIUM_TERMS)

# A lane, written the way the industry writes it: "Newburgh, NY - Leonardtown, MD".
# A real load offer reached the pilot carrying nothing but this and an equipment
# code, so vocabulary alone would have thrown it away. Two US state codes either
# side of a separator is a shape almost nothing else produces.
_LANE_RE = re.compile(
    r"[A-Za-z][A-Za-z.\- ]{1,24},?\s+"
    r"(?:AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|"
    r"MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|"
    r"WV|WI|WY|DC)"
    r"\s*(?:-|–|—|>|→|to|TO|/)\s*"
    r"[A-Za-z][A-Za-z.\- ]{1,24},?\s+"
    r"(?:AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|"
    r"MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|"
    r"WV|WI|WY|DC)"
)


def _sender_local(from_addr: str | None) -> str:
    """Local part of an address, tolerating a display name wrapper."""
    if not from_addr:
        return ""
    m = re.search(r"([^@<>\s\"]+)@", from_addr)
    return m.group(1).lower() if m else ""


def _hits(haystack: str, pattern: re.Pattern[str]) -> set[str]:
    return {m.group(0).lower() for m in pattern.finditer(haystack)}


def assess(
    subject: str | None,
    body: str | None,
    from_addr: str | None = None,
) -> RelevanceVerdict:
    """Decide whether this email is worth classifying and replying to.

    Order matters. The cheapest and most certain rejections run first so the
    expensive ones never have to.
    """
    subj = (subject or "").strip()
    # Keep the original casing too: state codes in a lane are uppercase.
    raw_text = (subj + chr(10) + (body or ""))[:20_000]
    text = raw_text.lower()

    local = _sender_local(from_addr)

    strong = _hits(text, _STRONG_RE)
    medium = _hits(text, _MEDIUM_RE)
    # Match the lane on the original casing — state codes are uppercase.
    lane = _LANE_RE.search(raw_text)
    if lane:
        strong = strong | {f"lane {lane.group(0).strip()}"}
    freight_signal = bool(strong) or len(medium) >= 2

    # 1. Nobody can be answered at a no-reply address.
    if local and _NO_REPLY_LOCAL.match(local):
        return RelevanceVerdict(
            False,
            f"sender {local}@ cannot receive a reply",
            "no_reply_sender",
        )

    # 2. Nothing in it resembles freight.
    if not freight_signal:
        return RelevanceVerdict(
            False,
            "no freight terms in subject or body",
            "no_freight_signal",
        )

    # 3. Bulk mail that only grazes the vocabulary — a marketing blast that
    #    happens to say "delivery" and "miles" is not a load.
    bulk = any(m in text for m in _BULK_MARKERS)
    if bulk and not strong:
        return RelevanceVerdict(
            False,
            f"bulk mailing with only weak freight terms ({', '.join(sorted(medium))})",
            "bulk_weak_signal",
        )

    why = (
        f"strong terms: {', '.join(sorted(strong))}"
        if strong
        else f"freight terms: {', '.join(sorted(medium))}"
    )
    return RelevanceVerdict(True, why, "freight")
