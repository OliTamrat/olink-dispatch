"""Fixed-window rate limiting for the endpoints where abuse costs money.

Scope, honestly stated: this counter lives in the process. Cloud Run runs one
instance most of the time but scales out under load, so a determined attacker
spread across instances gets N times the quota. It is not a substitute for a
shared store, and when Redis exists this should move there.

It is still worth having. Today `/driver/auth/send-code` bills a Twilio Verify
SMS on every call from an unauthenticated caller, `/driver/auth/verify` accepts
unlimited OTP guesses, and `/auth/token` accepts unlimited password guesses. A
per-instance cap turns "free and unbounded" into "bounded and noisy", which is
the difference that matters.
"""

import time
from collections import defaultdict

import structlog
from fastapi import HTTPException, Request

log = structlog.get_logger()

__all__ = ["RateLimit"]

# key -> (window_started_at, count)
_BUCKETS: dict[str, tuple[float, int]] = defaultdict(lambda: (0.0, 0))


def _client_ip(request: Request) -> str:
    """Caller IP, preferring the proxy header Cloud Run sets."""
    forwarded = request.headers.get("x-forwarded-for", "")
    if forwarded:
        # Left-most entry is the original client.
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


class RateLimit:
    """FastAPI dependency: at most `times` requests per `seconds` per caller.

        @router.post("/auth/token", dependencies=[Depends(RateLimit("login", 10, 60))])

    `name` separates buckets so two endpoints do not share a quota.
    """

    def __init__(self, name: str, times: int, seconds: int) -> None:
        self.name = name
        self.times = times
        self.seconds = seconds

    async def __call__(self, request: Request) -> None:
        await self.hit(request)

    async def hit(self, request: Request) -> None:
        """Count one call from this caller; 429 once the window is full.

        Called directly (not as a dependency) by an endpoint that must look at
        the request body before deciding whether a call counts.
        """
        key = f"{self.name}:{_client_ip(request)}"
        now = time.monotonic()
        started, count = _BUCKETS[key]

        if now - started >= self.seconds:
            _BUCKETS[key] = (now, 1)
            return

        if count >= self.times:
            retry_after = int(self.seconds - (now - started)) + 1
            log.warning(
                "rate_limited",
                bucket=self.name,
                ip=_client_ip(request),
                limit=self.times,
                window_seconds=self.seconds,
            )
            raise HTTPException(
                status_code=429,
                detail="Too many requests. Please wait and try again.",
                headers={"Retry-After": str(retry_after)},
            )

        _BUCKETS[key] = (started, count + 1)
