"""Driver account deletion requests — App Store guideline 5.1.1(v)."""

import uuid
from collections.abc import Iterator
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.jwt import create_access_token
from src.db.models import AuditLog, Carrier, Driver
from src.middleware import ratelimit
from src.routes import driver_api
from tests.conftest import requires_postgres


@pytest.fixture(autouse=True)
def _reset_rate_limits() -> Iterator[None]:
    ratelimit._BUCKETS.clear()
    yield
    ratelimit._BUCKETS.clear()


def _h(sub: uuid.UUID, carrier_id: uuid.UUID, role: str) -> dict[str, str]:
    token = create_access_token(user_id=sub, carrier_id=carrier_id, role=role)
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
@requires_postgres
async def test_driver_can_request_deletion_from_the_app(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    carrier = Carrier(name="Nehim Trucking", contact_email="nehmtrucking@gmail.com")
    db_session.add(carrier)
    await db_session.flush()
    driver = Driver(carrier_id=carrier.id, full_name="Mesfin Tebbeno", phone="+17173303104")
    db_session.add(driver)
    await db_session.commit()

    sent: list[dict[str, Any]] = []

    async def fake_send(**kwargs: Any) -> bool:
        sent.append(kwargs)
        return True

    monkeypatch.setattr(driver_api, "send_deletion_request_email", fake_send)
    dh = _h(driver.id, carrier.id, "driver")

    too_long = await client.post(
        "/driver/account/delete-request", json={"reason": "x" * 501}, headers=dh
    )
    assert too_long.status_code == 422

    resp = await client.post(
        "/driver/account/delete-request", json={"reason": "Leaving the company"}, headers=dh
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "received" and body["complete_within_days"] == 30

    # Recorded for follow-up, and the carrier + support are told.
    row = (
        await db_session.execute(
            select(AuditLog).where(AuditLog.action == "driver.account_deletion_requested")
        )
    ).scalar_one()
    assert row.entity_id == str(driver.id) and row.carrier_id == carrier.id
    assert row.log_metadata == {"reason": "Leaving the company"}
    assert sent and sent[0]["carrier_email"] == "nehmtrucking@gmail.com"
    assert sent[0]["driver_name"] == "Mesfin Tebbeno"


@pytest.mark.asyncio
@requires_postgres
async def test_deletion_request_needs_a_driver_token(client: AsyncClient) -> None:
    resp = await client.post("/driver/account/delete-request", json={})
    assert resp.status_code in (401, 403)


@pytest.mark.asyncio
async def test_request_email_reaches_support_ops_and_carrier(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Never only an unwatched inbox: support, the ops notify list and the carrier, deduped."""
    import httpx

    from src.config import settings
    from src.services import account_deletion

    captured: dict[str, Any] = {}

    class FakeClient:
        def __init__(self, *args: Any, **kwargs: Any) -> None: ...

        async def __aenter__(self) -> "FakeClient":
            return self

        async def __aexit__(self, *args: Any) -> None: ...

        async def post(self, url: str, json: dict[str, Any], headers: dict[str, str]) -> Any:
            captured.update(json)
            return httpx.Response(200)

    monkeypatch.setattr(account_deletion.httpx, "AsyncClient", FakeClient)
    monkeypatch.setattr(settings, "resend_api_key", "test-key")
    monkeypatch.setattr(settings, "operator_notify_cc", "ops@example.com, support@olinkgo.us")

    ok = await account_deletion.send_deletion_request_email(
        carrier_email="carrier@example.com",
        carrier_name="Nehim Trucking",
        driver_name="<Mesfin>",
        driver_phone="+17173303104",
        driver_id="d-1",
        requested_at="October 05, 2026 17:00 UTC",
        reason="leaving & moving",
    )
    assert ok
    assert captured["to"] == ["support@olinkgo.us", "ops@example.com", "carrier@example.com"]
    assert "&lt;Mesfin&gt;" in captured["html"] and "<Mesfin>" not in captured["html"]
    assert "leaving &amp; moving" in captured["html"]
