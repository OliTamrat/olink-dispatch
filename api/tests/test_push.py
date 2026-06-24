"""Unit tests for the Expo push helper.

httpx is mocked so these run offline without network — no Postgres required.
"""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from src.integrations.push import _is_expo_token, send_push


def _mock_async_client(
    status_code: int = 200,
    json_data: dict | None = None,
    raise_exc: Exception | None = None,
):
    """Build a mock that stands in for `httpx.AsyncClient(...)` as an async CM."""
    client = MagicMock()
    post = AsyncMock()
    if raise_exc is not None:
        post.side_effect = raise_exc
    else:
        resp = MagicMock()
        resp.status_code = status_code
        resp.text = ""
        resp.json = MagicMock(return_value=json_data or {"data": []})
        post.return_value = resp
    client.post = post

    cm = MagicMock()
    cm.__aenter__ = AsyncMock(return_value=client)
    cm.__aexit__ = AsyncMock(return_value=False)
    return cm, post


def test_is_expo_token() -> None:
    assert _is_expo_token("ExponentPushToken[abc]")
    assert _is_expo_token("ExpoPushToken[abc]")
    assert not _is_expo_token("fcm-raw-token")
    assert not _is_expo_token("")


@pytest.mark.asyncio
async def test_send_push_skips_when_no_valid_tokens() -> None:
    with patch("src.integrations.push.httpx.AsyncClient") as MockClient:
        dead = await send_push(["not-a-token", "plain123"], "Title", "Body")
    assert dead == []
    MockClient.assert_not_called()  # no HTTP call when nothing is a real Expo token


@pytest.mark.asyncio
async def test_send_push_returns_device_not_registered() -> None:
    good = "ExponentPushToken[aaaa]"
    json_data = {"data": [{
        "status": "error",
        "message": "not registered",
        "details": {"error": "DeviceNotRegistered"},
    }]}
    cm, post = _mock_async_client(200, json_data)
    with patch("src.integrations.push.httpx.AsyncClient", return_value=cm):
        dead = await send_push([good], "Title", "Body", {"k": "v"})
    assert dead == [good]
    post.assert_awaited_once()


@pytest.mark.asyncio
async def test_send_push_ok_returns_no_dead() -> None:
    good = "ExponentPushToken[bbbb]"
    cm, _ = _mock_async_client(200, {"data": [{"status": "ok"}]})
    with patch("src.integrations.push.httpx.AsyncClient", return_value=cm):
        dead = await send_push([good], "Title", "Body")
    assert dead == []


@pytest.mark.asyncio
async def test_send_push_dedupes_tokens() -> None:
    good = "ExponentPushToken[cccc]"
    cm, post = _mock_async_client(200, {"data": [{"status": "ok"}]})
    with patch("src.integrations.push.httpx.AsyncClient", return_value=cm):
        await send_push([good, good, good], "Title", "Body")
    # Deduped to a single message → one chunk posted.
    post.assert_awaited_once()
    sent_messages = post.await_args.kwargs["json"]
    assert len(sent_messages) == 1


@pytest.mark.asyncio
async def test_send_push_swallows_network_errors() -> None:
    good = "ExponentPushToken[dddd]"
    cm, _ = _mock_async_client(raise_exc=RuntimeError("network down"))
    with patch("src.integrations.push.httpx.AsyncClient", return_value=cm):
        dead = await send_push([good], "Title", "Body")
    assert dead == []  # never raises — push failures must not break callers
