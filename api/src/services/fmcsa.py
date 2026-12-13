"""FMCSA check on a broker: is it real, and is it allowed to broker freight?

Uses FMCSA's QCMobile API (https://mobile.fmcsa.dot.gov/QCDevsite), the same
data as the SAFER snapshot. It needs a free web key, set as FMCSA_API_KEY on
the API service. Without one, every check answers `not_configured` and the
screens say so; nothing is guessed.

Lookups:
  * by MC number:  GET /carriers/docket-number/{mc}
  * by DOT number: GET /carriers/{dot}
  * then, with the DOT number found: GET /carriers/{dot}/authority, for broker
    authority. Best effort: if it fails the verdict uses what the first call
    returned.

The parser is deliberately tolerant. FMCSA's documentation doesn't show full
sample responses, `content` arrives as an object or a list, and a few field
names have two spellings (allowedToOperate / allowToOperate). Anything not in
the response stays None and the screens show it as unknown.

Verdicts (`status`):
  ok              allowed to operate and holds active broker authority
  warning         allowed to operate but broker authority isn't active or
                  couldn't be read (a carrier-only MC booking freight as a
                  broker is a common double-brokering sign)
  bad             not allowed to operate, out of service, or inactive
  not_found       FMCSA has no record for that number
  error           FMCSA didn't answer; try again later
  not_configured  no FMCSA key on the server yet
"""

from dataclasses import asdict, dataclass, field
from typing import Any

import httpx
import structlog

from src.config import settings

log = structlog.get_logger()

FMCSA_BASE_URL = "https://mobile.fmcsa.dot.gov/qc/services"

STATUSES = ("ok", "warning", "bad", "not_found", "error", "not_configured")


@dataclass
class FmcsaCheck:
    status: str
    reasons: list[str] = field(default_factory=list)
    searched: str | None = None  # "MC 123456" / "DOT 1234567"
    legal_name: str | None = None
    dba_name: str | None = None
    dot_number: str | None = None
    mc_number: str | None = None
    allowed_to_operate: bool | None = None
    out_of_service: bool | None = None
    out_of_service_date: str | None = None
    status_code: str | None = None  # A active, I inactive
    broker_authority: str | None = None  # A active, I inactive, N none
    common_authority: str | None = None
    contract_authority: str | None = None
    bond_on_file: bool | None = None
    city: str | None = None
    state: str | None = None
    phone: str | None = None
    complaint_count: int | None = None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def clean_number(raw: str | None) -> str:
    """Digits only: 'MC-123456', 'mc 123456' and '123456' all become '123456'."""
    return "".join(c for c in (raw or "") if c.isdigit())


def _yn(value: Any) -> bool | None:
    if value is None:
        return None
    v = str(value).strip().upper()
    if v in ("Y", "YES", "TRUE"):
        return True
    if v in ("N", "NO", "FALSE"):
        return False
    return None


def _letter(value: Any) -> str | None:
    if value is None:
        return None
    v = str(value).strip().upper()
    return v[:1] if v else None


def _text(value: Any) -> str | None:
    if value is None:
        return None
    v = str(value).strip()
    return v or None


def _first_record(data: Any, key: str) -> dict[str, Any] | None:
    """Pull the first `key` record out of `{"content": ...}`, list or object."""
    if not isinstance(data, dict):
        return None
    content = data.get("content", data)
    items = content if isinstance(content, list) else [content]
    for item in items:
        if not isinstance(item, dict):
            continue
        rec = item.get(key, item)
        if isinstance(rec, dict) and rec:
            return rec
    return None


def parse_carrier(data: Any) -> dict[str, Any] | None:
    """The carrier record from a QCMobile response, or None if there isn't one."""
    rec = _first_record(data, "carrier")
    if not rec:
        return None
    # A record with no identity at all is FMCSA's way of saying "not found".
    if not (rec.get("dotNumber") or rec.get("legalName") or rec.get("dbaName")):
        return None
    return rec


def parse_authority(data: Any) -> dict[str, Any] | None:
    return _first_record(data, "carrierAuthority")


def verdict(
    carrier: dict[str, Any] | None, authority: dict[str, Any] | None, searched: str
) -> FmcsaCheck:
    """Turn FMCSA's records into a verdict a dispatcher can act on."""
    if carrier is None:
        return FmcsaCheck(
            status="not_found", searched=searched, reasons=[f"FMCSA has no record for {searched}."]
        )

    allowed = _yn(carrier.get("allowedToOperate", carrier.get("allowToOperate")))
    oos_date = _text(carrier.get("outOfServiceDate") or carrier.get("oosDate"))
    oos = _yn(carrier.get("outOfService"))
    if oos is None and oos_date:
        oos = True
    status_code = _letter(carrier.get("statusCode"))

    src = authority or {}
    broker_auth = _letter(src.get("brokerAuthorityStatus", carrier.get("brokerAuthorityStatus")))
    common = _letter(src.get("commonAuthorityStatus", carrier.get("commonAuthorityStatus")))
    contract = _letter(src.get("contractAuthorityStatus", carrier.get("contractAuthorityStatus")))
    if broker_auth is None and _yn(src.get("authorizedForBroker")) is True:
        broker_auth = "A"

    raw_complaints = carrier.get("complaintCount")
    complaints: int | None
    try:
        complaints = int(raw_complaints) if raw_complaints not in (None, "") else None
    except (TypeError, ValueError):
        complaints = None

    check = FmcsaCheck(
        status="ok",
        searched=searched,
        legal_name=_text(carrier.get("legalName")),
        dba_name=_text(carrier.get("dbaName")),
        dot_number=_text(carrier.get("dotNumber")),
        mc_number=_text(src.get("docketNumber") or carrier.get("mcNumber")),
        allowed_to_operate=allowed,
        out_of_service=oos,
        out_of_service_date=oos_date,
        status_code=status_code,
        broker_authority=broker_auth,
        common_authority=common,
        contract_authority=contract,
        bond_on_file=_yn(carrier.get("bondInsuranceOnFile")),
        city=_text(carrier.get("phyCity")),
        state=_text(carrier.get("phyState")),
        phone=_text(carrier.get("telephone")),
        complaint_count=complaints,
    )

    bad: list[str] = []
    if allowed is False:
        bad.append("FMCSA says it is not allowed to operate.")
    if oos:
        bad.append(f"It has an out-of-service order{f' from {oos_date}' if oos_date else ''}.")
    if status_code == "I":
        bad.append("Its USDOT registration is inactive.")
    if bad:
        check.status = "bad"
        check.reasons = bad
        return check

    warn: list[str] = []
    if broker_auth == "A":
        pass
    elif broker_auth in ("I", "N"):
        if common == "A" or contract == "A":
            warn.append(
                "It has carrier authority but no active broker authority. "
                "A carrier selling you a load it booked is a double-brokering sign."
            )
        else:
            warn.append("It has no active broker authority.")
    else:
        warn.append("FMCSA didn't say whether it holds broker authority.")
    if allowed is None:
        warn.append("FMCSA didn't say whether it is allowed to operate.")
    if check.bond_on_file is False:
        warn.append("No broker bond is on file.")
    if warn:
        check.status = "warning"
        check.reasons = warn
    else:
        check.reasons = ["Allowed to operate, with active broker authority."]
    return check


async def check_broker(mc: str | None = None, dot: str | None = None) -> FmcsaCheck:
    """Look a broker up by MC number (preferred) or DOT number."""
    mc_num, dot_num = clean_number(mc), clean_number(dot)
    if not mc_num and not dot_num:
        return FmcsaCheck(status="error", reasons=["Enter an MC or DOT number to check."])
    searched = f"MC {mc_num}" if mc_num else f"DOT {dot_num}"
    if not settings.fmcsa_api_key:
        return FmcsaCheck(
            status="not_configured",
            searched=searched,
            reasons=["FMCSA checks aren't switched on for this account yet."],
        )

    params = {"webKey": settings.fmcsa_api_key}
    path = f"/carriers/docket-number/{mc_num}" if mc_num else f"/carriers/{dot_num}"
    try:
        async with httpx.AsyncClient(timeout=12) as client:
            resp = await client.get(FMCSA_BASE_URL + path, params=params)
            if resp.status_code == 404:
                return verdict(None, None, searched)
            if resp.status_code != 200:
                log.warning("fmcsa_check_http_error", searched=searched, status=resp.status_code)
                return FmcsaCheck(
                    status="error",
                    searched=searched,
                    reasons=["FMCSA didn't answer. Try again in a few minutes."],
                )
            carrier = parse_carrier(resp.json())
            authority = None
            found_dot = clean_number(str(carrier.get("dotNumber"))) if carrier else ""
            if found_dot:
                try:
                    ra = await client.get(
                        f"{FMCSA_BASE_URL}/carriers/{found_dot}/authority", params=params
                    )
                    if ra.status_code == 200:
                        authority = parse_authority(ra.json())
                except (httpx.HTTPError, ValueError):
                    authority = None
    except (httpx.HTTPError, ValueError) as e:
        log.warning("fmcsa_check_failed", searched=searched, error=type(e).__name__)
        return FmcsaCheck(
            status="error",
            searched=searched,
            reasons=["FMCSA didn't answer. Try again in a few minutes."],
        )

    result = verdict(carrier, authority, searched)
    log.info("fmcsa_check", searched=searched, status=result.status)
    return result
