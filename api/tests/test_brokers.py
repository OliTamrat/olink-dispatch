"""Brokers: save, link loads, verify, block, and the FMCSA check.

The pure tests run in CI. The flow tests drive the real routes against
Postgres and skip unless TEST_DATABASE_URL is set. FMCSA is never called: the
network call is replaced. Every name, number and email here is made up.
"""

import uuid
from collections.abc import Iterator
from datetime import timedelta
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.jwt import create_access_token, hash_password
from src.config import settings
from src.db.models import AuditLog, Broker, Carrier, Invoice, Load, User, UserRole
from src.middleware import ratelimit
from src.routes import brokers_api
from src.services import fmcsa
from src.services.brokers import best_broker, email_domain, matches, norm_name, usable_domains
from src.services.fmcsa import FmcsaCheck, clean_number, parse_authority, parse_carrier, verdict
from src.utils.time import utcnow
from tests.conftest import requires_postgres

# --------------------------------------------------------------------------- #
# Pure                                                                         #
# --------------------------------------------------------------------------- #


def _carrier_rec(**kw: Any) -> dict[str, Any]:
    rec = {
        "dotNumber": 1234567,
        "legalName": "EXAMPLE BROKERAGE LLC",
        "allowedToOperate": "Y",
        "statusCode": "A",
        "phyCity": "TESTVILLE",
        "phyState": "OH",
    }
    rec.update(kw)
    return rec


def test_clean_number_keeps_digits() -> None:
    assert clean_number("MC-012345") == "012345"
    assert clean_number(" mc 98765 ") == "98765"
    assert clean_number(None) == ""


def test_parse_handles_object_and_list_content() -> None:
    assert (
        parse_carrier({"content": {"carrier": _carrier_rec()}})["legalName"]
        == "EXAMPLE BROKERAGE LLC"
    )
    assert parse_carrier({"content": [{"carrier": _carrier_rec()}]})["dotNumber"] == 1234567
    assert parse_carrier({"content": []}) is None
    assert parse_carrier({"content": {"carrier": {}}}) is None
    assert parse_carrier("nonsense") is None
    auth = {
        "content": [{"carrierAuthority": {"brokerAuthorityStatus": "A", "docketNumber": 12345}}]
    }
    assert parse_authority(auth)["brokerAuthorityStatus"] == "A"


def test_verdict_ok_with_active_broker_authority() -> None:
    v = verdict(
        _carrier_rec(), {"brokerAuthorityStatus": "A", "bondInsuranceOnFile": "Y"}, "MC 12345"
    )
    assert v.status == "ok"
    assert v.legal_name == "EXAMPLE BROKERAGE LLC"
    assert v.broker_authority == "A"


def test_verdict_warns_on_carrier_without_broker_authority() -> None:
    v = verdict(
        _carrier_rec(), {"brokerAuthorityStatus": "N", "commonAuthorityStatus": "A"}, "MC 12345"
    )
    assert v.status == "warning"
    assert "double-brokering" in v.reasons[0]


def test_verdict_warns_when_authority_unknown() -> None:
    v = verdict(_carrier_rec(), None, "MC 12345")
    assert v.status == "warning"
    assert "didn't say" in v.reasons[0]


def test_verdict_bad_when_not_allowed_or_out_of_service() -> None:
    assert (
        verdict(_carrier_rec(allowedToOperate="N"), {"brokerAuthorityStatus": "A"}, "MC 1").status
        == "bad"
    )
    oos = verdict(
        _carrier_rec(outOfServiceDate="01/02/2027"), {"brokerAuthorityStatus": "A"}, "MC 1"
    )
    assert oos.status == "bad" and "01/02/2027" in oos.reasons[0]
    assert (
        verdict(_carrier_rec(statusCode="I"), {"brokerAuthorityStatus": "A"}, "MC 1").status
        == "bad"
    )
    # The other spelling of the field.
    alt = _carrier_rec(allowToOperate="N")
    alt.pop("allowedToOperate")
    assert verdict(alt, {"brokerAuthorityStatus": "A"}, "MC 1").status == "bad"


def test_verdict_not_found() -> None:
    v = verdict(None, None, "MC 99")
    assert v.status == "not_found" and "MC 99" in v.reasons[0]


@pytest.mark.asyncio
async def test_check_without_key_says_not_configured(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "fmcsa_api_key", "")
    r = await fmcsa.check_broker(mc="12345")
    assert r.status == "not_configured"
    assert (await fmcsa.check_broker()).status == "error"


def test_matching_rules() -> None:
    b = Broker(
        id=uuid.uuid4(),
        carrier_id=uuid.uuid4(),
        company_name="Example Brokerage, Inc.",
        email="ops@examplebrokerage.test",
        billing_email="ap@examplebrokerage.test",
        domains=["examplebrokerage.test", "gmail.com"],
    )
    assert matches(b, None, "AP@ExampleBrokerage.test") == 3
    assert matches(b, None, "Someone <dispatch@examplebrokerage.test>") == 2
    assert matches(b, "example brokerage inc", None) == 1
    assert matches(b, "Example Brokerage LLC", "x@other.test") == 1
    assert matches(b, None, "anyone@gmail.com") == 0  # free mail never counts
    assert matches(b, "Different Freight", None) == 0
    other = Broker(id=uuid.uuid4(), carrier_id=b.carrier_id, company_name="Example Brokerage")
    assert best_broker([other, b], "Example Brokerage", "ap@examplebrokerage.test") is b


def test_name_and_domain_helpers() -> None:
    assert norm_name("ACME Freight, L.L.C.") == norm_name("Acme freight")
    assert norm_name("Coyote Logistics") != norm_name("Coyote Transportation")
    assert email_domain("Pat <pat@Example.test>") == "example.test"
    assert usable_domains(["Example.test", "@yahoo.com", "example.test"]) == ["example.test"]


# --------------------------------------------------------------------------- #
# Flow (Postgres)                                                              #
# --------------------------------------------------------------------------- #


@pytest.fixture(autouse=True)
def _reset_rate_limits() -> Iterator[None]:
    ratelimit._BUCKETS.clear()
    yield
    ratelimit._BUCKETS.clear()


async def _carrier(db: AsyncSession, name: str) -> tuple[Carrier, User]:
    carrier = Carrier(name=name)
    db.add(carrier)
    await db.flush()
    owner = await _user(db, carrier, "owner")
    return carrier, owner


async def _user(db: AsyncSession, carrier: Carrier, role: str) -> User:
    user = User(
        email=f"{role}-{uuid.uuid4().hex[:8]}@example.com",
        full_name=f"Test {role}",
        hashed_password=hash_password("testpass1"),
    )
    db.add(user)
    await db.flush()
    db.add(UserRole(user_id=user.id, carrier_id=carrier.id, role=role))
    await db.commit()
    return user


def _h(user: User, carrier: Carrier, role: str = "owner") -> dict[str, str]:
    token = create_access_token(user_id=user.id, carrier_id=carrier.id, role=role)
    return {"Authorization": f"Bearer {token}"}


async def _load(client: AsyncClient, h: dict[str, str], **extra: Any) -> dict[str, Any]:
    body = {
        "load_number": f"T-{uuid.uuid4().hex[:4]}",
        "pickup_location": "Baltimore, MD",
        "delivery_location": "Columbus, OH",
        "rate": 2000,
        **extra,
    }
    r = await client.post("/operator/loads", json=body, headers=h)
    assert r.status_code == 200, r.text
    return r.json()


@requires_postgres
async def test_save_broker_links_loads_and_counts_them(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "fmcsa_api_key", "")
    carrier, owner = await _carrier(db_session, "Broker A")
    h = _h(owner, carrier)

    l1 = await _load(
        client, h, broker_name="Example Brokerage", broker_email="ops@examplebrokerage.test"
    )
    l2 = await _load(client, h, broker_name="EXAMPLE BROKERAGE, INC.", rate=1500)
    await _load(
        client, h, broker_name="Another Freight Co", broker_email="desk@anotherfreight.test"
    )

    before = (await client.get("/operator/brokers", headers=h)).json()
    assert before["brokers"] == []
    assert before["fmcsa_ready"] is False
    assert {g["company_name"] for g in before["unsaved"]} >= {
        "Example Brokerage",
        "Another Freight Co",
    }

    # Free-mail domains are refused.
    bad = await client.post(
        "/operator/brokers",
        headers=h,
        json={"company_name": "Example Brokerage", "domains": ["gmail.com"]},
    )
    assert bad.status_code == 400 and "free email" in bad.json()["detail"]

    r = await client.post(
        "/operator/brokers",
        headers=h,
        json={
            "company_name": "Example Brokerage",
            "mc_number": "MC-012345",
            "email": "ops@examplebrokerage.test",
            "billing_email": "ap@examplebrokerage.test",
            "billing_address": "1 Test Plaza\nTestville, OH 00000",
            "payment_terms": 21,
        },
    )
    assert r.status_code == 201, r.text
    b = r.json()
    assert b["mc_number"] == "12345"
    assert b["domains"] == ["examplebrokerage.test"]
    assert b["verification_status"] == "pending"
    assert b["fmcsa"] is None  # no key: nothing stored, nothing guessed
    assert b["stats"]["loads"] == 2 and b["stats"]["revenue"] == 3500.0

    linked = (
        (
            await db_session.execute(
                select(Load.broker_id).where(
                    Load.id.in_([uuid.UUID(l1["id"]), uuid.UUID(l2["id"])])
                )
            )
        )
        .scalars()
        .all()
    )
    assert set(linked) == {uuid.UUID(b["id"])}

    after = (await client.get("/operator/brokers", headers=h)).json()
    assert len(after["brokers"]) == 1
    assert [g["company_name"] for g in after["unsaved"]] == ["Another Freight Co"]
    assert set(after["brokers"][0]["load_ids"]) == {l1["id"], l2["id"]}
    assert len(after["unsaved"][0]["load_ids"]) == 1

    # Same MC twice: refused.
    dup = await client.post(
        "/operator/brokers", headers=h, json={"company_name": "Copy", "mc_number": "12345"}
    )
    assert dup.status_code == 409

    # A new load from this broker is linked when it's made, and the load screen shows the broker.
    l3 = await _load(
        client, h, broker_name="Someone", broker_email="dispatch@examplebrokerage.test"
    )
    detail = (await client.get(f"/operator/loads/{l3['id']}", headers=h)).json()
    assert detail["broker"]["id"] == b["id"]
    assert detail["broker"]["payment_terms"] == 21

    # The invoice takes the broker's terms and billing details.
    await db_session.execute(
        update(Load).where(Load.id == uuid.UUID(l3["id"])).values(status="delivered")
    )
    await db_session.commit()
    inv = (await client.post(f"/operator/loads/{l3['id']}/invoice", headers=h)).json()
    assert inv["terms_days"] == 21
    assert inv["bill_to_name"] == "Example Brokerage"
    assert inv["bill_to_email"] == "ap@examplebrokerage.test"
    assert inv["bill_to_address"].startswith("1 Test Plaza")

    # Days to pay comes from paid invoices: sent 10 days before it was paid.
    now = utcnow()
    await db_session.execute(
        update(Invoice)
        .where(Invoice.id == uuid.UUID(inv["id"]))
        .values(status="paid", submitted_at=now - timedelta(days=10), paid_at=now)
    )
    await db_session.commit()
    one = (await client.get(f"/operator/brokers/{b['id']}", headers=h)).json()
    assert one["stats"]["avg_days_to_pay"] == 10
    assert one["stats"]["paid_invoices"] == 1
    assert {ld["id"] for ld in one["loads"]} == {l1["id"], l2["id"], l3["id"]}
    assert next(ld for ld in one["loads"] if ld["id"] == l3["id"])["invoice_status"] == "paid"


@requires_postgres
async def test_verify_block_and_delete(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "fmcsa_api_key", "")
    carrier, owner = await _carrier(db_session, "Broker B")
    h = _h(owner, carrier)
    load = await _load(client, h, broker_name="Shady Freight", broker_email="x@shadyfreight.test")
    b = (
        await client.post(
            "/operator/brokers",
            headers=h,
            json={"company_name": "Shady Freight", "email": "x@shadyfreight.test"},
        )
    ).json()

    assert (
        await client.patch(
            f"/operator/brokers/{b['id']}", headers=h, json={"verification_status": "blocked"}
        )
    ).status_code == 400
    r = await client.patch(
        f"/operator/brokers/{b['id']}",
        headers=h,
        json={
            "verification_status": "blocked",
            "block_reason": "Asked for our W9 from a new address",
        },
    )
    assert r.status_code == 200, r.text
    assert r.json()["is_blocked"] is True
    row = (
        await db_session.execute(select(Broker).where(Broker.id == uuid.UUID(b["id"])))
    ).scalar_one()
    await db_session.refresh(row)
    assert row.is_blocked is True and row.verification_status == "blocked"

    r = await client.patch(
        f"/operator/brokers/{b['id']}", headers=h, json={"verification_status": "verified"}
    )
    assert r.json()["is_blocked"] is False and r.json()["verified_at"]
    actions = (
        (await db_session.execute(select(AuditLog.action).where(AuditLog.entity_id == b["id"])))
        .scalars()
        .all()
    )
    assert "broker_blocked" in actions and "broker_verified" in actions

    # Domains: free mail refused on edit too.
    assert (
        await client.patch(
            f"/operator/brokers/{b['id']}", headers=h, json={"domains": ["yahoo.com"]}
        )
    ).status_code == 400

    # A driver manager can read but not change brokers.
    dm = await _user(db_session, carrier, "driver_manager")
    hdm = _h(dm, carrier, "driver_manager")
    assert (await client.get("/operator/brokers", headers=hdm)).status_code == 200
    assert (
        await client.post("/operator/brokers", headers=hdm, json={"company_name": "X"})
    ).status_code == 403

    # Another carrier can't see or touch it.
    other, other_owner = await _carrier(db_session, "Broker B2")
    ho = _h(other_owner, other)
    assert (await client.get(f"/operator/brokers/{b['id']}", headers=ho)).status_code == 404
    assert (await client.delete(f"/operator/brokers/{b['id']}", headers=ho)).status_code == 404

    r = await client.delete(f"/operator/brokers/{b['id']}", headers=h)
    assert r.status_code == 200
    ld = (
        await db_session.execute(select(Load).where(Load.id == uuid.UUID(load["id"])))
    ).scalar_one()
    await db_session.refresh(ld)
    assert ld.broker_id is None and ld.broker_name == "Shady Freight"


@requires_postgres
async def test_fmcsa_check_saved_and_lookup(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    carrier, owner = await _carrier(db_session, "Broker C")
    h = _h(owner, carrier)
    b = (
        await client.post(
            "/operator/brokers",
            headers=h,
            json={"company_name": "Example Brokerage", "mc_number": "12345"},
        )
    ).json()

    # No key on the server: the check says so plainly.
    monkeypatch.setattr(settings, "fmcsa_api_key", "")
    r = await client.post(f"/operator/brokers/{b['id']}/check", headers=h)
    assert r.status_code == 503

    calls: list[tuple[str | None, str | None]] = []

    async def fake_check(mc: str | None = None, dot: str | None = None) -> FmcsaCheck:
        calls.append((mc, dot))
        return verdict(
            _carrier_rec(), {"brokerAuthorityStatus": "N", "commonAuthorityStatus": "A"}, f"MC {mc}"
        )

    monkeypatch.setattr(settings, "fmcsa_api_key", "test-key-not-real")
    monkeypatch.setattr(brokers_api, "check_broker", fake_check)
    r = await client.post(f"/operator/brokers/{b['id']}/check", headers=h)
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["fmcsa"]["status"] == "warning"
    assert out["fmcsa"]["legal_name"] == "EXAMPLE BROKERAGE LLC"
    assert out["fmcsa"]["checked_at"]
    assert out["dot_number"] == "1234567"  # filled from FMCSA
    assert calls == [("12345", None)]

    look = await client.get("/operator/brokers/lookup", headers=h, params={"mc": "MC-777"})
    assert look.status_code == 200 and look.json()["status"] == "warning"
    assert (await client.get("/operator/brokers/lookup", headers=h)).status_code == 400

    # An FMCSA outage doesn't wipe the last real answer.
    async def down(mc: str | None = None, dot: str | None = None) -> FmcsaCheck:
        return FmcsaCheck(status="error", reasons=["FMCSA didn't answer."])

    monkeypatch.setattr(brokers_api, "check_broker", down)
    r = await client.post(f"/operator/brokers/{b['id']}/check", headers=h)
    assert r.json()["fmcsa"]["status"] == "warning"


@requires_postgres
async def test_a_domain_stands_for_one_broker(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The inbox looks a sender's domain up and expects one broker back."""
    monkeypatch.setattr(settings, "fmcsa_api_key", "")
    carrier, owner = await _carrier(db_session, "Broker D")
    h = _h(owner, carrier)

    first = await client.post(
        "/operator/brokers",
        json={"company_name": "North Desk Logistics", "email": "ops@northdesk.test"},
        headers=h,
    )
    assert first.status_code == 201, first.text
    assert first.json()["domains"] == ["northdesk.test"]

    # Naming the domain outright on a second broker is refused.
    clash = await client.post(
        "/operator/brokers",
        json={"company_name": "North Desk West", "domains": ["northdesk.test"]},
        headers=h,
    )
    assert clash.status_code == 409
    assert "North Desk Logistics" in clash.json()["detail"]

    # An email on that domain still saves; the domain just isn't added twice.
    second = await client.post(
        "/operator/brokers",
        json={"company_name": "North Desk West", "email": "west@northdesk.test"},
        headers=h,
    )
    assert second.status_code == 201, second.text
    assert second.json()["domains"] == []

    # Editing the second broker onto the first one's domain is refused too.
    r = await client.patch(
        f"/operator/brokers/{second.json()['id']}", json={"domains": ["northdesk.test"]}, headers=h
    )
    assert r.status_code == 409

    # Another carrier can use the same domain for its own broker.
    other, other_owner = await _carrier(db_session, "Broker E")
    r = await client.post(
        "/operator/brokers",
        json={"company_name": "North Desk Logistics", "domains": ["northdesk.test"]},
        headers=_h(other_owner, other),
    )
    assert r.status_code == 201, r.text


@requires_postgres
async def test_only_the_desk_verifies_and_a_new_domain_needs_verifying_again(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Verified means the inbox may answer that broker's domains on its own."""
    monkeypatch.setattr(settings, "fmcsa_api_key", "")
    carrier, owner = await _carrier(db_session, "Broker V")
    h = _h(owner, carrier)
    b = (
        await client.post(
            "/operator/brokers", headers=h,
            json={"company_name": "Lane Freight", "email": "ops@lanefreight.test"},
        )
    ).json()
    url = f"/operator/brokers/{b['id']}"

    for role in ("accountant", "driver_manager", "read_only"):
        u = await _user(db_session, carrier, role)
        r = await client.patch(url, headers=_h(u, carrier, role),
                               json={"verification_status": "verified"})
        assert r.status_code == 403, role

    dispatcher = await _user(db_session, carrier, "dispatcher")
    hd = _h(dispatcher, carrier, "dispatcher")
    r = await client.patch(url, headers=hd, json={"verification_status": "verified"})
    assert r.status_code == 200 and r.json()["verification_status"] == "verified"

    # Editing notes keeps it verified.
    r = await client.patch(url, headers=hd, json={"notes": "Pays in 30 days"})
    assert r.json()["verification_status"] == "verified"

    # A look-alike domain added later is not trusted on the old check.
    r = await client.patch(url, headers=hd,
                           json={"domains": ["lanefreight.test", "lanefreight-pay.test"]})
    assert r.status_code == 200, r.text
    assert r.json()["verification_status"] == "pending" and not r.json()["verified_at"]
    actions = (
        (await db_session.execute(select(AuditLog.action).where(AuditLog.entity_id == b["id"])))
        .scalars()
        .all()
    )
    assert "broker_pending_new_domain" in actions

    # A new billing email on another domain counts the same.
    await client.patch(url, headers=hd, json={"verification_status": "verified"})
    r = await client.patch(url, headers=hd, json={"billing_email": "ap@lanefreight-billing.test"})
    assert r.json()["verification_status"] == "pending"

    # Adding a domain and verifying in the same save is an explicit check.
    r = await client.patch(url, headers=hd, json={
        "domains": ["lanefreight.test", "lanefreight.example"], "verification_status": "verified",
    })
    assert r.json()["verification_status"] == "verified"

    # Removing a domain keeps it verified.
    r = await client.patch(url, headers=hd, json={"domains": ["lanefreight.test"]})
    assert r.json()["verification_status"] == "verified"
