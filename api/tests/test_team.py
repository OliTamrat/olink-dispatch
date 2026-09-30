"""Office-staff onboarding: role policy, invite tokens, and the invite → accept flow.

The policy and token tests are pure and run in CI. The flow tests drive the real
routes against Postgres and skip unless TEST_DATABASE_URL is set.
"""

import uuid
from collections.abc import Iterator
from datetime import timedelta

import pytest
from fastapi.routing import APIRoute
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.jwt import create_access_token, hash_password
from src.auth.roles import (
    DEFAULT_WRITE_ROLES,
    OFFICE_ROLES,
    WRITE_POLICY,
    allowed_roles,
    effective_role,
)
from src.db.models import AuditLog, Carrier, StaffInvite, User, UserRole
from src.main import app
from src.middleware import ratelimit
from src.services.team import hash_token, new_invite_token, normalize_email, parse_token_carrier
from src.utils.time import utcnow
from tests.conftest import requires_postgres

WRITE_METHODS = {"POST", "PUT", "PATCH", "DELETE"}


def _operator_write_routes() -> set[tuple[str, str]]:
    out: set[tuple[str, str]] = set()
    for route in app.routes:
        if isinstance(route, APIRoute) and route.path.startswith("/operator/"):
            for method in route.methods & WRITE_METHODS:
                out.add((method, route.path))
    return out


# --------------------------------------------------------------------------- #
# Policy                                                                       #
# --------------------------------------------------------------------------- #


def test_every_operator_write_route_has_an_explicit_policy() -> None:
    """A new write route must be classified in WRITE_POLICY, not fall to the default."""
    missing = _operator_write_routes() - set(WRITE_POLICY)
    assert not missing, f"Add these routes to WRITE_POLICY in src/auth/roles.py: {sorted(missing)}"


def test_policy_has_no_stale_entries() -> None:
    stale = set(WRITE_POLICY) - _operator_write_routes()
    assert not stale, f"WRITE_POLICY names routes that no longer exist: {sorted(stale)}"


def test_owner_can_do_everything_and_read_only_can_only_register_push() -> None:
    for key, roles in WRITE_POLICY.items():
        assert "owner" in roles, key
        assert roles <= OFFICE_ROLES, key
        if key != ("POST", "/operator/push-token"):
            assert "read_only" not in roles, key


def test_team_billing_and_company_writes_are_owner_only() -> None:
    for (method, path), roles in WRITE_POLICY.items():
        owner_area = path.startswith(("/operator/team", "/operator/subscription"))
        if owner_area or path == "/operator/carrier":
            assert roles == {"owner"}, (method, path)


def test_reads_are_open_to_every_office_role() -> None:
    assert allowed_roles("GET", "/operator/loads") == OFFICE_ROLES


def test_unlisted_write_falls_back_to_owner_and_dispatcher() -> None:
    assert allowed_roles("POST", "/operator/something-new") == DEFAULT_WRITE_ROLES


def test_accountant_cannot_approve_but_can_run_payroll() -> None:
    assert "accountant" not in allowed_roles("POST", "/operator/approvals/{approval_id}/approve")
    assert "accountant" in allowed_roles("POST", "/operator/settlements")


def test_effective_role_picks_highest_privilege() -> None:
    assert effective_role(["dispatcher", "owner"]) == "owner"
    assert effective_role(["read_only", "accountant"]) == "accountant"
    assert effective_role(["driver"]) is None
    assert effective_role([]) is None


# --------------------------------------------------------------------------- #
# Tokens                                                                       #
# --------------------------------------------------------------------------- #


def test_token_round_trip_and_hash() -> None:
    carrier_id = uuid.uuid4()
    token = new_invite_token(carrier_id)
    assert parse_token_carrier(token) == carrier_id
    assert hash_token(token) != token and len(hash_token(token)) == 64
    assert new_invite_token(carrier_id) != token


@pytest.mark.parametrize("bad", ["", "nodot", "not-a-uuid.secret", f"{uuid.uuid4()}."])
def test_malformed_tokens_are_rejected(bad: str) -> None:
    assert parse_token_carrier(bad) is None


def test_normalize_email() -> None:
    assert normalize_email("  Maria@Example.COM ") == "maria@example.com"


# --------------------------------------------------------------------------- #
# Flow (Postgres)                                                              #
# --------------------------------------------------------------------------- #


@pytest.fixture(autouse=True)
def _reset_rate_limits() -> Iterator[None]:
    ratelimit._BUCKETS.clear()
    yield
    ratelimit._BUCKETS.clear()


async def _make_carrier_with_owner(db: AsyncSession, name: str) -> tuple[Carrier, User]:
    carrier = Carrier(name=name)
    db.add(carrier)
    await db.flush()
    owner = User(
        email=f"owner-{uuid.uuid4().hex[:8]}@example.com",
        full_name=f"{name} Owner",
        hashed_password=hash_password("ownerpass1"),
    )
    db.add(owner)
    await db.flush()
    db.add(UserRole(user_id=owner.id, carrier_id=carrier.id, role="owner"))
    await db.commit()
    return carrier, owner


def _auth(user: User, carrier: Carrier, role: str = "owner") -> dict[str, str]:
    token = create_access_token(user_id=user.id, carrier_id=carrier.id, role=role)
    return {"Authorization": f"Bearer {token}"}


def _token_from(invite_url: str) -> str:
    return invite_url.split("token=", 1)[1]


@pytest.mark.asyncio
@requires_postgres
async def test_invite_accept_login_and_role_enforcement(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    carrier, owner = await _make_carrier_with_owner(db_session, "Nehim Test")
    headers = _auth(owner, carrier)

    resp = await client.post(
        "/operator/team/invites",
        json={"email": " Maria@Example.com ", "full_name": "Maria Lopez", "role": "accountant"},
        headers=headers,
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body["email"] == "maria@example.com"
    assert body["email_sent"] is False  # no RESEND_API_KEY in tests
    token = _token_from(body["invite_url"])

    # Only the hash is stored.
    stored = (await db_session.execute(select(StaffInvite))).scalar_one()
    assert stored.token_hash == hash_token(token) and token not in stored.token_hash

    # Duplicate pending invite is refused.
    dup = await client.post(
        "/operator/team/invites",
        json={"email": "maria@example.com", "full_name": "Maria", "role": "dispatcher"},
        headers=headers,
    )
    assert dup.status_code == 409

    preview = await client.get(f"/auth/invites/{token}")
    assert preview.status_code == 200
    assert preview.json()["carrier_name"] == "Nehim Test"
    assert preview.json()["has_account"] is False

    short = await client.post("/auth/accept-invite", json={"token": token, "password": "short"})
    assert short.status_code == 400

    accepted = await client.post(
        "/auth/accept-invite", json={"token": token, "password": "mariapass1"}
    )
    assert accepted.status_code == 200, accepted.text
    assert accepted.json()["role"] == "accountant"
    maria_headers = {"Authorization": f"Bearer {accepted.json()['access_token']}"}

    # The link is single-use.
    again = await client.post(
        "/auth/accept-invite", json={"token": token, "password": "mariapass1"}
    )
    assert again.status_code == 404

    # Password login works and reports the role.
    login = await client.post(
        "/auth/token", data={"username": "maria@example.com", "password": "mariapass1"}
    )
    assert login.status_code == 200 and login.json()["role"] == "accountant"

    me = await client.get("/auth/me", headers=maria_headers)
    assert me.json()["role"] == "accountant"

    # Accountant: can read the team, can't manage it, can't approve loads.
    team = await client.get("/operator/team", headers=maria_headers)
    assert team.status_code == 200
    assert {m["role"] for m in team.json()["members"]} == {"owner", "accountant"}
    denied = await client.post(
        "/operator/team/invites",
        json={"email": "x@example.com", "full_name": "X", "role": "read_only"},
        headers=maria_headers,
    )
    assert denied.status_code == 403
    approve = await client.post(
        f"/operator/approvals/{uuid.uuid4()}/approve", json={}, headers=maria_headers
    )
    assert approve.status_code == 403
    # Payroll is allowed — this only passes if the route template matched WRITE_POLICY
    # (the fallback for an unmatched path would deny an accountant).
    deduction = await client.post(
        "/operator/recurring-deductions",
        json={"label": "Trailer rental", "amount": 150},
        headers=maria_headers,
    )
    assert deduction.status_code in (200, 201), deduction.text

    # Promote, then remove — both take effect without a new token.
    maria_id = accepted.json()["user_id"]
    promoted = await client.patch(
        f"/operator/team/members/{maria_id}", json={"role": "dispatcher"}, headers=headers
    )
    assert promoted.status_code == 200
    assert (await client.get("/auth/me", headers=maria_headers)).json()["role"] == "dispatcher"

    removed = await client.delete(f"/operator/team/members/{maria_id}", headers=headers)
    assert removed.status_code == 200
    assert (await client.get("/operator/team", headers=maria_headers)).status_code == 403

    actions = set((await db_session.execute(select(AuditLog.action))).scalars().all())
    assert {
        "staff_invited", "staff_invite_accepted", "staff_role_changed", "staff_removed"
    } <= actions


@pytest.mark.asyncio
@requires_postgres
async def test_last_owner_and_self_guards(client: AsyncClient, db_session: AsyncSession) -> None:
    carrier, owner = await _make_carrier_with_owner(db_session, "Guard Co")
    headers = _auth(owner, carrier)

    self_demote = await client.patch(
        f"/operator/team/members/{owner.id}", json={"role": "dispatcher"}, headers=headers
    )
    assert self_demote.status_code == 400
    self_remove = await client.delete(f"/operator/team/members/{owner.id}", headers=headers)
    assert self_remove.status_code == 400

    # Add a second owner; either may now demote the other, but not the last one left.
    second = User(email="second@example.com", full_name="Second", hashed_password="x")
    db_session.add(second)
    await db_session.flush()
    db_session.add(UserRole(user_id=second.id, carrier_id=carrier.id, role="owner"))
    await db_session.commit()

    ok = await client.patch(
        f"/operator/team/members/{second.id}", json={"role": "read_only"}, headers=headers
    )
    assert ok.status_code == 200
    bad_role = await client.patch(
        f"/operator/team/members/{second.id}", json={"role": "driver"}, headers=headers
    )
    assert bad_role.status_code == 400

    second_headers = _auth(second, carrier, "read_only")
    blocked = await client.delete(f"/operator/team/members/{owner.id}", headers=second_headers)
    assert blocked.status_code == 403


@pytest.mark.asyncio
@requires_postgres
async def test_existing_account_must_prove_password(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    carrier_a, owner_a = await _make_carrier_with_owner(db_session, "Carrier A")
    carrier_b, owner_b = await _make_carrier_with_owner(db_session, "Carrier B")

    # Owner of A is invited to B as a dispatcher.
    resp = await client.post(
        "/operator/team/invites",
        json={"email": owner_a.email, "full_name": "A Owner", "role": "dispatcher"},
        headers=_auth(owner_b, carrier_b),
    )
    token = _token_from(resp.json()["invite_url"])
    assert (await client.get(f"/auth/invites/{token}")).json()["has_account"] is True

    wrong = await client.post("/auth/accept-invite", json={"token": token, "password": "nope-nope"})
    assert wrong.status_code == 401
    right = await client.post(
        "/auth/accept-invite", json={"token": token, "password": "ownerpass1"}
    )
    assert right.status_code == 200
    assert right.json()["carrier_id"] == str(carrier_b.id)

    # Still owner of A — the new role is on B only.
    roles = (
        await db_session.execute(select(UserRole).where(UserRole.user_id == owner_a.id))
    ).scalars().all()
    assert {(r.carrier_id, r.role) for r in roles} == {
        (carrier_a.id, "owner"), (carrier_b.id, "dispatcher")
    }


@pytest.mark.asyncio
@requires_postgres
async def test_other_carriers_staff_are_out_of_reach(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    carrier_a, owner_a = await _make_carrier_with_owner(db_session, "Carrier A")
    carrier_b, owner_b = await _make_carrier_with_owner(db_session, "Carrier B")

    resp = await client.post(
        "/operator/team/invites",
        json={"email": "emp@example.com", "full_name": "Emp", "role": "dispatcher"},
        headers=_auth(owner_a, carrier_a),
    )
    invite_id = resp.json()["id"]
    b_headers = _auth(owner_b, carrier_b)

    revoke = await client.delete(f"/operator/team/invites/{invite_id}", headers=b_headers)
    resend = await client.post(f"/operator/team/invites/{invite_id}/resend", headers=b_headers)
    remove = await client.delete(f"/operator/team/members/{owner_a.id}", headers=b_headers)
    assert (revoke.status_code, resend.status_code, remove.status_code) == (404, 404, 404)
    team_b = (await client.get("/operator/team", headers=b_headers)).json()
    assert team_b["invites"] == []
    assert [m["email"] for m in team_b["members"]] == [owner_b.email]

    # A's secret re-prefixed with B's carrier id doesn't open anything.
    secret = _token_from(resp.json()["invite_url"]).split(".", 1)[1]
    forged = f"{carrier_b.id}.{secret}"
    assert (await client.get(f"/auth/invites/{forged}")).status_code == 404


@pytest.mark.asyncio
@requires_postgres
async def test_resend_rotates_token_and_revoke_and_expiry_kill_link(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    carrier, owner = await _make_carrier_with_owner(db_session, "Rotate Co")
    headers = _auth(owner, carrier)
    first = await client.post(
        "/operator/team/invites",
        json={"email": "r@example.com", "full_name": "R", "role": "read_only"},
        headers=headers,
    )
    invite_id = first.json()["id"]
    old_token = _token_from(first.json()["invite_url"])

    resent = await client.post(f"/operator/team/invites/{invite_id}/resend", headers=headers)
    new_token = _token_from(resent.json()["invite_url"])
    assert new_token != old_token
    assert (await client.get(f"/auth/invites/{old_token}")).status_code == 404
    assert (await client.get(f"/auth/invites/{new_token}")).status_code == 200

    # Expired links stop working, and a fresh invite to the same email is allowed.
    invite = (await db_session.execute(select(StaffInvite))).scalar_one()
    invite.expires_at = utcnow() - timedelta(minutes=1)
    await db_session.commit()
    assert (await client.get(f"/auth/invites/{new_token}")).status_code == 404
    fresh = await client.post(
        "/operator/team/invites",
        json={"email": "r@example.com", "full_name": "R", "role": "read_only"},
        headers=headers,
    )
    assert fresh.status_code == 201

    fresh_token = _token_from(fresh.json()["invite_url"])
    revoked = await client.delete(f"/operator/team/invites/{fresh.json()['id']}", headers=headers)
    assert revoked.status_code == 200
    assert (await client.get(f"/auth/invites/{fresh_token}")).status_code == 404


@pytest.mark.asyncio
@requires_postgres
async def test_login_picks_highest_role_not_last_checked(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    """Regression: the old nested-loop `break` handed owner+dispatcher a dispatcher token."""
    carrier, owner = await _make_carrier_with_owner(db_session, "Two Hats")
    db_session.add(UserRole(user_id=owner.id, carrier_id=carrier.id, role="dispatcher"))
    await db_session.commit()

    login = await client.post(
        "/auth/token", data={"username": owner.email, "password": "ownerpass1"}
    )
    assert login.status_code == 200
    assert login.json()["role"] == "owner"
