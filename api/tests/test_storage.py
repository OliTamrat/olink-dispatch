"""Unit tests for the Supabase Storage helper.

httpx is mocked so these run offline without network or a real bucket.
"""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from src.integrations import storage


def _mock_async_client(status_code: int = 200, json_data: dict | None = None):
    """Stand in for `httpx.AsyncClient(...)` used as an async context manager."""
    client = MagicMock()
    resp = MagicMock()
    resp.status_code = status_code
    resp.json = MagicMock(return_value=json_data or {})
    post = AsyncMock(return_value=resp)
    client.post = post

    cm = MagicMock()
    cm.__aenter__ = AsyncMock(return_value=client)
    cm.__aexit__ = AsyncMock(return_value=False)
    return cm, post


def test_object_url_targets_private_bucket() -> None:
    url = storage.object_url("carrier-1/fuel/42.jpg")
    assert f"/object/{storage.BUCKET}/carrier-1/fuel/42.jpg" in url
    assert "/storage/v1/" in url


def test_image_content_types_reject_pdf() -> None:
    assert "image/jpeg" in storage.IMAGE_CONTENT_TYPES
    assert "application/pdf" not in storage.IMAGE_CONTENT_TYPES


@pytest.mark.asyncio
async def test_upload_object_ok() -> None:
    cm, post = _mock_async_client(200)
    with patch("src.integrations.storage.httpx.AsyncClient", return_value=cm):
        ok = await storage.upload_object("p/x.jpg", b"bytes", "image/jpeg")
    assert ok is True
    post.assert_awaited_once()
    # upsert header set so re-uploading a receipt overwrites cleanly
    assert post.await_args.kwargs["headers"]["x-upsert"] == "true"


@pytest.mark.asyncio
async def test_upload_object_failure_returns_false() -> None:
    cm, _ = _mock_async_client(403)
    with patch("src.integrations.storage.httpx.AsyncClient", return_value=cm):
        ok = await storage.upload_object("p/x.jpg", b"bytes", "image/jpeg")
    assert ok is False


@pytest.mark.asyncio
async def test_signed_url_builds_full_url() -> None:
    cm, _ = _mock_async_client(200, {"signedURL": "/object/sign/load-documents/p/x.jpg?token=abc"})
    with patch("src.integrations.storage.httpx.AsyncClient", return_value=cm):
        url = await storage.signed_url("p/x.jpg")
    assert url.endswith("/object/sign/load-documents/p/x.jpg?token=abc")
    assert "/storage/v1" in url


@pytest.mark.asyncio
async def test_signed_url_empty_on_failure() -> None:
    cm, _ = _mock_async_client(404)
    with patch("src.integrations.storage.httpx.AsyncClient", return_value=cm):
        url = await storage.signed_url("p/x.jpg")
    assert url == ""
