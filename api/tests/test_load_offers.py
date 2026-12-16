"""Load-board offers go through Approvals, never straight to a broker."""

import uuid
from datetime import date, timedelta
from decimal import Decimal
from typing import Any

import pytest
from fastapi import HTTPException
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.jwt import create_access_token, hash_password
from src.config import settings
from src.db.models import (
    ApprovalQueue,
    AuditLog,
    Carrier,
    EmailThread,
    LoadBid,
    LoadBoardCache,
    User,
    UserRole,
)
from src.integrations.loadboards import board_statuses
from src.routes import operator_api
from src.routes.load_search_api import _draft_broker_email
from tests.conftest import requires_postgres

# ── Board list: honest about what is connected ─────────────────────────────


def test_only_warp_is_connected_and_others_say_what_is_missing(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "dat_client_id", "")
    monkeypatch.setattr(settings, "dat_client_secret", "")
    monkeypatch.setattr(settings, "truckstop_integration_id", "")
    boards = {b.source: b for b in board_statuses()}
    assert list(boards) == ["warp", "dat", "truckstop", "123loadboard"]
    assert boards["warp"].connected and boards["warp"].needs == ""
    for src in ("dat", "truckstop", "123loadboard"):
        assert not boards[src].connected and boards[src].needs
    assert "partner access" in boards["dat"].needs


def test_partner_keys_alone_do_not_mark_a_board_connected(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "dat_client_id", "x")
    monkeypatch.setattr(settings, "dat_client_secret", "y")
    monkeypatch.setattr(settings, "truckstop_integration_id", "1")
    monkeypatch.setattr(settings, "loadboard_truckstop_enabled", False)
    boards = {b.source: b for b in board_statuses()}
    assert not boards["dat"].connected and "subscription" in boards["dat"].needs
    assert not boards["truckstop"].connected and not boards["truckstop"].searched


def test_offer_email_names_the_offer_and_the_load() -> None:
    text = _draft_broker_email(
        "Nehm Trucking", "Columbus, OH", "Dallas, TX", 2100.0, "Dana",
        load_ref="L-77", pickup="2026-12-18", bid_rate=2300.0, mc_number="998877",
    )
    assert text.startswith("Hi Dana,")
    assert "$2,300 all in" in text and "L-77" in text and "2026-12-18" in text
    assert "MC 998877" in text
    posted = _draft_broker_email("Nehm Trucking", "A", "B", 2100.0, None)
    assert "posted $2,100" in posted and posted.startswith("Hi,")


# ── Sending: never a quiet "sent" in production ────────────────────────────


class _FakeProvider:
    def __init__(self) -> None:
        self.calls: list[tuple[str, dict[str, Any]]] = []

    def send_reply(self, **kw: Any) -> str:
        self.calls.append(("reply", kw))
        return "msg-reply"

    def send_with_attachments(self, **kw: Any) -> str:
        self.calls.append(("new", kw))
        return "msg-new"


def _thread_obj(provider_thread_id: str) -> EmailThread:
    return EmailThread(
        carrier_id=uuid.uuid4(), provider_thread_id=provider_thread_id,
        broker_email="dana@acmelogistics.com", subject="Load L-77: OH to TX",
    )


def test_production_without_a_mailbox_refuses_instead_of_pretending(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "env", "production")
    monkeypatch.setattr(operator_api, "mailbox_connected", lambda c: False)
    with pytest.raises(HTTPException) as err:
        operator_api._send_reply(Carrier(name="X"), _thread_obj("t-1"), "hello")
    assert err.value.status_code == 409


def test_outside_production_a_missing_mailbox_is_only_logged(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "env", "development")
    monkeypatch.setattr(operator_api, "mailbox_connected", lambda c: False)
    assert operator_api._send_reply(Carrier(name="X"), _thread_obj("t-1"), "hello") is None


def test_an_outbound_thread_sends_a_new_email_and_a_reply_stays_a_reply(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake = _FakeProvider()
    monkeypatch.setattr(operator_api, "mailbox_connected", lambda c: True)
    monkeypatch.setattr(operator_api, "get_email_provider", lambda c: fake)
    sent = operator_api._send_reply(Carrier(name="X"), _thread_obj("outbound:abc"), "offer")
    assert sent == "msg-new"
    kind, kw = fake.calls[-1]
    assert kind == "new" and kw["subject"] == "Load L-77: OH to TX" and kw["attachments"] == []
    sent = operator_api._send_reply(Carrier(name="X"), _thread_obj("gmail-thread"), "ok")
    kind, kw = fake.calls[-1]
    assert sent == "msg-reply" and kind == "reply" and kw["subject"] == "Re: Load L-77: OH to TX"


# ── End to end: offer → Approvals → approve ────────────────────────────────


async def _setup(db: AsyncSession, broker_email: str | None = "dana@acmelogistics.com") -> tuple[
    Carrier, User, LoadBoardCache
]:
    carrier = Carrier(name="Test Carrier", mc_number="998877")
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
    cached = LoadBoardCache(
        id=uuid.uuid4(), carrier_id=carrier.id, source="dat", external_load_id="L-77",
        origin_city="Columbus", origin_state="OH", destination_city="Dallas",
        destination_state="TX", pickup_date=date.today() + timedelta(days=2),
        rate=Decimal("2100"), miles=1040, broker_name="Acme Logistics",
        broker_email=broker_email, broker_phone="555-0100", status="new",
    )
    db.add(cached)
    await db.commit()
    return carrier, user, cached


def _h(user: User, carrier: Carrier) -> dict[str, str]:
    token = create_access_token(user_id=user.id, carrier_id=carrier.id, role="owner")
    return {"Authorization": f"Bearer {token}"}


@requires_postgres
async def test_an_offer_waits_in_approvals_and_sends_only_when_approved(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    carrier, user, cached = await _setup(db_session)
    h = _h(user, carrier)

    r = await client.post(f"/operator/loads/search/{cached.id}/offer", headers=h, json={"bid_rate": 2300})
    assert r.status_code == 200, r.text
    body = r.json()
    assert "$2,300 all in" in body["draft"]

    bid = await db_session.get(LoadBid, uuid.UUID(body["bid_id"]))
    assert bid is not None and bid.email_sent is False and bid.sent_at is None
    aq = await db_session.get(ApprovalQueue, uuid.UUID(body["approval_id"]))
    assert aq is not None and aq.decision is None
    assert aq.context_json["kind"] == "load_board_offer"
    assert aq.action_summary == "Offer $2,300 to Acme Logistics for Columbus, OH to Dallas, TX"
    thread = await db_session.get(EmailThread, aq.thread_id)
    assert thread is not None and thread.provider_thread_id.startswith("outbound:")
    assert thread.intent == "load_offer" and thread.status == "awaiting_approval"
    audit = (await db_session.execute(
        select(AuditLog).where(AuditLog.carrier_id == carrier.id, AuditLog.action == "load_offer_queued")
    )).scalars().all()
    assert len(audit) == 1

    listed = await client.get("/operator/approvals", headers=h)
    assert any(item["id"] == body["approval_id"] for item in listed.json())

    r = await client.post(f"/operator/approvals/{aq.id}/approve", headers=h, json={})
    assert r.status_code == 200, r.text  # no mailbox in tests: the send is only logged
    await db_session.refresh(bid)
    await db_session.refresh(cached)
    assert bid.email_sent is True and bid.sent_at is not None
    assert cached.status == "offered"


@requires_postgres
async def test_a_load_with_no_broker_email_is_refused_with_the_phone(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    carrier, user, cached = await _setup(db_session, broker_email=None)
    r = await client.post(f"/operator/loads/search/{cached.id}/offer", headers=_h(user, carrier), json={})
    assert r.status_code == 422 and "555-0100" in r.json()["detail"]


@requires_postgres
async def test_the_old_bid_route_never_claims_a_send(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    carrier, user, cached = await _setup(db_session, broker_email=None)
    r = await client.post(
        "/operator/loads/search/bid", headers=_h(user, carrier),
        json={"cache_id": str(cached.id), "send_immediately": True},
    )
    assert r.status_code == 200, r.text
    assert r.json()["email_sent"] is False
    bid = await db_session.get(LoadBid, uuid.UUID(r.json()["bid_id"]))
    assert bid is not None and bid.broker_email == "" and bid.email_sent is False


@requires_postgres
async def test_an_accountant_cannot_make_offers_and_other_carriers_loads_are_hidden(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    carrier, user, cached = await _setup(db_session)
    accountant = User(
        email=f"books-{uuid.uuid4().hex[:8]}@example.com",
        full_name="Books",
        hashed_password=hash_password("testpass1"),
    )
    db_session.add(accountant)
    await db_session.flush()
    db_session.add(UserRole(user_id=accountant.id, carrier_id=carrier.id, role="accountant"))
    await db_session.commit()
    r = await client.post(
        f"/operator/loads/search/{cached.id}/offer", headers=_h(accountant, carrier), json={}
    )
    assert r.status_code == 403
    other, other_user, _ = await _setup(db_session)
    r = await client.post(f"/operator/loads/search/{cached.id}/offer", headers=_h(other_user, other), json={})
    assert r.status_code == 404
