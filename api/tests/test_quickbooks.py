"""QuickBooks Online: invoices and payments into the carrier's books.

The pure tests drive the client against a fake QuickBooks (httpx.MockTransport)
and run everywhere. The flow tests drive the real routes against Postgres and
skip unless TEST_DATABASE_URL is set. Every company, id and token here is made
up; nothing reaches Intuit.
"""

import json
import uuid
from collections.abc import Iterator
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Any
from urllib.parse import parse_qs, urlparse

import httpx
import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.jwt import create_access_token, hash_password
from src.config import settings
from src.db.models import AuditLog, Carrier, Invoice, Load, User, UserRole
from src.integrations.accounting import quickbooks as qbo
from src.integrations.accounting.quickbooks import (
    AccountingError,
    AccountingLoginError,
    QuickBooks,
)
from src.middleware import ratelimit
from src.services.encryption import decrypt, encrypt
from src.services.oauth_state import make_state
from tests.conftest import requires_postgres

REALM = "9130350000000000"


@pytest.fixture(autouse=True)
def _fresh() -> Iterator[None]:
    qbo._ACCESS.clear()
    ratelimit._BUCKETS.clear()
    yield
    qbo._ACCESS.clear()
    ratelimit._BUCKETS.clear()


@pytest.fixture()
def intuit_app(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "quickbooks_client_id", "test-qb-id")
    monkeypatch.setattr(settings, "quickbooks_client_secret", "test-qb-secret")
    monkeypatch.setattr(settings, "quickbooks_redirect_uri", "https://dash.example.com/settings/quickbooks")
    monkeypatch.setattr(settings, "quickbooks_environment", "sandbox")


class FakeBooks:
    """A tiny QuickBooks company: customers, items, accounts, invoices, payments."""

    def __init__(self) -> None:
        self.calls: list[httpx.Request] = []
        self.customers: dict[str, dict[str, Any]] = {}
        self.items: dict[str, dict[str, Any]] = {}
        self.accounts = [{"Id": "1", "Name": "Services"}, {"Id": "79", "Name": "Freight Income"}]
        self.invoices: dict[str, dict[str, Any]] = {}
        self.payments: list[dict[str, Any]] = []
        self.rotate_to: str | None = None
        self.token_error: str | None = None
        self.vendor_names: set[str] = set()
        self.next_id = 100

    def _id(self) -> str:
        self.next_id += 1
        return str(self.next_id)

    def _fault(self, code: str, detail: str) -> httpx.Response:
        return httpx.Response(400, json={"Fault": {"Error": [{"code": code, "Detail": detail}]}})

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.calls.append(request)
        if request.url.host == "oauth.platform.intuit.com":
            if self.token_error:
                return httpx.Response(400, json={"error": self.token_error})
            body: dict[str, Any] = {"access_token": "at", "expires_in": 3600,
                                    "refresh_token": self.rotate_to or "rt-1"}
            return httpx.Response(200, json=body)
        assert request.url.host == "sandbox-quickbooks.api.intuit.com"
        assert request.url.params["minorversion"] == qbo.MINOR_VERSION
        path = request.url.path.removeprefix(f"/v3/company/{REALM}")
        if path == "/query":
            return self._query(request.url.params["query"])
        if path.startswith("/companyinfo/"):
            return httpx.Response(200, json={"CompanyInfo": {"CompanyName": "Get It Trucking LLC"}})
        body = json.loads(request.content) if request.content else {}
        if path == "/customer":
            if body["DisplayName"] in self.vendor_names:
                return self._fault("6240", "Duplicate Name Exists Error")
            cid = self._id()
            self.customers[cid] = {"Id": cid, **body}
            return httpx.Response(200, json={"Customer": self.customers[cid]})
        if path == "/item":
            iid = self._id()
            self.items[iid] = {"Id": iid, **body}
            return httpx.Response(200, json={"Item": self.items[iid]})
        if path.startswith("/invoice/") and request.method == "GET":
            inv = self.invoices.get(path.rsplit("/", 1)[1])
            if inv is None:
                return self._fault("610", "Object Not Found")
            return httpx.Response(200, json={"Invoice": inv})
        if path == "/invoice":
            total = round(sum(line["Amount"] for line in body["Line"]), 2)
            if body.get("Id"):
                inv = self.invoices[body["Id"]]
                inv.update({k: v for k, v in body.items() if k not in ("sparse",)})
                inv.update({"TotalAmt": total, "Balance": total,
                            "SyncToken": str(int(inv["SyncToken"]) + 1)})
            else:
                iid = self._id()
                inv = {"Id": iid, "SyncToken": "0", **body, "TotalAmt": total, "Balance": total}
                self.invoices[iid] = inv
            return httpx.Response(200, json={"Invoice": inv})
        if path == "/payment":
            self.payments.append(body)
            for line in body["Line"]:
                inv = self.invoices[line["LinkedTxn"][0]["TxnId"]]
                inv["Balance"] = round(inv["Balance"] - line["Amount"], 2)
            return httpx.Response(200, json={"Payment": {"Id": self._id(), **body}})
        return httpx.Response(404, json={})

    def _query(self, sql: str) -> httpx.Response:
        if "from Customer" in sql:
            name = sql.split("DisplayName = '", 1)[1].rsplit("'", 1)[0].replace("\\'", "'")
            rows = [c for c in self.customers.values() if c["DisplayName"] == name]
            return httpx.Response(200, json={"QueryResponse": {"Customer": rows} if rows else {}})
        if "from Item" in sql:
            rows = [i for i in self.items.values() if i["Name"] == qbo.ITEM_NAME]
            return httpx.Response(200, json={"QueryResponse": {"Item": rows} if rows else {}})
        if "from Account" in sql:
            return httpx.Response(200, json={"QueryResponse": {"Account": list(self.accounts)}})
        if "from Invoice" in sql:
            wanted = sql.split("in (", 1)[1].split(")", 1)[0]
            ids = [x.strip().strip("'") for x in wanted.split(",")]
            rows = [self.invoices[i] for i in ids if i in self.invoices]
            return httpx.Response(200, json={"QueryResponse": {"Invoice": rows}})
        return httpx.Response(400, json={})

    def client(self) -> QuickBooks:
        http = httpx.Client(transport=httpx.MockTransport(self))
        return QuickBooks({"realm_id": REALM, "refresh_token_enc": encrypt("rt-1")}, client=http)

    def api_calls(self) -> list[httpx.Request]:
        return [c for c in self.calls if c.url.host != "oauth.platform.intuit.com"]


def _data(**over: Any) -> dict[str, Any]:
    base = {
        "customer_name": "Summit Transport",
        "customer_email": "ap@example.com",
        "number": "1042",
        "txn_date": "2026-12-10",
        "due_date": "2027-01-09",
        "lines": [("Linehaul", Decimal("2400.00"), ""),
                  ("Detention", Decimal("150.00"), "3 hours at $50")],
        "memo": "Olink Dispatch load L-4411",
    }
    base.update(over)
    return base


# --------------------------------------------------------------------------- #
# Client against a fake QuickBooks                                              #
# --------------------------------------------------------------------------- #


def test_not_configured_without_the_intuit_app(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "quickbooks_client_id", "")
    assert qbo.quickbooks_configured() is False


def test_an_invoice_goes_in_with_a_customer_an_item_and_a_line_per_charge(intuit_app: None) -> None:
    books = FakeBooks()
    client = books.client()
    saved = client.save_invoice(_data())
    assert saved["status"] == "created" and saved["total"] == 2550.0
    inv = books.invoices[saved["id"]]
    assert inv["DocNumber"] == "1042" and inv["DueDate"] == "2027-01-09"
    assert inv["BillEmail"] == {"Address": "ap@example.com"}
    assert [ln["Description"] for ln in inv["Line"]] == ["Linehaul", "Detention: 3 hours at $50"]
    customer = books.customers[inv["CustomerRef"]["value"]]
    assert customer["DisplayName"] == "Summit Transport"
    item = books.items[inv["Line"][0]["SalesItemLineDetail"]["ItemRef"]["value"]]
    assert item["Name"] == "Freight" and item["IncomeAccountRef"] == {"value": "79"}

    # The second invoice for the same broker reuses the customer and the item.
    client.save_invoice(_data(number="1043"))
    assert len(books.customers) == 1 and len(books.items) == 1


def test_resending_updates_the_same_invoice_until_it_has_a_payment(intuit_app: None) -> None:
    books = FakeBooks()
    client = books.client()
    first = client.save_invoice(_data())
    again = client.save_invoice(_data(lines=[("Linehaul", Decimal("2500.00"), "")]), first["id"])
    assert again == {"id": first["id"], "status": "updated", "balance": 2500.0, "total": 2500.0}
    assert len(books.invoices) == 1

    client.record_payment(first["id"], 100.0, date(2026, 12, 20))
    held = client.save_invoice(_data(), first["id"])
    assert held["status"] == "has_payments"
    assert books.invoices[first["id"]]["TotalAmt"] == 2500.0


def test_an_invoice_deleted_in_quickbooks_is_made_again(intuit_app: None) -> None:
    books = FakeBooks()
    saved = books.client().save_invoice(_data(), existing_id="999")
    assert saved["status"] == "created" and saved["id"] != "999"


def test_a_payment_is_never_more_than_what_is_owed(intuit_app: None) -> None:
    books = FakeBooks()
    client = books.client()
    saved = client.save_invoice(_data())
    paid = client.record_payment(saved["id"], 9999.0, date(2026, 12, 20))
    assert paid["amount"] == 2550.0 and paid["balance"] == 0.0
    linked = books.payments[0]["Line"][0]["LinkedTxn"]
    assert linked == [{"TxnId": saved["id"], "TxnType": "Invoice"}]
    assert books.payments[0]["TxnDate"] == "2026-12-20"
    again = client.record_payment(saved["id"], 10.0, date(2026, 12, 21))
    assert again["id"] is None and len(books.payments) == 1


def test_a_broker_named_like_a_vendor_gets_its_own_customer(intuit_app: None) -> None:
    books = FakeBooks()
    books.vendor_names.add("Summit Transport")
    saved = books.client().save_invoice(_data())
    customer = books.customers[books.invoices[saved["id"]]["CustomerRef"]["value"]]
    assert customer["DisplayName"] == "Summit Transport (customer)"


def test_names_with_quotes_are_safe_in_queries(intuit_app: None) -> None:
    books = FakeBooks()
    books.client().customer_id("O'Neil Logistics", None)
    sql = [c.url.params["query"] for c in books.api_calls() if c.url.path.endswith("/query")][0]
    assert "O\\'Neil Logistics" in sql


def test_balances_come_back_for_the_invoices_still_there(intuit_app: None) -> None:
    books = FakeBooks()
    client = books.client()
    a = client.save_invoice(_data())["id"]
    client.record_payment(a, 2550.0, date(2026, 12, 20))
    assert client.balances([a, "404"]) == {a: (0.0, 2550.0)}


def test_a_new_refresh_token_is_handed_back_to_be_saved(intuit_app: None) -> None:
    books = FakeBooks()
    books.rotate_to = "rt-2"
    client = books.client()
    assert client.company_name() == "Get It Trucking LLC"
    assert client.new_refresh_token_enc and decrypt(client.new_refresh_token_enc) == "rt-2"
    token_call = books.calls[0]
    assert token_call.headers["Authorization"].startswith("Basic ")
    assert parse_qs(token_call.content.decode())["refresh_token"] == ["rt-1"]


def test_a_revoked_connection_is_a_login_problem(intuit_app: None) -> None:
    books = FakeBooks()
    books.token_error = "invalid_grant"
    with pytest.raises(AccountingLoginError):
        books.client().company_name()


def test_quickbooks_errors_carry_their_message(intuit_app: None) -> None:
    def refuse(request: httpx.Request) -> httpx.Response:
        if request.url.host == "oauth.platform.intuit.com":
            return httpx.Response(200, json={"access_token": "at", "refresh_token": "rt-1"})
        return httpx.Response(400, json={"Fault": {"Error": [
            {"code": "6140", "Detail": "Duplicate Document Number Error"}]}})

    client = QuickBooks({"realm_id": REALM, "refresh_token_enc": encrypt("rt-1")},
                        client=httpx.Client(transport=httpx.MockTransport(refuse)))
    with pytest.raises(AccountingError) as e:
        client.company_name()
    assert e.value.code == "6140" and "Duplicate Document Number" in str(e.value)


# --------------------------------------------------------------------------- #
# Routes against Postgres                                                       #
# --------------------------------------------------------------------------- #


async def _setup(db: AsyncSession, role: str = "owner") -> tuple[Carrier, User, dict[str, str]]:
    carrier = Carrier(name=f"QB Test {uuid.uuid4().hex[:6]}")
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


async def _invoice(db: AsyncSession, carrier: Carrier, status: str = "submitted") -> Invoice:
    load = Load(carrier_id=carrier.id, load_number=f"L-{uuid.uuid4().hex[:4]}",
                broker_name="Summit Transport", status="delivered",
                pickup_location="Dallas, TX", delivery_location="Tulsa, OK")
    db.add(load)
    await db.flush()
    now = datetime(2026, 12, 10, 12, 0)
    inv = Invoice(carrier_id=carrier.id, load_id=load.id, invoice_number="1042", status=status,
                  amount=Decimal("2400.00"), fuel_surcharge=Decimal("150.00"),
                  total_amount=Decimal("2550.00"), bill_to_name="Summit Transport",
                  bill_to_email="ap@example.com", submitted_at=now,
                  due_at=now + timedelta(days=30))
    db.add(inv)
    await db.commit()
    return inv


@pytest.fixture()
def fake_books(monkeypatch: pytest.MonkeyPatch, intuit_app: None) -> FakeBooks:
    books = FakeBooks()
    http = httpx.Client(transport=httpx.MockTransport(books))
    real_init = QuickBooks.__init__

    def init(self: QuickBooks, config: dict[str, Any], client: Any = None) -> None:
        real_init(self, config, client or http)

    monkeypatch.setattr(QuickBooks, "__init__", init)
    monkeypatch.setattr(qbo, "_post_form",
                        lambda url, data, client: http.post(url, data=data, auth=("id", "secret")))
    return books


def _connected(carrier: Carrier) -> None:
    carrier.accounting = {"provider": "quickbooks", "realm_id": REALM,
                          "refresh_token_enc": encrypt("rt-1"),
                          "company_name": "Get It Trucking LLC"}


@requires_postgres
async def test_quickbooks_stays_off_without_the_intuit_app(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "quickbooks_client_id", "")
    _, _, h = await _setup(db_session)
    assert (await client.get("/operator/accounting", headers=h)).json()["available"] is False
    r = await client.post("/operator/accounting/quickbooks/start", headers=h)
    assert r.status_code == 503


@requires_postgres
async def test_the_accountant_connects_quickbooks(
    client: AsyncClient, db_session: AsyncSession, fake_books: FakeBooks
) -> None:
    carrier, _, h = await _setup(db_session, role="accountant")
    r = await client.post("/operator/accounting/quickbooks/start", headers=h)
    assert r.status_code == 200, r.text
    q = parse_qs(urlparse(r.json()["url"]).query)
    assert q["scope"] == ["com.intuit.quickbooks.accounting"]
    assert q["redirect_uri"] == ["https://dash.example.com/settings/quickbooks"]

    r = await client.post("/operator/accounting/quickbooks/finish", headers=h,
                          json={"code": "c", "state": q["state"][0], "realm_id": REALM})
    assert r.status_code == 200, r.text
    assert r.json()["connected"] is True and r.json()["company_name"] == "Get It Trucking LLC"
    assert "rt-1" not in r.text
    await db_session.refresh(carrier)
    assert carrier.accounting["realm_id"] == REALM
    assert decrypt(carrier.accounting["refresh_token_enc"]) == "rt-1"


@requires_postgres
async def test_a_dispatcher_can_send_invoices_but_not_connect_the_books(
    client: AsyncClient, db_session: AsyncSession, fake_books: FakeBooks
) -> None:
    _, _, h = await _setup(db_session, role="dispatcher")
    r = await client.post("/operator/accounting/quickbooks/start", headers=h)
    assert r.status_code == 403
    assert (await client.delete("/operator/accounting/quickbooks", headers=h)).status_code == 403


@requires_postgres
async def test_a_sign_in_for_someone_else_is_refused(
    client: AsyncClient, db_session: AsyncSession, fake_books: FakeBooks
) -> None:
    carrier, _, h = await _setup(db_session)
    state = make_state("quickbooks", carrier.id, uuid.uuid4())
    r = await client.post("/operator/accounting/quickbooks/finish", headers=h,
                          json={"code": "c", "state": state, "realm_id": REALM})
    assert r.status_code == 400 and fake_books.calls == []


@requires_postgres
async def test_an_invoice_and_its_payment_go_to_quickbooks_once(
    client: AsyncClient, db_session: AsyncSession, fake_books: FakeBooks
) -> None:
    carrier, _, h = await _setup(db_session)
    _connected(carrier)
    await db_session.commit()
    inv = await _invoice(db_session, carrier)

    r = await client.post(f"/operator/invoices/{inv.id}/quickbooks", headers=h)
    assert r.status_code == 200, r.text
    qb_id = r.json()["quickbooks"]["id"]
    assert r.json()["quickbooks"]["result"] == "created"
    assert r.json()["invoice"]["quickbooks_id"] == qb_id
    assert fake_books.invoices[qb_id]["TotalAmt"] == 2550.0
    assert "Olink Dispatch load" in fake_books.invoices[qb_id]["PrivateNote"]

    r = await client.post(f"/operator/invoices/{inv.id}/mark", headers=h,
                          json={"status": "paid", "paid_amount": "2550"})
    assert r.status_code == 200, r.text
    r = await client.post(f"/operator/invoices/{inv.id}/quickbooks", headers=h)
    assert r.status_code == 200, r.text
    assert r.json()["quickbooks"]["payment_recorded"] == 2550.0
    r = await client.post(f"/operator/invoices/{inv.id}/quickbooks", headers=h)
    assert r.json()["quickbooks"]["result"] == "has_payments"
    assert len(fake_books.payments) == 1 and len(fake_books.invoices) == 1

    audit = (await db_session.execute(select(AuditLog).where(
        AuditLog.entity_id == str(inv.id), AuditLog.action == "invoice_sent_to_quickbooks"
    ))).scalars().all()
    assert len(audit) == 3


@requires_postgres
async def test_drafts_and_unconnected_books_are_refused(
    client: AsyncClient, db_session: AsyncSession, fake_books: FakeBooks
) -> None:
    carrier, _, h = await _setup(db_session)
    inv = await _invoice(db_session, carrier)
    r = await client.post(f"/operator/invoices/{inv.id}/quickbooks", headers=h)
    assert r.status_code == 409 and "Connect QuickBooks" in r.json()["detail"]
    _connected(carrier)
    draft = await _invoice(db_session, carrier, status="draft")
    r = await client.post(f"/operator/invoices/{draft.id}/quickbooks", headers=h)
    assert r.status_code == 409 and "Send the invoice" in r.json()["detail"]


@requires_postgres
async def test_paid_in_quickbooks_marks_the_invoice_paid_here(
    client: AsyncClient, db_session: AsyncSession, fake_books: FakeBooks
) -> None:
    carrier, _, h = await _setup(db_session, role="accountant")
    _connected(carrier)
    await db_session.commit()
    inv = await _invoice(db_session, carrier)
    r = await client.post(f"/operator/invoices/{inv.id}/quickbooks", headers=h)
    qb_id = r.json()["quickbooks"]["id"]

    r = await client.post("/operator/accounting/quickbooks/check-payments", headers=h)
    assert r.json() == {"checked": 1, "marked_paid": [], "not_in_quickbooks": []}

    fake_books.invoices[qb_id]["Balance"] = 0.0  # paid in QuickBooks
    r = await client.post("/operator/accounting/quickbooks/check-payments", headers=h)
    assert r.status_code == 200, r.text
    assert r.json()["marked_paid"] == ["1042"]
    await db_session.refresh(inv)
    assert inv.status == "paid" and inv.paid_amount == Decimal("2550.00")


@requires_postgres
async def test_a_lapsed_connection_says_to_connect_again_and_keeps_new_tokens(
    client: AsyncClient, db_session: AsyncSession, fake_books: FakeBooks
) -> None:
    carrier, _, h = await _setup(db_session)
    _connected(carrier)
    await db_session.commit()
    inv = await _invoice(db_session, carrier)
    fake_books.token_error = "invalid_grant"
    r = await client.post(f"/operator/invoices/{inv.id}/quickbooks", headers=h)
    assert r.status_code == 409 and "Connect QuickBooks again" in r.json()["detail"]
    await db_session.refresh(carrier)
    assert carrier.accounting["last_error"] == "login"
    assert (await client.get("/operator/accounting", headers=h)).json()["problem"] == "login"


@requires_postgres
async def test_disconnecting_forgets_the_books(
    client: AsyncClient, db_session: AsyncSession, fake_books: FakeBooks,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    carrier, _, h = await _setup(db_session)
    _connected(carrier)
    await db_session.commit()
    revoked: list[str] = []
    monkeypatch.setattr(qbo, "revoke", lambda token, client=None: revoked.append(token) or True)
    r = await client.delete("/operator/accounting/quickbooks", headers=h)
    assert r.status_code == 200 and r.json()["connected"] is False and r.json()["revoked"] is True
    assert revoked == ["rt-1"]
    await db_session.refresh(carrier)
    assert carrier.accounting is None


# --------------------------------------------------------------------------- #
# The hourly check (services/quickbooks_payments.py)                            #
# --------------------------------------------------------------------------- #


async def _sent(
    client: AsyncClient, db: AsyncSession, books: FakeBooks
) -> tuple[Carrier, Invoice, str]:
    """A connected carrier with one invoice sent to QuickBooks."""
    carrier, _, h = await _setup(db, role="accountant")
    _connected(carrier)
    await db.commit()
    inv = await _invoice(db, carrier)
    r = await client.post(f"/operator/invoices/{inv.id}/quickbooks", headers=h)
    assert r.status_code == 200, r.text
    return carrier, inv, r.json()["quickbooks"]["id"]


@requires_postgres
async def test_dispatch_marks_an_invoice_paid_in_quickbooks_by_itself(
    client: AsyncClient, db_session: AsyncSession, fake_books: FakeBooks
) -> None:
    from src.services.quickbooks_payments import check_all

    carrier, inv, qb_id = await _sent(client, db_session, fake_books)
    now = datetime(2026, 12, 16, 21, 0)

    await check_all(db_session, now=now)  # not paid yet: nothing changes
    await db_session.refresh(inv)
    assert inv.status == "submitted"

    fake_books.invoices[qb_id]["Balance"] = 0.0  # paid in QuickBooks
    await check_all(db_session, now=now + timedelta(minutes=10))  # checked 10 minutes ago
    await db_session.refresh(inv)
    assert inv.status == "submitted"

    await check_all(db_session, now=now + timedelta(hours=1))
    await db_session.refresh(inv)
    assert inv.status == "paid" and inv.paid_amount == Decimal("2550.00")
    audit = (await db_session.execute(select(AuditLog).where(
        AuditLog.entity_id == str(inv.id), AuditLog.action == "invoice_marked_paid"
    ))).scalar_one()
    assert audit.actor == "system" and audit.log_metadata["source"] == "quickbooks"
    await db_session.refresh(carrier)
    assert carrier.accounting["payments_checked_at"].startswith("2026-12-16T22:00")
    assert carrier.accounting.get("last_error") is None
    # Only read: nothing new went to QuickBooks.
    assert len(fake_books.payments) == 0


@requires_postgres
async def test_a_connection_that_needs_signing_in_again_is_left_alone(
    client: AsyncClient, db_session: AsyncSession, fake_books: FakeBooks
) -> None:
    from src.services.quickbooks_payments import check_all

    carrier, inv, qb_id = await _sent(client, db_session, fake_books)
    carrier.accounting = {**carrier.accounting, "last_error": "login"}
    await db_session.commit()
    fake_books.invoices[qb_id]["Balance"] = 0.0
    calls = len(fake_books.calls)
    await check_all(db_session, now=datetime(2026, 12, 16, 21, 0))
    await db_session.refresh(inv)
    assert inv.status == "submitted"
    queries = [c.url.params.get("query", "") for c in fake_books.calls[calls:]]
    assert not any("from Invoice" in q for q in queries)


@requires_postgres
async def test_one_carriers_problem_does_not_stop_the_others(
    client: AsyncClient, db_session: AsyncSession, fake_books: FakeBooks,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from src.routes import accounting_api
    from src.services.quickbooks_payments import check_all

    broken, broken_inv, broken_qb = await _sent(client, db_session, fake_books)
    fine, fine_inv, fine_qb = await _sent(client, db_session, fake_books)
    fake_books.invoices[broken_qb]["Balance"] = 0.0
    fake_books.invoices[fine_qb]["Balance"] = 0.0
    real = accounting_api.apply_quickbooks_payments

    async def apply(db: AsyncSession, carrier: Carrier, books: QuickBooks, user_id: Any,
                    now: datetime | None = None) -> dict[str, Any]:
        if carrier.id == broken.id:
            raise AccountingLoginError("revoked")
        return await real(db, carrier, books, user_id, now)

    monkeypatch.setattr(accounting_api, "apply_quickbooks_payments", apply)
    await check_all(db_session, now=datetime(2026, 12, 16, 21, 0))
    await db_session.refresh(broken)
    await db_session.refresh(broken_inv)
    await db_session.refresh(fine_inv)
    assert broken.accounting["last_error"] == "login"  # Settings says Connect again
    assert broken_inv.status == "submitted"
    assert fine_inv.status == "paid"


@requires_postgres
async def test_quickbooks_being_slow_does_not_flag_the_connection(
    client: AsyncClient, db_session: AsyncSession, fake_books: FakeBooks,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from src.routes import accounting_api
    from src.services.quickbooks_payments import check_all

    carrier, inv, _ = await _sent(client, db_session, fake_books)

    async def apply(db: AsyncSession, c: Carrier, books: QuickBooks, user_id: Any,
                    now: datetime | None = None) -> dict[str, Any]:
        raise AccountingError("timed out")

    monkeypatch.setattr(accounting_api, "apply_quickbooks_payments", apply)
    await check_all(db_session, now=datetime(2026, 12, 16, 21, 0))
    await db_session.refresh(carrier)
    assert carrier.accounting.get("last_error") is None


@requires_postgres
async def test_a_scheduler_can_ask_for_the_payment_check_with_the_cron_secret(
    client: AsyncClient, db_session: AsyncSession, fake_books: FakeBooks,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "cron_secret", "cron-secret-example")
    assert (await client.post("/cron/quickbooks/check-payments")).status_code == 422
    r = await client.post("/cron/quickbooks/check-payments", headers={"X-Cron-Secret": "wrong"})
    assert r.status_code in (401, 403)
    carrier, inv, qb_id = await _sent(client, db_session, fake_books)
    fake_books.invoices[qb_id]["Balance"] = 0.0
    r = await client.post("/cron/quickbooks/check-payments",
                          headers={"X-Cron-Secret": "cron-secret-example"})
    assert r.status_code == 200 and r.json()["status"] == "ok", r.text
    await db_session.refresh(inv)
    assert inv.status == "paid"


@requires_postgres
async def test_the_button_also_counts_as_this_hours_check(
    client: AsyncClient, db_session: AsyncSession, fake_books: FakeBooks
) -> None:
    carrier, _, h = await _setup(db_session, role="accountant")
    _connected(carrier)
    await db_session.commit()
    r = await client.post("/operator/accounting/quickbooks/check-payments", headers=h)
    assert r.status_code == 200, r.text
    status = (await client.get("/operator/accounting", headers=h)).json()
    assert status["payments_checked_at"] and status["problem"] is None
    assert status["last_sync_at"] is None  # Settings' "last sent": nothing was sent
