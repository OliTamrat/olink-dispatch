"""Structured logging middleware — binds a trace_id to every request.

Phase 8 observability: generates a UUID4 trace_id per request, binds it
to structlog context vars so every log line within the request includes it,
and logs request start/end with method, path, status_code, duration_ms.
"""

import time
import uuid

import structlog
from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.requests import Request
from starlette.responses import Response
from structlog.contextvars import bind_contextvars, clear_contextvars

log = structlog.get_logger()


class TraceLoggingMiddleware(BaseHTTPMiddleware):
    """Lightweight per-request trace_id binding + timing."""

    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        # Clear any leftover context from a prior request in this worker
        clear_contextvars()

        trace_id = str(uuid.uuid4())
        bind_contextvars(trace_id=trace_id)

        method = request.method
        path = request.url.path

        log.info("request_started", method=method, path=path)

        t0 = time.monotonic()
        try:
            response = await call_next(request)
        except Exception:
            duration_ms = int((time.monotonic() - t0) * 1000)
            log.error("request_failed", method=method, path=path, duration_ms=duration_ms)
            clear_contextvars()
            raise

        duration_ms = int((time.monotonic() - t0) * 1000)
        log.info(
            "request_completed",
            method=method,
            path=path,
            status_code=response.status_code,
            duration_ms=duration_ms,
        )

        # Attach trace_id to response headers for correlation
        response.headers["X-Trace-Id"] = trace_id

        clear_contextvars()
        return response
