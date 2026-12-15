"""Inbox fraud shield: catch the three ways freight fraud usually starts.

1. A look-alike sender. `tqI.com` (capital i), `chrobinson-billing.com`,
   `coyote.co`, `rxo.com.pay-check.net`: an address made to pass for a broker
   the carrier works with, a big broker, or the carrier's own domain.
2. Changed payment details. "Our banking has changed, please update your
   records", "send invoices to our new billing address", a voided check or a
   new W-9 in the attachments. Real changes happen, but they are confirmed by
   phone on a number you already had, never by email alone.
3. A broker whose FMCSA record just changed: authority dropped, out of
   service, or a new name, phone or address (identity takeover often starts
   with the FMCSA contact details).

Every flag is written in our own words. Nothing here ever changes a saved
broker, a billing email or a payment detail: a flag only stops auto-replies
and puts the email in front of a person with the reason.

Flags are plain dicts so they can sit in JSONB:
    {"code": "lookalike_domain", "severity": "high"|"medium",
     "text": "...", "detail": {...}, "message_id": "..."}
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from src.services.brokers import FREE_MAIL_DOMAINS, email_domain, usable_domains

# The biggest brokers and the load boards, so a look-alike of one is caught
# even before the carrier has saved it. Exact matches are never flagged.
MAJOR_DOMAINS: dict[str, str] = {
    "tql.com": "TQL",
    "chrobinson.com": "C.H. Robinson",
    "coyote.com": "Coyote Logistics",
    "echo.com": "Echo Global Logistics",
    "rxo.com": "RXO",
    "landstar.com": "Landstar",
    "jbhunt.com": "J.B. Hunt",
    "uberfreight.com": "Uber Freight",
    "arrivelogistics.com": "Arrive Logistics",
    "globaltranz.com": "GlobalTranz",
    "dat.com": "DAT",
    "truckstop.com": "Truckstop",
}

# Two-part public suffixes seen in North American freight mail.
_TWO_PART_SUFFIXES = frozenset(
    {"co.uk", "org.uk", "com.au", "com.mx", "co.nz", "com.br", "co.za", "co.in", "com.ar", "on.ca"}
)

# Lookalike letters from other scripts, and digits used as letters.
_HOMOGLYPHS = str.maketrans(
    {
        # Cyrillic
        "а": "a", "в": "b", "е": "e", "к": "k", "м": "m", "н": "h", "о": "o", "р": "p",
        "с": "c", "т": "t", "у": "y", "х": "x", "і": "i", "ј": "j", "ѕ": "s", "ԁ": "d",
        "ӏ": "l", "ɡ": "g", "ԛ": "q", "ԝ": "w",
        # Greek
        "α": "a", "β": "b", "ε": "e", "ι": "i", "κ": "k", "ν": "v", "ο": "o", "ρ": "p",
        "τ": "t", "υ": "u", "χ": "x", "η": "n",
        # Digits and look-alike Latin
        "0": "o", "1": "l", "3": "e", "5": "s", "ı": "i", "ł": "l",
        # In a domain, a capital I and a lower-case l are the same shape.
        "i": "l",
    }
)

# Words a fraudster adds to a real broker's name to make a new domain.
_ADDED_WORDS = frozenset(
    {
        "billing", "bill", "pay", "payment", "payments", "ap", "ar", "accounting",
        "accounts", "remit", "remittance", "finance", "invoice", "invoices",
        "factoring", "logistics", "freight", "transport", "trucking", "dispatch",
        "group", "inc", "llc", "usa", "us", "corp", "team", "mail", "secure",
        "verify", "support", "carrier", "carriers", "load", "loads", "global",
    }
)


@dataclass
class KnownDomain:
    domain: str
    owner: str  # "Acme Logistics", "your company", "TQL"
    source: str  # "saved_broker" | "own" | "major"


def _flag(code: str, severity: str, text: str, **detail: Any) -> dict[str, Any]:
    return {"code": code, "severity": severity, "text": text, "detail": detail}


# --------------------------------------------------------------------------- #
# Domains                                                                     #
# --------------------------------------------------------------------------- #


def _decode_idn(domain: str) -> str:
    """'xn--tl-...' labels to the letters a person sees."""
    out = []
    for label in domain.split("."):
        if label.startswith("xn--"):
            try:
                label = label.encode("ascii").decode("idna")
            except (UnicodeError, ValueError):
                pass
        out.append(label)
    return ".".join(out)


def clean_domain(domain: str | None) -> str:
    d = (domain or "").strip().lower().strip(".").lstrip("@")
    return _decode_idn(d)


def split_domain(domain: str) -> tuple[str, str, str]:
    """(subdomains, name, suffix): 'mail.tql.com' -> ('mail', 'tql', 'com')."""
    parts = [p for p in domain.split(".") if p]
    if len(parts) < 2:
        return "", domain, ""
    if len(parts) >= 3 and ".".join(parts[-2:]) in _TWO_PART_SUFFIXES:
        return ".".join(parts[:-3]), parts[-3], ".".join(parts[-2:])
    return ".".join(parts[:-2]), parts[-2], parts[-1]


def registrable(domain: str) -> str:
    _, name, suffix = split_domain(domain)
    return f"{name}.{suffix}" if suffix else name


def skeleton(text: str) -> str:
    """What a name looks like at a glance: 'tqI', 'tq1' and 'tql' all read 'tql'."""
    s = unicodedata.normalize("NFKC", text).lower().translate(_HOMOGLYPHS)
    s = s.replace("rn", "m").replace("vv", "w")
    return re.sub(r"[^a-z0-9]", "", s)


def _distance(a: str, b: str) -> int:
    """Edit distance counting a swap of two neighbours as one edit."""
    if a == b:
        return 0
    rows = [list(range(len(b) + 1))]
    for i in range(1, len(a) + 1):
        row = [i] + [0] * len(b)
        for j in range(1, len(b) + 1):
            cost = 0 if a[i - 1] == b[j - 1] else 1
            row[j] = min(rows[-1][j] + 1, row[j - 1] + 1, rows[-1][j - 1] + cost)
            if i > 1 and j > 1 and a[i - 1] == b[j - 2] and a[i - 2] == b[j - 1]:
                row[j] = min(row[j], rows[-2][j - 2] + 1)
        rows.append(row)
    return rows[-1][-1]


def lookalike(sender_domain: str, known: Iterable[KnownDomain]) -> dict[str, Any] | None:
    """The strongest look-alike flag for this sender domain, or None.

    A sender on a known domain, or on a subdomain of one (mail.tql.com), is the
    real thing and never flagged here; spoofing of a real domain is the
    SPF/DKIM/DMARC check's job (broker_verify).
    """
    d = clean_domain(sender_domain)
    if not d or "." not in d or d in FREE_MAIL_DOMAINS:
        return None
    sub, name, suffix = split_domain(d)
    reg = f"{name}.{suffix}"
    best: dict[str, Any] | None = None

    def keep(f: dict[str, Any]) -> None:
        nonlocal best
        if best is None or (f["severity"] == "high" and best["severity"] != "high"):
            best = f

    for k in known:
        kd = clean_domain(k.domain)
        if not kd or kd in FREE_MAIL_DOMAINS:
            continue
        if d == kd or d.endswith("." + kd):
            return None  # it is the real domain
        _, kname, ksuffix = split_domain(kd)
        kreg = f"{kname}.{ksuffix}"
        if reg == kreg:
            continue  # another subdomain of the same registrable domain
        who = k.owner

        # rxo.com.pay-check.net: the real name up front, someone else's domain behind it.
        if sub and "." in sub and (
            registrable(sub) == kreg or sub.endswith("." + kd) or lookalike(sub, [k]) is not None
        ):
            keep(_flag(
                "lookalike_domain", "high",
                f"The sender's address starts like {kd} but really belongs to {reg}. "
                f"It is not {who}.",
                sender=d, real=reg, looks_like=kd, owner=who, how="hidden_domain", source=k.source,
            ))
            continue
        if name == kname and suffix != ksuffix:
            keep(_flag(
                "lookalike_domain", "high",
                f"{reg} is not {kreg}: same name, different ending. It may be pretending to be {who}.",
                sender=d, real=reg, looks_like=kreg, owner=who, how="other_ending", source=k.source,
            ))
            continue
        if skeleton(name) == skeleton(kname) and suffix == ksuffix:
            keep(_flag(
                "lookalike_domain", "high",
                f"{reg} is made to look like {kreg} ({who}).",
                sender=d, real=reg, looks_like=kreg, owner=who, how="look_alike_letters", source=k.source,
            ))
            continue
        if len(kname) >= 3 and name != kname:
            rest = None
            if name.startswith(kname):
                rest = name[len(kname):]
            elif name.endswith(kname):
                rest = name[: -len(kname)]
            words = [w for w in re.split(r"[-_]", rest or "") if w]
            if rest is not None and words and (
                all(w in _ADDED_WORDS for w in words)
                or (len(kname) >= 6 and len(rest.strip("-_")) <= 12)
            ):
                keep(_flag(
                    "lookalike_domain", "medium",
                    f"{reg} adds a word to {kreg} ({who}). Big companies rarely email "
                    "from a second domain like that.",
                    sender=d, real=reg, looks_like=kreg, owner=who, how="added_word", source=k.source,
                ))
                continue
        if len(kname) >= 5 and suffix in (ksuffix, "com", "net", "co", "org", "us"):
            limit = 2 if len(kname) >= 10 else 1
            if 0 < _distance(skeleton(name), skeleton(kname)) <= limit:
                keep(_flag(
                    "lookalike_domain", "high" if suffix == ksuffix else "medium",
                    f"{reg} is one or two letters off {kreg} ({who}).",
                    sender=d, real=reg, looks_like=kreg, owner=who, how="typo", source=k.source,
                ))
                continue
    return best


# --------------------------------------------------------------------------- #
# Payment details                                                             #
# --------------------------------------------------------------------------- #

_PAYMENT_NOUNS = re.compile(
    r"\b(bank(ing)?|bank account|account (number|no\.?|#)|routing|aba|ach|wire|"
    r"remit(tance)?|remit[- ]to|payment (details?|info(rmation)?|instructions?|address|method)|"
    r"pay[- ]?to|mailing address for (checks?|payments?)|check (mailing )?address|"
    r"direct deposit|zelle|factor(ing)?( company)?|noa|notice of assignment|"
    r"billing (email|address))\b",
    re.I,
)
_CHANGE_CUES = re.compile(
    r"\b(chang(e|ed|es|ing)|new|updated?|switch(ed|ing)?|moved|no longer|"
    r"do not (use|send)|don'?t (use|send)|effective (immediately|today)|"
    r"update your (records|files|system)|going forward|from now on|old (account|bank|address))\b",
    re.I,
)
_ATTACHMENT_HINT = re.compile(
    r"(bank|banking|ach|wire|remit|w-?9|\bnoa\b|notice.of.assignment|void(ed)?.?check|"
    r"direct.?deposit|payment.?(info|details|instructions))",
    re.I,
)
_EMAIL = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
_INVOICE_TO = re.compile(
    r"\b(send|email|submit|forward|direct)\b[^.\n]{0,40}\b(invoices?|billing|paperwork|pod|bol)"
    r"\b[^.\n]{0,40}?\bto\b[^.\n]{0,10}?([\w.+-]+@[\w-]+(?:\.[\w-]+)+)",
    re.I,
)


def fresh_text(body: str) -> str:
    """The new part of an email: quoted earlier messages are dropped."""
    lines = []
    for line in (body or "").splitlines():
        s = line.strip()
        if s.startswith(">"):
            continue
        if re.match(r"^on .{4,120} wrote:\s*$", s, re.I) or re.match(
            r"^-{2,}\s*(original message|forwarded message)\s*-{2,}$", s, re.I
        ):
            break
        if re.match(r"^from:\s", s, re.I) and lines:
            break  # Outlook-style quoted header
        lines.append(line)
    return "\n".join(lines)


def payment_change(
    subject: str,
    body: str,
    attachment_names: Iterable[str] = (),
    billing_email: str | None = None,
    broker_domains: Iterable[str] = (),
) -> list[dict[str, Any]]:
    """Flags for an email that asks to change where money or invoices go."""
    flags: list[dict[str, Any]] = []
    text = f"{subject or ''}\n{fresh_text(body)}"
    sentences = re.split(r"(?<=[.!?])\s+|\n+", text)
    hit = None
    for s in sentences:
        if _PAYMENT_NOUNS.search(s) and _CHANGE_CUES.search(s):
            hit = s
            break
    if hit is not None:
        flags.append(_flag(
            "payment_change", "high",
            "This email talks about new or changed payment, bank or remit-to details. "
            "Call the company on a number you already had before you change anything.",
        ))

    known = {clean_domain(d) for d in broker_domains if d}
    saved = (billing_email or "").strip().lower()
    for m in _INVOICE_TO.finditer(text):
        addr = m.group(3).lower().rstrip(".")
        dom = email_domain(addr) or ""
        if addr == saved or dom in known or any(dom.endswith("." + k) for k in known if k):
            continue
        flags.append(_flag(
            "new_billing_address", "high",
            f"It asks for invoices or paperwork to go to {addr}, which isn't the billing "
            "address you have for this broker.",
            address=addr,
        ))
        break

    names = [n for n in attachment_names if n and _ATTACHMENT_HINT.search(n)]
    if names:
        flags.append(_flag(
            "payment_papers", "medium",
            "It has an attached file named like banking or payment papers "
            f"({names[0][:60]}). Don't act on it without a phone call.",
            files=[n[:80] for n in names[:3]],
        ))
    return flags


# --------------------------------------------------------------------------- #
# FMCSA record changes                                                        #
# --------------------------------------------------------------------------- #

# field -> (label, severity when it changes)
_FMCSA_FIELDS: dict[str, tuple[str, str]] = {
    "legal_name": ("Legal name", "high"),
    "dba_name": ("Doing-business-as name", "medium"),
    "phone": ("Phone", "high"),
    "city": ("City", "medium"),
    "state": ("State", "medium"),
    "broker_authority": ("Broker authority", "high"),
    "allowed_to_operate": ("Allowed to operate", "high"),
    "out_of_service": ("Out of service", "high"),
    "status_code": ("USDOT status", "high"),
    "bond_on_file": ("Broker bond on file", "medium"),
    "dot_number": ("DOT number", "high"),
}
_AUTH = {"A": "active", "I": "inactive", "N": "none"}


def _show(field_name: str, value: Any) -> str:
    if value is None or value == "":
        return "unknown"
    if isinstance(value, bool):
        return "yes" if value else "no"
    if field_name == "broker_authority":
        return _AUTH.get(str(value), str(value))
    if field_name == "status_code":
        return {"A": "active", "I": "inactive"}.get(str(value), str(value))
    return str(value)


def fmcsa_changes(
    old_status: str | None, old: dict[str, Any] | None, new_status: str, new: dict[str, Any]
) -> list[dict[str, Any]]:
    """What changed between two FMCSA checks of the same number.

    A field that was unknown before (None) is not a change: the first full
    answer just fills it in. Comparing different MC/DOT numbers is not either.
    """
    if not old or old_status in (None, "not_found", "error", "not_configured"):
        return []
    if new_status in ("error", "not_configured"):
        return []
    if old.get("searched") and new.get("searched") and old["searched"] != new["searched"]:
        return []
    out: list[dict[str, Any]] = []
    if new_status == "not_found":
        return [{
            "field": "record", "label": "FMCSA record", "before": "found", "after": "not found",
            "severity": "high",
        }]
    for key, (label, sev) in _FMCSA_FIELDS.items():
        before, after = old.get(key), new.get(key)
        if before is None or after is None:
            continue
        a = str(before).strip().lower() if isinstance(before, str) else before
        b = str(after).strip().lower() if isinstance(after, str) else after
        if key == "phone":
            a, b = re.sub(r"\D", "", str(before)), re.sub(r"\D", "", str(after))
        if a == b:
            continue
        out.append({
            "field": key, "label": label, "before": _show(key, before),
            "after": _show(key, after), "severity": sev,
        })
    rank = {"ok": 0, "warning": 1, "bad": 2}
    if old_status in rank and new_status in rank and rank[new_status] > rank[old_status]:
        out.insert(0, {
            "field": "verdict", "label": "Our FMCSA verdict", "before": old_status,
            "after": new_status, "severity": "high" if new_status == "bad" else "medium",
        })
    return out


def broker_fmcsa_flags(
    broker_name: str, fmcsa_status: str | None, fmcsa_data: dict[str, Any] | None,
    now: datetime, window_days: int = 30,
) -> list[dict[str, Any]]:
    """Flags for an email from a saved broker, from what FMCSA last said about it."""
    flags: list[dict[str, Any]] = []
    data = fmcsa_data or {}
    if fmcsa_status == "bad":
        reasons = data.get("reasons") or []
        flags.append(_flag(
            "fmcsa_bad", "high",
            f"FMCSA's record for {broker_name} has a problem"
            + (f": {reasons[0]}" if reasons else ".")
            + " Don't book or send paperwork until it's cleared up.",
            broker=broker_name, reasons=[str(r) for r in reasons[:3]],
        ))
    changed_at = data.get("changed_at")
    changes = data.get("changes") or []
    if changed_at and changes:
        try:
            when = datetime.fromisoformat(str(changed_at).replace("Z", ""))
        except ValueError:
            when = None
        if when is not None and now - when <= timedelta(days=window_days):
            sev = "high" if any(c.get("severity") == "high" for c in changes) else "medium"
            what = ", ".join(c.get("label", c.get("field", "")).lower() for c in changes[:3])
            flags.append(_flag(
                "fmcsa_changed", sev,
                f"{broker_name}'s FMCSA record changed on {when.date().isoformat()} ({what}). "
                "Check the contact is still who you know before you reply.",
                changes=changes[:6], broker=broker_name, on=when.date().isoformat(),
            ))
    return flags


# --------------------------------------------------------------------------- #
# One email                                                                   #
# --------------------------------------------------------------------------- #


@dataclass
class SenderContext:
    """What we know about the carrier, for checking one email."""

    known: list[KnownDomain]
    fraud_domains: set[str]
    broker_name: str | None = None
    broker_domains: tuple[str, ...] = ()
    billing_email: str | None = None
    fmcsa_status: str | None = None
    fmcsa_data: dict[str, Any] | None = None


def known_domains(
    brokers: Iterable[Any], own_addresses: Iterable[str | None]
) -> list[KnownDomain]:
    out: list[KnownDomain] = []
    seen: set[str] = set()
    for b in brokers:
        if getattr(b, "is_blocked", False):
            continue
        for d in usable_domains(getattr(b, "domains", None)):
            if d not in seen:
                seen.add(d)
                out.append(KnownDomain(d, b.company_name, "saved_broker"))
    for addr in own_addresses:
        d = email_domain(addr)
        if d and d not in FREE_MAIL_DOMAINS and d not in seen:
            seen.add(d)
            out.append(KnownDomain(d, "your company", "own"))
    for d, owner in MAJOR_DOMAINS.items():
        if d not in seen:
            seen.add(d)
            out.append(KnownDomain(d, owner, "major"))
    return out


def check_email(
    ctx: SenderContext,
    from_addr: str,
    subject: str,
    body: str,
    headers: dict[str, str] | None = None,
    attachment_names: Iterable[str] = (),
    now: datetime | None = None,
) -> list[dict[str, Any]]:
    """Every fraud flag for one inbound email, strongest first."""
    flags: list[dict[str, Any]] = []
    sender = clean_domain(email_domain(from_addr))
    if sender and (sender in ctx.fraud_domains or registrable(sender) in ctx.fraud_domains):
        flags.append(_flag(
            "known_fraud", "high",
            f"Your office marked {registrable(sender)} as fraud before.",
            sender=sender, domain=registrable(sender),
        ))
    if sender:
        look = lookalike(sender, ctx.known)
        if look:
            flags.append(look)

    reply_to = (headers or {}).get("reply-to", "")
    rt_dom = clean_domain(email_domain(reply_to))
    if rt_dom and sender and registrable(rt_dom) != registrable(sender):
        known_regs = {registrable(clean_domain(k.domain)) for k in ctx.known if k.source != "major"}
        if registrable(rt_dom) not in known_regs:
            flags.append(_flag(
                "reply_to_elsewhere", "medium",
                f"Replies to this email would go to {rt_dom}, not to the sender's "
                f"{registrable(sender)}. Ours always go to the sender, but treat it as a warning sign.",
                reply_to=rt_dom, sender=sender,
            ))
        look = lookalike(rt_dom, ctx.known)
        if look:
            look = {**look, "text": "Reply-to address: " + look["text"]}
            flags.append(look)

    flags += payment_change(
        subject, body, attachment_names,
        billing_email=ctx.billing_email, broker_domains=ctx.broker_domains,
    )
    if ctx.broker_name:
        from src.utils.time import utcnow

        flags += broker_fmcsa_flags(
            ctx.broker_name, ctx.fmcsa_status, ctx.fmcsa_data, now or utcnow()
        )
    return sort_flags(flags)


def sort_flags(flags: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return sorted(flags, key=lambda f: 0 if f.get("severity") == "high" else 1)


def merge_flags(old: list[dict[str, Any]] | None, new: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Old and new flags, one per code and text, strongest first."""
    out: list[dict[str, Any]] = []
    seen: set[tuple[str, str]] = set()
    for f in list(old or []) + list(new):
        key = (str(f.get("code")), str(f.get("text")))
        if key in seen:
            continue
        seen.add(key)
        out.append(f)
    return sort_flags(out)[:12]


def has_high(flags: list[dict[str, Any]] | None) -> bool:
    return any(f.get("severity") == "high" for f in flags or [])


def summary_line(flags: list[dict[str, Any]]) -> str:
    """One line for the audit log and the approval item's summary."""
    if not flags:
        return ""
    first = flags[0]
    more = f" (+{len(flags) - 1} more)" if len(flags) > 1 else ""
    return f"Possible fraud: {first.get('text', '')}{more}"
