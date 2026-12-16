"""Connect Gmail: only a signed-in owner can start it, and Google's callback
only stores tokens for the owner and carrier that started it.

GET /gmail/auth used to take any carrier id from anyone, and the callback
trusted the carrier id Google echoed back, so anyone could connect their own
Gmail to someone else's carrier. These tests hold the new shape. Nothing here
talks to Google; every name and address is made up.
"""

import uuid
from typing import Any
from urllib.parse import parse_qs, urlsplit

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.jwt import create_access_token, hash_password
from src.config import settings
from src.db.models import Carrier, User, UserRole
from src.routes import gmail_oauth, gmail_watch
from src.services.oauth_state import BadState, make_state, read_state
from tests.conftest import requires_postgres


@pytest.fixture(autouse=True)
def _google_app(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "gmail_client_id", "client-id.example")
    monkeypatch.setattr(settings, "gmail_client_secret", "client-secret-example")
    monkeypatch.setattr(settings, "gmail_redirect_uri", "https://api.example.com/gmail/callback")


def test_only_known_dashboards_are_sent_back_to() -> None:
    assert gmail_oauth.dashboard_origin("https://olinkgo.us/settings") == "https://olinkgo.us"
    assert gmail_oauth.dashboard_origin("http://localhost:3000") == "http://localhost:3000"
    preview = "https://operator-dashboard-abc123-oli-olis-projects.vercel.app"
    assert gmail_oauth.dashboard_origin(preview) == preview
    for bad in ("https://evil.example", "https://olinkgo.us.evil.example",
                "https://someone-else.vercel.app", "javascript:alert(1)", None, ""):
        assert gmail_oauth.dashboard_origin(bad) == gmail_oauth.DEFAULT_DASHBOARD


def test_the_state_names_the_owner_and_cannot_be_reused_for_another_purpose() -> None:
    carrier, user = uuid.uuid4(), uuid.uuid4()
    url = gmail_oauth.google_signin_url(carrier, user, "dispatch@example.com",
                                        "https://olinkgo.us")
    q = parse_qs(urlsplit(url).query)
    assert q["login_hint"] == ["dispatch@example.com"]
    signed = read_state(q["state"][0], "gmail")
    assert signed["c"] == carrier and signed["u"] == user and signed["b"] == "https://olinkgo.us"
    with pytest.raises(BadState):
        read_state(q["state"][0], "outlook")
    with pytest.raises(BadState):
        read_state(str(carrier), "gmail")  # the old bare carrier id


async def _setup(db: AsyncSession, role: str = "owner") -> tuple[Carrier, User, dict[str, str]]:
    carrier = Carrier(name=f"Gmail Test {uuid.uuid4().hex[:6]}")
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


class _FakeGoogle:
    calls: list[dict[str, Any]] = []

    def __init__(self, *a: Any, **k: Any) -> None:
        pass

    async def __aenter__(self) -> "_FakeGoogle":
        return self

    async def __aexit__(self, *a: Any) -> None:
        return None

    async def post(self, url: str, data: dict[str, Any], **k: Any) -> Any:
        _FakeGoogle.calls.append(data)

        class R:
            status_code = 200

            def json(self) -> dict[str, str]:
                return {"access_token": "access-example", "refresh_token": "refresh-example"}

        return R()


@pytest.fixture()
def google(monkeypatch: pytest.MonkeyPatch) -> list[dict[str, Any]]:
    _FakeGoogle.calls = []
    monkeypatch.setattr(gmail_oauth.httpx, "AsyncClient", _FakeGoogle)
    watched: list[Any] = []

    async def fake_watch(carrier: Any) -> None:
        watched.append(carrier.id)

    monkeypatch.setattr(gmail_watch, "_watch_carrier", fake_watch)
    return _FakeGoogle.calls


@requires_postgres
async def test_the_old_start_address_is_gone(client: AsyncClient) -> None:
    r = await client.get(f"/gmail/auth?carrier_id={uuid.uuid4()}", follow_redirects=False)
    assert r.status_code == 410


@requires_postgres
async def test_only_an_owner_can_start(client: AsyncClient, db_session: AsyncSession) -> None:
    _, _, h = await _setup(db_session, role="dispatcher")
    r = await client.post("/operator/mailbox/gmail/start", headers=h, json={})
    assert r.status_code == 403
    r = await client.post("/operator/mailbox/gmail/start", json={})
    assert r.status_code in (401, 403)


@requires_postgres
async def test_owner_connects_and_lands_back_on_settings(
    client: AsyncClient, db_session: AsyncSession, google: list[dict[str, Any]]
) -> None:
    carrier, _, h = await _setup(db_session)
    r = await client.post("/operator/mailbox/gmail/start", headers=h,
                          json={"email": "dispatch@example.com",
                                "back_to": "http://localhost:3000"})
    assert r.status_code == 200
    state = parse_qs(urlsplit(r.json()["url"]).query)["state"][0]

    r = await client.get("/gmail/callback", params={"code": "c1", "state": state},
                         follow_redirects=False)
    assert r.status_code == 303
    assert r.headers["location"] == "http://localhost:3000/settings?tab=connections&gmail=connected"
    assert len(google) == 1
    await db_session.refresh(carrier)
    assert carrier.email_provider == "gmail"
    assert carrier.email_oauth["refresh_token"] == "refresh-example"


@requires_postgres
async def test_a_forged_or_bare_state_stores_nothing(
    client: AsyncClient, db_session: AsyncSession, google: list[dict[str, Any]]
) -> None:
    carrier, _, _ = await _setup(db_session)
    for state in (str(carrier.id), "not-a-state"):
        r = await client.get("/gmail/callback", params={"code": "c1", "state": state},
                             follow_redirects=False)
        assert r.status_code == 400
    assert google == []
    await db_session.refresh(carrier)
    assert carrier.email_oauth is None


@requires_postgres
async def test_a_state_for_someone_who_is_not_an_owner_stores_nothing(
    client: AsyncClient, db_session: AsyncSession, google: list[dict[str, Any]]
) -> None:
    carrier, user, _ = await _setup(db_session, role="dispatcher")
    state = make_state("gmail", carrier.id, user.id, {"b": "https://olinkgo.us"})
    r = await client.get("/gmail/callback", params={"code": "c1", "state": state},
                         follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"].endswith("gmail=not_owner")
    assert google == []
    await db_session.refresh(carrier)
    assert carrier.email_oauth is None

    # An owner of one carrier can't aim the sign-in at another carrier.
    other, _, _ = await _setup(db_session)
    _, owner, _ = await _setup(db_session)
    state = make_state("gmail", other.id, owner.id)
    r = await client.get("/gmail/callback", params={"code": "c1", "state": state},
                         follow_redirects=False)
    assert r.headers["location"].endswith("gmail=not_owner")
    assert google == []


@requires_postgres
async def test_cancelling_on_google_goes_back_without_storing(
    client: AsyncClient, db_session: AsyncSession, google: list[dict[str, Any]]
) -> None:
    carrier, user, _ = await _setup(db_session)
    state = make_state("gmail", carrier.id, user.id, {"b": "https://olinkgo.us"})
    r = await client.get("/gmail/callback", params={"error": "access_denied", "state": state},
                         follow_redirects=False)
    assert r.headers["location"] == "https://olinkgo.us/settings?tab=connections&gmail=cancelled"
    assert google == []


@requires_postgres
async def test_restarting_one_watch_needs_the_cron_secret(
    client: AsyncClient, db_session: AsyncSession, google: list[dict[str, Any]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    carrier, _, h = await _setup(db_session)
    monkeypatch.setattr(settings, "cron_secret", "cron-secret-example")
    url = f"/gmail/watch/{carrier.id}"
    assert (await client.post(url)).status_code == 422  # no header at all
    assert (await client.post(url, headers={"X-Cron-Secret": "wrong"})).status_code == 403
    assert (await client.post(url, headers=h)).status_code == 422  # a sign-in isn't the secret
    r = await client.post(url, headers={"X-Cron-Secret": "cron-secret-example"})
    assert r.status_code == 400  # past the check: this carrier has no Gmail sign-in yet

    monkeypatch.setattr(settings, "cron_secret", "")
    r = await client.post(url, headers={"X-Cron-Secret": ""})
    assert r.status_code == 403  # an unset secret refuses everyone
