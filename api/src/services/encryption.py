"""AES-256-GCM encryption for secrets at rest (OAuth tokens, ELD credentials).

Phase 7 trust hardening — app-layer encryption for sensitive JSONB fields.

Key source: ENCRYPTION_KEY env var (base64-encoded 32-byte key).
In production, store in Google Secret Manager.
In development, if ENCRYPTION_KEY is not set, encrypt/decrypt are no-ops
with a logged warning.
"""

import base64
import json
import logging
import os
import secrets
from typing import Any

logger = logging.getLogger(__name__)

# 96-bit IV (12 bytes) is the recommended size for AES-GCM
_IV_LENGTH = 12
# 128-bit authentication tag
_TAG_LENGTH = 16


def _get_key() -> bytes | None:
    """Load the AES-256 key from ENCRYPTION_KEY env var (base64-encoded).

    Returns None if not configured (dev mode).
    """
    raw = os.environ.get("ENCRYPTION_KEY", "")
    if not raw:
        return None
    try:
        key = base64.b64decode(raw)
        if len(key) != 32:
            logger.error(
                "ENCRYPTION_KEY must decode to exactly 32 bytes (AES-256), got %d",
                len(key),
            )
            return None
        return key
    except Exception:
        logger.exception("Failed to decode ENCRYPTION_KEY from base64")
        return None


_warned = False


def encryption_ready() -> bool:
    """Whether a real key is configured, so encrypt() actually encrypts."""
    return _get_key() is not None


def encrypt(plaintext: str) -> str:
    """Encrypt a string with AES-256-GCM.

    Returns base64-encoded: IV (12 bytes) + ciphertext + tag (16 bytes).
    If ENCRYPTION_KEY is not set, returns plaintext unchanged (dev fallback).
    """
    global _warned
    key = _get_key()
    if key is None:
        if not _warned:
            logger.warning(
                "ENCRYPTION_KEY not set — storing credentials in plaintext. "
                "Set ENCRYPTION_KEY for production."
            )
            _warned = True
        return plaintext

    from cryptography.hazmat.primitives.ciphers.aead import AESGCM

    iv = secrets.token_bytes(_IV_LENGTH)
    aesgcm = AESGCM(key)
    ciphertext = aesgcm.encrypt(iv, plaintext.encode("utf-8"), None)
    # ciphertext includes the 16-byte tag appended by AESGCM
    return base64.b64encode(iv + ciphertext).decode("ascii")


def decrypt(ciphertext: str) -> str:
    """Decrypt an AES-256-GCM encrypted string.

    Expects base64-encoded: IV (12 bytes) + ciphertext + tag (16 bytes).
    If ENCRYPTION_KEY is not set, returns ciphertext unchanged (dev fallback).

    Also handles backward compatibility: if the ciphertext looks like valid
    JSON (starts with '{'), it's plaintext from before encryption was enabled.
    """
    global _warned
    # Backward compatibility: if it looks like raw JSON, return as-is
    if ciphertext.startswith("{") or ciphertext.startswith("["):
        return ciphertext

    key = _get_key()
    if key is None:
        if not _warned:
            logger.warning(
                "ENCRYPTION_KEY not set — returning ciphertext as-is. "
                "Set ENCRYPTION_KEY for production."
            )
            _warned = True
        return ciphertext

    from cryptography.hazmat.primitives.ciphers.aead import AESGCM

    raw = base64.b64decode(ciphertext)
    iv = raw[:_IV_LENGTH]
    ct_with_tag = raw[_IV_LENGTH:]
    aesgcm = AESGCM(key)
    plaintext_bytes = aesgcm.decrypt(iv, ct_with_tag, None)
    return plaintext_bytes.decode("utf-8")


def encrypt_json(data: dict[str, Any] | list[Any]) -> str:
    """Serialize a dict/list to JSON and encrypt it."""
    return encrypt(json.dumps(data))


def decrypt_json(ciphertext: str) -> dict[str, Any] | list[Any]:
    """Decrypt and deserialize JSON from an encrypted string."""
    return json.loads(decrypt(ciphertext))
