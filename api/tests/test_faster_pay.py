"""Faster pay: the POD drafts the invoice, one tap to the factoring company,
payment follow-ups drafted for overdue invoices.

The pure tests run everywhere. The flow tests drive the real routes against
Postgres and skip unless TEST_DATABASE_URL is set. Every name, address and
email here is made up.
"""

import uuid
from collections.abc import Iterator
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.jwt import create_access_token, hash_password
from src.db.models import (
    AuditLog,
    Carrier,
    Driver,
    Invoice,
    InvoiceFollowup,
    Load,
    LoadDocument,
    User,
    UserRole,
)
from src.integrations import push, storage
from src.middleware import ratelimit
from src.routes import invoices_api
from src.services import faster_pay
from src.services.daily_jobs import run_faster_pay_once
from src.services.faster_pay import (
    doc_kind,
    draft_followups,
    followup_text,
    packet_docs,
    step_for,
)
from src.utils.time import utcnow
from tests.conftest import requires_postgres

# --------------------------------------------------------------------------- #
# Pure                                                                         #
# --------------------------------------------------------------------------- #


@pytest.mark.parametrize(
    ("path", "name", "kind"),
    [
        ("c/loads/l/pod-20261215-101010.jpg", "POD 20261215-101010.jpg", "pod"),
        ("c/loads/l/bol-20261215-101010.pdf", "BOL 20261215-101010.pdf", "bol"),
        ("c/loads/l/lumper-20261215-101010.jpg", "Lumper Receipt 1.jpg", "lumper"),
        ("c/loads/l/damage-20261215-101010.jpg", "Damage Photo 1.jpg", "damage"),
        ("c/rate-cons/abc.pdf", "Rate confirmation T-100.pdf", "ratecon"),
        ("c/l/1a2b3c4d_Signed_BOL.pdf", "Signed_BOL.pdf", "pod"),
        ("c/l/1a2b3c4d_proof-of-delivery.pdf", "proof-of-delivery.pdf", "pod"),
        ("c/l/1a2b3c4d_RateCon_4471.pdf", "RateCon_4471.pdf", "ratecon"),
        ("c/l/1a2b3c4d_Rate Confirmation.pdf", "Rate Confirmation.pdf", "ratecon"),
        ("c/l/1a2b3c4d_bill_of_lading.pdf", "bill_of_lading.pdf", "bol"),
        ("c/l/1a2b3c4d_scale ticket.jpg", "scale ticket.jpg", "scale"),
        ("c/l/1a2b3c4d_detention.pdf", "detention.pdf", "detention"),
        ("c/l/1a2b3c4d_tripod.jpg", "tripod.jpg", "other"),
        ("c/l/1a2b3c4d_notes.docx", "notes.docx", "other"),
    ],
)
def test_doc_kind(path: str, name: str, kind: str) -> None:
    assert doc_kind(path, name) == kind


def test_packet_keeps_paperwork_rate_con_first_and_leaves_photos_out() -> None:
    t = datetime(2027, 1, 16, 12)
    docs = [
        LoadDocument(file_name="POD 1.jpg", storage_path="c/loads/l/pod-1.jpg", created_at=t),
        LoadDocument(file_name="Damage Photo 1.jpg", storage_path="c/loads/l/damage-1.jpg", created_at=t),
        LoadDocument(file_name="Rate confirmation.pdf", storage_path="c/rate-cons/x.pdf", created_at=t),
        LoadDocument(file_name="notes.docx", storage_path="c/l/ab_notes.docx", created_at=t),
        LoadDocument(file_name="BOL 1.pdf", storage_path="c/loads/l/bol-1.pdf", created_at=t),
    ]
    assert [d.file_name for d in packet_docs(docs)] == ["Rate confirmation.pdf", "BOL 1.pdf", "POD 1.jpg"]


def test_follow_up_steps() -> None:
    assert [step_for(d) for d in (0, 1, 6, 7, 13, 14, 60)] == [0, 1, 1, 2, 2, 3, 3]


def test_follow_up_text_is_polite_and_in_the_carriers_voice() -> None:
    carrier = Carrier(name="Lakeside Freight Test")
    load = Load(load_number="T-100")
    inv = Invoice(invoice_number="LF-500", total_amount=Decimal("2100"), bill_to_name="Example Brokerage",
                  due_at=datetime(2027, 2, 15, 12))
    for step in (1, 2, 3):
        subject, body = followup_text(carrier, inv, load, step)
        assert subject == "Payment follow-up: invoice LF-500, load T-100"
        assert body.startswith("Hi Example Brokerage,")
        assert "$2,100.00" in body and "February 15" in body
        assert body.rstrip().endswith("Thank you,\nLakeside Freight Test")
        low = body.lower()
        for word in ("legal", "collections", "lawyer", "final notice", "lien"):
            assert word not in low


# --------------------------------------------------------------------------- #
# Flow (Postgres)                                                              #
# --------------------------------------------------------------------------- #


@pytest.fixture(autouse=True)
def _reset_rate_limits() -> Iterator[None]:
    ratelimit._BUCKETS.clear()
    yield
    ratelimit._BUCKETS.clear()


@pytest.fixture()
def pushes(monkeypatch: pytest.MonkeyPatch) -> list[dict[str, Any]]:
    seen: list[dict[str, Any]] = []

    async def fake_notify(db: Any, carrier_id: Any, title: str, body: str, **kw: Any) -> None:
        seen.append({"carrier_id": carrier_id, "title": title, "body": body, **kw})

    monkeypatch.setattr(push, "notify_devices", fake_notify)
    return seen


@pytest.fixture()
def stored(monkeypatch: pytest.MonkeyPatch) -> dict[str, bytes]:
    files: dict[str, bytes] = {}

    async def fake_upload(path: str, data: bytes, content_type: str) -> bool:
        files[path] = data
        return True

    async def fake_signed(path: str, *a: Any, **kw: Any) -> str:
        return f"https://files.example.com/{path}"

    async def fake_download(path: str) -> bytes | None:
        return files.get(path, b"\xff\xd8\xff\xd9")

    monkeypatch.setattr(storage, "upload_object", fake_upload)
    monkeypatch.setattr(storage, "signed_url", fake_signed)
    monkeypatch.setattr(storage, "download_object", fake_download)
    return files


async def _setup(db: AsyncSession, name: str) -> tuple[Carrier, User, Driver]:
    carrier = Carrier(name=name, address="1 Test Way\nNowhere, OH 00000")
    db.add(carrier)
    await db.flush()
    owner = User(email=f"owner-{uuid.uuid4().hex[:8]}@example.com", full_name="Test owner",
                 hashed_password=hash_password("testpass1"))
    db.add(owner)
    await db.flush()
    db.add(UserRole(user_id=owner.id, carrier_id=carrier.id, role="owner"))
    driver = Driver(carrier_id=carrier.id, full_name="Test Driver", phone=f"+1410555{uuid.uuid4().int % 10000:04d}")
    db.add(driver)
    await db.commit()
    return carrier, owner, driver


def _oh(user: User, carrier: Carrier) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token(user_id=user.id, carrier_id=carrier.id, role='owner')}"}


def _dh(driver: Driver) -> dict[str, str]:
    token = create_access_token(user_id=driver.id, carrier_id=driver.carrier_id, role="driver")
    return {"Authorization": f"Bearer {token}"}


async def _load(db: AsyncSession, carrier: Carrier, driver: Driver, status: str = "at_delivery") -> Load:
    load = Load(carrier_id=carrier.id, assigned_driver_id=driver.id, load_number=f"T-{uuid.uuid4().hex[:4]}",
                status=status, broker_name="Example Brokerage", broker_email="ap@example.com",
                pickup_location="Baltimore, MD", delivery_location="Columbus, OH", rate=Decimal("2100"))
    db.add(load)
    await db.commit()
    return load


async def _invoices(db: AsyncSession, load_id: uuid.UUID) -> list[Invoice]:
    # populate_existing refreshes these rows without expiring the test's other
    # objects, which would then lazy-load outside the async context.
    q = select(Invoice).where(Invoice.load_id == load_id).execution_options(populate_existing=True)
    return list((await db.execute(q)).scalars().all())


@pytest.mark.asyncio
@requires_postgres
async def test_pod_then_delivered_drafts_the_invoice_once(
    client: AsyncClient, db_session: AsyncSession, pushes: list, stored: dict
) -> None:
    carrier, owner, driver = await _setup(db_session, "Faster A")
    load = await _load(db_session, carrier, driver)

    # POD before the load is delivered: nothing yet.
    r = await client.post(f"/driver/load/{load.id}/pod", headers=_dh(driver),
                          files={"file": ("pod.jpg", b"\xff\xd8\xff\xd9", "image/jpeg")})
    assert r.status_code == 200, r.text
    assert await _invoices(db_session, load.id) == []

    # The driver taps empty: delivered, and the POD is already in.
    r = await client.post("/driver/load/status", headers=_dh(driver), json={"driver_status": "empty"})
    assert r.status_code == 200, r.text
    assert r.json()["load_status"] == "delivered"
    invs = await _invoices(db_session, load.id)
    assert len(invs) == 1
    inv = invs[0]
    assert inv.status == "draft" and inv.created_by_user_id is None
    assert inv.total_amount == Decimal("2100.00")
    assert pushes and pushes[-1]["title"] == "Invoice ready to send"
    assert load.load_number in pushes[-1]["body"] and inv.invoice_number in pushes[-1]["body"]
    assert pushes[-1]["operator"] is True

    audit = (await db_session.execute(
        select(AuditLog).where(AuditLog.entity_id == str(inv.id), AuditLog.action == "invoice_created")
    )).scalar_one()
    assert audit.actor == "system" and audit.log_metadata["reason"] == "pod_on_file"

    # A second POD photo doesn't make a second invoice.
    r = await client.post(f"/driver/load/{load.id}/documents?doc_type=pod", headers=_dh(driver),
                          files={"file": ("pod2.jpg", b"\xff\xd8\xff\xd9", "image/jpeg")})
    assert r.status_code == 200, r.text
    assert len(await _invoices(db_session, load.id)) == 1

    # The office sees it as auto-drafted, with the POD on file and the packet picked.
    r = await client.get(f"/operator/invoices/{inv.id}", headers=_oh(owner, carrier))
    body = r.json()
    assert body["auto_drafted"] is True and body["pod_on_file"] is True
    assert {d["kind"] for d in body["documents"]} == {"pod"}
    assert all(d["in_packet"] for d in body["documents"])


@pytest.mark.asyncio
@requires_postgres
async def test_office_marking_delivered_or_uploading_a_pod_drafts_it(
    client: AsyncClient, db_session: AsyncSession, pushes: list, stored: dict, monkeypatch: pytest.MonkeyPatch
) -> None:
    carrier, owner, driver = await _setup(db_session, "Faster B")
    h = _oh(owner, carrier)

    # Delivered first, then the driver's POD comes in later.
    load = await _load(db_session, carrier, driver)
    r = await client.post(f"/operator/loads/{load.id}/status", headers=h, json={"status": "delivered"})
    assert r.status_code == 200, r.text
    assert r.json()["invoice"] is None  # no POD yet
    r = await client.post(f"/driver/load/{load.id}/documents?doc_type=pod", headers=_dh(driver),
                          files={"file": ("pod.jpg", b"\xff\xd8\xff\xd9", "image/jpeg")})
    assert r.status_code == 200, r.text
    assert len(await _invoices(db_session, load.id)) == 1

    # A BOL from the driver on a delivered load with no POD drafts nothing.
    load2 = await _load(db_session, carrier, driver, status="delivered")
    r = await client.post(f"/driver/load/{load2.id}/documents?doc_type=bol", headers=_dh(driver),
                          files={"file": ("bol.jpg", b"\xff\xd8\xff\xd9", "image/jpeg")})
    assert r.status_code == 200, r.text
    assert await _invoices(db_session, load2.id) == []

    # Office has the POD on file, then marks delivered: the load answer shows the invoice.
    load3 = await _load(db_session, carrier, driver)
    db_session.add(LoadDocument(carrier_id=carrier.id, load_id=load3.id, file_name="Signed BOL.pdf",
                                storage_path=f"{carrier.id}/{load3.id}/ab12cd34_Signed BOL.pdf",
                                content_type="application/pdf", file_size_bytes=4))
    await db_session.commit()
    r = await client.post(f"/operator/loads/{load3.id}/status", headers=h, json={"status": "delivered"})
    assert r.status_code == 200, r.text
    assert r.json()["invoice"]["status"] == "draft"

    # An office upload named as a POD counts too.
    load4 = await _load(db_session, carrier, driver, status="delivered")

    class FakeResp:
        status_code = 200
        text = ""

    class FakeClient:
        def __init__(self, *a: Any, **kw: Any) -> None: ...
        async def __aenter__(self) -> "FakeClient":
            return self
        async def __aexit__(self, *a: Any) -> None: ...
        async def post(self, *a: Any, **kw: Any) -> FakeResp:
            return FakeResp()

    from src.routes import operator_api

    async def fake_signed(path: str, *a: Any, **kw: Any) -> str:
        return "https://files.example.com/x"

    monkeypatch.setattr(operator_api.httpx, "AsyncClient", FakeClient)
    monkeypatch.setattr(operator_api, "_signed_url", fake_signed)
    r = await client.post(f"/operator/loads/{load4.id}/documents", headers=h,
                          files={"file": ("POD_4471.pdf", b"%PDF-1.4", "application/pdf")})
    assert r.status_code == 200, r.text
    assert len(await _invoices(db_session, load4.id)) == 1

    # Another carrier's driver can't trigger anything on this load.
    other, _, other_driver = await _setup(db_session, "Faster B2")
    r = await client.post(f"/driver/load/{load2.id}/pod", headers=_dh(other_driver),
                          files={"file": ("pod.jpg", b"\xff\xd8\xff\xd9", "image/jpeg")})
    assert r.status_code == 404
    assert await _invoices(db_session, load2.id) == []


@pytest.mark.asyncio
@requires_postgres
async def test_one_tap_factoring_sends_the_packet(
    client: AsyncClient, db_session: AsyncSession, pushes: list, stored: dict, monkeypatch: pytest.MonkeyPatch
) -> None:
    carrier, owner, driver = await _setup(db_session, "Faster C")
    h = _oh(owner, carrier)
    load = await _load(db_session, carrier, driver, status="delivered")
    inv = (await client.post(f"/operator/loads/{load.id}/invoice", headers=h)).json()

    # Nothing set up: told everything that's missing, in one answer.
    r = await client.post(f"/operator/invoices/{inv['id']}/factor", headers=h)
    assert r.status_code == 409
    detail = r.json()["detail"]
    assert "POD" in detail and "factoring company" in detail and "mailbox" in detail

    await client.put("/operator/billing-settings", headers=h, json={
        "factoring_company": "Example Factoring", "factoring_email": "submit@example.com", "factoring_fee_pct": "3",
    })
    await db_session.execute(update(Carrier).where(Carrier.id == carrier.id).values(email_oauth={"token": "test"}))
    for name, path in (
        ("Damage Photo 1.jpg", f"{carrier.id}/loads/{load.id}/damage-1.jpg"),
        ("POD 1.jpg", f"{carrier.id}/loads/{load.id}/pod-1.jpg"),
        ("Rate confirmation.pdf", f"{carrier.id}/rate-cons/{uuid.uuid4()}.pdf"),
        ("BOL 1.pdf", f"{carrier.id}/loads/{load.id}/bol-1.pdf"),
    ):
        db_session.add(LoadDocument(carrier_id=carrier.id, load_id=load.id, file_name=name, storage_path=path,
                                    content_type="application/pdf", file_size_bytes=4))
    await db_session.commit()

    sent: list[dict[str, Any]] = []

    class FakeProvider:
        def send_with_attachments(self, to: str, subject: str, body: str,
                                  attachments: list[tuple[str, bytes, str]], thread_id: str | None = None) -> str:
            sent.append({"to": to, "files": [a[0] for a in attachments]})
            return "msg-1"

    monkeypatch.setattr(invoices_api, "get_email_provider", lambda c: FakeProvider())
    r = await client.post(f"/operator/invoices/{inv['id']}/factor", headers=h)
    assert r.status_code == 200, r.text
    f = r.json()
    assert f["status"] == "factored" and f["factoring_company"] == "Example Factoring"
    assert f["factoring_fee"] == 63.0
    assert sent[0]["to"] == "submit@example.com"
    assert sent[0]["files"][0].startswith("Invoice-")
    assert sent[0]["files"][1:] == ["Rate confirmation.pdf", "BOL 1.pdf", "POD 1.jpg"]

    # Already factored: refused, nothing sent again.
    r = await client.post(f"/operator/invoices/{inv['id']}/factor", headers=h)
    assert r.status_code == 409 and len(sent) == 1

    # Only money roles.
    mgr = User(email=f"mgr-{uuid.uuid4().hex[:8]}@example.com", full_name="Mgr",
               hashed_password=hash_password("testpass1"))
    db_session.add(mgr)
    await db_session.flush()
    db_session.add(UserRole(user_id=mgr.id, carrier_id=carrier.id, role="driver_manager"))
    await db_session.commit()
    mh = {"Authorization": f"Bearer {create_access_token(user_id=mgr.id, carrier_id=carrier.id, role='driver_manager')}"}
    assert (await client.post(f"/operator/invoices/{inv['id']}/factor", headers=mh)).status_code == 403


@pytest.mark.asyncio
@requires_postgres
async def test_payment_follow_ups_drafted_sent_and_skipped(
    client: AsyncClient, db_session: AsyncSession, pushes: list, stored: dict, monkeypatch: pytest.MonkeyPatch
) -> None:
    carrier, owner, driver = await _setup(db_session, "Faster D")
    h = _oh(owner, carrier)
    now = utcnow()

    async def sent_invoice(days_overdue: int, status: str = "submitted") -> Invoice:
        load = await _load(db_session, carrier, driver, status="delivered")
        inv = (await client.post(f"/operator/loads/{load.id}/invoice", headers=h)).json()
        await db_session.execute(update(Invoice).where(Invoice.id == uuid.UUID(inv["id"])).values(
            status=status, submitted_at=now - timedelta(days=30 + days_overdue),
            due_at=now - timedelta(days=days_overdue, hours=1), sent_to="ap@example.com",
        ))
        await db_session.commit()
        return (await db_session.execute(select(Invoice).where(Invoice.id == uuid.UUID(inv["id"])))).scalar_one()

    late1 = await sent_invoice(2)
    late9 = await sent_invoice(9)
    not_due = await sent_invoice(-3)
    factored = await sent_invoice(20, status="factored")

    from src.db.session import set_tenant_id

    await set_tenant_id(db_session, carrier.id)
    assert await draft_followups(db_session, carrier, now) == 2
    await db_session.commit()
    # Running again drafts nothing new.
    await set_tenant_id(db_session, carrier.id)
    assert await draft_followups(db_session, carrier, now) == 0
    await db_session.commit()

    r = await client.get("/operator/invoice-followups", headers=h)
    assert r.status_code == 200, r.text
    items = r.json()["followups"]
    assert [(i["invoice_number"], i["step"]) for i in items] == [
        (late9.invoice_number, 2), (late1.invoice_number, 1),
    ]
    assert all(i["to"] == "ap@example.com" for i in items)
    assert not_due.invoice_number not in {i["invoice_number"] for i in items}
    assert factored.invoice_number not in {i["invoice_number"] for i in items}

    # No mailbox: can't send.
    first = items[1]
    assert (await client.post(f"/operator/invoice-followups/{first['id']}/send", headers=h,
                              json={})).status_code == 409

    await db_session.execute(update(Carrier).where(Carrier.id == carrier.id).values(email_oauth={"token": "test"}))
    await db_session.commit()
    sent: list[dict[str, Any]] = []

    class FakeProvider:
        def send_with_attachments(self, to: str, subject: str, body: str,
                                  attachments: list[tuple[str, bytes, str]], thread_id: str | None = None) -> str:
            sent.append({"to": to, "subject": subject, "body": body, "files": [a[0] for a in attachments]})
            return "msg-9"

    monkeypatch.setattr(invoices_api, "get_email_provider", lambda c: FakeProvider())
    r = await client.post(f"/operator/invoice-followups/{first['id']}/send", headers=h,
                          json={"body": "Hi, could you check on this one for me? Thanks, Test"})
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "sent"
    assert sent[0]["to"] == "ap@example.com"
    assert sent[0]["body"] == "Hi, could you check on this one for me? Thanks, Test"
    assert sent[0]["files"][0].startswith("Invoice-")
    assert (await client.post(f"/operator/invoice-followups/{first['id']}/send", headers=h,
                              json={})).status_code == 409  # not twice

    # Skip the other one; paid invoices close theirs.
    second = items[0]
    r = await client.post(f"/operator/invoice-followups/{second['id']}/skip", headers=h)
    assert r.json()["status"] == "skipped"
    assert (await client.get("/operator/invoice-followups", headers=h)).json()["followups"] == []

    # Six days on each is due its next step, even the one that was skipped,
    # and the invoice that wasn't due yet is now late and gets its first;
    # marking an invoice paid skips its waiting follow-up.
    late1_id, late1_no, late9_no, not_due_no = late1.id, late1.invoice_number, late9.invoice_number, not_due.invoice_number
    await set_tenant_id(db_session, carrier.id)
    assert await draft_followups(db_session, carrier, now + timedelta(days=6)) == 3
    await db_session.commit()
    pending = (await client.get("/operator/invoice-followups", headers=h)).json()["followups"]
    assert {p["invoice_number"]: p["step"] for p in pending} == {late9_no: 3, late1_no: 2, not_due_no: 1}
    late1_fu = next(p["id"] for p in pending if p["invoice_number"] == late1_no)
    r = await client.post(f"/operator/invoices/{late1_id}/mark", headers=h, json={"status": "paid"})
    assert r.status_code == 200, r.text
    db_session.expire_all()
    fu = (await db_session.execute(
        select(InvoiceFollowup).where(InvoiceFollowup.id == uuid.UUID(late1_fu))
    )).scalar_one()
    assert fu.status == "skipped"

    # Another carrier can't see or send these.
    other, other_owner, _ = await _setup(db_session, "Faster D2")
    oh = _oh(other_owner, other)
    assert (await client.get("/operator/invoice-followups", headers=oh)).json()["followups"] == []
    assert (await client.post(f"/operator/invoice-followups/{second['id']}/skip", headers=oh)).status_code == 404


@pytest.mark.asyncio
@requires_postgres
async def test_daily_job_catches_missed_pods_and_pushes_once(
    db_session: AsyncSession, pushes: list, monkeypatch: pytest.MonkeyPatch
) -> None:
    carrier, owner, driver = await _setup(db_session, "Faster E")
    load = await _load(db_session, carrier, driver, status="delivered")
    db_session.add(LoadDocument(carrier_id=carrier.id, load_id=load.id, file_name="POD 1.jpg",
                                storage_path=f"{carrier.id}/loads/{load.id}/pod-1.jpg",
                                content_type="image/jpeg", file_size_bytes=4))
    await db_session.commit()

    now = utcnow() + timedelta(days=400)  # a slot no other test has used
    # Delivered a day before that slot, so it falls in the job's 30-day window.
    await db_session.execute(update(Load).where(Load.id == load.id).values(updated_at=now - timedelta(days=1)))
    await db_session.commit()
    result = await run_faster_pay_once(db_session, source="test", now=now)
    assert result is not None and result["invoices"] >= 1
    assert len(await _invoices(db_session, load.id)) == 1
    mine = [p for p in pushes if p["carrier_id"] == carrier.id]
    assert len(mine) == 1 and mine[0]["title"] == "Billing to review"
    assert "1 invoice ready to send" in mine[0]["body"]
    # Same slot: doesn't run twice.
    assert await run_faster_pay_once(db_session, source="test", now=now) is None
    assert faster_pay.STEP_DAYS == {1: 1, 2: 7, 3: 14}
