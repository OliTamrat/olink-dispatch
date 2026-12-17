"""Invoices: make from a delivered load, edit, PDF, send, factor, paid, void.

The pure tests run in CI. The flow tests drive the real routes against
Postgres and skip unless TEST_DATABASE_URL is set. Every name, address and
email here is made up.
"""

import uuid
import zlib
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.jwt import create_access_token, hash_password
from src.db.models import (
    AuditLog,
    Broker,
    Carrier,
    Invoice,
    Load,
    LoadDocument,
    LoadStop,
    User,
    UserRole,
)
from src.middleware import ratelimit
from src.routes import invoices_api
from src.routes.invoices_api import TRANSITIONS, detention_detail, overdue_days
from src.services.invoice_pdf import (
    MAX_STOPS,
    invoice_details,
    invoice_email,
    invoice_lines,
    invoice_total,
    money,
    print_gaps,
    recipient_rows,
    render_invoice,
    sender_rows,
)
from src.services.pdf_lite import Pdf, clean, text_width, wrap
from tests.conftest import requires_postgres

# --------------------------------------------------------------------------- #
# Pure                                                                         #
# --------------------------------------------------------------------------- #


def _inv(**kw: Any) -> Invoice:
    base: dict[str, Any] = {
        "id": uuid.uuid4(), "carrier_id": uuid.uuid4(), "load_id": uuid.uuid4(),
        "invoice_number": "OL-1001", "amount": Decimal("2100"), "status": "draft",
    }
    base.update(kw)
    return Invoice(**base)


def test_lines_skip_empty_charges_and_total_adds_them() -> None:
    inv = _inv(detention_amount=Decimal("150"), detention_detail="3 hours past 2 free hours at $50.00 an hour",
               lumper_amount=Decimal("85.50"), other_amount=Decimal("40"), other_label="Pallet exchange")
    labels = [label for label, _, _ in invoice_lines(inv)]
    assert labels == ["Linehaul", "Detention", "Lumper (paid at the dock)", "Pallet exchange"]
    assert invoice_total(inv) == Decimal("2375.50")


def test_cancelled_load_invoice_is_just_the_tonu_fee() -> None:
    inv = _inv(amount=Decimal("0"), tonu_amount=Decimal("250"))
    assert [(label, amt) for label, amt, _ in invoice_lines(inv)] == [("Truck order not used", Decimal("250"))]


def test_money_formats_dollars() -> None:
    assert money(Decimal("1234.5")) == "$1,234.50"
    assert money(0) == "$0.00"
    assert money(None) == ""


def test_detention_detail_says_how_it_was_worked_out() -> None:
    worked = {"detention": {"amount": 150.0, "typed_in": False, "rate": 50.0,
                            "billable_hours": 3.0, "free_hours": 2.0}}
    assert detention_detail(worked) == "3 hours past 2 free hours at $50.00 an hour"
    agreed = {"detention": {"amount": 75.0, "typed_in": True, "rate": 50.0,
                            "billable_hours": 3.0, "free_hours": 2.0}}
    assert detention_detail(agreed) == "Agreed detention"
    assert detention_detail({"detention": {"amount": None}}) is None


def test_overdue_counts_only_open_invoices_past_due() -> None:
    now = datetime(2027, 3, 1, 12, 0)
    due = now - timedelta(days=5, hours=1)
    assert overdue_days(_inv(status="submitted", due_at=due), now) == 5
    assert overdue_days(_inv(status="disputed", due_at=due), now) == 5
    assert overdue_days(_inv(status="paid", due_at=due), now) == 0
    assert overdue_days(_inv(status="factored", due_at=due), now) == 0
    assert overdue_days(_inv(status="submitted", due_at=now + timedelta(days=2)), now) == 0
    # Postgres hands due_at back timezone-aware (TIMESTAMPTZ); that must not crash the list.
    assert overdue_days(_inv(status="submitted", due_at=due.replace(tzinfo=UTC)), now) == 5


def test_void_is_final_and_paid_can_only_be_undone() -> None:
    assert TRANSITIONS["void"] == frozenset()
    assert TRANSITIONS["paid"] == frozenset({"submitted"})
    assert "paid" not in TRANSITIONS["draft"]


def test_pdf_writer_makes_a_readable_pdf() -> None:
    pdf = Pdf(title="Test (one)")
    pdf.text(48, 60, "Café — “quoted” (parens) back\\slash", size=12, bold=True)
    pdf.text(564, 80, "$1,000.00", align="right")
    pdf.line(48, 90, 564, 90)
    pdf.box(48, 100, 100, 20, (240, 240, 240))
    data = pdf.output()
    assert data.startswith(b"%PDF-1.4")
    assert data.rstrip().endswith(b"%%EOF")
    # xref offset points at the xref table
    start = int(data.rsplit(b"startxref\n", 1)[1].split(b"\n")[0])
    assert data[start:start + 4] == b"xref"
    # The page content decompresses and escapes parentheses.
    stream = data.split(b"stream\n", 1)[1].split(b"\nendstream", 1)[0]
    content = zlib.decompress(stream)
    assert b"\\(parens\\)" in content and b"\\\\slash" in content
    assert "Caf\xe9".encode("latin-1") in content


def test_text_helpers() -> None:
    assert clean("a – b \U0001f69a") == "a - b ?"
    assert text_width("ab", 10) == pytest.approx(11.12)
    assert text_width("ab", 10, bold=True) > text_width("ab", 10)
    lines = wrap("one two three four five six", 10, 50)
    assert len(lines) > 1 and " ".join(lines) == "one two three four five six"


def test_invoice_email_says_what_the_pdf_says() -> None:
    carrier = Carrier(name="Lakeside Freight Test", mc_number="000111", dot_number="222333",
                      contact_phone="(555) 010-0100")
    load = Load(load_number="T-100", pickup_location="Baltimore, MD", delivery_location="Columbus, OH")
    inv = _inv(terms_days=30, due_at=datetime(2027, 2, 16), total_amount=Decimal("2100"),
               reference="PO 4471")
    text = invoice_email(inv, carrier, load, has_docs=True)
    assert "invoice OL-1001 for load T-100 (Baltimore, MD to Columbus, OH), with its documents." in text
    assert "Amount due: $2,100.00" in text and "Due: Feb 16, 2027 (Net 30)" in text
    assert "Reference: PO 4471" in text and "Pay to:" not in text
    assert text.endswith("Thank you,\nLakeside Freight Test\nMC 000111 · DOT 222333\n(555) 010-0100")
    # The office's own words replace only the first sentence.
    own = invoice_email(inv, carrier, load, has_docs=False, opening="Hi Dana, here's the one we discussed.")
    assert own.startswith("Hi Dana, here's the one we discussed.") and "Please find attached" not in own
    assert "Amount due: $2,100.00" in own


def test_plex_pdf_embeds_both_faces_and_measures_with_their_widths() -> None:
    pdf = Pdf(title="Plex", family="plex")
    pdf.text(48, 60, "Invoice OL-1001", size=13, bold=True)
    pdf.round_box(48, 80, 200, 40, 6, (239, 234, 255), at=0)
    data = pdf.output()
    # Page content is still the first stream, and the panel is painted under the text.
    content = zlib.decompress(data.split(b"stream\n", 1)[1].split(b"\nendstream", 1)[0])
    assert content.index(b"c f") < content.index(b"(Invoice OL-1001) Tj")
    assert data.count(b"/FontFile2") == 2 and b"/BaseFont /OLKDSP+IBMPlexSans " in data
    assert text_width("ab", 10, family="plex") != text_width("ab", 10)
    with pytest.raises(ValueError):
        Pdf(family="comic")


def test_invoice_pdf_renders_with_factoring_assignment() -> None:
    carrier = Carrier(name="Lakeside Freight Test", mc_number="000111", dot_number="222333",
                      address="1 Test Way\nNowhere, OH 00000", factoring_remit_to="PO Box 1, Test City")
    load = Load(load_number="T-100", pickup_location="Baltimore, MD", delivery_location="Columbus, OH",
                pickup_time=datetime(2027, 1, 15, 8), delivery_time=datetime(2027, 1, 16, 14),
                broker_name="Example Brokerage")
    inv = _inv(factoring_company="Example Factoring", terms_days=30,
               created_at=datetime(2027, 1, 17), total_amount=Decimal("2100"),
               bill_to_name="Example Brokerage", bill_to_email="ap@example.com")
    data = render_invoice(inv, carrier, load)
    assert data.startswith(b"%PDF")
    content = zlib.decompress(data.split(b"stream\n", 1)[1].split(b"\nendstream", 1)[0])
    assert b"OL-1001" in content
    assert b"assigned to Example Factoring" in content
    assert b"$2,100.00" in content


def _page_text(data: bytes) -> bytes:
    return zlib.decompress(data.split(b"stream\n", 1)[1].split(b"\nendstream", 1)[0])


def test_invoice_prints_both_companies_the_invoice_facts_and_the_stops() -> None:
    carrier = Carrier(name="Lakeside Freight Test", mc_number="000111", dot_number="222333",
                      address="1 Test Way\nNowhere, OH 00000", contact_phone="(000) 555-0100",
                      contact_email="billing@example.com")
    broker = Broker(company_name="Example Brokerage", mc_number="999888", contact_name="Dana Example",
                    phone="(000) 555-0199", billing_address="9 Example Rd\nTest, TX 00000",
                    billing_email="ap@example.com")
    load = Load(load_number="T-100", pickup_location="Baltimore, MD", delivery_location="Columbus, OH",
                weight_lbs=38500, equipment_type="dry_van", miles=420, commodity="Paper")
    stops = [
        LoadStop(seq=1, kind="pickup", location="Shipper Co, Baltimore, MD", reference="PU-1",
                 departed_at=datetime(2027, 1, 15, 9)),
        LoadStop(seq=2, kind="delivery", location="Receiver Co, Columbus, OH", reference="DEL-2",
                 arrived_at=datetime(2027, 1, 16, 13)),
    ]
    inv = _inv(terms_days=30, created_at=datetime(2027, 1, 17), due_at=datetime(2027, 2, 16),
               total_amount=Decimal("2100"), bill_to_name="Example Brokerage", reference="BRK-77")
    content = _page_text(render_invoice(inv, carrier, load, broker=broker, stops=stops, rate_con_number="RC-5"))
    for want in (b"FROM", b"BILL TO", b"1 Test Way", b"USDOT 222333", b"555-0100", b"billing@example.com",
                 b"9 Example Rd", b"MC 999888", b"Attn: Dana Example", b"ap@example.com",
                 b"BROKER REF / PO", b"BRK-77", b"RATE CON", b"RC-5", b"Shipper Co, Baltimore, MD",
                 b"Ref PU-1", b"Ref DEL-2", b"Dry van", b"38,500 lb", b"Remit to"):
        assert want in content, want


def test_invoice_bill_to_uses_the_invoice_first_then_the_saved_broker() -> None:
    broker = Broker(company_name="B", billing_address="Saved St", billing_email="saved@example.com")
    assert recipient_rows(_inv(), broker) == ["Saved St", "saved@example.com"]
    own = _inv(bill_to_address="Typed St", bill_to_email="typed@example.com")
    assert recipient_rows(own, broker) == ["Typed St", "typed@example.com"]
    assert recipient_rows(_inv(), None) == []


def test_invoice_details_skip_repeats_and_blanks() -> None:
    load = Load(load_number="T-1")
    inv = _inv(reference="T-1", created_at=datetime(2027, 1, 1))
    assert [k for k, _ in invoice_details(inv, load, rate_con_number="T-1")] == ["Invoice date", "Load"]


def test_sender_rows_print_nothing_that_is_not_on_file() -> None:
    assert sender_rows(Carrier(name="Bare Carrier")) == []
    rows = sender_rows(Carrier(name="X", address="A\nB", dot_number="1", email_address="d@example.com"))
    assert rows == ["A", "B", "USDOT 1", "d@example.com"]


def test_print_gaps_name_what_the_invoice_is_missing() -> None:
    bare = Carrier(name="Bare Carrier")
    assert print_gaps(_inv(), bare, None) == [
        "company_address", "company_mc_dot", "company_phone", "company_email", "broker_address",
    ]
    full = Carrier(name="F", address="A", mc_number="1", contact_phone="p", contact_email="e@example.com")
    assert print_gaps(_inv(), full, Broker(company_name="B", billing_address="Saved St")) == []


def test_long_runs_list_the_first_stops_and_count_the_rest() -> None:
    stops = [LoadStop(seq=i, kind="pickup" if i == 0 else "delivery", location=f"Stop {i}") for i in range(9)]
    content = _page_text(render_invoice(_inv(total_amount=Decimal("1")), Carrier(name="C"), Load(), stops=stops))
    assert f"and {9 - MAX_STOPS} more stops".encode() in content
    assert b"Stop 8" not in content


# --------------------------------------------------------------------------- #
# Flow (Postgres)                                                              #
# --------------------------------------------------------------------------- #


@pytest.fixture(autouse=True)
def _reset_rate_limits() -> Iterator[None]:
    ratelimit._BUCKETS.clear()
    yield
    ratelimit._BUCKETS.clear()


async def _carrier(db: AsyncSession, name: str) -> tuple[Carrier, User]:
    carrier = Carrier(name=name, address="1 Test Way\nNowhere, OH 00000")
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


async def _delivered_load(client: AsyncClient, db: AsyncSession, h: dict[str, str], **extra: object) -> dict:
    body = {
        "load_number": f"T-{uuid.uuid4().hex[:4]}",
        "broker_name": "Example Brokerage",
        "broker_email": "ap@example.com",
        "pickup_location": "Baltimore, MD",
        "pickup_time": "2027-01-15T08:00",
        "delivery_location": "Columbus, OH",
        "delivery_time": "2027-01-16T14:00",
        "rate": 2100,
        **extra,
    }
    resp = await client.post("/operator/loads", json=body, headers=h)
    assert resp.status_code == 200, resp.text
    load = resp.json()
    await db.execute(update(Load).where(Load.id == uuid.UUID(load["id"])).values(status="delivered"))
    await db.commit()
    return load


@pytest.mark.asyncio
@requires_postgres
async def test_invoice_from_delivered_load_with_charges_numbering_and_edit(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    carrier, owner = await _carrier(db_session, "Invoice A")
    h = _h(owner, carrier)

    # Settings: prefix, next number, terms.
    r = await client.put("/operator/billing-settings", headers=h,
                         json={"invoice_prefix": "LF-", "invoice_next_number": 500, "invoice_terms_days": 15})
    assert r.status_code == 200, r.text
    assert r.json()["invoice_prefix"] == "LF-"
    assert (await client.put("/operator/billing-settings", headers=h,
                             json={"invoice_prefix": "no spaces"})).status_code == 400
    assert (await client.put("/operator/billing-settings", headers=h,
                             json={"factoring_email": "nope"})).status_code == 400

    # Not delivered yet: refused.
    resp = await client.post("/operator/loads", headers=h, json={
        "load_number": "T-NOT", "pickup_location": "A, MD", "delivery_location": "B, OH", "rate": 900,
    })
    not_yet = resp.json()
    assert (await client.post(f"/operator/loads/{not_yet['id']}/invoice", headers=h)).status_code == 409

    load = await _delivered_load(client, db_session, h)
    # Charges on the load: detention agreed at $75, lumper the driver paid.
    r = await client.put(f"/operator/loads/{load['id']}/charges", headers=h,
                         json={"detention_amount": 75, "lumper_amount": 120, "lumper_paid_by": "driver"})
    assert r.status_code == 200, r.text

    r = await client.post(f"/operator/loads/{load['id']}/invoice", headers=h)
    assert r.status_code == 200, r.text
    inv = r.json()
    assert inv["invoice_number"] == "LF-500"
    assert inv["status"] == "draft"
    assert inv["terms_days"] == 15
    assert inv["bill_to_name"] == "Example Brokerage"
    assert inv["bill_to_email"] == "ap@example.com"
    assert [ln["label"] for ln in inv["lines"]] == ["Linehaul", "Detention", "Lumper (paid at the dock)"]
    assert inv["lines"][1]["detail"] == "Agreed detention"
    assert inv["total"] == 2295.0
    assert inv["editable"] is True

    # One live invoice per load.
    assert (await client.post(f"/operator/loads/{load['id']}/invoice", headers=h)).status_code == 409
    # The load screen shows it.
    detail = (await client.get(f"/operator/loads/{load['id']}", headers=h)).json()
    assert detail["invoice"]["invoice_number"] == "LF-500"

    # Next one takes the next number.
    load2 = await _delivered_load(client, db_session, h)
    inv2 = (await client.post(f"/operator/loads/{load2['id']}/invoice", headers=h)).json()
    assert inv2["invoice_number"] == "LF-501"

    # Edit: fuel, an other line (needs a name), reference, terms.
    assert (await client.patch(f"/operator/invoices/{inv['id']}", headers=h,
                               json={"other_amount": 40})).status_code == 400
    r = await client.patch(f"/operator/invoices/{inv['id']}", headers=h, json={
        "fuel_surcharge": "210.25", "other_amount": 40, "other_label": "Pallet exchange",
        "reference": "BRK-778", "terms_days": 30, "bill_to_address": "9 Example Rd\nTest, TX 00000",
    })
    assert r.status_code == 200, r.text
    e = r.json()
    assert e["total"] == 2545.25
    assert e["reference"] == "BRK-778"
    assert (await client.patch(f"/operator/invoices/{inv['id']}", headers=h,
                               json={"bill_to_email": "bad"})).status_code == 400

    # Pull from the load again drops the hand-typed charges back to the load's.
    r = await client.patch(f"/operator/invoices/{inv['id']}", headers=h,
                           json={"from_load": True, "fuel_surcharge": None, "other_amount": None})
    assert r.json()["total"] == 2295.0

    # PDF
    r = await client.get(f"/operator/invoices/{inv['id']}/pdf", headers=h)
    assert r.status_code == 200
    assert r.headers["content-type"] == "application/pdf"
    assert r.content.startswith(b"%PDF")

    # List with totals
    r = await client.get("/operator/invoices", headers=h)
    body = r.json()
    assert len(body["invoices"]) == 2
    assert body["counts"]["draft"] == 2
    assert body["totals"]["draft"] == 2295.0 + inv2["total"]

    audit = (await db_session.execute(
        select(AuditLog.action).where(AuditLog.entity_id == inv["id"])
    )).scalars().all()
    assert "invoice_created" in audit and "invoice_edited" in audit

    # Another carrier sees nothing.
    other, other_owner = await _carrier(db_session, "Invoice B")
    oh = _h(other_owner, other)
    assert (await client.get(f"/operator/invoices/{inv['id']}", headers=oh)).status_code == 404
    assert (await client.get(f"/operator/invoices/{inv['id']}/pdf", headers=oh)).status_code == 404
    assert (await client.post(f"/operator/invoices/{inv['id']}/mark", headers=oh,
                              json={"status": "void", "reason": "nope"})).status_code == 404
    assert (await client.post(f"/operator/loads/{load['id']}/invoice", headers=oh)).status_code == 404
    assert (await client.get("/operator/invoices", headers=oh)).json()["invoices"] == []


@pytest.mark.asyncio
@requires_postgres
async def test_mark_sent_disputed_paid_void_and_rebill(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    carrier, owner = await _carrier(db_session, "Invoice C")
    h = _h(owner, carrier)
    load = await _delivered_load(client, db_session, h)
    inv = (await client.post(f"/operator/loads/{load['id']}/invoice", headers=h)).json()

    assert (await client.post(f"/operator/invoices/{inv['id']}/mark", headers=h,
                              json={"status": "paid"})).status_code == 409  # draft can't be paid
    r = await client.post(f"/operator/invoices/{inv['id']}/mark", headers=h, json={"status": "submitted"})
    assert r.status_code == 200, r.text
    s = r.json()
    assert s["status"] == "submitted" and s["due_at"] and s["editable"] is False
    assert (await client.patch(f"/operator/invoices/{inv['id']}", headers=h,
                               json={"fuel_surcharge": 10})).status_code == 409

    assert (await client.post(f"/operator/invoices/{inv['id']}/mark", headers=h,
                              json={"status": "disputed"})).status_code == 400  # needs a reason
    r = await client.post(f"/operator/invoices/{inv['id']}/mark", headers=h,
                          json={"status": "disputed", "reason": "Broker says detention wasn't agreed"})
    assert r.json()["editable"] is True

    # Short pay
    r = await client.post(f"/operator/invoices/{inv['id']}/mark", headers=h,
                          json={"status": "paid", "paid_amount": 2000, "paid_at": "2026-12-01"})
    p = r.json()
    assert p["status"] == "paid" and p["paid_amount"] == 2000.0 and p["short_paid"] == 100.0
    assert p["paid_at"].startswith("2026-12-01")
    assert (await client.post(f"/operator/invoices/{inv['id']}/mark", headers=h,
                              json={"status": "void", "reason": "x" * 5})).status_code == 409
    # Undo the payment
    r = await client.post(f"/operator/invoices/{inv['id']}/mark", headers=h, json={"status": "submitted"})
    assert r.json()["paid_at"] is None

    # A sent invoice blocks cancelling the load.
    r = await client.post(f"/operator/loads/{load['id']}/cancel", headers=h, json={"reason": "Broker cancelled"})
    assert r.status_code == 409

    r = await client.post(f"/operator/invoices/{inv['id']}/mark", headers=h,
                          json={"status": "void", "reason": "Wrong rate"})
    assert r.json()["status"] == "void"
    assert (await client.post(f"/operator/invoices/{inv['id']}/mark", headers=h,
                              json={"status": "submitted"})).status_code == 409
    # Voiding frees the load.
    again = await client.post(f"/operator/loads/{load['id']}/invoice", headers=h)
    assert again.status_code == 200
    assert again.json()["invoice_number"] != inv["invoice_number"]

    # Factoring needs the company set first.
    assert (await client.post(f"/operator/invoices/{again.json()['id']}/mark", headers=h,
                              json={"status": "factored"})).status_code == 409
    await client.put("/operator/billing-settings", headers=h,
                     json={"factoring_company": "Example Factoring", "factoring_fee_pct": 3})
    r = await client.post(f"/operator/invoices/{again.json()['id']}/mark", headers=h, json={"status": "factored"})
    f = r.json()
    assert f["status"] == "factored" and f["factoring_fee"] == 63.0 and f["net_amount"] == 2037.0
    r = await client.post(f"/operator/invoices/{again.json()['id']}/mark", headers=h, json={"status": "paid"})
    assert r.json()["paid_amount"] == 2037.0  # what the factor pays out


@pytest.mark.asyncio
@requires_postgres
async def test_cancelled_load_bills_only_tonu(client: AsyncClient, db_session: AsyncSession) -> None:
    carrier, owner = await _carrier(db_session, "Invoice D")
    h = _h(owner, carrier)
    resp = await client.post("/operator/loads", headers=h, json={
        "load_number": "T-TONU", "pickup_location": "A, MD", "delivery_location": "B, OH", "rate": 1500,
    })
    load = resp.json()
    r = await client.post(f"/operator/loads/{load['id']}/cancel", headers=h, json={"reason": "Broker cancelled"})
    assert r.status_code == 200, r.text
    assert (await client.post(f"/operator/loads/{load['id']}/invoice", headers=h)).status_code == 409
    await db_session.execute(update(Load).where(Load.id == uuid.UUID(load["id"])).values(tonu_amount=Decimal("250")))
    await db_session.commit()
    inv = (await client.post(f"/operator/loads/{load['id']}/invoice", headers=h)).json()
    assert [(ln["label"], ln["amount"]) for ln in inv["lines"]] == [("Truck order not used", 250.0)]
    assert inv["total"] == 250.0


@pytest.mark.asyncio
@requires_postgres
async def test_send_to_broker_and_factoring_packet(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    carrier, owner = await _carrier(db_session, "Invoice E")
    h = _h(owner, carrier)
    load = await _delivered_load(client, db_session, h)
    inv = (await client.post(f"/operator/loads/{load['id']}/invoice", headers=h)).json()

    # No mailbox: refused, nothing changes.
    r = await client.post(f"/operator/invoices/{inv['id']}/send", headers=h, json={})
    assert r.status_code == 409

    await db_session.execute(update(Carrier).where(Carrier.id == carrier.id).values(email_oauth={"token": "test"}))
    doc = LoadDocument(carrier_id=carrier.id, load_id=uuid.UUID(load["id"]), file_name="POD.jpg",
                       storage_path="test/pod.jpg", content_type="image/jpeg", file_size_bytes=4)
    db_session.add(doc)
    await db_session.commit()

    sent: list[dict[str, Any]] = []

    class FakeProvider:
        def send_with_attachments(self, to: str, subject: str, body: str,
                                  attachments: list[tuple[str, bytes, str]], thread_id: str | None = None) -> str:
            sent.append({"to": to, "subject": subject, "body": body, "files": [a[0] for a in attachments],
                         "pdf": attachments[0][1]})
            return "msg-1"

    async def fake_download(path: str) -> bytes | None:
        return b"\xff\xd8\xff\xd9"

    monkeypatch.setattr(invoices_api, "get_email_provider", lambda c: FakeProvider())
    monkeypatch.setattr(invoices_api.storage, "download_object", fake_download)

    r = await client.post(f"/operator/invoices/{inv['id']}/send", headers=h,
                          json={"document_ids": [str(doc.id)]})
    assert r.status_code == 200, r.text
    s = r.json()
    assert s["status"] == "submitted" and s["sent_to"] == "ap@example.com" and s["due_at"]
    assert sent[0]["to"] == "ap@example.com"
    assert sent[0]["files"][0].startswith("Invoice-") and sent[0]["files"][1] == "POD.jpg"
    assert sent[0]["pdf"].startswith(b"%PDF")
    # The PDF is in the printed-document look (embedded IBM Plex Sans), and the
    # email repeats its facts and signs off as the carrier.
    assert b"/FontFile2" in sent[0]["pdf"] and b"IBMPlexSans-Bold" in sent[0]["pdf"]
    assert "Amount due: $" in sent[0]["body"] and "Please include invoice" in sent[0]["body"]
    assert sent[0]["body"].startswith("Hello,\n\nPlease find attached invoice")

    # Another load's document can't ride along.
    load2 = await _delivered_load(client, db_session, h)
    inv2 = (await client.post(f"/operator/loads/{load2['id']}/invoice", headers=h)).json()
    assert (await client.post(f"/operator/invoices/{inv2['id']}/send", headers=h,
                              json={"document_ids": [str(doc.id)]})).status_code == 404

    # Factoring packet
    assert (await client.post(f"/operator/invoices/{inv2['id']}/send", headers=h,
                              json={"factoring": True})).status_code == 409
    await client.put("/operator/billing-settings", headers=h, json={
        "factoring_company": "Example Factoring", "factoring_email": "submit@example.com",
        "factoring_fee_pct": "2.5", "factoring_remit_to": "PO Box 1, Test City",
    })
    r = await client.post(f"/operator/invoices/{inv2['id']}/send", headers=h, json={"factoring": True})
    assert r.status_code == 200, r.text
    f = r.json()
    assert f["status"] == "factored" and f["factoring_company"] == "Example Factoring"
    assert f["factoring_fee"] == 52.5 and f["net_amount"] == 2047.5
    assert sent[-1]["to"] == "submit@example.com"
    content = zlib.decompress(sent[-1]["pdf"].split(b"stream\n", 1)[1].split(b"\nendstream", 1)[0])
    assert b"assigned to Example Factoring" in content
    assert "Pay to: Example Factoring." in sent[-1]["body"]

    # Mail provider failure leaves the invoice as it was.
    class Broken:
        def send_with_attachments(self, **kw: Any) -> str:
            raise RuntimeError("boom")

    load3 = await _delivered_load(client, db_session, h)
    inv3 = (await client.post(f"/operator/loads/{load3['id']}/invoice", headers=h)).json()
    monkeypatch.setattr(invoices_api, "get_email_provider", lambda c: Broken())
    assert (await client.post(f"/operator/invoices/{inv3['id']}/send", headers=h, json={})).status_code == 502
    after = (await client.get(f"/operator/invoices/{inv3['id']}", headers=h)).json()
    assert after["status"] == "draft" and after["submitted_at"] is None


@pytest.mark.asyncio
@requires_postgres
async def test_roles_who_can_bill(client: AsyncClient, db_session: AsyncSession) -> None:
    carrier, owner = await _carrier(db_session, "Invoice F")
    h = _h(owner, carrier)
    load = await _delivered_load(client, db_session, h)
    manager = await _user(db_session, carrier, "driver_manager")
    mh = _h(manager, carrier, "driver_manager")
    assert (await client.post(f"/operator/loads/{load['id']}/invoice", headers=mh)).status_code == 403
    accountant = await _user(db_session, carrier, "accountant")
    ah = _h(accountant, carrier, "accountant")
    assert (await client.post(f"/operator/loads/{load['id']}/invoice", headers=ah)).status_code == 200
    dispatcher = await _user(db_session, carrier, "dispatcher")
    dh = _h(dispatcher, carrier, "dispatcher")
    assert (await client.put("/operator/billing-settings", headers=dh,
                             json={"remit_to": "x"})).status_code == 403
    assert (await client.get("/operator/billing-settings", headers=dh)).status_code == 200


@pytest.mark.asyncio
@requires_postgres
async def test_invoice_prints_this_carriers_own_broker_details_only(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    carrier, owner = await _carrier(db_session, "Invoice Print A")
    h = _h(owner, carrier)
    other, other_owner = await _carrier(db_session, "Invoice Print B")
    oh = _h(other_owner, other)
    # Both carriers save the same broker, with different billing addresses.
    for hh, street in ((h, "11 Mine Rd"), (oh, "22 Theirs Rd")):
        r = await client.post("/operator/brokers", headers=hh, json={
            "company_name": "Example Brokerage", "email": "ap@example.com", "mc_number": "999888",
            "billing_address": f"{street}\nTest, TX 00000", "check_fmcsa": False,
        })
        assert r.status_code == 201, r.text

    load = await _delivered_load(client, db_session, h)
    inv = (await client.post(f"/operator/loads/{load['id']}/invoice", headers=h)).json()
    detail = (await client.get(f"/operator/invoices/{inv['id']}", headers=h)).json()
    # The test carrier has an address but no MC, DOT, phone or email on file.
    assert detail["print_gaps"] == ["company_mc_dot", "company_phone", "company_email"]

    r = await client.get(f"/operator/invoices/{inv['id']}/pdf", headers=h)
    content = _page_text(r.content)
    assert b"11 Mine Rd" in content and b"MC 999888" in content
    assert b"22 Theirs Rd" not in content
