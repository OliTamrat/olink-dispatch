"""The rate limiter must actually refuse, and must not leak across callers.

`/driver/auth/send-code` bills a Twilio Verify SMS on every unauthenticated call,
and `/auth/token` and `/driver/auth/verify` accept credential guesses. A limiter
that never refuses, or that lets one caller exhaust another's quota, is worse
than none — it reads as protection while providing none.
"""

import pytest
from fastapi import HTTPException

from src.middleware import ratelimit
from src.middleware.ratelimit import RateLimit


class _Req:
    """Minimal stand-in for a Starlette Request."""

    def __init__(self, ip: str, forwarded: str | None = None) -> None:
        self.headers = {"x-forwarded-for": forwarded} if forwarded else {}
        self.client = type("C", (), {"host": ip})()


@pytest.fixture(autouse=True)
def _clear_buckets():
    ratelimit._BUCKETS.clear()
    yield
    ratelimit._BUCKETS.clear()


async def test_allows_up_to_the_limit_then_refuses() -> None:
    limit = RateLimit("t_basic", times=3, seconds=60)
    req = _Req("1.2.3.4")
    for _ in range(3):
        await limit(req)
    with pytest.raises(HTTPException) as exc:
        await limit(req)
    assert exc.value.status_code == 429
    assert exc.value.headers["Retry-After"]


async def test_one_caller_cannot_exhaust_anothers_quota() -> None:
    limit = RateLimit("t_isolation", times=2, seconds=60)
    attacker, victim = _Req("9.9.9.9"), _Req("1.1.1.1")
    for _ in range(2):
        await limit(attacker)
    with pytest.raises(HTTPException):
        await limit(attacker)
    await limit(victim)          # unaffected


async def test_buckets_do_not_share_across_endpoints() -> None:
    a = RateLimit("t_send", times=1, seconds=60)
    b = RateLimit("t_verify", times=1, seconds=60)
    req = _Req("5.5.5.5")
    await a(req)
    await b(req)                 # separate quota, not consumed by `a`
    with pytest.raises(HTTPException):
        await a(req)


async def test_window_resets(monkeypatch: pytest.MonkeyPatch) -> None:
    limit = RateLimit("t_window", times=1, seconds=60)
    req = _Req("7.7.7.7")
    clock = {"t": 1_000.0}
    monkeypatch.setattr(ratelimit.time, "monotonic", lambda: clock["t"])

    await limit(req)
    with pytest.raises(HTTPException):
        await limit(req)

    clock["t"] += 61            # window elapsed
    await limit(req)            # allowed again


async def test_forwarded_header_identifies_the_client() -> None:
    """Behind Cloud Run every request shares a socket peer; the header decides."""
    limit = RateLimit("t_fwd", times=1, seconds=60)
    a = _Req("10.0.0.1", forwarded="203.0.113.5, 10.0.0.1")
    b = _Req("10.0.0.1", forwarded="203.0.113.9, 10.0.0.1")
    await limit(a)
    await limit(b)              # different real client, own quota
    with pytest.raises(HTTPException):
        await limit(a)
