"""Signed `state` for third-party sign-ins (Microsoft, Intuit).

The sign-in starts from a signed-in owner's request and finishes on a
dashboard page the same person must be signed in to. The state names the
carrier, the person and what is being connected, expires after 15 minutes,
and is signed with a key derived from the JWT secret, so it can never pass
as a sign-in token (and a sign-in token can never pass as a state).
"""

from __future__ import annotations

import hashlib
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from jose import JWTError, jwt

from src.config import settings

ALGORITHM = "HS256"
TTL = timedelta(minutes=15)


class BadState(Exception):
    """The state is missing, forged, expired or for someone else."""


def _key() -> str:
    return hashlib.sha256(f"{settings.jwt_secret}|oauth-state".encode()).hexdigest()


def make_state(purpose: str, carrier_id: uuid.UUID, user_id: uuid.UUID) -> str:
    payload: dict[str, Any] = {
        "p": purpose,
        "c": str(carrier_id),
        "u": str(user_id),
        "n": uuid.uuid4().hex,
        "exp": datetime.now(timezone.utc) + TTL,
    }
    return jwt.encode(payload, _key(), algorithm=ALGORITHM)


def check_state(state: str, purpose: str, carrier_id: uuid.UUID, user_id: uuid.UUID) -> None:
    try:
        payload = jwt.decode(state, _key(), algorithms=[ALGORITHM])
    except JWTError:
        raise BadState("invalid") from None
    if (
        payload.get("p") != purpose
        or payload.get("c") != str(carrier_id)
        or payload.get("u") != str(user_id)
    ):
        raise BadState("mismatch")
