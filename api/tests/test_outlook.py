"""Outlook and Microsoft 365 inboxes, through Microsoft Graph.

The pure tests drive the provider against a fake Graph (httpx.MockTransport)
and run everywhere. The flow tests drive the real routes and the poller
against Postgres and skip unless TEST_DATABASE_URL is set. Every name,
address, id and token here is made up; nothing reaches Microsoft.
"""

import json
import uuid
from collections.abc import Callable, Iterator
from typing import Any
from urllib.parse import parse_qs, urlparse

import httpx
import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.jwt import create_access_token, hash_password
from src.config import settings
from src.db.models import Carrier, User, UserRole
from src.integrations.email import outlook as outlook_mod
from src.integrations.email.base import EmailThread as ProviderThread
from src.integrations.email.factory import get_email_provider, mailbox_connected
from src.integrations.email.imap import MailboxConnectError, MailboxLoginError
from src.integrations.email.outlook import OutlookProvider
from src.middleware import ratelimit
from src.routes import webhooks_gmail
from src.services import mailbox_poll
from src.services.encryption import decrypt, encrypt
from src.services.oauth_state import BadState, check_state, make_state
from tests.conftest import requires_postgres

ADDRESS = "dispatch@example-carrier.com"
Handler = Callable[[httpx.Request], httpx.Response]


@pytest.fixture(autouse=True)
def _fresh() -> Iterator[None]:
    outlook_mod._ACCESS.clear()
    ratelimit._BUCKETS.clear()
    yield
    outlook_mod._ACCESS.clear()
    ratelimit._BUCKETS.clear()


@pytest.fixture()
def ms_app(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "microsoft_client_id", "test-client-id")
    monkeypatch.setattr(settings, "microsoft_client_secret", "test-client-secret")
    monkeypatch.setattr(settings, "microsoft_redirect_uri", "https://dash.example.com/settings/outlook")


class FakeGraph:
    """Records every request and answers with the handler for its path."""

    def __init__(self) -> None:
        self.calls: list[httpx.Request] = []
        self.routes: list[tuple[str, str, Handler]] = []
        self.token_calls = 0
        self.rotate_to: str | None = None
        self.token_error: str | None = None

    def on(self, method: str, path_prefix: str, handler: Handler) -> None:
        self.routes.append((method, path_prefix, handler))

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.calls.append(request)
        if request.url.host == "login.microsoftonline.com":
            self.token_calls += 1
            if self.token_error:
                return httpx.Response(400, json={"error": self.token_error})
            body: dict[str, Any] = {"access_token": f"at-{self.token_calls}", "expires_in": 3600}
            if self.rotate_to:
                body["refresh_token"] = self.rotate_to
            return httpx.Response(200, json=body)
        path = request.url.path.removeprefix("/v1.0")
        for method, prefix, handler in self.routes:
            if request.method == method and (path == prefix or path.startswith(prefix)):
                return handler(request)
        return httpx.Response(404, json={"error": {"code": "NotFound"}})

    def provider(self, address: str = ADDRESS) -> OutlookProvider:
        client = httpx.Client(transport=httpx.MockTransport(self))
        return OutlookProvider(
            {"address": address, "refresh_token_enc": encrypt("rt-1"), "_carrier": "c1"},
            client=client,
        )

    def graph_calls(self) -> list[httpx.Request]:
        return [c for c in self.calls if c.url.host == "graph.microsoft.com"]


def _json(payload: Any, status: int = 200) -> Handler:
    return lambda request: httpx.Response(status, json=payload)


# --------------------------------------------------------------------------- #
# Signed state                                                                  #
# --------------------------------------------------------------------------- #


def test_state_only_works_for_the_same_person_carrier_and_purpose() -> None:
    carrier, user = uuid.uuid4(), uuid.uuid4()
    state = make_state("outlook", carrier, user)
    check_state(state, "outlook", carrier, user)
    with pytest.raises(BadState):
        check_state(state, "outlook", carrier, uuid.uuid4())
    with pytest.raises(BadState):
        check_state(state, "outlook", uuid.uuid4(), user)
    with pytest.raises(BadState):
        check_state(state, "quickbooks", carrier, user)
    with pytest.raises(BadState):
        check_state(state + "x", "outlook", carrier, user)


def test_a_state_is_not_a_sign_in_token() -> None:
    from jose import JWTError, jwt

    state = make_state("outlook", uuid.uuid4(), uuid.uuid4())
    with pytest.raises(JWTError):
        jwt.decode(state, settings.jwt_secret, algorithms=["HS256"])


# --------------------------------------------------------------------------- #
# Provider against a fake Graph                                                 #
# --------------------------------------------------------------------------- #


def test_not_configured_without_the_microsoft_app(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "microsoft_client_id", "")
    assert outlook_mod.outlook_configured() is False


def test_first_check_only_marks_the_newest_message(ms_app: None) -> None:
    graph = FakeGraph()
    graph.on("GET", "/me/mailFolders/inbox/messages",
             _json({"value": [{"id": "m9", "receivedDateTime": "2026-12-15T10:00:00Z"}]}))
    found = graph.provider().list_new(None, [], 20)
    assert found == {"threads": [], "cursor": "2026-12-15T10:00:00Z", "cursor_ids": ["m9"]}
    params = graph.graph_calls()[0].url.params
    assert params["$orderby"] == "receivedDateTime desc" and params["$top"] == "1"


def test_new_mail_is_grouped_by_conversation_and_skips_what_was_seen(ms_app: None) -> None:
    graph = FakeGraph()
    graph.on("GET", "/me/mailFolders/inbox/messages", _json({"value": [
        {"id": "m9", "conversationId": "c-old", "receivedDateTime": "2026-12-15T10:00:00Z"},
        {"id": "m10", "conversationId": "c-a", "receivedDateTime": "2026-12-15T10:00:00Z"},
        {"id": "m11", "conversationId": "c-b", "receivedDateTime": "2026-12-15T10:05:00Z"},
        {"id": "m12", "conversationId": "c-a", "receivedDateTime": "2026-12-15T10:05:00Z"},
    ]}))
    found = graph.provider().list_new("2026-12-15T10:00:00Z", ["m9"], 20)
    assert found["threads"] == [{"id": "c-a"}, {"id": "c-b"}]
    assert found["cursor"] == "2026-12-15T10:05:00Z"
    assert found["cursor_ids"] == ["m11", "m12"]
    sent_filter = graph.graph_calls()[0].url.params["$filter"]
    assert "receivedDateTime ge 2026-12-15T10:00:00Z" in sent_filter


def test_too_many_conversations_wait_for_the_next_check(ms_app: None) -> None:
    graph = FakeGraph()
    graph.on("GET", "/me/mailFolders/inbox/messages", _json({"value": [
        {"id": f"m{i}", "conversationId": f"c{i}", "receivedDateTime": f"2026-12-15T10:0{i}:00Z"}
        for i in range(5)
    ]}))
    found = graph.provider().list_new("2026-12-15T09:00:00Z", [], 2)
    assert found["threads"] == [{"id": "c0"}, {"id": "c1"}]
    assert found["cursor"] == "2026-12-15T10:01:00Z" and found["cursor_ids"] == ["m1"]


def test_a_thread_reads_in_order_and_knows_our_own_replies(ms_app: None) -> None:
    graph = FakeGraph()
    graph.on("GET", "/me/messages/m1/attachments", _json({"value": [
        {"@odata.type": "#microsoft.graph.fileAttachment", "id": "a1",
         "name": "ratecon.pdf", "contentType": "application/pdf", "size": 1200},
        {"@odata.type": "#microsoft.graph.itemAttachment", "id": "a2", "name": "fwd"},
    ]}))
    graph.on("GET", "/me/messages", _json({"value": [
        {"id": "m2", "conversationId": "c1", "subject": "RE: Load 4411",
         "from": {"emailAddress": {"address": "Dispatch@Example-Carrier.com"}},
         "toRecipients": [{"emailAddress": {"address": "broker@example.com"}}],
         "sentDateTime": "2026-12-15T11:00:00Z", "receivedDateTime": "2026-12-15T11:00:00Z",
         "body": {"contentType": "text", "content": "Yes"}, "hasAttachments": False},
        {"id": "draft", "conversationId": "c1", "isDraft": True,
         "receivedDateTime": "2026-12-15T12:00:00Z"},
        {"id": "m1", "conversationId": "c1", "subject": "Load 4411",
         "from": {"emailAddress": {"address": "broker@example.com"}},
         "toRecipients": [{"emailAddress": {"address": ADDRESS}}],
         "receivedDateTime": "2026-12-15T10:00:00Z",
         "body": {"contentType": "text", "content": "Can you cover this one?"},
         "internetMessageHeaders": [{"name": "Authentication-Results", "value": "spf=pass"}],
         "hasAttachments": True},
    ]}))
    thread = graph.provider().get_thread("c1")
    assert [m.provider_message_id for m in thread.messages] == ["m1", "m2"]
    first, reply = thread.messages
    assert first.direction == "inbound" and reply.direction == "outbound"
    assert first.body_text == "Can you cover this one?" and first.body_html == ""
    assert first.headers == {"authentication-results": "spf=pass"}
    assert [a.filename for a in first.attachments] == ["ratecon.pdf"]
    assert first.attachments[0].attachment_id == "a1"
    convo = [c for c in graph.graph_calls() if c.url.path == "/v1.0/me/messages"][0]
    assert convo.url.params["$filter"] == "conversationId eq 'c1'"
    assert 'IdType="ImmutableId"' in convo.headers["Prefer"]


def test_a_reply_goes_into_the_same_conversation(ms_app: None) -> None:
    graph = FakeGraph()
    graph.on("GET", "/me/messages", _json({"value": [
        {"id": "m1", "receivedDateTime": "2026-12-15T10:00:00Z"},
        {"id": "m2", "receivedDateTime": "2026-12-15T11:00:00Z"},
    ]}))
    graph.on("POST", "/me/messages/m2/createReply", _json({"id": "d1"}, 201))
    graph.on("PATCH", "/me/messages/d1", _json({"id": "d1"}))
    graph.on("POST", "/me/messages/d1/send", _json({}, 202))
    sent = graph.provider().send_reply("c1", "broker@example.com", "Load 4411", "Booked.")
    assert sent == "d1"
    patch = [c for c in graph.calls if c.method == "PATCH"][0]
    body = json.loads(patch.content)
    assert body["toRecipients"] == [{"emailAddress": {"address": "broker@example.com"}}]
    assert body["body"] == {"contentType": "Text", "content": "Booked."}
    posts = [c.url.path for c in graph.calls if c.method == "POST"]
    assert posts[-1] == "/v1.0/me/messages/d1/send"


def test_a_new_email_with_a_big_file_uploads_it_in_pieces(ms_app: None) -> None:
    graph = FakeGraph()
    graph.on("POST", "/me/messages/d1/attachments/createUploadSession",
             _json({"uploadUrl": "https://upload.example.com/session/1"}))
    graph.on("POST", "/me/messages/d1/attachments", _json({}, 201))
    graph.on("POST", "/me/messages/d1/send", _json({}, 202))
    graph.on("POST", "/me/messages", _json({"id": "d1"}, 201))
    puts: list[httpx.Request] = []

    def transport(request: httpx.Request) -> httpx.Response:
        if request.url.host == "upload.example.com":
            puts.append(request)
            assert "authorization" not in {k.lower() for k in request.headers}
            return httpx.Response(200 if len(puts) < 2 else 201, json={})
        return graph(request)

    client = httpx.Client(transport=httpx.MockTransport(transport))
    provider = OutlookProvider(
        {"address": ADDRESS, "refresh_token_enc": encrypt("rt-1")}, client=client
    )
    big = b"x" * (outlook_mod.CHUNK + 10)
    provider.send_with_attachments(
        "ap@example.com", "Invoice 1001", "Attached.",
        [("invoice.pdf", b"%PDF small", "application/pdf"), ("pod.pdf", big, "application/pdf")],
    )
    small = [c for c in graph.calls if c.url.path == "/v1.0/me/messages/d1/attachments"][0]
    assert json.loads(small.content)["name"] == "invoice.pdf"
    assert len(puts) == 2
    assert puts[0].headers["Content-Range"] == f"bytes 0-{outlook_mod.CHUNK - 1}/{len(big)}"
    assert puts[1].headers["Content-Range"].endswith(f"/{len(big)}")
    assert sum(len(p.content) for p in puts) == len(big)


def test_a_failed_attachment_removes_the_draft_and_sends_nothing(ms_app: None) -> None:
    graph = FakeGraph()
    graph.on("POST", "/me/messages/d1/attachments", _json({"error": {}}, 500))
    graph.on("DELETE", "/me/messages/d1", _json({}, 204))
    graph.on("POST", "/me/messages", _json({"id": "d1"}, 201))
    with pytest.raises(MailboxConnectError):
        graph.provider().send_with_attachments(
            "ap@example.com", "Invoice", "x", [("a.pdf", b"%PDF", "application/pdf")]
        )
    assert any(c.method == "DELETE" for c in graph.calls)
    assert not any(c.url.path.endswith("/send") for c in graph.calls)


def test_a_new_refresh_token_is_handed_back_to_be_saved(ms_app: None) -> None:
    graph = FakeGraph()
    graph.rotate_to = "rt-2"
    graph.on("GET", "/me", _json({"mail": ADDRESS}))
    provider = graph.provider()
    assert provider.check_login() == ADDRESS
    assert provider.new_refresh_token_enc and decrypt(provider.new_refresh_token_enc) == "rt-2"
    sent = parse_qs(graph.calls[0].content.decode())
    assert sent["grant_type"] == ["refresh_token"] and sent["refresh_token"] == ["rt-1"]


def test_access_tokens_are_reused_until_microsoft_refuses_one(ms_app: None) -> None:
    graph = FakeGraph()
    answers = iter([401, 200, 200])
    graph.on("GET", "/me", lambda r: httpx.Response(next(answers), json={"mail": ADDRESS}))
    provider = graph.provider()
    provider.check_login()   # 401, new token, then 200
    provider.check_login()   # reuses the second token
    assert graph.token_calls == 2


def test_a_revoked_sign_in_is_a_login_problem(ms_app: None) -> None:
    graph = FakeGraph()
    graph.token_error = "invalid_grant"
    with pytest.raises(MailboxLoginError):
        graph.provider().check_login()
    graph = FakeGraph()
    graph.on("GET", "/me", _json({}, 403))
    with pytest.raises(MailboxLoginError):
        graph.provider().check_login()
    graph = FakeGraph()
    graph.on("GET", "/me", _json({}, 503))
    with pytest.raises(MailboxConnectError):
        graph.provider().check_login()


def test_the_sign_in_code_is_traded_with_the_registered_return_address(ms_app: None) -> None:
    graph = FakeGraph()
    client = httpx.Client(transport=httpx.MockTransport(graph))
    tokens = outlook_mod.exchange_code("the-code", client)
    assert tokens["access_token"] == "at-1"
    sent = parse_qs(graph.calls[0].content.decode())
    assert sent["grant_type"] == ["authorization_code"] and sent["code"] == ["the-code"]
    assert sent["redirect_uri"] == ["https://dash.example.com/settings/outlook"]
    assert sent["client_id"] == ["test-client-id"]


def test_the_factory_reads_outlook_only_when_signed_in(ms_app: None) -> None:
    signed_in = Carrier(id=uuid.uuid4(), name="x", email_provider="outlook",
                        email_config={"address": ADDRESS, "refresh_token_enc": encrypt("rt")})
    assert mailbox_connected(signed_in) is True
    assert isinstance(get_email_provider(signed_in), OutlookProvider)
    signed_out = Carrier(id=uuid.uuid4(), name="x", email_provider="outlook", email_config=None)
    assert mailbox_connected(signed_out) is False


# --------------------------------------------------------------------------- #
# Routes and poller against Postgres                                            #
# --------------------------------------------------------------------------- #


async def _setup(db: AsyncSession, role: str = "owner") -> tuple[Carrier, User, dict[str, str]]:
    carrier = Carrier(name=f"Outlook Test {uuid.uuid4().hex[:6]}")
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


@requires_postgres
async def test_outlook_stays_off_without_the_microsoft_app(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "microsoft_client_id", "")
    _, _, h = await _setup(db_session)
    r = await client.post("/operator/mailbox/outlook/start", headers=h)
    assert r.status_code == 503
    assert (await client.get("/operator/mailbox", headers=h)).json()["outlook_available"] is False
    r = await client.post("/operator/mailbox/imap", headers=h,
                          json={"address": "dispatch@outlook.com", "password": "x"})
    assert r.status_code == 400 and "isn't available yet" in r.json()["detail"]


@requires_postgres
async def test_owner_connects_outlook_and_only_an_encrypted_token_is_kept(
    client: AsyncClient, db_session: AsyncSession, ms_app: None,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    carrier, _, h = await _setup(db_session)
    r = await client.get("/operator/mailbox", headers=h)
    assert r.json()["outlook_available"] is True

    r = await client.post("/operator/mailbox/outlook/start", headers=h)
    assert r.status_code == 200, r.text
    url = urlparse(r.json()["url"])
    q = parse_qs(url.query)
    assert url.netloc == "login.microsoftonline.com"
    assert q["client_id"] == ["test-client-id"]
    assert q["redirect_uri"] == ["https://dash.example.com/settings/outlook"]
    assert "Mail.Send" in q["scope"][0] and "offline_access" in q["scope"][0]
    assert r.json()["return_to"] == "https://dash.example.com/settings/outlook"
    state = q["state"][0]

    traded: list[str] = []
    monkeypatch.setattr(outlook_mod, "exchange_code", lambda code, client=None: (
        traded.append(code) or {"access_token": "at", "refresh_token": "rt-secret"}))
    monkeypatch.setattr(outlook_mod, "mailbox_address",
                        lambda token, client=None: "Dispatch@Example-Carrier.com")
    r = await client.post("/operator/mailbox/outlook/finish", headers=h,
                          json={"code": "the-code", "state": state})
    assert r.status_code == 200, r.text
    assert traded == ["the-code"]
    assert r.json()["provider"] == "outlook" and r.json()["connected"] is True
    assert r.json()["address"] == "dispatch@example-carrier.com"
    assert "rt-secret" not in r.text

    await db_session.refresh(carrier)
    assert carrier.email_provider == "outlook"
    assert decrypt(carrier.email_config["refresh_token_enc"]) == "rt-secret"
    assert set(carrier.email_config) == {"address", "refresh_token_enc", "connected_at"}

    r = await client.get("/operator/mailbox", headers=h)
    assert r.json()["provider"] == "outlook" and "rt-secret" not in r.text

    r = await client.delete("/operator/mailbox/outlook", headers=h)
    assert r.status_code == 200 and r.json()["provider"] == "gmail"
    await db_session.refresh(carrier)
    assert carrier.email_config is None


@requires_postgres
async def test_a_sign_in_started_by_someone_else_is_refused(
    client: AsyncClient, db_session: AsyncSession, ms_app: None,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    carrier, _, h = await _setup(db_session)
    called: list[str] = []
    monkeypatch.setattr(outlook_mod, "exchange_code",
                        lambda code, client=None: called.append(code) or {})
    other_state = make_state("outlook", carrier.id, uuid.uuid4())
    r = await client.post("/operator/mailbox/outlook/finish", headers=h,
                          json={"code": "the-code", "state": other_state})
    assert r.status_code == 400 and called == []
    await db_session.refresh(carrier)
    assert carrier.email_provider in (None, "gmail") and not carrier.email_config


@requires_postgres
async def test_a_refused_code_saves_nothing(
    client: AsyncClient, db_session: AsyncSession, ms_app: None,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    carrier, user, h = await _setup(db_session)

    def refuse(code: str, client: Any = None) -> dict[str, Any]:
        raise MailboxLoginError("invalid_grant")

    monkeypatch.setattr(outlook_mod, "exchange_code", refuse)
    r = await client.post("/operator/mailbox/outlook/finish", headers=h,
                          json={"code": "old", "state": make_state("outlook", carrier.id, user.id)})
    assert r.status_code == 400
    await db_session.refresh(carrier)
    assert not carrier.email_config


@requires_postgres
async def test_only_the_owner_can_connect_outlook(
    client: AsyncClient, db_session: AsyncSession, ms_app: None
) -> None:
    _, _, h = await _setup(db_session, role="dispatcher")
    assert (await client.post("/operator/mailbox/outlook/start", headers=h)).status_code == 403
    r = await client.post("/operator/mailbox/outlook/finish", headers=h,
                          json={"code": "c", "state": "s"})
    assert r.status_code == 403
    assert (await client.delete("/operator/mailbox/outlook", headers=h)).status_code == 403


@requires_postgres
async def test_switching_back_to_gmail_reuses_the_saved_sign_in(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    carrier, _, h = await _setup(db_session)
    carrier.email_oauth = {"refresh_token": "gmail-rt", "last_history_id": "100"}
    carrier.email_provider = "outlook"
    carrier.email_config = {"address": ADDRESS, "refresh_token_enc": encrypt("ms-rt")}
    await db_session.commit()

    r = await client.post("/operator/mailbox/gmail", headers=h)
    assert r.status_code == 200, r.text
    assert r.json()["provider"] == "gmail" and r.json()["connected"] is True
    await db_session.refresh(carrier)
    assert carrier.email_provider == "gmail" and carrier.email_config is None
    # The Gmail sign-in and where it stopped reading are untouched.
    assert carrier.email_oauth == {"refresh_token": "gmail-rt", "last_history_id": "100"}


@requires_postgres
async def test_switching_back_to_gmail_needs_a_saved_gmail_sign_in(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    carrier, _, h = await _setup(db_session)
    carrier.email_provider = "outlook"
    carrier.email_config = {"address": ADDRESS, "refresh_token_enc": encrypt("ms-rt")}
    await db_session.commit()

    r = await client.post("/operator/mailbox/gmail", headers=h)
    assert r.status_code == 409 and "Connect Gmail" in r.json()["detail"]
    await db_session.refresh(carrier)
    assert carrier.email_provider == "outlook" and carrier.email_config


@requires_postgres
async def test_only_the_owner_can_switch_back_to_gmail(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    _, _, h = await _setup(db_session, role="dispatcher")
    assert (await client.post("/operator/mailbox/gmail", headers=h)).status_code == 403


class FakeOutlook:
    def __init__(self) -> None:
        self.next: dict[str, Any] | Exception = {"threads": [], "cursor": "t0", "cursor_ids": []}
        self.new_refresh_token_enc: str | None = None
        self.asked: list[tuple[Any, Any]] = []

    def list_new(self, cursor: Any, seen: Any, max_threads: int) -> dict[str, Any]:
        self.asked.append((cursor, seen))
        if isinstance(self.next, Exception):
            raise self.next
        return self.next

    def get_thread(self, thread_id: str) -> ProviderThread:
        return ProviderThread(provider_thread_id=thread_id, messages=[])


@requires_postgres
async def test_poller_reads_outlook_from_where_it_stopped_and_keeps_new_tokens(
    db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    fake = FakeOutlook()
    seen: list[list[str]] = []

    async def fake_process(
        db: Any, carrier: Any, provider: Any, metas: list[dict[str, Any]]
    ) -> int:
        seen.append([m["id"] for m in metas])
        return len(metas)

    monkeypatch.setattr(mailbox_poll, "get_email_provider", lambda c: fake)
    monkeypatch.setattr(webhooks_gmail, "process_threads", fake_process)
    carrier = Carrier(name=f"Outlook Poll {uuid.uuid4().hex[:6]}", email_provider="outlook",
                      email_config={"address": ADDRESS, "refresh_token_enc": "enc-1"})
    db_session.add(carrier)
    await db_session.commit()

    fake.next = {"threads": [{"id": "c-old"}], "cursor": "2026-12-15T10:00:00Z",
                 "cursor_ids": ["m9"]}
    first = await mailbox_poll.poll_carrier(db_session, carrier)
    assert first["baseline"] is True and seen == []

    fake.next = {"threads": [{"id": "c-new"}], "cursor": "2026-12-15T10:05:00Z",
                 "cursor_ids": ["m10"]}
    fake.new_refresh_token_enc = "enc-2"
    second = await mailbox_poll.poll_carrier(db_session, carrier)
    assert second["processed"] == 1 and seen == [["c-new"]]
    assert fake.asked[-1] == ("2026-12-15T10:00:00Z", ["m9"])
    await db_session.refresh(carrier)
    assert carrier.email_config["cursor"] == "2026-12-15T10:05:00Z"
    assert carrier.email_config["refresh_token_enc"] == "enc-2"

    fake.next = MailboxLoginError("invalid_grant")
    assert (await mailbox_poll.poll_carrier(db_session, carrier))["reason"] == "login"
    await db_session.refresh(carrier)
    assert carrier.email_config["last_error"] == "login"
    assert carrier.email_config["refresh_token_enc"] == "enc-2"
