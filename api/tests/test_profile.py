"""A signed-in user edits their own name/phone and changes their password."""

import uuid
from collections.abc import Iterator

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.jwt import create_access_token, hash_password, verify_password
from src.db.models import AuditLog, Carrier, User, UserRole
from src.middleware import ratelimit
from tests.conftest import requires_postgres


@pytest.fixture(autouse=True)
def _reset_rate_limits() -> Iterator[None]:
    ratelimit._BUCKETS.clear()
    yield
    ratelimit._BUCKETS.clear()


async def _owner(db: AsyncSession) -> tuple[User, Carrier, dict[str, str]]:
    carrier = Carrier(name="Get It Trucking", contact_email="dispatch@example.com")
    db.add(carrier)
    await db.flush()
    user = User(
        email=f"{uuid.uuid4().hex[:8]}@example.com",
        full_name="Oli T",
        hashed_password=hash_password("old-password-1"),
    )
    db.add(user)
    await db.flush()
    db.add(UserRole(user_id=user.id, carrier_id=carrier.id, role="owner"))
    await db.commit()
    token = create_access_token(user_id=user.id, carrier_id=carrier.id, role="owner")
    return user, carrier, {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
@requires_postgres
async def test_update_own_name_and_phone(client: AsyncClient, db_session: AsyncSession) -> None:
    user, carrier, h = await _owner(db_session)

    r = await client.patch(
        "/auth/me", json={"full_name": "  Oli Tamrat ", "phone": "+13015550100"}, headers=h
    )
    assert r.status_code == 200, r.text
    assert r.json()["changed"] == ["full_name", "phone"]

    me = (await client.get("/auth/me", headers=h)).json()
    assert me["full_name"] == "Oli Tamrat"
    assert me["phone"] == "+13015550100"

    logs = (
        (await db_session.execute(select(AuditLog).where(AuditLog.action == "profile_updated")))
        .scalars()
        .all()
    )
    assert [entry.entity_id for entry in logs] == [str(user.id)]
    assert logs[0].carrier_id == carrier.id


@pytest.mark.asyncio
@requires_postgres
async def test_empty_name_is_rejected(client: AsyncClient, db_session: AsyncSession) -> None:
    _, _, h = await _owner(db_session)
    r = await client.patch("/auth/me", json={"full_name": "   "}, headers=h)
    assert r.status_code == 422


@pytest.mark.asyncio
@requires_postgres
async def test_change_password_requires_the_current_one(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    user, _, h = await _owner(db_session)

    wrong = await client.post(
        "/auth/me/password",
        json={"current_password": "nope", "new_password": "new-password-2"},
        headers=h,
    )
    assert wrong.status_code == 400

    short = await client.post(
        "/auth/me/password",
        json={"current_password": "old-password-1", "new_password": "short"},
        headers=h,
    )
    assert short.status_code == 422

    ok = await client.post(
        "/auth/me/password",
        json={"current_password": "old-password-1", "new_password": "new-password-2"},
        headers=h,
    )
    assert ok.status_code == 204

    await db_session.refresh(user)
    assert user.hashed_password is not None
    assert verify_password("new-password-2", user.hashed_password)


@pytest.mark.asyncio
@requires_postgres
async def test_profile_routes_require_auth(client: AsyncClient) -> None:
    assert (await client.patch("/auth/me", json={"full_name": "x"})).status_code in (401, 403)
    assert (
        await client.post("/auth/me/password", json={"current_password": "a", "new_password": "b"})
    ).status_code in (401, 403)
