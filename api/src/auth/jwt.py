"""JWT token creation and verification for operator authentication."""

import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

import bcrypt
from jose import JWTError, jwt

from src.config import settings

ALGORITHM = "HS256"


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()


def verify_password(plain: str, hashed: str) -> bool:
    return bcrypt.checkpw(plain.encode(), hashed.encode())


def _signing_key() -> str:
    """The JWT secret, refusing to sign with an empty key.

    A blank key would make every token forgeable, so a deployment missing
    JWT_SECRET fails closed instead of issuing tokens anyone can mint.
    """
    if not settings.jwt_secret:
        raise RuntimeError("JWT_SECRET is not configured")
    return settings.jwt_secret


def create_access_token(user_id: uuid.UUID, carrier_id: uuid.UUID, role: str) -> str:
    expire = datetime.now(timezone.utc) + timedelta(hours=settings.jwt_access_token_expire_hours)
    payload: dict[str, Any] = {
        "sub": str(user_id),
        "carrier_id": str(carrier_id),
        "role": role,
        "exp": expire,
    }
    return jwt.encode(payload, _signing_key(), algorithm=ALGORITHM)


def decode_access_token(token: str) -> dict[str, Any]:
    """Decode and verify a JWT. Raises JWTError on invalid/expired tokens.

    With no JWT_SECRET configured every token is rejected as invalid.
    """
    if not settings.jwt_secret:
        raise JWTError("JWT_SECRET is not configured")
    return jwt.decode(token, settings.jwt_secret, algorithms=[ALGORITHM])  # type: ignore[no-any-return]
