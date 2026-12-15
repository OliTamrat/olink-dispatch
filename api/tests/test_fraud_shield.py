"""Inbox fraud shield: look-alike senders, changed payment details, FMCSA changes."""

import uuid
from collections.abc import Iterator
from datetime import datetime, timedelta
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.jwt import create_access_token, hash_password
from src.config import settings
from src.db.models import (
    ApprovalQueue,
    AuditLog,
    Broker,
    Carrier,
    EmailMessage,
    EmailThread,
    User,
    UserRole,
)
from src.integrations.email.base import AttachmentMeta
from src.integrations.email.base import EmailMessage as ProviderMessage
from src.middleware import ratelimit
from src.services import broker_watch, fraud_inbox
from src.services.fmcsa import FmcsaCheck
from src.services.fraud_shield import (
    KnownDomain,
    SenderContext,
    broker_fmcsa_flags,
    check_email,
    fmcsa_changes,
    fresh_text,
    known_domains,
    lookalike,
    merge_flags,
    payment_change,
    skeleton,
)
from src.utils.time import utcnow
from tests.conftest import requires_postgres

NOW = datetime(2026, 12, 15, 12, 0)


class _B:
    def __init__(self, name: str, domains: list[str], blocked: bool = False) -> None:
        self.company_name = name
        self.domains = domains
        self.is_blocked = blocked


KNOWN = known_domains([_B("Acme Logistics", ["acmelogistics.com"])], ["ops@nehmtrucking.com"])


def _how(domain: str) -> tuple[str, str, str] | None:
    f = lookalike(domain, KNOWN)
    return (f["severity"], f["detail"]["how"], f["detail"]["looks_like"]) if f else None


# ── Look-alike senders ──────────────────────────────────────────────────────


@pytest.mark.parametrize("domain", [
    "acmelogistics.com", "mail.acmelogistics.com", "tql.com", "billing.tql.com",
    "randombroker.com", "gmail.com", "echostar.com", "data.com", "arrive.com", "",
])
def test_real_and_unrelated_domains_are_left_alone(domain: str) -> None:
    assert lookalike(domain, KNOWN) is None


@pytest.mark.parametrize("domain,expected", [
    ("tqI.com", ("high", "look_alike_letters", "tql.com")),          # capital I for l
    ("tq1.com", ("high", "look_alike_letters", "tql.com")),          # digit 1 for l
    ("xn--tq-vyc.com", ("high", "look_alike_letters", "tql.com")),   # Cyrillic letter
    ("tql.co", ("high", "other_ending", "tql.com")),
    ("chrobinson.net", ("high", "other_ending", "chrobinson.com")),
    ("chrobinsn.com", ("high", "typo", "chrobinson.com")),
    ("acmelogistic.com", ("high", "typo", "acmelogistics.com")),
    ("acme-logistics.com", ("high", "look_alike_letters", "acmelogistics.com")),
    ("rxo.com.pay-check.net", ("high", "hidden_domain", "rxo.com")),
    ("tql-billing.com.evil.io", ("high", "hidden_domain", "tql.com")),
    ("tql-billing.com", ("medium", "added_word", "tql.com")),
    ("tqlpayments.com", ("medium", "added_word", "tql.com")),
    ("acmelogistics-ap.com", ("medium", "added_word", "acmelogistics.com")),
    ("nehmtrucklng.com", ("high", "look_alike_letters", "nehmtrucking.com")),  # the carrier itself
    ("truckst0p.com", ("high", "look_alike_letters", "truckstop.com")),
])
def test_look_alike_senders_are_caught(domain: str, expected: tuple[str, str, str]) -> None:
    assert _how(domain) == expected


def test_a_blocked_or_free_mail_broker_domain_is_not_a_reference() -> None:
    known = known_domains(
        [_B("Old", ["oldbroker.com"], blocked=True), _B("Gmail user", ["gmail.com"])], []
    )
    assert all(k.domain not in ("oldbroker.com", "gmail.com") for k in known)
    assert lookalike("oldbrokers.com", known) is None


def test_skeleton_reads_like_a_person_does() -> None:
    assert skeleton("rnodetrans") == skeleton("modetrans")
    assert skeleton("TQL") == skeleton("tqI") == skeleton("tq1")


# ── Payment details ─────────────────────────────────────────────────────────


def test_changed_banking_is_flagged() -> None:
    flags = payment_change(
        "Updated remit info",
        "Hi, please note our banking details have changed effective immediately.",
    )
    assert [f["code"] for f in flags] == ["payment_change"]
    assert flags[0]["severity"] == "high"


def test_an_ordinary_load_email_is_not() -> None:
    assert payment_change(
        "New load", "New load Dallas to Houston, pays $1,800. Quick pay available.", ["ratecon.pdf"]
    ) == []
    assert payment_change(
        "Load 123", "Rate is $2,000. Send invoices to billing@tql.com. Thanks",
        billing_email="billing@tql.com", broker_domains=["tql.com"],
    ) == []


def test_invoices_to_a_new_address_are_flagged() -> None:
    flags = payment_change(
        "Load 123", "Please send all invoices to accounts.tql@gmail.com from now on",
        billing_email="billing@tql.com", broker_domains=["tql.com"],
    )
    assert "new_billing_address" in [f["code"] for f in flags]
    assert "accounts.tql@gmail.com" in flags[-1]["text"] or any(
        "accounts.tql@gmail.com" in f["text"] for f in flags
    )


def test_quoted_old_mail_does_not_count_but_banking_files_do() -> None:
    body = "thanks\n\nOn Mon, Dec 14, 2026 at 9:00 AM Bob <b@x.com> wrote:\n> our bank changed"
    assert "thanks" in fresh_text(body) and "bank" not in fresh_text(body)
    flags = payment_change("Re: load", body, ["Voided_Check.pdf"])
    assert [f["code"] for f in flags] == ["payment_papers"]
    assert flags[0]["severity"] == "medium"


# ── FMCSA changes ───────────────────────────────────────────────────────────


def _rec(**kw: Any) -> dict[str, Any]:
    base = {
        "searched": "MC 12345", "legal_name": "ACME LLC", "phone": "(555) 111-2222",
        "broker_authority": "A", "city": "Dallas", "state": "TX", "allowed_to_operate": True,
    }
    return {**base, **kw}


def test_fmcsa_changes_are_listed_plainly() -> None:
    changes = fmcsa_changes(
        "ok", _rec(), "warning", _rec(phone="555-999-0000", broker_authority="I", city="DALLAS")
    )
    fields = [c["field"] for c in changes]
    assert fields == ["verdict", "phone", "broker_authority"]  # city only changed case
    auth = next(c for c in changes if c["field"] == "broker_authority")
    assert (auth["before"], auth["after"], auth["severity"]) == ("active", "inactive", "high")


def test_unknown_fields_and_other_numbers_are_not_changes() -> None:
    assert fmcsa_changes("ok", _rec(phone=None), "ok", _rec(phone="5551112222")) == []
    assert fmcsa_changes("ok", _rec(), "ok", _rec(searched="MC 999", legal_name="OTHER")) == []
    assert fmcsa_changes(None, None, "ok", _rec()) == []
    assert fmcsa_changes("ok", _rec(), "error", {}) == []


def test_email_from_a_broker_whose_record_just_changed_is_flagged() -> None:
    data = {"changed_at": "2026-12-10T00:00:00", "changes": [
        {"field": "phone", "label": "Phone", "severity": "high"}]}
    flags = broker_fmcsa_flags("Acme Logistics", "ok", data, NOW)
    assert [f["code"] for f in flags] == ["fmcsa_changed"] and flags[0]["severity"] == "high"
    assert broker_fmcsa_flags("Acme Logistics", "ok", data, NOW + timedelta(days=40)) == []
    assert broker_fmcsa_flags("Acme", "bad", {"reasons": ["Out of service."]}, NOW)[0]["code"] == "fmcsa_bad"


def test_reply_to_elsewhere_and_merging() -> None:
    ctx = SenderContext(known=KNOWN, fraud_domains=set())
    flags = check_email(
        ctx, "Bob <bob@acmelogistics.com>", "Load", "Do you have a truck?",
        {"reply-to": "bob@acme-logistics.com"}, now=NOW,
    )
    codes = [f["code"] for f in flags]
    assert codes[0] == "lookalike_domain" and "reply_to_elsewhere" in codes
    assert len(merge_flags(flags, flags)) == len(flags)


def test_a_domain_the_office_marked_as_fraud() -> None:
    ctx = SenderContext(known=[KnownDomain("tql.com", "TQL", "major")], fraud_domains={"bad-freight.com"})
    flags = check_email(ctx, "x@mail.bad-freight.com", "hi", "load?", now=NOW)
    assert flags[0]["code"] == "known_fraud"


# ── In the inbox (Postgres) ─────────────────────────────────────────────────


@pytest.fixture(autouse=True)
def _reset_rate_limits() -> Iterator[None]:
    ratelimit._BUCKETS.clear()
    yield
    ratelimit._BUCKETS.clear()


async def _setup(db: AsyncSession) -> tuple[Carrier, User, Broker]:
    carrier = Carrier(name="Test Carrier", mc_number="998877", email_address=f"{uuid.uuid4().hex[:8]}@nehmtrucking.com")
    db.add(carrier)
    await db.flush()
    user = User(
        email=f"owner-{uuid.uuid4().hex[:8]}@example.com",
        full_name="Test owner",
        hashed_password=hash_password("testpass1"),
    )
    db.add(user)
    await db.flush()
    db.add(UserRole(user_id=user.id, carrier_id=carrier.id, role="owner"))
    broker = Broker(
        carrier_id=carrier.id, company_name="Acme Logistics", mc_number="12345",
        domains=["acmelogistics.com"], billing_email="ap@acmelogistics.com",
        verification_status="verified",
    )
    db.add(broker)
    await db.commit()
    return carrier, user, broker


def _h(user: User, carrier: Carrier) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token(user_id=user.id, carrier_id=carrier.id, role='owner')}"}


def _pmsg(from_addr: str, subject: str, body: str, **kw: Any) -> ProviderMessage:
    return ProviderMessage(
        provider_message_id=kw.pop("mid", f"m-{uuid.uuid4().hex[:10]}"),
        provider_thread_id="t", direction=kw.pop("direction", "inbound"),
        from_addr=from_addr, to_addr="dispatch@nehmtrucking.com", subject=subject,
        body_text=body, body_html="", sent_at=None, label_ids=[],
        headers=kw.pop("headers", {}), attachments=kw.pop("attachments", []),
    )


async def _thread(db: AsyncSession, carrier: Carrier, status: str = "sent") -> EmailThread:
    t = EmailThread(
        carrier_id=carrier.id, provider_thread_id=f"t-{uuid.uuid4().hex[:8]}",
        broker_email="dana@acmelogistics.com", subject="Load 88123", status=status,
    )
    db.add(t)
    await db.flush()
    return t


@pytest.fixture
def pushes(monkeypatch: pytest.MonkeyPatch) -> list[dict[str, Any]]:
    sent: list[dict[str, Any]] = []

    async def fake_notify(db: Any, carrier_id: Any, title: str, body: str, **kw: Any) -> None:
        sent.append({"title": title, "body": body, **kw})

    from src.integrations import push

    monkeypatch.setattr(push, "notify_devices", fake_notify)
    return sent


@requires_postgres
async def test_a_bank_change_reply_in_an_old_thread_raises_a_warning(
    client: AsyncClient, db_session: AsyncSession, pushes: list[dict[str, Any]]
) -> None:
    carrier, user, _ = await _setup(db_session)
    thread = await _thread(db_session, carrier)
    cctx = await fraud_inbox.load_context(db_session, carrier)
    msg = _pmsg(
        "Dana <dana@acmelogistics.com>", "Re: Load 88123",
        "Quick note: our bank account has changed, please update your records.",
        attachments=[AttachmentMeta("new_ACH_form.pdf", "application/pdf", "a1")],
    )
    flags = fraud_inbox.scan_new_messages(cctx, thread, [msg], {msg.provider_message_id})
    assert {f["code"] for f in flags} == {"payment_change", "payment_papers"}
    made = await fraud_inbox.apply_flags(
        db_session, carrier, thread, flags, from_addr=msg.from_addr,
        subject=msg.subject, body=msg.body_text, known_sender=True,
    )
    await db_session.commit()
    assert made is not None and thread.status == "awaiting_approval"
    assert thread.risk_flags and thread.risk_flags[0]["severity"] == "high"
    assert pushes and pushes[0]["title"] == "Possible fraud email"

    items = (await client.get("/operator/approvals", headers=_h(user, carrier))).json()
    item = next(i for i in items if i["id"] == str(made.id))
    assert item["context"]["source"] == "fraud_shield"
    assert item["action_summary"].startswith("[SECURITY] Possible fraud:")

    # Nothing to send on a warning.
    r = await client.post(f"/operator/approvals/{made.id}/approve", headers=_h(user, carrier), json={})
    assert r.status_code == 409
    # The office checked by phone: it closes, and the thread isn't filed as junk.
    r = await client.post(
        f"/operator/approvals/{made.id}/fraud", headers=_h(user, carrier), json={"verdict": "safe"}
    )
    assert r.status_code == 200 and r.json()["closed"] is True
    await db_session.refresh(thread)
    assert thread.status == "approved"


@requires_postgres
async def test_a_flagged_draft_needs_a_phone_check_before_sending(
    client: AsyncClient, db_session: AsyncSession, pushes: list[dict[str, Any]]
) -> None:
    carrier, user, _ = await _setup(db_session)
    thread = await _thread(db_session, carrier, status="awaiting_approval")
    aq = ApprovalQueue(
        thread_id=thread.id, draft_reply="Yes, we can cover it.",
        action_summary="Intent: info_request", context_json={"intent": "info_request"},
    )
    db_session.add(aq)
    await db_session.flush()
    cctx = await fraud_inbox.load_context(db_session, carrier)
    msg = _pmsg("Dana <dana@acmelogistlcs.com>", "Load", "Do you have a truck Friday?")
    flags = fraud_inbox.scan_new_messages(cctx, thread, [msg], {msg.provider_message_id})
    assert flags[0]["code"] == "lookalike_domain"
    made = await fraud_inbox.apply_flags(db_session, carrier, thread, flags, from_addr=msg.from_addr)
    await db_session.commit()
    assert made is None  # attached to the draft instead
    await db_session.refresh(aq)
    assert aq.context_json["fraud_flags"][0]["code"] == "lookalike_domain"

    h = _h(user, carrier)
    r = await client.post(f"/operator/approvals/{aq.id}/approve", headers=h, json={})
    assert r.status_code == 409 and "fraud warning" in r.json()["detail"]
    r = await client.post(f"/operator/approvals/{aq.id}/edit", headers=h, json={"edited_reply": "ok"})
    assert r.status_code == 409
    r = await client.post(f"/operator/approvals/{aq.id}/fraud", headers=h, json={"verdict": "safe"})
    assert r.status_code == 200 and r.json()["closed"] is False
    r = await client.post(f"/operator/approvals/{aq.id}/approve", headers=h, json={})
    assert r.status_code == 200, r.text  # no mailbox connected: the send is simulated


@requires_postgres
async def test_marking_fraud_remembers_the_domain_but_never_a_saved_brokers(
    client: AsyncClient, db_session: AsyncSession, pushes: list[dict[str, Any]]
) -> None:
    carrier, user, _ = await _setup(db_session)
    h = _h(user, carrier)
    thread = await _thread(db_session, carrier)
    cctx = await fraud_inbox.load_context(db_session, carrier)
    msg = _pmsg("AP <ap@acme-logistics.com>", "Updated remit", "Our remit-to address has changed.")
    flags = fraud_inbox.scan_new_messages(cctx, thread, [msg], {msg.provider_message_id})
    made = await fraud_inbox.apply_flags(db_session, carrier, thread, flags, from_addr=msg.from_addr)
    await db_session.commit()
    assert made is not None
    r = await client.post(f"/operator/approvals/{made.id}/fraud", headers=h, json={"verdict": "fraud"})
    assert r.status_code == 200 and r.json()["blocked_domain"] == "acme-logistics.com"
    await db_session.refresh(carrier)
    await db_session.refresh(thread)
    assert carrier.fraud_domains == ["acme-logistics.com"] and thread.status == "ignored"
    audit = (await db_session.execute(
        select(AuditLog).where(AuditLog.carrier_id == carrier.id, AuditLog.action == "fraud_confirmed")
    )).scalars().all()
    assert len(audit) == 1

    # The next email from that domain is flagged on sight.
    cctx = await fraud_inbox.load_context(db_session, carrier)
    again = _pmsg("x@acme-logistics.com", "hello", "load available")
    t2 = await _thread(db_session, carrier)
    codes = [f["code"] for f in fraud_inbox.scan_new_messages(cctx, t2, [again], {again.provider_message_id})]
    assert "known_fraud" in codes

    # A saved broker's own domain is never blocked wholesale.
    assert fraud_inbox.block_domain_for(carrier, cctx.brokers, "x@acmelogistics.com") is None
    assert fraud_inbox.block_domain_for(carrier, cctx.brokers, "x@gmail.com") is None
    assert (await client.post(
        f"/operator/approvals/{uuid.uuid4()}/fraud", headers=h, json={"verdict": "maybe"}
    )).status_code == 400


@requires_postgres
async def test_our_own_mail_and_stranger_newsletters_stay_quiet(
    db_session: AsyncSession, pushes: list[dict[str, Any]]
) -> None:
    carrier, _, _ = await _setup(db_session)
    cctx = await fraud_inbox.load_context(db_session, carrier)
    thread = await _thread(db_session, carrier, status="ignored")
    outbound = _pmsg("dispatch@nehmtrucking.com", "Re", "our bank changed", direction="outbound")
    assert fraud_inbox.scan_message(cctx, outbound) == []
    news = _pmsg("promo@somebank.example", "Update your payment information", "Update your payment details now")
    flags = fraud_inbox.scan_new_messages(cctx, thread, [news], {news.provider_message_id})
    assert flags  # recorded on the thread
    made = await fraud_inbox.apply_flags(
        db_session, carrier, thread, flags, from_addr=news.from_addr,
        subject=news.subject, body=news.body_text,
    )
    assert made is None and not pushes


@requires_postgres
async def test_a_stranger_changing_bank_details_for_an_invoice_is_shown(
    db_session: AsyncSession, pushes: list[dict[str, Any]]
) -> None:
    """Not dispatch work (no load to book), from a free-mail stranger, but it asks
    to move the money for an invoice: that is the fraud the shield is for."""
    carrier, _, _ = await _setup(db_session)
    cctx = await fraud_inbox.load_context(db_session, carrier)
    thread = await _thread(db_session, carrier, status="ignored")
    msg = _pmsg(
        "Accounts <billing.dept2291@gmail.com>", "Invoice for load 4471",
        "Hi, we changed our bank account. Send the payment to our new account from now on.",
    )
    flags = fraud_inbox.scan_new_messages(cctx, thread, [msg], {msg.provider_message_id})
    assert "payment_change" in [f["code"] for f in flags]
    made = await fraud_inbox.apply_flags(
        db_session, carrier, thread, flags, from_addr=msg.from_addr,
        subject=msg.subject, body=msg.body_text,
    )
    await db_session.commit()
    assert made is not None and made.action_summary.startswith("[SECURITY]")
    assert thread.status == "awaiting_approval"
    assert pushes and pushes[0]["title"] == "Possible fraud email"


@requires_postgres
async def test_the_pipeline_never_auto_replies_to_a_flagged_thread(
    db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch, pushes: list[dict[str, Any]]
) -> None:
    from src.agents.classifier import ClassificationResult
    from src.routes import webhooks_gmail
    from src.services.relevance import RelevanceVerdict

    carrier, _, _ = await _setup(db_session)
    thread = await _thread(db_session, carrier, status="classifying")
    thread.risk_flags = [{"code": "lookalike_domain", "severity": "high", "text": "Looks like Acme."}]
    db_session.add(EmailMessage(
        thread_id=thread.id, gmail_message_id=f"g-{uuid.uuid4().hex[:8]}", direction="inbound",
        from_addr="dana@acmelogistlcs.com", subject="MC number?", body_text="What is your MC?",
        processing_status="received", processing_attempts=0,
    ))
    await db_session.commit()

    async def classify(subject: str, body: str) -> ClassificationResult:
        return ClassificationResult(intent="info_request", confidence=0.99, reasoning="test")

    async def no_auto_reply(*a: Any, **k: Any) -> None:
        raise AssertionError("a flagged thread must never be auto-replied")

    async def draft(**k: Any) -> str:
        return "Draft"

    monkeypatch.setattr(webhooks_gmail, "classify_email", classify)
    monkeypatch.setattr(webhooks_gmail, "assess", lambda *a, **k: RelevanceVerdict(True, "test", "test"))
    monkeypatch.setattr(webhooks_gmail, "_handle_auto_reply", no_auto_reply)
    monkeypatch.setattr(webhooks_gmail, "compose_reply", draft)
    monkeypatch.setattr(webhooks_gmail, "notify_devices", pushes_append(pushes))

    async def no_mail(*a: Any, **k: Any) -> None:
        return None

    monkeypatch.setattr(webhooks_gmail, "_notify_operator", no_mail)
    await webhooks_gmail._run_pipeline(db_session, carrier, object(), thread, {})
    await db_session.commit()
    items = (await db_session.execute(
        select(ApprovalQueue).where(ApprovalQueue.thread_id == thread.id)
    )).scalars().all()
    assert len(items) == 1 and "Possible fraud" in (items[0].action_summary or "")


def pushes_append(sent: list[dict[str, Any]]) -> Any:
    async def fake(db: Any, carrier_id: Any, title: str, body: str, **kw: Any) -> None:
        sent.append({"title": title, "body": body})

    return fake


# ── FMCSA re-checks ─────────────────────────────────────────────────────────


@requires_postgres
async def test_a_recheck_that_finds_a_new_phone_records_the_change(
    db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch, pushes: list[dict[str, Any]]
) -> None:
    now = utcnow()  # email flags look back 30 days from the real clock
    carrier, _, broker = await _setup(db_session)
    first = FmcsaCheck(status="ok", searched="MC 12345", legal_name="ACME LLC", phone="5551112222",
                       broker_authority="A", allowed_to_operate=True)
    assert broker_watch.apply_check(broker, first, now=now - timedelta(days=3)) == []
    later = FmcsaCheck(status="warning", searched="MC 12345", legal_name="ACME LLC", phone="5559990000",
                       broker_authority="I", allowed_to_operate=True)

    async def fake_check(mc: str | None = None, dot: str | None = None) -> FmcsaCheck:
        return later

    monkeypatch.setattr(broker_watch, "check_broker", fake_check)
    monkeypatch.setattr(settings, "fmcsa_api_key", "test-key-not-real")
    broker.fmcsa_checked_at = now - timedelta(days=2)
    await db_session.commit()
    out = await broker_watch.recheck_due_brokers(db_session, now=now)
    assert out == {"checked": 1, "changed": 1}
    await db_session.refresh(broker)
    data = broker.fmcsa_data or {}
    assert {c["field"] for c in data["changes"]} == {"verdict", "phone", "broker_authority"}
    assert data["change_history"][0]["changes"] == data["changes"]
    assert pushes and pushes[0]["title"] == "Broker's FMCSA record changed"

    # The same answer again is no new change, and the last one is kept.
    assert broker_watch.apply_check(broker, later, now=now + timedelta(hours=1)) == []
    assert broker.fmcsa_data["changes"] == data["changes"]

    # Email from that broker now carries the flag.
    cctx = await fraud_inbox.load_context(db_session, carrier)
    msg = _pmsg("dana@acmelogistics.com", "Load", "truck?")
    flags = fraud_inbox.scan_message(cctx, msg)
    assert "fmcsa_changed" in [f["code"] for f in flags]


async def test_no_fmcsa_key_means_no_recheck(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "fmcsa_api_key", "")
    assert await broker_watch.recheck_due_brokers(None, now=NOW) == {  # type: ignore[arg-type]
        "checked": 0, "changed": 0, "skipped_no_key": 1,
    }
