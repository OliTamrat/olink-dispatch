"""Supabase Storage helpers — upload + signed download URLs.

Shared by load documents and driver fuel receipts. All objects live in the
private `load-documents` bucket and are only reachable via short-lived signed
URLs (the bucket has no public read).
"""

from __future__ import annotations

import httpx

from src.config import settings

BUCKET = "load-documents"

# Receipts/photos: images only. (Load documents allow a wider set inline.)
IMAGE_CONTENT_TYPES = {"image/jpeg", "image/png", "image/webp", "image/heic"}
MAX_FILE_BYTES = 20 * 1024 * 1024  # 20 MB


def object_url(path: str) -> str:
    """Direct (service-role-only) object URL for upload."""
    return f"{settings.supabase_url}/storage/v1/object/{BUCKET}/{path}"


async def upload_object(path: str, data: bytes, content_type: str) -> bool:
    """Upload bytes to `path` in the bucket (upsert). Returns success."""
    async with httpx.AsyncClient(timeout=30) as client:
        resp = await client.post(
            object_url(path),
            content=data,
            headers={
                "Authorization": f"Bearer {settings.supabase_service_role_key}",
                "Content-Type": content_type,
                "x-upsert": "true",
            },
        )
    return resp.status_code in (200, 201)


async def signed_url(path: str, expires_in: int = 3600) -> str:
    """Generate a time-limited signed download URL, or "" on failure."""
    sign = f"{settings.supabase_url}/storage/v1/object/sign/{BUCKET}/{path}"
    async with httpx.AsyncClient(timeout=10) as client:
        resp = await client.post(
            sign,
            headers={"Authorization": f"Bearer {settings.supabase_service_role_key}"},
            json={"expiresIn": expires_in},
        )
    if resp.status_code == 200:
        return f"{settings.supabase_url}/storage/v1{resp.json().get('signedURL', '')}"
    return ""


async def download_object(path: str) -> bytes | None:
    """Fetch an object's bytes, or None if it cannot be read.

    Needed to attach a stored document to an outbound broker email. A signed
    URL is not enough there: brokers routinely file the POD into their own
    system, and a link that expires is worth nothing three weeks later when the
    invoice is disputed. The bytes travel with the message.
    """
    async with httpx.AsyncClient(timeout=30) as client:
        resp = await client.get(
            object_url(path),
            headers={"Authorization": f"Bearer {settings.supabase_service_role_key}"},
        )
    if resp.status_code == 200:
        return resp.content
    return None


async def delete_object(path: str) -> bool:
    """Remove an object from the bucket. Returns success; a missing object counts as gone."""
    async with httpx.AsyncClient(timeout=15) as client:
        resp = await client.delete(
            object_url(path),
            headers={"Authorization": f"Bearer {settings.supabase_service_role_key}"},
        )
    return resp.status_code in (200, 204, 404)
