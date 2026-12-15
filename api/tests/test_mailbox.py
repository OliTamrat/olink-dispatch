"""Other mailboxes: IMAP/SMTP inboxes (Yahoo, iCloud, AOL, company email).

The pure tests drive the IMAP provider against a fake server and run
everywhere. The flow tests drive the real routes and the poller against
Postgres and skip unless TEST_DATABASE_URL is set. Every name, address and
server here is made up; nothing connects to a real mail server.
"""

import email
import email.policy
import uuid
from collections.abc import Iterator
from email.message import EmailMessage as MimeMessage
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi import HTTPException
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.jwt import create_access_token, hash_password
from src.db.models import Carrier, User, UserRole
from src.integrations.email import imap as imap_mod
from src.integrations.email.base import EmailThread as ProviderThread
from src.integrations.email.factory import get_email_provider, mailbox_connected
from src.integrations.email.imap import (
    ImapProvider,
    MailboxConnectError,
    MailboxLoginError,
    root_message_id,
)
from src.middleware import ratelimit
from src.routes import mailbox_api, webhooks_gmail
from src.services import mailbox_poll
from tests.conftest import requires_postgres

ADDRESS = "dispatch@example.net"


def _raw(
    mid: str,
    subject: str = "Load 4411",
    frm: str = "broker@example.com",
    refs: str | None = None,
    irt: str | None = None,
    attach: bool = False,
) -> bytes:
    m = MimeMessage()
    m["Message-ID"] = mid
    m["From"] = frm
    m["To"] = ADDRESS
    m["Subject"] = subject
    m["Date"] = "Mon, 14 Dec 2026 10:00:00 +0000"
    if refs:
        m["References"] = refs
    if irt:
        m["In-Reply-To"] = irt
    m.set_content("Can you cover this one?")
    if attach:
        m.add_attachment(b"%PDF-1.4 test", maintype="application", subtype="pdf",
                         filename="ratecon.pdf")
    return m.as_bytes()


class FakeImap:
    """Just enough of imaplib.IMAP4_SSL for the provider."""

    def __init__(self, messages: dict[int, bytes], validity: str = "7") -> None:
        self.messages = messages
        self.validity = validity

    def _all(self) -> list[int]:
        return sorted(self.messages)

    def _parsed(self, uid: int) -> Any:
        return email.message_from_bytes(self.messages[uid], policy=email.policy.default)

    def uid(self, cmd: str, *args: Any) -> tuple[str, list[Any]]:
        if cmd == "SEARCH":
            crit = [a for a in args if a is not None]
            if crit[0].startswith("UID "):
                lo = int(crit[0].split()[1].split(":")[0])
                found = [u for u in self._all() if u >= lo] or self._all()[-1:]  # like "N:*"
            elif crit[0] == "ALL":
                found = self._all()
            else:
                # HEADER <name> "<value>" terms, OR'd together; substring match like IMAP.
                terms = [(crit[i + 1], crit[i + 2].strip('"'))
                         for i, c in enumerate(crit) if c == "HEADER"]
                found = [u for u in self._all()
                         if any(value in str(self._parsed(u).get(name, ""))
                                for name, value in terms)]
            return "OK", [b" ".join(str(u).encode() for u in found)]
        if cmd == "FETCH":
            uid = int(args[0])
            return "OK", [(b"%d (BODY[])" % uid, self.messages[uid])]
        raise AssertionError(cmd)

    def response(self, code: str) -> tuple[str, list[bytes]]:
        return code, [self.validity.encode()]

    def logout(self) -> None:
        pass


class FakeSmtp:
    def __init__(self) -> None:
        self.sent: list[dict[str, Any]] = []

    def send_message(self, mime: Any, from_addr: str, to_addrs: list[str]) -> None:
        self.sent.append({"mime": mime, "from": from_addr, "to": to_addrs})

    def quit(self) -> None:
        pass


def _provider(monkeypatch: pytest.MonkeyPatch, messages: dict[int, bytes],
              validity: str = "7") -> tuple[ImapProvider, FakeImap, FakeSmtp]:
    p = ImapProvider({
        "address": ADDRESS, "username": ADDRESS, "password": "app-pass",
        "imap_host": "imap.example.net", "smtp_host": "smtp.example.net", "_carrier": "c-1",
    })
    server = FakeImap(messages, validity)
    smtp = FakeSmtp()
    monkeypatch.setattr(p, "_imap", lambda: server)
    monkeypatch.setattr(p, "_smtp", lambda: smtp)
    return p, server, smtp


def _key(mid: str) -> str:
    return f"imap:c-1:{mid}"


# --------------------------------------------------------------------------- #
# Pure                                                                         #
# --------------------------------------------------------------------------- #


def test_thread_root_is_the_first_reference_then_reply_to_then_own_id() -> None:
    def parse(raw: bytes) -> Any:
        return email.message_from_bytes(raw, policy=email.policy.default)

    assert root_message_id(parse(_raw("<c@x>", refs="<a@x> <b@x>", irt="<b@x>"))) == "<a@x>"
    assert root_message_id(parse(_raw("<c@x>", irt="<b@x>"))) == "<b@x>"
    assert root_message_id(parse(_raw("<c@x>"))) == "<c@x>"
    no_id = MimeMessage()
    no_id["From"] = "x@example.com"
    no_id["Subject"] = "hi"
    assert root_message_id(no_id).startswith("<no-id-")


def test_new_mail_is_grouped_into_threads_and_remembers_where_it_stopped(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    p, server, _ = _provider(monkeypatch, {
        1: _raw("<a@x>"),
        2: _raw("<b@x>", refs="<a@x>", irt="<a@x>"),
        3: _raw("<c@x>", subject="New load"),
    })
    first = p.list_new(0, None, 20)
    assert [t["id"] for t in first["threads"]] == [_key("<a@x>"), _key("<c@x>")]
    assert first["last_uid"] == 3 and first["uidvalidity"] == "7"

    # Nothing newer: "4:*" still answers with message 3, which must be skipped.
    assert p.list_new(3, "7")["threads"] == []
    assert p.list_new(3, "7")["last_uid"] == 3

    since_one = p.list_new(1, "7")
    assert [t["id"] for t in since_one["threads"]] == [_key("<a@x>"), _key("<c@x>")]

    # The server renumbered the mailbox: start again from the newest mail.
    server.validity = "8"
    renumbered = p.list_new(3, "7", 2)
    assert renumbered["uidvalidity"] == "8"
    assert [t["id"] for t in renumbered["threads"]] == [_key("<a@x>"), _key("<c@x>")]


def test_a_thread_holds_only_its_own_messages(monkeypatch: pytest.MonkeyPatch) -> None:
    p, _, _ = _provider(monkeypatch, {
        1: _raw("<a@x>", attach=True),
        2: _raw("<b@x>", refs="<a@x>", irt="<a@x>"),
        # Mentions <a@x> but belongs to another thread (its root is <z@x>).
        3: _raw("<d@x>", refs="<z@x> <a@x>"),
        4: _raw("<e@x>", frm=f"Dispatch <{ADDRESS}>", refs="<a@x>"),
    })
    thread = p.get_thread(_key("<a@x>"))
    assert thread.provider_thread_id == _key("<a@x>")
    assert [m.provider_message_id for m in thread.messages] == [
        _key("<a@x>"), _key("<b@x>"), _key("<e@x>"),
    ]
    first, _, ours = thread.messages
    assert first.direction == "inbound" and ours.direction == "outbound"
    assert "cover this one" in first.body_text
    assert [(a.filename, a.mime_type) for a in first.attachments] == [
        ("ratecon.pdf", "application/pdf"),
    ]
    data = p.get_attachment(first.provider_message_id, first.attachments[0].attachment_id)
    assert data == b"%PDF-1.4 test"

    # Ids that aren't a Message-ID are never searched for.
    assert p.get_thread("imap:c-1:not an id").messages == []


def test_a_reply_goes_in_the_same_thread(monkeypatch: pytest.MonkeyPatch) -> None:
    p, _, smtp = _provider(monkeypatch, {})
    sent_id = p.send_reply(_key("<a@x>"), "Broker <broker@example.com>", "Load 4411",
                           "Yes, covered.")
    assert sent_id.startswith("imap:c-1:<")
    mail = smtp.sent[0]
    assert mail["from"] == ADDRESS and mail["to"] == ["broker@example.com"]
    assert mail["mime"]["In-Reply-To"] == "<a@x>"
    assert mail["mime"]["References"] == "<a@x>"
    assert mail["mime"]["Subject"] == "Re: Load 4411"
    assert mail["mime"]["Date"]

    p.send_with_attachments("ap@example.com", "Invoice 12", "Attached.",
                            [("invoice.pdf", b"%PDF", "application/pdf")])
    files = [part.get_filename() for part in smtp.sent[1]["mime"].iter_attachments()]
    assert files == ["invoice.pdf"]
    with pytest.raises(ValueError):
        p.send_reply(_key("<a@x>"), "", "x", "y")


def test_mailbox_is_connected_only_with_a_server_and_password() -> None:
    imap_ok = SimpleNamespace(email_provider="imap", email_oauth=None,
                              email_config={"password_enc": "x", "imap_host": "imap.example.net"})
    imap_half = SimpleNamespace(email_provider="imap", email_oauth=None,
                                email_config={"password_enc": "x"})
    gmail = SimpleNamespace(email_provider="gmail", email_oauth={"token": "t"}, email_config=None)
    nothing = SimpleNamespace(email_provider="gmail", email_oauth=None, email_config=None)
    assert mailbox_connected(imap_ok)
    assert not mailbox_connected(imap_half)
    assert mailbox_connected(gmail)
    assert not mailbox_connected(nothing)


def test_the_factory_keys_imap_ids_by_carrier() -> None:
    carrier_id = uuid.uuid4()
    carrier = SimpleNamespace(
        id=carrier_id, email_provider="imap", email_oauth=None,
        email_config={"address": ADDRESS, "password_enc": "pw",
                      "imap_host": "imap.example.net", "smtp_host": "smtp.example.net"},
    )
    provider = get_email_provider(carrier)
    assert isinstance(provider, ImapProvider)
    assert provider.thread_key("<a@x>") == f"imap:{carrier_id}:<a@x>"
    # The carrier id is added for the call only, never written back.
    assert "_carrier" not in carrier.email_config


def test_server_names_must_be_public(monkeypatch: pytest.MonkeyPatch) -> None:
    def resolve(ip: str) -> Any:
        return lambda host, port: [(2, 1, 6, "", (ip, 0))]

    monkeypatch.setattr(mailbox_api.socket, "getaddrinfo", resolve("10.0.0.5"))
    with pytest.raises(HTTPException) as e:
        mailbox_api._public_host("imap.internal.example")
    assert e.value.status_code == 400
    monkeypatch.setattr(mailbox_api.socket, "getaddrinfo", resolve("127.0.0.1"))
    with pytest.raises(HTTPException):
        mailbox_api._public_host("localhost")
    with pytest.raises(HTTPException):
        mailbox_api._public_host("imap.example.net:25")
    monkeypatch.setattr(mailbox_api.socket, "getaddrinfo", resolve("93.184.216.34"))
    assert mailbox_api._public_host("IMAP.Example.NET.") == "imap.example.net"


def test_imap_errors_are_told_apart(monkeypatch: pytest.MonkeyPatch) -> None:
    class Refuses:
        def __init__(self, *a: Any, **kw: Any) -> None: ...

        def login(self, *a: Any) -> None:
            raise imap_mod.imaplib.IMAP4.error("AUTHENTICATIONFAILED")

        def logout(self) -> None: ...

    p = ImapProvider({"address": ADDRESS, "password": "x", "imap_host": "imap.example.net",
                      "smtp_host": "smtp.example.net"})
    monkeypatch.setattr(imap_mod.imaplib, "IMAP4_SSL", Refuses)
    with pytest.raises(MailboxLoginError):
        p.check_login()

    def unreachable(*a: Any, **kw: Any) -> None:
        raise OSError("timed out")

    monkeypatch.setattr(imap_mod.imaplib, "IMAP4_SSL", unreachable)
    with pytest.raises(MailboxConnectError):
        p.check_login()


# --------------------------------------------------------------------------- #
# Flow (Postgres)                                                              #
# --------------------------------------------------------------------------- #


@pytest.fixture(autouse=True)
def _reset_rate_limits() -> Iterator[None]:
    ratelimit._BUCKETS.clear()
    yield
    ratelimit._BUCKETS.clear()


@pytest.fixture()
def public_dns(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(mailbox_api.socket, "getaddrinfo",
                        lambda host, port: [(2, 1, 6, "", ("93.184.216.34", 0))])


async def _setup(db: AsyncSession, role: str = "owner") -> tuple[Carrier, dict[str, str]]:
    carrier = Carrier(name=f"Mailbox Test {uuid.uuid4().hex[:6]}")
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


@requires_postgres
async def test_gmail_and_outlook_addresses_are_sent_elsewhere(
    client: AsyncClient, db_session: AsyncSession, public_dns: None
) -> None:
    _, h = await _setup(db_session)
    r = await client.post("/operator/mailbox/imap", headers=h,
                          json={"address": "dispatch@gmail.com", "password": "x"})
    assert r.status_code == 400 and "Connect Gmail" in r.json()["detail"]
    r = await client.post("/operator/mailbox/imap", headers=h,
                          json={"address": "dispatch@hotmail.com", "password": "x"})
    assert r.status_code == 400 and "Microsoft" in r.json()["detail"]
    r = await client.post("/operator/mailbox/imap", headers=h,
                          json={"address": "dispatch@example.org", "password": "x"})
    assert r.status_code == 400 and "server names" in r.json()["detail"]
    r = await client.post("/operator/mailbox/imap", headers=h,
                          json={"address": "dispatch@example.org", "password": "x",
                                "imap_host": "imap.example.org", "smtp_host": "smtp.example.org",
                                "smtp_port": 25})
    assert r.status_code == 400 and "port" in r.json()["detail"]


@requires_postgres
async def test_a_refused_password_saves_nothing(
    client: AsyncClient, db_session: AsyncSession, public_dns: None,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    carrier, h = await _setup(db_session)

    def refuse(self: ImapProvider) -> None:
        raise MailboxLoginError("no")

    monkeypatch.setattr(ImapProvider, "check_login", refuse)
    r = await client.post("/operator/mailbox/imap", headers=h,
                          json={"address": "dispatch@yahoo.com", "password": "wrong"})
    assert r.status_code == 400 and "app password" in r.json()["detail"]
    await db_session.refresh(carrier)
    assert carrier.email_provider in (None, "gmail") and not carrier.email_config


@requires_postgres
async def test_owner_connects_a_yahoo_inbox_and_the_password_never_comes_back(
    client: AsyncClient, db_session: AsyncSession, public_dns: None,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    carrier, h = await _setup(db_session)
    checked: list[str] = []
    monkeypatch.setattr(ImapProvider, "check_login",
                        lambda self: checked.append(self._imap_host))
    r = await client.post("/operator/mailbox/imap", headers=h,
                          json={"address": "Dispatch@Yahoo.com", "password": "s3cret-app-pass"})
    assert r.status_code == 200, r.text
    assert "s3cret-app-pass" not in r.text
    body = r.json()
    assert body["provider"] == "imap" and body["connected"] is True
    assert body["address"] == "dispatch@yahoo.com"
    assert checked == ["imap.mail.yahoo.com"]

    await db_session.refresh(carrier)
    assert carrier.email_provider == "imap"
    assert carrier.email_config["smtp_host"] == "smtp.mail.yahoo.com"
    assert carrier.email_config["password_enc"]
    assert "password" not in carrier.email_config

    r = await client.get("/operator/mailbox", headers=h)
    assert r.status_code == 200
    assert r.json()["connected"] is True and "s3cret-app-pass" not in r.text
    assert "Yahoo" in r.json()["presets"]

    r = await client.get("/operator/carrier", headers=h)
    if r.status_code == 200:
        assert r.json().get("mailbox_address") == "dispatch@yahoo.com"
        assert "s3cret-app-pass" not in r.text

    r = await client.delete("/operator/mailbox/imap", headers=h)
    assert r.status_code == 200 and r.json()["provider"] == "gmail"
    await db_session.refresh(carrier)
    assert carrier.email_config is None


@requires_postgres
async def test_only_the_owner_can_connect_a_mailbox(
    client: AsyncClient, db_session: AsyncSession, public_dns: None,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _, h = await _setup(db_session, role="dispatcher")
    monkeypatch.setattr(ImapProvider, "check_login", lambda self: None)
    r = await client.post("/operator/mailbox/imap", headers=h,
                          json={"address": "dispatch@yahoo.com", "password": "x"})
    assert r.status_code == 403
    assert (await client.get("/operator/mailbox", headers=h)).status_code == 200


@requires_postgres
async def test_production_without_a_key_keeps_imap_off(
    client: AsyncClient, db_session: AsyncSession, public_dns: None,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _, h = await _setup(db_session)
    monkeypatch.setattr(mailbox_api.settings, "env", "production")
    monkeypatch.delenv("ENCRYPTION_KEY", raising=False)
    monkeypatch.setattr(ImapProvider, "check_login", lambda self: None)
    r = await client.post("/operator/mailbox/imap", headers=h,
                          json={"address": "dispatch@yahoo.com", "password": "x"})
    assert r.status_code == 503
    assert (await client.get("/operator/mailbox", headers=h)).json()["imap_available"] is False


class FakePollProvider:
    def __init__(self) -> None:
        self.next: dict[str, Any] | Exception = {"threads": [], "last_uid": 0, "uidvalidity": "9"}

    def list_new(self, last_uid: int, uidvalidity: str | None, max_results: int) -> dict[str, Any]:
        if isinstance(self.next, Exception):
            raise self.next
        return self.next

    def get_thread(self, thread_id: str) -> ProviderThread:
        return ProviderThread(provider_thread_id=thread_id, messages=[])


@pytest.fixture()
def poller(monkeypatch: pytest.MonkeyPatch) -> tuple[FakePollProvider, list[list[str]]]:
    fake = FakePollProvider()
    seen: list[list[str]] = []

    async def fake_process(
        db: Any, carrier: Any, provider: Any, metas: list[dict[str, Any]]
    ) -> int:
        ids = [m["id"] for m in metas]
        for i in ids:
            assert provider.get_thread(i).provider_thread_id == i
        seen.append(ids)
        return len(ids)

    monkeypatch.setattr(mailbox_poll, "get_email_provider", lambda c: fake)
    monkeypatch.setattr(webhooks_gmail, "process_threads", fake_process)
    return fake, seen


async def _imap_carrier(db: AsyncSession) -> Carrier:
    carrier = Carrier(
        name=f"Poll Test {uuid.uuid4().hex[:6]}", email_provider="imap",
        email_config={"address": ADDRESS, "password_enc": "pw",
                      "imap_host": "imap.example.net", "smtp_host": "smtp.example.net"},
    )
    db.add(carrier)
    await db.commit()
    return carrier


@requires_postgres
async def test_first_check_only_marks_the_spot_then_new_mail_is_processed(
    db_session: AsyncSession, poller: tuple[FakePollProvider, list[list[str]]]
) -> None:
    fake, seen = poller
    carrier = await _imap_carrier(db_session)

    fake.next = {"threads": [{"id": "imap:x:<old@x>"}], "last_uid": 5, "uidvalidity": "9"}
    first = await mailbox_poll.poll_carrier(db_session, carrier)
    assert first == {"status": "ok", "processed": 0, "baseline": True, "locked": False}
    assert seen == []
    await db_session.refresh(carrier)
    assert carrier.email_config["last_uid"] == 5
    assert carrier.email_config["password_enc"] == "pw"

    fake.next = {"threads": [{"id": "imap:x:<new@x>"}], "last_uid": 6, "uidvalidity": "9"}
    second = await mailbox_poll.poll_carrier(db_session, carrier)
    assert second["processed"] == 1 and seen == [["imap:x:<new@x>"]]
    await db_session.refresh(carrier)
    assert carrier.email_config["last_uid"] == 6 and carrier.email_config["last_error"] is None


@requires_postgres
async def test_a_refused_password_is_recorded_and_a_locked_account_skips_mail(
    db_session: AsyncSession, poller: tuple[FakePollProvider, list[list[str]]]
) -> None:
    fake, seen = poller
    carrier = await _imap_carrier(db_session)
    fake.next = MailboxLoginError("no")
    assert (await mailbox_poll.poll_carrier(db_session, carrier))["reason"] == "login"
    await db_session.refresh(carrier)
    assert carrier.email_config["last_error"] == "login"

    fake.next = {"threads": [], "last_uid": 3, "uidvalidity": "9"}
    await mailbox_poll.poll_carrier(db_session, carrier)  # baseline
    carrier.subscription_enforced = True
    carrier.subscription_status = "canceled"
    await db_session.commit()
    fake.next = {"threads": [{"id": "imap:x:<while-paused@x>"}], "last_uid": 4, "uidvalidity": "9"}
    locked = await mailbox_poll.poll_carrier(db_session, carrier)
    assert locked["locked"] is True and locked["processed"] == 0 and seen == []
    await db_session.refresh(carrier)
    assert carrier.email_config["last_uid"] == 4


@requires_postgres
async def test_one_check_per_mailbox_at_a_time(
    db_session: AsyncSession, poller: tuple[FakePollProvider, list[list[str]]]
) -> None:
    carrier = await _imap_carrier(db_session)
    assert await mailbox_poll._claim(db_session, carrier) is True
    assert await mailbox_poll._claim(db_session, carrier) is False
    result = await mailbox_poll.poll_all(db_session)
    assert result == {"checked": 0, "failed": 0}


@requires_postgres
async def test_a_scheduler_can_ask_for_a_check_with_the_cron_secret(
    client: AsyncClient, db_session: AsyncSession,
    poller: tuple[FakePollProvider, list[list[str]]], monkeypatch: pytest.MonkeyPatch,
) -> None:
    from src.routes import cron_api

    monkeypatch.setattr(cron_api.settings, "cron_secret", "test-cron-secret")
    await _imap_carrier(db_session)
    r = await client.post("/cron/mailbox-poll", headers={"X-Cron-Secret": "wrong"})
    assert r.status_code == 403
    r = await client.post("/cron/mailbox-poll", headers={"X-Cron-Secret": "test-cron-secret"})
    assert r.status_code == 200 and r.json() == {"status": "ok", "checked": 1, "failed": 0}
