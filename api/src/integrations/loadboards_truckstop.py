"""Truckstop load search over its SOAP web service (v13 LoadSearch.svc).

Built from Truckstop's public reference pages on developer.truckstop.com:
"Load Search - SOAP", "GetLoadSearchResults", "GetLoadSearchDetailResult",
"GetMultipleLoadDetailResults" and "Load Search Data Classes". Element names,
namespaces and their order below follow the request and response samples on
those pages.

Every call carries the carrier's own Truckstop login (UserName, Password) and
the IntegrationId Truckstop issued for it. Nothing here runs unless the
`loadboard_truckstop_enabled` switch is on and the carrier has saved its
login (see `truckstop_ready`).

Truckstop's terms do not allow its data to be used to train AI or machine
learning models without written consent. Results go back to the dispatcher
and nothing else: the raw reply is never kept, and only the fields a
dispatcher sees in the results are cached, so an offer can be made on a load.

GetMultipleLoadDetailResults is the call Truckstop recommends: one request
returns the loads with their details (company, contact, dates). The plain
GetLoadSearchResults envelope is built too, for a quick list without details.
"""

from __future__ import annotations

import contextlib
import re
import xml.etree.ElementTree as ET
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Any
from xml.sax.saxutils import escape

import httpx
import structlog

from src.config import settings
from src.services.encryption import decrypt_json, encrypt_json

log = structlog.get_logger()

SERVICE_PATH = "/v13/Searching/LoadSearch.svc"
TIMEOUT_SECONDS = 10.0

NS_SOAP = "http://schemas.xmlsoap.org/soap/envelope/"
NS_V12 = "http://webservices.truckstop.com/v12"
NS_WEB = "http://schemas.datacontract.org/2004/07/WebServices"
NS_SEARCH = "http://schemas.datacontract.org/2004/07/WebServices.Searching"
NS_TRUC = "http://schemas.datacontract.org/2004/07/Truckstop2.Objects"
NS_ARR = "http://schemas.microsoft.com/2003/10/Serialization/Arrays"
NS_XSI = "http://www.w3.org/2001/XMLSchema-instance"

ACTION_SEARCH = f"{NS_V12}/ILoadSearch/GetLoadSearchResults"
ACTION_MULTI_DETAIL = f"{NS_V12}/ILoadSearch/GetMultipleLoadDetailResults"

LOAD_TYPES = frozenset({"All", "Full", "Partial"})
SORT_COLUMNS = frozenset({
    "Equipment", "LoadType", "PickUpDate", "OriginCity", "OriginState", "OriginDistance",
    "DestinationCity", "DestinationState", "Payment", "PaymentAmount", "Length", "Weight",
    "Days2Pay", "Credit", "ExperienceFactor", "CompanyName", "TruckCompanyName", "FuelCost",
    "Miles", "Mileage", "Age",
})
# Origin and destination ranges, in miles, as the data classes page allows.
MIN_RANGE, MAX_RANGE = 25, 300
MAX_STATES = 15
MAX_PAGE_SIZE = 200

# Equipment words a dispatcher types, to Truckstop codes. V (Van) is the code
# the docs' sample spells out; F and R are the flatbed and reefer letters of
# the sample's "RVF". Anything that already looks like a code is sent as is.
EQUIPMENT_CODES: dict[str, str] = {
    "van": "V",
    "dry van": "V",
    "53' dry van": "V",
    "flatbed": "F",
    "flat": "F",
    "reefer": "R",
    "refrigerated": "R",
}


class TruckstopError(Exception):
    """Truckstop refused or failed the request. str() is safe to show a dispatcher."""


@dataclass(frozen=True)
class TruckstopLogin:
    username: str
    password: str = field(repr=False)
    integration_id: str

    def __post_init__(self) -> None:
        if not self.username or not self.password:
            raise ValueError("Truckstop needs the user name and password.")
        if not str(self.integration_id).isdigit():
            raise ValueError("The Truckstop integration ID is a number.")


@dataclass(frozen=True)
class TruckstopSearch:
    origin_states: tuple[str, ...]
    origin_city: str | None = None
    origin_range: int = 100
    destination_states: tuple[str, ...] = ()
    destination_city: str | None = None
    destination_range: int = 100
    equipment_type: str = "V"
    load_type: str = "All"
    pickup_dates: tuple[date, ...] = ()
    hours_old: int = 0  # 0 = loads of any age
    page_number: int = 1
    page_size: int = 50
    sort_by: str = "Age"
    sort_descending: bool = False
    country: str = "USA"

    def __post_init__(self) -> None:
        if not self.origin_states:
            raise ValueError("Truckstop needs a pickup state.")
        if len(self.origin_states) > MAX_STATES or len(self.destination_states) > MAX_STATES:
            raise ValueError(f"Truckstop takes at most {MAX_STATES} states each way.")
        if self.load_type not in LOAD_TYPES:
            raise ValueError(f"Unknown Truckstop load type {self.load_type!r}.")
        if self.sort_by not in SORT_COLUMNS:
            raise ValueError(f"Unknown Truckstop sort column {self.sort_by!r}.")
        if not 0 < self.page_size <= MAX_PAGE_SIZE:
            raise ValueError(f"Page size must be 1 to {MAX_PAGE_SIZE}.")


def equipment_code(text: str | None) -> str:
    """A Truckstop equipment code for what the dispatcher typed; van when unsure."""
    if not text:
        return "V"
    raw = text.strip()
    if re.fullmatch(r"[A-Z0-9]{1,4}(,[A-Z0-9]{1,4}){0,2}", raw):
        return raw
    return EQUIPMENT_CODES.get(raw.lower(), "V")


# ── Building the request ─────────────────────────────────────────────────────


def _x(value: object) -> str:
    return escape(str(value))


def _clamp_range(miles: int) -> int:
    return max(MIN_RANGE, min(MAX_RANGE, int(miles)))


def _criteria(s: TruckstopSearch, *, detail: bool) -> str:
    """The Criteria block. WCF reads data members in order, so they stay alphabetical."""
    parts: list[str] = []

    def add(name: str, value: object | None) -> None:
        if value is None or value == "":
            return
        parts.append(f"<web1:{name}>{_x(value)}</web1:{name}>")

    add("DestinationCity", s.destination_city)
    add("DestinationCountry", s.country)
    add("DestinationRange", _clamp_range(s.destination_range))
    add("DestinationState", ",".join(st.upper() for st in s.destination_states))
    add("EquipmentType", s.equipment_type)
    add("HoursOld", max(0, s.hours_old))
    add("LoadType", s.load_type)
    add("OriginCity", s.origin_city)
    add("OriginCountry", s.country)
    if detail:
        add("OriginRange", _clamp_range(s.origin_range))
    add("OriginState", ",".join(st.upper() for st in s.origin_states))
    add("PageNumber", s.page_number)
    add("PageSize", s.page_size)
    dates = "".join(
        f"<arr:dateTime>{d.isoformat()}T00:00:00</arr:dateTime>" for d in s.pickup_dates
    )
    parts.append(f"<web1:PickupDates>{dates}</web1:PickupDates>")
    if detail:
        add("SortBy", s.sort_by)
    add("SortDescending", "true" if s.sort_descending else "false")
    return "<web1:Criteria>" + "".join(parts) + "</web1:Criteria>"


def _envelope(operation: str, login: TruckstopLogin, criteria: str) -> str:
    return (
        f'<soapenv:Envelope xmlns:soapenv="{NS_SOAP}" xmlns:v12="{NS_V12}" '
        f'xmlns:web="{NS_WEB}" xmlns:web1="{NS_SEARCH}" xmlns:truc="{NS_TRUC}" '
        f'xmlns:arr="{NS_ARR}">'
        "<soapenv:Header/>"
        "<soapenv:Body>"
        f"<v12:{operation}><v12:searchRequest>"
        f"<web:IntegrationId>{_x(login.integration_id)}</web:IntegrationId>"
        f"<web:Password>{_x(login.password)}</web:Password>"
        f"<web:UserName>{_x(login.username)}</web:UserName>"
        f"{criteria}"
        f"</v12:searchRequest></v12:{operation}>"
        "</soapenv:Body>"
        "</soapenv:Envelope>"
    )


def search_envelope(login: TruckstopLogin, search: TruckstopSearch) -> str:
    """GetLoadSearchResults: a list of loads without their details."""
    return _envelope("GetLoadSearchResults", login, _criteria(search, detail=False))


def multi_detail_envelope(login: TruckstopLogin, search: TruckstopSearch) -> str:
    """GetMultipleLoadDetailResults: loads and their details in one call."""
    return _envelope("GetMultipleLoadDetailResults", login, _criteria(search, detail=True))


# ── Reading the reply ────────────────────────────────────────────────────────


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def _is_nil(el: ET.Element) -> bool:
    return el.get(f"{{{NS_XSI}}}nil") == "true"


def _flat(el: ET.Element) -> dict[str, Any]:
    """An item's children by local name. Nil and empty become None; nested become dicts."""
    out: dict[str, Any] = {}
    for child in el:
        name = _local(child.tag)
        if _is_nil(child):
            out[name] = None
        elif len(child):
            out[name] = _flat(child)
        else:
            text = (child.text or "").strip()
            out[name] = text or None
    return out


def _scrub(message: str, login: TruckstopLogin | None) -> str:
    text = " ".join(message.split())[:300]
    if login and login.password:
        text = text.replace(login.password, "***")
    return text


def _check_reply(root: ET.Element, login: TruckstopLogin | None) -> None:
    """Raise TruckstopError for a SOAP fault or anything in the reply's Errors."""
    for el in root.iter():
        if _local(el.tag) == "Fault":
            detail = next(
                (c.text for c in el.iter() if _local(c.tag) == "faultstring" and c.text), None
            )
            raise TruckstopError(f"Truckstop said: {_scrub(detail or 'the request failed', login)}")
    messages = [
        _scrub(m.text, login)
        for errors in root.iter()
        if _local(errors.tag) == "Errors"
        for m in errors.iter()
        if _local(m.tag) == "ErrorMessage" and m.text and m.text.strip()
    ]
    if messages:
        raise TruckstopError("Truckstop said: " + "; ".join(messages))


def _parse(body: str | bytes, item_name: str, login: TruckstopLogin | None) -> list[dict[str, Any]]:
    try:
        root = ET.fromstring(body)
    except ET.ParseError:
        raise TruckstopError("Truckstop sent a reply Dispatch couldn't read.") from None
    _check_reply(root, login)
    return [_flat(el) for el in root.iter() if _local(el.tag) == item_name]


def parse_search_results(
    body: str | bytes, login: TruckstopLogin | None = None
) -> list[dict[str, Any]]:
    """LoadSearchItem entries from a GetLoadSearchResults reply."""
    return _parse(body, "LoadSearchItem", login)


def parse_multi_detail_results(
    body: str | bytes, login: TruckstopLogin | None = None
) -> list[dict[str, Any]]:
    """MultipleLoadDetailResult entries from a GetMultipleLoadDetailResults reply."""
    return _parse(body, "MultipleLoadDetailResult", login)


# ── Mapping to the Find loads result shape ───────────────────────────────────


def _money(value: Any) -> float | None:
    if value is None:
        return None
    try:
        amount = float(str(value).replace("$", "").replace(",", "").strip())
    except ValueError:
        return None
    return amount if amount > 0 else None  # 0 means no rate was posted


def _int(value: Any) -> int | None:
    if value is None:
        return None
    try:
        return int(float(str(value).replace(",", "").strip()))
    except ValueError:
        return None


def _date(value: Any) -> date | None:
    """Truckstop shows dates like 2/19/25; ISO dates are taken too."""
    if not value:
        return None
    text = str(value).strip()
    for fmt in ("%m/%d/%y", "%m/%d/%Y", "%Y-%m-%d", "%Y-%m-%dT%H:%M:%S"):
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    return None


def _equipment(item: dict[str, Any]) -> str | None:
    types = item.get("EquipmentTypes")
    if isinstance(types, dict) and types.get("Description"):
        return str(types["Description"])
    return item.get("Equipment")


def _place(city: Any, state: Any) -> str:
    return ", ".join(str(p) for p in (city, state) if p) or "—"


def map_load(item: dict[str, Any]) -> dict[str, Any] | None:
    """One Truckstop load in the fields Find loads shows. None when it has no ID.

    Works for MultipleLoadDetailResult and the shorter LoadSearchItem (which
    has Miles, Payment, PickUpDate and CompanyName instead).
    """
    load_id = item.get("ID") or item.get("Id")
    if not load_id:
        return None
    rate = _money(item.get("PaymentAmount")) or _money(item.get("Payment"))
    miles = _int(item.get("Mileage")) or _int(item.get("Miles"))
    pickup = _date(item.get("PickupDate") or item.get("PickUpDate"))
    delivery = _date(item.get("DeliveryDate"))
    rpm = round(rate / miles, 2) if rate and miles else None
    return {
        "source": "truckstop",
        "external_load_id": str(load_id),
        "origin_city": item.get("OriginCity"),
        "origin_state": item.get("OriginState"),
        "destination_city": item.get("DestinationCity"),
        "destination_state": item.get("DestinationState"),
        "origin": _place(item.get("OriginCity"), item.get("OriginState")),
        "destination": _place(item.get("DestinationCity"), item.get("DestinationState")),
        "pickup_date": pickup,
        "delivery_date": delivery,
        "rate": rate,
        "rate_per_mile": rpm,
        "miles": miles,
        "weight_lbs": _int(item.get("Weight")),
        "equipment_type": _equipment(item),
        "commodity": None,  # Truckstop's load search has no commodity field
        "broker_name": item.get("TruckCompanyName") or item.get("CompanyName"),
        "broker_email": item.get("TruckCompanyEmail"),
        "broker_phone": item.get("PointOfContactPhone") or item.get("TruckCompanyPhone"),
        "broker_mc": item.get("MCNumber"),
        "special_instructions": item.get("SpecInfo"),
        # How far the load's pickup is from the searched origin.
        "deadhead_miles": _int(item.get("OriginDistance")),
    }


# ── Calling Truckstop ────────────────────────────────────────────────────────


def service_url() -> str:
    return settings.truckstop_base_url.rstrip("/") + SERVICE_PATH


async def _post(
    action: str,
    envelope: str,
    login: TruckstopLogin,
    client: httpx.AsyncClient | None,
) -> str:
    headers = {
        "Content-Type": "text/xml; charset=utf-8",
        "Accept": "text/xml",
        "SOAPAction": f'"{action}"',
    }
    owned = client is None
    http = client or httpx.AsyncClient(timeout=TIMEOUT_SECONDS)
    try:
        resp = await http.post(
            service_url(), content=envelope.encode("utf-8"), headers=headers,
            timeout=TIMEOUT_SECONDS,
        )
    except httpx.TimeoutException:
        raise TruckstopError("Truckstop didn't answer in time. Try again in a minute.") from None
    except httpx.HTTPError:
        raise TruckstopError("Couldn't reach Truckstop. Try again in a minute.") from None
    finally:
        if owned:
            await http.aclose()
    # A SOAP fault comes back as HTTP 500 with the fault in the body, so the
    # body is read before the status code.
    if resp.status_code != 200:
        with contextlib.suppress(ET.ParseError):
            _check_reply(ET.fromstring(resp.content), login)
        raise TruckstopError(f"Truckstop said: the request failed (HTTP {resp.status_code}).")
    return resp.text


async def search_loads(
    login: TruckstopLogin,
    search: TruckstopSearch,
    *,
    client: httpx.AsyncClient | None = None,
) -> list[dict[str, Any]]:
    """Loads with details for one search, mapped for Find loads. Raises TruckstopError."""
    body = await _post(ACTION_MULTI_DETAIL, multi_detail_envelope(login, search), login, client)
    items = parse_multi_detail_results(body, login)
    loads = [m for m in (map_load(i) for i in items) if m]
    log.info("truckstop_search_done", count=len(loads))
    return loads


def search_from_request(
    origin_state: str,
    *,
    origin_city: str | None,
    destination_state: str | None,
    destination_city: str | None,
    equipment_type: str | None,
    pickup_dates: Iterable[date],
) -> TruckstopSearch:
    """A Truckstop search for what the dispatcher asked Find loads for."""
    return TruckstopSearch(
        origin_states=(origin_state.upper(),),
        origin_city=origin_city or None,
        destination_states=(destination_state.upper(),) if destination_state else (),
        destination_city=destination_city or None,
        equipment_type=equipment_code(equipment_type),
        pickup_dates=tuple(pickup_dates),
    )


# ── The carrier's saved login ────────────────────────────────────────────────


def encrypt_login(login: TruckstopLogin) -> str:
    """The login as stored in carriers.truckstop_login_encrypted."""
    return encrypt_json({
        "username": login.username,
        "password": login.password,
        "integration_id": str(login.integration_id),
    })


def login_from_carrier(carrier: Any) -> TruckstopLogin | None:
    """The carrier's saved Truckstop login, or None if it has none (or it can't be read)."""
    blob = getattr(carrier, "truckstop_login_encrypted", None)
    if not blob:
        return None
    try:
        data = decrypt_json(blob)
        if not isinstance(data, dict):
            return None
        return TruckstopLogin(
            username=str(data.get("username") or ""),
            password=str(data.get("password") or ""),
            integration_id=str(data.get("integration_id") or ""),
        )
    except Exception:
        log.warning("truckstop_login_unreadable", carrier_id=str(getattr(carrier, "id", "")))
        return None


def truckstop_ready(carrier: Any) -> bool:
    """Search Truckstop only with the switch on and the carrier's own login saved."""
    return bool(settings.loadboard_truckstop_enabled) and login_from_carrier(carrier) is not None
