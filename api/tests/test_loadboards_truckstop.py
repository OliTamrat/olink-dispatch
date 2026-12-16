"""Truckstop load search: the SOAP client, the switch, and the carrier's login.

The pure tests build envelopes and read replies shaped like the samples on
Truckstop's public reference (developer.truckstop.com, Load Search - SOAP).
The flow tests drive the real routes against Postgres and skip unless
TEST_DATABASE_URL is set. Nothing here reaches Truckstop: every login is an
obvious fake and every reply is a fixture.
"""

import base64
import os
import uuid
import xml.etree.ElementTree as ET
from datetime import date
from typing import Any

import httpx
import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.jwt import create_access_token, hash_password
from src.config import settings
from src.db.models import Carrier, LoadBoardCache, User, UserRole
from src.integrations import loadboards_truckstop as ts
from src.integrations.loadboards import board_statuses
from src.routes import load_search_api
from tests.conftest import requires_postgres

LOGIN = ts.TruckstopLogin(username="test-user", password="test-pass-<&>", integration_id="12345")

NS = {
    "soapenv": ts.NS_SOAP,
    "v12": ts.NS_V12,
    "web": ts.NS_WEB,
    "web1": ts.NS_SEARCH,
    "arr": ts.NS_ARR,
}

# Shaped like the GetMultipleLoadDetailResults response sample in Truckstop's docs.
MULTI_DETAIL_REPLY = """<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/">
<s:Body>
<GetMultipleLoadDetailResultsResponse xmlns="http://webservices.truckstop.com/v12">
<GetMultipleLoadDetailResultsResult
    xmlns:a="http://schemas.datacontract.org/2004/07/WebServices.Objects"
    xmlns:i="http://www.w3.org/2001/XMLSchema-instance">
<Errors xmlns="http://schemas.datacontract.org/2004/07/WebServices"/>
<a:DetailResults>
<a:MultipleLoadDetailResult>
<a:Age>9+</a:Age>
<a:Bond>0</a:Bond>
<a:BondTypeID>9999</a:BondTypeID>
<a:Credit>----</a:Credit>
<a:DOTNumber/>
<a:DeletedId>0</a:DeletedId>
<a:DeliveryDate>2/20/25</a:DeliveryDate>
<a:DeliveryTime>07:00</a:DeliveryTime>
<a:DestinationCity>Washington</a:DestinationCity>
<a:DestinationCountry>USA</a:DestinationCountry>
<a:DestinationDistance>0</a:DestinationDistance>
<a:DestinationState>DC</a:DestinationState>
<a:DestinationZip i:nil="true"/>
<a:Distance>0</a:Distance>
<a:Entered>2025-02-17T07:37:46.67</a:Entered>
<a:Equipment>V</a:Equipment>
<a:EquipmentOptions xmlns:b="http://schemas.datacontract.org/2004/07/Truckstop2.Objects"/>
<a:EquipmentTypes xmlns:b="http://schemas.datacontract.org/2004/07/Truckstop2.Objects">
<b:Category>V</b:Category>
<b:CategoryId>2</b:CategoryId>
<b:Code>V</b:Code>
<b:Description>Van</b:Description>
<b:FullLoad i:nil="true"/>
<b:Id>43</b:Id>
</a:EquipmentTypes>
<a:ExperienceFactor>N</a:ExperienceFactor>
<a:FuelCost>$1,533.00</a:FuelCost>
<a:HandleName>test-handle</a:HandleName>
<a:HasBonding>false</a:HasBonding>
<a:ID>6714481</a:ID>
<a:IsDeleted>false</a:IsDeleted>
<a:IsFriend>false</a:IsFriend>
<a:Length>101.0</a:Length>
<a:LoadType>Full</a:LoadType>
<a:MCNumber>100200</a:MCNumber>
<a:Mileage>2665</a:Mileage>
<a:OriginCity>Long Beach</a:OriginCity>
<a:OriginCountry>USA</a:OriginCountry>
<a:OriginDistance>20</a:OriginDistance>
<a:OriginState>CA</a:OriginState>
<a:OriginZip i:nil="true"/>
<a:PaymentAmount>5330.00</a:PaymentAmount>
<a:PickupDate>2/19/25</a:PickupDate>
<a:PickupTime>08:00</a:PickupTime>
<a:PointOfContact>Test Dispatch</a:PointOfContact>
<a:PointOfContactPhone>555-010-0000</a:PointOfContactPhone>
<a:PricePerGallon>3.1630</a:PricePerGallon>
<a:Quantity>1</a:Quantity>
<a:SpecInfo>Tarps required</a:SpecInfo>
<a:Stops>0</a:Stops>
<a:TMCNumber/>
<a:TruckCompanyCity>Des Moines</a:TruckCompanyCity>
<a:TruckCompanyEmail i:nil="true"/>
<a:TruckCompanyFax/>
<a:TruckCompanyId>424973</a:TruckCompanyId>
<a:TruckCompanyName>Example Brokerage</a:TruckCompanyName>
<a:TruckCompanyPhone>555-010-0001</a:TruckCompanyPhone>
<a:TruckCompanyState>IA</a:TruckCompanyState>
<a:Weight>899</a:Weight>
<a:Width>103.00</a:Width>
</a:MultipleLoadDetailResult>
<a:MultipleLoadDetailResult>
<a:ID>6714482</a:ID>
<a:OriginCity>Fresno</a:OriginCity>
<a:OriginState>CA</a:OriginState>
<a:DestinationCity>Atlanta</a:DestinationCity>
<a:DestinationState>GA</a:DestinationState>
<a:PaymentAmount>0</a:PaymentAmount>
<a:Mileage>2300</a:Mileage>
<a:PickupDate>2/21/25</a:PickupDate>
<a:TruckCompanyName>Other Brokerage</a:TruckCompanyName>
</a:MultipleLoadDetailResult>
</a:DetailResults>
</GetMultipleLoadDetailResultsResult>
</GetMultipleLoadDetailResultsResponse>
</s:Body>
</s:Envelope>"""

# Shaped like the GetLoadSearchResults response sample.
SEARCH_REPLY = """<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/">
<s:Body>
<GetLoadSearchResultsResponse xmlns="http://webservices.truckstop.com/v12">
<GetLoadSearchResultsResult
    xmlns:a="http://schemas.datacontract.org/2004/07/WebServices.Objects"
    xmlns:i="http://www.w3.org/2001/XMLSchema-instance">
<Errors xmlns="http://schemas.datacontract.org/2004/07/WebServices"/>
<a:SearchResults>
<a:LoadSearchItem>
<a:Age>0</a:Age>
<a:CompanyName>Example Brokerage</a:CompanyName>
<a:DestinationCity>Houston</a:DestinationCity>
<a:DestinationState>TX</a:DestinationState>
<a:Equipment>V</a:Equipment>
<a:ID>6483304</a:ID>
<a:LoadType>Full</a:LoadType>
<a:Miles>860</a:Miles>
<a:ModeShortDescription i:nil="true"/>
<a:OriginCity>Vandalia</a:OriginCity>
<a:OriginDistance>0</a:OriginDistance>
<a:OriginState>IL</a:OriginState>
<a:Payment>800.00</a:Payment>
<a:PickUpDate>11/11/24</a:PickUpDate>
<a:PointOfContactPhone>555-010-0002</a:PointOfContactPhone>
<a:Weight>42877</a:Weight>
</a:LoadSearchItem>
</a:SearchResults>
</GetLoadSearchResultsResult>
</GetLoadSearchResultsResponse>
</s:Body>
</s:Envelope>"""

ERRORS_REPLY = MULTI_DETAIL_REPLY.replace(
    '<Errors xmlns="http://schemas.datacontract.org/2004/07/WebServices"/>',
    '<Errors xmlns="http://schemas.datacontract.org/2004/07/WebServices">'
    "<Error><ErrorMessage>Invalid UserName or Password</ErrorMessage></Error></Errors>",
)

FAULT_REPLY = """<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/">
<s:Body><s:Fault><faultcode>s:Client</faultcode>
<faultstring xml:lang="en-US">The integration is not enabled for Load Search.</faultstring>
</s:Fault></s:Body></s:Envelope>"""


def _search() -> ts.TruckstopSearch:
    return ts.search_from_request(
        "ca",
        origin_city="Los Angeles",
        destination_state="ga",
        destination_city="Garden City",
        equipment_type="flatbed",
        pickup_dates=[date(2026, 12, 17)],
    )


# --------------------------------------------------------------------------- #
# Pure: envelope                                                               #
# --------------------------------------------------------------------------- #


def test_envelope_carries_the_login_and_the_search_fields() -> None:
    root = ET.fromstring(ts.multi_detail_envelope(LOGIN, _search()))
    req = root.find("soapenv:Body/v12:GetMultipleLoadDetailResults/v12:searchRequest", NS)
    assert req is not None
    assert req.findtext("web:UserName", namespaces=NS) == "test-user"
    assert req.findtext("web:Password", namespaces=NS) == "test-pass-<&>"  # escaped, then read back
    assert req.findtext("web:IntegrationId", namespaces=NS) == "12345"
    crit = req.find("web1:Criteria", NS)
    assert crit is not None
    got = {el.tag.rsplit("}", 1)[-1]: (el.text or "") for el in crit}
    assert got["OriginState"] == "CA" and got["OriginCity"] == "Los Angeles"
    assert got["DestinationState"] == "GA" and got["DestinationCity"] == "Garden City"
    assert got["EquipmentType"] == "F"
    assert got["LoadType"] == "All" and got["SortBy"] == "Age"
    assert 25 <= int(got["OriginRange"]) <= 300
    assert crit.findtext("web1:PickupDates/arr:dateTime", namespaces=NS) == "2026-12-17T00:00:00"
    # WCF reads data members in order: the Criteria children stay alphabetical.
    names = [el.tag.rsplit("}", 1)[-1] for el in crit]
    assert names == sorted(names)


def test_plain_search_envelope_names_its_own_operation() -> None:
    root = ET.fromstring(ts.search_envelope(LOGIN, _search()))
    assert root.find("soapenv:Body/v12:GetLoadSearchResults/v12:searchRequest", NS) is not None


def test_equipment_words_become_codes() -> None:
    assert ts.equipment_code("Dry Van") == "V"
    assert ts.equipment_code("reefer") == "R"
    assert ts.equipment_code("RVF") == "RVF"
    assert ts.equipment_code(None) == "V"


def test_password_is_not_in_the_login_repr() -> None:
    assert "test-pass" not in repr(LOGIN)


# --------------------------------------------------------------------------- #
# Pure: reply                                                                  #
# --------------------------------------------------------------------------- #


def test_docs_shaped_detail_reply_maps_to_find_loads_fields() -> None:
    items = ts.parse_multi_detail_results(MULTI_DETAIL_REPLY)
    assert [i["ID"] for i in items] == ["6714481", "6714482"]
    load = ts.map_load(items[0])
    assert load is not None
    assert load["source"] == "truckstop" and load["external_load_id"] == "6714481"
    assert load["origin"] == "Long Beach, CA" and load["destination"] == "Washington, DC"
    assert load["pickup_date"] == date(2025, 2, 19)
    assert load["delivery_date"] == date(2025, 2, 20)
    assert load["rate"] == 5330.0 and load["miles"] == 2665
    assert load["rate_per_mile"] == 2.0
    assert load["weight_lbs"] == 899 and load["equipment_type"] == "Van"
    assert load["broker_name"] == "Example Brokerage" and load["broker_mc"] == "100200"
    assert load["broker_phone"] == "555-010-0000" and load["broker_email"] is None
    assert load["special_instructions"] == "Tarps required"
    assert load["deadhead_miles"] == 20

    no_rate = ts.map_load(items[1])
    assert no_rate is not None and no_rate["rate"] is None and no_rate["rate_per_mile"] is None


def test_docs_shaped_search_reply_maps_too() -> None:
    items = ts.parse_search_results(SEARCH_REPLY)
    load = ts.map_load(items[0])
    assert load is not None
    assert load["external_load_id"] == "6483304" and load["rate"] == 800.0
    assert load["miles"] == 860 and load["broker_name"] == "Example Brokerage"
    assert load["pickup_date"] == date(2024, 11, 11)


def test_errors_in_the_reply_raise_what_truckstop_said() -> None:
    with pytest.raises(ts.TruckstopError) as exc:
        ts.parse_multi_detail_results(ERRORS_REPLY, LOGIN)
    assert str(exc.value) == "Truckstop said: Invalid UserName or Password"


def test_soap_fault_raises_what_truckstop_said() -> None:
    with pytest.raises(ts.TruckstopError) as exc:
        ts.parse_multi_detail_results(FAULT_REPLY, LOGIN)
    assert "Truckstop said:" in str(exc.value) and "not enabled" in str(exc.value)


def test_a_password_echoed_back_is_hidden() -> None:
    echoed = FAULT_REPLY.replace(
        "The integration", "Login test-pass-&lt;&amp;&gt; refused. The integration"
    )
    with pytest.raises(ts.TruckstopError) as exc:
        ts.parse_multi_detail_results(echoed, LOGIN)
    assert "test-pass" not in str(exc.value)


def test_unreadable_reply_is_a_clear_error() -> None:
    with pytest.raises(ts.TruckstopError):
        ts.parse_multi_detail_results("<html>oops")


async def test_client_posts_soap_and_reads_the_reply(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "truckstop_base_url", "https://testws.example.invalid")
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, text=MULTI_DETAIL_REPLY)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        loads = await ts.search_loads(LOGIN, _search(), client=client)
    assert [ld["external_load_id"] for ld in loads] == ["6714481", "6714482"]
    req = seen[0]
    assert str(req.url) == "https://testws.example.invalid/v13/Searching/LoadSearch.svc"
    assert "GetMultipleLoadDetailResults" in req.headers["SOAPAction"]
    assert req.headers["Content-Type"].startswith("text/xml")


async def test_client_turns_a_500_fault_into_truckstop_said() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(500, text=FAULT_REPLY)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        with pytest.raises(ts.TruckstopError) as exc:
            await ts.search_loads(LOGIN, _search(), client=client)
    assert str(exc.value).startswith("Truckstop said:")


async def test_client_timeout_is_a_clear_error() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("slow", request=request)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        with pytest.raises(ts.TruckstopError) as exc:
            await ts.search_loads(LOGIN, _search(), client=client)
    assert "in time" in str(exc.value)


# --------------------------------------------------------------------------- #
# Pure: the switch and the board list                                          #
# --------------------------------------------------------------------------- #


def test_switch_off_means_not_connected_even_with_a_login(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "loadboard_truckstop_enabled", False)
    board = next(b for b in board_statuses(truckstop_login=True) if b.source == "truckstop")
    assert not board.connected and not board.searched
    assert "switched on" in board.needs


def test_switch_on_without_a_login_says_the_login_is_missing(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "loadboard_truckstop_enabled", True)
    board = next(b for b in board_statuses(truckstop_login=False) if b.source == "truckstop")
    assert not board.connected and "Truckstop login" in board.needs


def test_switch_on_and_login_saved_is_connected_and_a_failure_is_not_searched(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "loadboard_truckstop_enabled", True)
    ok = next(b for b in board_statuses(truckstop_login=True, truckstop_searched=True)
              if b.source == "truckstop")
    assert ok.connected and ok.searched and ok.needs == ""
    failed = next(
        b for b in board_statuses(
            truckstop_login=True, truckstop_searched=False,
            truckstop_problem="Truckstop said: Invalid UserName or Password",
        ) if b.source == "truckstop"
    )
    assert failed.connected and not failed.searched
    assert failed.as_dict()["problem"].startswith("Truckstop said:")


def test_dat_waits_on_partner_access_and_the_carriers_subscription() -> None:
    dat = next(b for b in board_statuses() if b.source == "dat")
    assert not dat.connected and not dat.searched
    assert "partner access" in dat.needs and "subscription" in dat.needs


def test_ready_needs_both_the_switch_and_a_login(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("ENCRYPTION_KEY", raising=False)
    with_login = Carrier(name="t", truckstop_login_encrypted=ts.encrypt_login(LOGIN))
    without = Carrier(name="t")
    monkeypatch.setattr(settings, "loadboard_truckstop_enabled", False)
    assert not ts.truckstop_ready(with_login)
    monkeypatch.setattr(settings, "loadboard_truckstop_enabled", True)
    assert ts.truckstop_ready(with_login)
    assert not ts.truckstop_ready(without)


def test_login_is_stored_encrypted(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ENCRYPTION_KEY", base64.b64encode(os.urandom(32)).decode())
    blob = ts.encrypt_login(LOGIN)
    assert "test-pass" not in blob and "test-user" not in blob
    back = ts.login_from_carrier(Carrier(name="t", truckstop_login_encrypted=blob))
    assert back == LOGIN


# --------------------------------------------------------------------------- #
# Flow (Postgres)                                                              #
# --------------------------------------------------------------------------- #


async def _setup(db: AsyncSession, role: str = "owner") -> tuple[Carrier, dict[str, str]]:
    carrier = Carrier(name=f"Truckstop Test {uuid.uuid4().hex[:6]}")
    db.add(carrier)
    await db.flush()
    user = User(email=f"{role}-{uuid.uuid4().hex[:8]}@example.com", full_name="Test",
                hashed_password=hash_password("testpass1"))
    db.add(user)
    await db.flush()
    db.add(UserRole(user_id=user.id, carrier_id=carrier.id, role=role))
    await db.commit()
    token = create_access_token(user_id=user.id, carrier_id=carrier.id, role=role)
    return carrier, {"Authorization": f"Bearer {token}"}


@pytest.fixture
def no_warp(monkeypatch: pytest.MonkeyPatch) -> None:
    async def nothing(*_: Any, **__: Any) -> None:
        return None

    monkeypatch.setattr(load_search_api, "_warp_ftl_quote", nothing)


@pytest.fixture
def truckstop_calls(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """Every request that would have gone to Truckstop, answered with the docs-shaped reply."""
    calls: list[str] = []

    async def fake_post(action: str, envelope: str, login: Any, client: Any) -> str:
        calls.append(envelope)
        return MULTI_DETAIL_REPLY

    monkeypatch.setattr(ts, "_post", fake_post)
    return calls


@requires_postgres
async def test_owner_saves_the_login_and_the_password_never_comes_back(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("ENCRYPTION_KEY", base64.b64encode(os.urandom(32)).decode())
    carrier, h = await _setup(db_session)
    r = await client.put("/operator/loadboards/truckstop", headers=h, json={
        "username": "test-user", "password": "test-pass-123", "integration_id": "12345",
    })
    assert r.status_code == 200, r.text
    assert "test-pass-123" not in r.text
    body = r.json()
    assert body["truckstop"]["saved"] is True and body["truckstop"]["username"] == "test-user"

    await db_session.refresh(carrier)
    stored = carrier.truckstop_login_encrypted or ""
    assert stored and "test-pass-123" not in stored and "test-user" not in stored

    r = await client.get("/operator/loadboards", headers=h)
    assert r.status_code == 200 and "test-pass-123" not in r.text

    r = await client.delete("/operator/loadboards/truckstop", headers=h)
    assert r.status_code == 200 and r.json()["truckstop"]["saved"] is False
    await db_session.refresh(carrier)
    assert carrier.truckstop_login_encrypted is None


@requires_postgres
async def test_only_the_owner_can_save_the_login(
    client: AsyncClient, db_session: AsyncSession,
) -> None:
    _, h = await _setup(db_session, role="dispatcher")
    r = await client.put("/operator/loadboards/truckstop", headers=h, json={
        "username": "test-user", "password": "test-pass-123", "integration_id": "12345",
    })
    assert r.status_code == 403
    assert (await client.get("/operator/loadboards", headers=h)).status_code == 200


@requires_postgres
async def test_production_without_a_key_saves_nothing(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch,
) -> None:
    carrier, h = await _setup(db_session)
    monkeypatch.setattr(settings, "env", "production")
    monkeypatch.delenv("ENCRYPTION_KEY", raising=False)
    r = await client.put("/operator/loadboards/truckstop", headers=h, json={
        "username": "test-user", "password": "test-pass-123", "integration_id": "12345",
    })
    assert r.status_code == 503
    await db_session.refresh(carrier)
    assert carrier.truckstop_login_encrypted is None


@requires_postgres
async def test_switch_off_means_no_truckstop_call(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch,
    no_warp: None, truckstop_calls: list[str],
) -> None:
    monkeypatch.setattr(settings, "loadboard_truckstop_enabled", False)
    carrier, h = await _setup(db_session)
    carrier.truckstop_login_encrypted = ts.encrypt_login(LOGIN)
    await db_session.commit()
    r = await client.post("/operator/loads/search", headers=h,
                          json={"origin_state": "CA", "destination_state": "GA"})
    assert r.status_code == 200, r.text
    assert truckstop_calls == []
    body = r.json()
    assert "truckstop" not in body["sources"]
    board = next(b for b in body["boards"] if b["source"] == "truckstop")
    assert board["connected"] is False and board["searched"] is False
    assert "switched on" in board["needs"]


@requires_postgres
async def test_carrier_without_a_login_means_no_truckstop_call(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch,
    no_warp: None, truckstop_calls: list[str],
) -> None:
    monkeypatch.setattr(settings, "loadboard_truckstop_enabled", True)
    _, h = await _setup(db_session)
    r = await client.post("/operator/loads/search", headers=h,
                          json={"origin_state": "CA", "destination_state": "GA"})
    assert r.status_code == 200, r.text
    assert truckstop_calls == []
    board = next(b for b in r.json()["boards"] if b["source"] == "truckstop")
    assert board["connected"] is False and "Truckstop login" in board["needs"]


@requires_postgres
async def test_connected_truckstop_results_join_the_search(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch,
    no_warp: None, truckstop_calls: list[str],
) -> None:
    monkeypatch.setattr(settings, "loadboard_truckstop_enabled", True)
    carrier, h = await _setup(db_session)
    carrier.truckstop_login_encrypted = ts.encrypt_login(LOGIN)
    await db_session.commit()
    r = await client.post("/operator/loads/search", headers=h,
                          json={"origin_state": "CA", "destination_state": "GA"})
    assert r.status_code == 200, r.text
    assert len(truckstop_calls) == 1
    assert "<web:UserName>test-user</web:UserName>" in truckstop_calls[0]
    body = r.json()
    assert "truckstop" in body["sources"]
    ids = {res["external_load_id"] for res in body["results"] if res["source"] == "truckstop"}
    assert ids == {"6714481", "6714482"}
    board = next(b for b in body["boards"] if b["source"] == "truckstop")
    assert board["connected"] is True and board["searched"] is True and board["problem"] == ""
    # Only the fields shown are cached; Truckstop's raw reply is not kept.
    cached = (await db_session.execute(
        select(LoadBoardCache).where(
            LoadBoardCache.carrier_id == carrier.id, LoadBoardCache.source == "truckstop"
        )
    )).scalars().all()
    assert len(cached) == 2 and all(row.raw_json is None for row in cached)


@requires_postgres
async def test_a_truckstop_failure_is_the_boards_message_not_a_failed_search(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch,
    no_warp: None,
) -> None:
    monkeypatch.setattr(settings, "loadboard_truckstop_enabled", True)

    async def refuse(*_: Any, **__: Any) -> str:
        raise ts.TruckstopError("Truckstop said: Invalid UserName or Password")

    monkeypatch.setattr(ts, "_post", refuse)
    carrier, h = await _setup(db_session)
    carrier.truckstop_login_encrypted = ts.encrypt_login(LOGIN)
    await db_session.commit()
    r = await client.post("/operator/loads/search", headers=h,
                          json={"origin_state": "CA", "destination_state": "GA"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert "truckstop" not in body["sources"]
    board = next(b for b in body["boards"] if b["source"] == "truckstop")
    assert board["searched"] is False
    assert board["problem"] == "Truckstop said: Invalid UserName or Password"
