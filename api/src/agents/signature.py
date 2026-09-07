"""Deterministic email signature for broker-facing replies.

The signature is pure data — carrier name, MC number, DOT number, phone — so
there is no reason for a language model to render it, and one good reason not
to: it does not render it the same way twice.

Measured across five replies generated in a single run from one carrier record
(`mc_number = "MC-1219813"`):

    MC# MC-1219813     <- load_offer, check_call, document_request
    MC# 1219813        <- info_request, rate_confirmation

"MC# MC-1219813" is the stored prefix repeated after the "MC#" label. Brokers
verify MC numbers against FMCSA before tendering freight, so a malformed one is
friction on the first impression, and a carrier whose number is written three
ways across three emails reads as careless.

Building it in code fixes that permanently and shrinks what the model can get
wrong. The DOT number is included because brokers check both on SAFER.
"""

from __future__ import annotations

import re

__all__ = [
    "format_mc_number",
    "format_dot_number",
    "format_phone",
    "build_signature",
    "strip_model_signature",
]

# Sign-offs a model reaches for, matched only when they own the whole line so a
# body sentence beginning "Thank you for the load offer" is never truncated.
_SIGNOFF_LINE = re.compile(
    r"^\s*(?:best regards|kind regards|warm regards|regards|sincerely|"
    r"best|thank you|thanks|respectfully|cordially)\s*[,.]?\s*$",
    re.I,
)


def _digits(value: str | None) -> str:
    return re.sub(r"\D", "", value or "")


def format_mc_number(raw: str | None) -> str | None:
    """Normalise a stored MC number to its digits.

    Carriers record it as "MC-1219813", "MC1219813", "mc# 1219813" or plain
    "1219813" depending on who typed it. The label is added by the caller, so
    only the number belongs here.
    """
    digits = _digits(raw)
    return digits or None


def format_dot_number(raw: str | None) -> str | None:
    digits = _digits(raw)
    return digits or None


def format_phone(raw: str | None) -> str | None:
    """Render a US number the way a broker expects to read it.

    Stored as E.164 (`+12029458518`), which is right for Twilio and wrong in an
    email signature.
    """
    digits = _digits(raw)
    if len(digits) == 11 and digits.startswith("1"):
        digits = digits[1:]
    if len(digits) != 10:
        # Not a US 10-digit number — pass the original through rather than
        # mangle an international or extension-bearing number.
        return (raw or "").strip() or None
    return f"({digits[0:3]}) {digits[3:6]}-{digits[6:]}"


def strip_model_signature(text: str) -> str:
    """Drop a sign-off the model appended, keeping the body.

    Cuts from the last standalone sign-off line to the end. Anything the model
    wrote below it is a signature it invented, and the caller replaces it.
    """
    lines = text.rstrip().split("\n")
    for i in range(len(lines) - 1, -1, -1):
        if _SIGNOFF_LINE.match(lines[i]):
            return "\n".join(lines[:i]).rstrip()
    return text.rstrip()


def build_signature(
    carrier_name: str,
    mc_number: str | None = None,
    dot_number: str | None = None,
    phone: str | None = None,
) -> str:
    """The carrier's sign-off, identical on every email it sends.

    Omits any line whose value is missing rather than printing a label with
    nothing after it — an empty "MC# " reads worse than no MC line at all.
    """
    lines = ["Best regards,", f"{carrier_name} Dispatch"]

    mc = format_mc_number(mc_number)
    dot = format_dot_number(dot_number)
    if mc and dot:
        lines.append(f"MC# {mc} | DOT# {dot}")
    elif mc:
        lines.append(f"MC# {mc}")
    elif dot:
        lines.append(f"DOT# {dot}")

    tel = format_phone(phone)
    if tel:
        lines.append(tel)

    return "\n".join(lines)
