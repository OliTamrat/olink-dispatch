"""A second carrier on Dispatch must never see, steal or break the first one's data.

Each test here pins a place where something was looked up across all carriers
(by a shared key, an email address, a provider id or a phone number) when it
belongs to one. Every name, number and address is made up.
"""

import base64
import json
import uuid
from collections.abc import AsyncIterator, Iterator
from datetime import timedelta
from types import SimpleNamespace
from typing import Any
from urllib.parse import parse_qs, urlsplit

import pytest
from fastapi import HTTPException
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.jwt import create_access_token, hash_password
from src.config import settings
from src.db.models import (
    Carrier,
    Driver,
    DriverStateMileage,
    EmailMessage,
    EmailThread,
    SmsSendLog,
    Truck,
    User,
    UserRole,
)
from src.db.session import get_db
from src.integrations.email.base import EmailMessage as ProviderMessage
from src.integrations.email.base import EmailThread as ProviderThread
from src.main import app
from src.middleware import ratelimit
from src.middleware.ratelimit import RateLimit
from src.utils.time import utcnow
from tests.conftest import requires_postgres


@pytest.fixture(autouse=True)
def _reset_rate_limits() -> Iterator[None]:
    ratelimit._BUCKETS.clear()
    yield
    ratelimit._BUCKETS.clear()


async def _setup(
    db: AsyncSession, role: str = "owner", email_address: str | None = None
) -> tuple[Carrier, User, dict[str, str]]:
    carrier = Carrier(name=f"Carrier {uuid.uuid4().hex[:6]}", email_address=email_address)
    db.add(carrier)
    await db.flush()
    user = User(email=f"{role}-{uuid.uuid4().hex[:8]}@example.com", full_name="Test",
                hashed_password=hash_password("testpass1"))
    db.add(user)
    await db.flush()
    db.add(UserRole(user_id=user.id, carrier_id=carrier.id, role=role))
    await db.commit()
    token = create_access_token(user_id=user.id, carrier_id=carrier.id, role=role)
    return carrier, user, {"Authorization": f"Bearer {token}"}


# --------------------------------------------------------------------------- #
# 1. Ezlogz reads only the carrier's own fleet                                 #
# --------------------------------------------------------------------------- #


def test_ezlogz_client_sends_the_carriers_own_fleet_key(monkeypatch: pytest.MonkeyPatch) -> None:
    from src.integrations.eld.ezlogz import EzlogzClient

    monkeypatch.setattr(settings, "ezlogz_client_key", "partner-key-example")
    client = EzlogzClient(app_key="fleet-key-a")
    assert client._client.headers["App-Key"] == "fleet-key-a"
    assert client._client.headers["X-Client-Key"] == "partner-key-example"


def test_ezlogz_has_no_shared_fleet_key(monkeypatch: pytest.MonkeyPatch) -> None:
    from src.integrations.eld.ezlogz import EzlogzClient

    monkeypatch.setattr(settings, "ezlogz_client_key", "partner-key-example")
    assert not hasattr(settings, "ezlogz_app_key")
    with pytest.raises(TypeError):
        EzlogzClient()  # type: ignore[call-arg]
    with pytest.raises(RuntimeError):
        EzlogzClient(app_key="")


@requires_postgres
async def test_each_carrier_gets_an_ezlogz_client_for_its_own_key(
    db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    from src.routes.eld_api import _get_provider

    monkeypatch.setattr(settings, "ezlogz_client_key", "partner-key-example")
    a, _, _ = await _setup(db_session)
    b, _, _ = await _setup(db_session)
    a.eld_provider_name, a.eld_credentials = "ezlogz", {"api_key": "fleet-key-a"}
    b.eld_provider_name, b.eld_credentials = "ezlogz", {"api_key": "fleet-key-b"}
    await db_session.commit()

    assert (await _get_provider(a.id, db_session))._client.headers["App-Key"] == "fleet-key-a"
    assert (await _get_provider(b.id, db_session))._client.headers["App-Key"] == "fleet-key-b"

    b.eld_credentials = {}
    await db_session.commit()
    with pytest.raises(HTTPException) as exc:
        await _get_provider(b.id, db_session)
    assert exc.value.status_code == 400  # not connected; no other fleet's key is borrowed


# --------------------------------------------------------------------------- #
# 2. One dispatch mailbox address, one carrier                                 #
# --------------------------------------------------------------------------- #


def _signup(dispatch_email: str) -> dict[str, str]:
    return {
        "company_name": "Second Freight", "full_name": "Sam Second",
        "email": f"{uuid.uuid4().hex[:8]}@example.com", "password": "second-pass-1",
        "dispatch_email": dispatch_email,
    }


@requires_postgres
async def test_register_refuses_a_dispatch_address_another_carrier_uses(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await _setup(db_session, email_address="dispatch@first-freight.example.com")
    r = await client.post("/auth/register", json=_signup(" Dispatch@First-Freight.example.com "))
    assert r.status_code == 409, r.text
    assert "another carrier" in r.json()["detail"]
    r = await client.post("/auth/register", json=_signup("dispatch@second-freight.example.com"))
    assert r.status_code == 201, r.text


@requires_postgres
async def test_carrier_update_refuses_an_address_another_carrier_uses(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    await _setup(db_session, email_address="dispatch@first-freight.example.com")
    mine, _, h = await _setup(db_session, email_address="dispatch@second-freight.example.com")

    r = await client.put("/operator/carrier", headers=h,
                         json={"email_address": "DISPATCH@first-freight.example.com"})
    assert r.status_code == 409
    await db_session.refresh(mine)
    assert mine.email_address == "dispatch@second-freight.example.com"

    # Its own address, in another case, is fine.
    r = await client.put("/operator/carrier", headers=h,
                         json={"email_address": "Dispatch@Second-Freight.example.com"})
    assert r.status_code == 200


def _push(address: str) -> dict[str, Any]:
    data = json.dumps({"emailAddress": address, "historyId": 250}).encode()
    return {"message": {"data": base64.b64encode(data).decode()}}


@requires_postgres
async def test_gmail_push_for_a_shared_address_is_acknowledged_not_a_500(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    # Two rows saved before the uniqueness check existed, neither signed in.
    await _setup(db_session, email_address="shared@example.com")
    await _setup(db_session, email_address="Shared@example.com")
    r = await client.post("/webhooks/gmail", json=_push("shared@example.com"))
    assert r.status_code == 200
    assert r.json() == {"status": "ignored", "reason": "ambiguous_carrier"}


@requires_postgres
async def test_gmail_push_goes_to_the_one_carrier_signed_in_to_a_shared_address(
    db_session: AsyncSession,
) -> None:
    from src.routes.webhooks_gmail import _carrier_for_mailbox

    await _setup(db_session, email_address="shared@example.com")
    signed, _, _ = await _setup(db_session, email_address="shared@example.com")
    signed.email_oauth = {"refresh_token": "refresh-example"}
    signed.email_provider = "gmail"
    await db_session.commit()

    carrier, _ = await _carrier_for_mailbox(db_session, "SHARED@example.com")
    assert carrier is not None and carrier.id == signed.id


class _FakeGoogle:
    """Google's token exchange and Gmail profile call, made up."""

    address = "dispatch@example.com"

    def __init__(self, *a: Any, **k: Any) -> None:
        pass

    async def __aenter__(self) -> "_FakeGoogle":
        return self

    async def __aexit__(self, *a: Any) -> None:
        return None

    async def post(self, url: str, data: dict[str, Any], **k: Any) -> Any:
        return SimpleNamespace(status_code=200, json=lambda: {
            "access_token": "access-example", "refresh_token": "refresh-example"})

    async def get(self, url: str, **k: Any) -> Any:
        return SimpleNamespace(status_code=200,
                               json=lambda: {"emailAddress": _FakeGoogle.address})


@pytest.fixture()
def google(monkeypatch: pytest.MonkeyPatch) -> type[_FakeGoogle]:
    from src.routes import gmail_oauth, gmail_watch

    monkeypatch.setattr(settings, "gmail_client_id", "client-id.example")
    monkeypatch.setattr(settings, "gmail_client_secret", "client-secret-example")
    monkeypatch.setattr(settings, "gmail_redirect_uri", "https://api.example.com/gmail/callback")
    monkeypatch.setattr(gmail_oauth.httpx, "AsyncClient", _FakeGoogle)

    async def fake_watch(carrier: Any) -> None:
        return None

    monkeypatch.setattr(gmail_watch, "_watch_carrier", fake_watch)
    return _FakeGoogle


async def _connect_gmail(client: AsyncClient, h: dict[str, str]) -> str:
    r = await client.post("/operator/mailbox/gmail/start", headers=h,
                          json={"back_to": "http://localhost:3000"})
    assert r.status_code == 200, r.text
    state = parse_qs(urlsplit(r.json()["url"]).query)["state"][0]
    r = await client.get("/gmail/callback", params={"code": "c1", "state": state},
                         follow_redirects=False)
    assert r.status_code == 303
    return r.headers["location"]


@requires_postgres
async def test_gmail_sign_in_records_the_address_actually_connected(
    client: AsyncClient, db_session: AsyncSession, google: type[_FakeGoogle]
) -> None:
    carrier, _, h = await _setup(db_session, email_address="typed-at-signup@example.com")
    google.address = "real-inbox@example.com"
    assert (await _connect_gmail(client, h)).endswith("gmail=connected")
    await db_session.refresh(carrier)
    assert carrier.email_address == "real-inbox@example.com"
    assert carrier.email_oauth["refresh_token"] == "refresh-example"


@requires_postgres
async def test_gmail_sign_in_refuses_a_mailbox_another_carrier_has(
    client: AsyncClient, db_session: AsyncSession, google: type[_FakeGoogle]
) -> None:
    await _setup(db_session, email_address="first-inbox@example.com")
    carrier, _, h = await _setup(db_session, email_address="second@example.com")
    google.address = "First-Inbox@example.com"
    assert (await _connect_gmail(client, h)).endswith("gmail=address_in_use")
    await db_session.refresh(carrier)
    assert carrier.email_oauth is None
    assert carrier.email_address == "second@example.com"


# --------------------------------------------------------------------------- #
# 3. Provider thread and message ids are per carrier                           #
# --------------------------------------------------------------------------- #


def _thread(thread_id: str, message_id: str) -> ProviderThread:
    msg = ProviderMessage(
        provider_message_id=message_id, provider_thread_id=thread_id, direction="inbound",
        from_addr="loads@broker.example.com", to_addr="dispatch@example.com",
        subject="Load available", body_text="Dry van, Dallas to Tulsa", body_html="",
        sent_at=None, label_ids=["INBOX"],
    )
    return ProviderThread(provider_thread_id=thread_id, messages=[msg])


@requires_postgres
async def test_same_provider_ids_in_two_carriers_are_two_threads(
    db_session: AsyncSession,
) -> None:
    from src.routes.webhooks_gmail import _upsert_thread

    a, _, _ = await _setup(db_session)
    b, _, _ = await _setup(db_session)

    row_a, new_a, ids_a = await _upsert_thread(db_session, a, _thread("t-1", "m-1"))
    row_b, new_b, ids_b = await _upsert_thread(db_session, b, _thread("t-1", "m-1"))
    await db_session.commit()

    assert row_a is not None and row_b is not None
    assert row_a.id != row_b.id
    assert (row_a.carrier_id, row_b.carrier_id) == (a.id, b.id)
    assert new_a and new_b and ids_a == {"m-1"} and ids_b == {"m-1"}

    # A redelivered push for B is still idempotent and stays in B's thread.
    again, is_new, ids = await _upsert_thread(db_session, b, _thread("t-1", "m-1"))
    await db_session.commit()
    assert again is not None and again.id == row_b.id and not is_new and ids == set()

    threads = (await db_session.execute(
        select(EmailThread).where(EmailThread.provider_thread_id == "t-1"))).scalars().all()
    msgs = (await db_session.execute(
        select(EmailMessage).where(EmailMessage.gmail_message_id == "m-1"))).scalars().all()
    assert len(threads) == 2 and len(msgs) == 2


# --------------------------------------------------------------------------- #
# 4. A driver's phone on two carriers does not crash sign-in                   #
# --------------------------------------------------------------------------- #


class _TwoDriversDb:
    """A database where the review phone is on two carriers."""

    rows = [
        SimpleNamespace(id=uuid.uuid4(), carrier_id=uuid.uuid4(), full_name="Jordan Hale",
                        preferred_language="en"),
        SimpleNamespace(id=uuid.uuid4(), carrier_id=uuid.uuid4(), full_name="Jordan Hale",
                        preferred_language="en"),
    ]

    async def execute(self, stmt: object) -> Any:
        rows = self.rows
        return SimpleNamespace(scalars=lambda: SimpleNamespace(all=lambda: rows))


@pytest.fixture
async def two_driver_api(monkeypatch: pytest.MonkeyPatch) -> AsyncIterator[AsyncClient]:
    from src.routes import driver_api

    def no_twilio() -> None:
        raise RuntimeError("no Twilio in tests")

    monkeypatch.setattr(driver_api, "_twilio", no_twilio)

    async def fake_db() -> AsyncIterator[_TwoDriversDb]:
        yield _TwoDriversDb()

    app.dependency_overrides[get_db] = fake_db
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
        yield c
    app.dependency_overrides.pop(get_db, None)


async def test_driver_sign_in_with_a_phone_on_two_carriers_is_a_clear_409(
    two_driver_api: AsyncClient,
) -> None:
    from src.routes.driver_api import REVIEW_CODE, REVIEW_PHONE

    r = await two_driver_api.post("/driver/auth/verify",
                                  json={"phone": REVIEW_PHONE, "code": REVIEW_CODE})
    assert r.status_code == 409
    assert "more than one carrier" in r.json()["detail"]
    assert "access_token" not in r.json()


# --------------------------------------------------------------------------- #
# 5. STOP covers the number everywhere; replies go to who texted last          #
# --------------------------------------------------------------------------- #


@requires_postgres
async def test_stop_and_start_apply_to_every_carrier_with_the_number(
    db_session: AsyncSession,
) -> None:
    from src.services.sms_compliance import handle_opt_in, handle_opt_out

    a, _, _ = await _setup(db_session)
    b, _, _ = await _setup(db_session)
    d_a = Driver(carrier_id=a.id, full_name="Kim Road", phone="+14105550111")
    d_b = Driver(carrier_id=b.id, full_name="Kim Road", phone="(410) 555-0111")
    db_session.add_all([d_a, d_b])
    await db_session.commit()

    assert await handle_opt_out(db_session, "+1 410 555 0111")
    await db_session.commit()
    await db_session.refresh(d_a)
    await db_session.refresh(d_b)
    assert d_a.sms_opted_out and d_b.sms_opted_out

    assert await handle_opt_in(db_session, "+14105550111")
    await db_session.commit()
    await db_session.refresh(d_a)
    await db_session.refresh(d_b)
    assert not d_a.sms_opted_out and not d_b.sms_opted_out


@requires_postgres
async def test_inbound_text_goes_to_the_carrier_that_texted_the_number_last(
    db_session: AsyncSession,
) -> None:
    from src.services.sms_compliance import driver_for_inbound_sms

    a, _, _ = await _setup(db_session)
    b, _, _ = await _setup(db_session)
    d_a = Driver(carrier_id=a.id, full_name="Kim Road", phone="+14105550112")
    d_b = Driver(carrier_id=b.id, full_name="Kim Road", phone="+14105550112")
    db_session.add_all([d_a, d_b])
    await db_session.flush()
    now = utcnow()
    db_session.add_all([
        SmsSendLog(driver_id=d_a.id, carrier_id=a.id, message_body="check call",
                   sent_at=now - timedelta(hours=1)),
        SmsSendLog(driver_id=d_b.id, carrier_id=b.id, message_body="check call",
                   sent_at=now - timedelta(days=2)),
    ])
    await db_session.commit()

    chosen = await driver_for_inbound_sms(db_session, "+14105550112")
    assert chosen is not None and chosen.id == d_a.id

    db_session.add(SmsSendLog(driver_id=d_b.id, carrier_id=b.id, message_body="new load",
                              sent_at=now))
    await db_session.commit()
    chosen = await driver_for_inbound_sms(db_session, "4105550112")
    assert chosen is not None and chosen.id == d_b.id


# --------------------------------------------------------------------------- #
# 6. Sign-up is rate limited like sign-in                                      #
# --------------------------------------------------------------------------- #


class _Req:
    def __init__(self, ip: str) -> None:
        self.headers: dict[str, str] = {}
        self.client = SimpleNamespace(host=ip)


async def test_register_has_a_rate_limit() -> None:
    route = next(r for r in app.routes
                 if getattr(r, "path", "") == "/auth/register" and "POST" in r.methods)
    limits = [d.call for d in route.dependant.dependencies if isinstance(d.call, RateLimit)]
    assert [lim.name for lim in limits] == ["register"]
    limit = limits[0]
    for _ in range(limit.times):
        await limit(_Req("198.51.100.7"))
    with pytest.raises(HTTPException) as exc:
        await limit(_Req("198.51.100.7"))
    assert exc.value.status_code == 429
    await limit(_Req("198.51.100.8"))  # another caller is unaffected


# --------------------------------------------------------------------------- #
# 7. The live stream follows the token's carrier                               #
# --------------------------------------------------------------------------- #


@pytest.fixture
def one_event_stream(monkeypatch: pytest.MonkeyPatch) -> None:
    from src.routes import sse_api

    async def gen(request: Any, carrier_id: uuid.UUID) -> AsyncIterator[str]:
        yield f"event: connected\ndata: {json.dumps({'carrier_id': str(carrier_id)})}\n\n"

    monkeypatch.setattr(sse_api, "_event_generator", gen)


@requires_postgres
async def test_stream_opens_for_the_tokens_carrier(
    client: AsyncClient, db_session: AsyncSession, one_event_stream: None
) -> None:
    carrier, _, h = await _setup(db_session, role="dispatcher")
    r = await client.get("/operator/stream", headers=h)
    assert r.status_code == 200, r.text
    assert str(carrier.id) in r.text

    token = h["Authorization"].removeprefix("Bearer ")
    r = await client.get("/operator/stream", params={"token": token})
    assert r.status_code == 200
    assert str(carrier.id) in r.text


@requires_postgres
async def test_stream_refuses_a_carrier_the_user_is_not_on(
    client: AsyncClient, db_session: AsyncSession, one_event_stream: None
) -> None:
    other, _, _ = await _setup(db_session)
    _, user, _ = await _setup(db_session)
    forged = create_access_token(user_id=user.id, carrier_id=other.id, role="owner")
    r = await client.get("/operator/stream", params={"token": forged})
    assert r.status_code == 403
    r = await client.get("/operator/stream", params={"token": "not-a-token"})
    assert r.status_code == 401


# --------------------------------------------------------------------------- #
# 9. IFTA mileage only takes the carrier's own truck                           #
# --------------------------------------------------------------------------- #


@requires_postgres
async def test_ifta_mileage_refuses_another_carriers_truck(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    mine, _, h = await _setup(db_session)
    other, _, _ = await _setup(db_session)
    driver = Driver(carrier_id=mine.id, full_name="Lee Haul", phone="+14105550113")
    my_truck = Truck(carrier_id=mine.id, unit_number="101")
    their_truck = Truck(carrier_id=other.id, unit_number="900")
    db_session.add_all([driver, my_truck, their_truck])
    await db_session.commit()

    body = {"driver_id": str(driver.id), "quarter": "2026-Q4", "state": "MD", "miles": 120}
    r = await client.put("/operator/ifta/mileage", headers=h,
                         json={**body, "truck_id": str(their_truck.id)})
    assert r.status_code == 404
    r = await client.put("/operator/ifta/mileage", headers=h,
                         json={**body, "truck_id": "not-a-uuid"})
    assert r.status_code == 400
    assert (await db_session.execute(select(DriverStateMileage))).scalars().all() == []

    r = await client.put("/operator/ifta/mileage", headers=h,
                         json={**body, "truck_id": str(my_truck.id)})
    assert r.status_code == 200, r.text
    row = (await db_session.execute(select(DriverStateMileage))).scalar_one()
    assert row.truck_id == my_truck.id
