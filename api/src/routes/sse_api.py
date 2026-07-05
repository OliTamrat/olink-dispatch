"""Server-Sent Events (SSE) endpoint for real-time push to all clients.

Architecture:
- Each authenticated client opens GET /operator/stream (SSE).
- Events are broadcast per carrier_id so all operator surfaces (web + mobile)
  see the same real-time updates.
- Event types: approval_new, approval_resolved, load_updated, driver_location,
  inbox_new, metrics_refresh, subscription_changed.
- Heartbeat every 30s keeps the connection alive through proxies/LBs.

Usage from other routes:
    from src.routes.sse_api import broadcast
    await broadcast(carrier_id, "load_updated", {"load_id": "...", "status": "dispatched"})
"""

import asyncio
import json
import uuid
from collections import defaultdict
from typing import Any

import structlog
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from src.db.models import User
from src.db.session import get_db

log = structlog.get_logger()

router = APIRouter()

# In-memory subscriber registry: carrier_id -> set of asyncio.Queue
_subscribers: dict[uuid.UUID, set[asyncio.Queue]] = defaultdict(set)

HEARTBEAT_INTERVAL = 30  # seconds


async def broadcast(carrier_id: uuid.UUID, event_type: str, data: Any = None) -> None:
    """Push an event to all connected clients for a carrier."""
    payload = json.dumps({"type": event_type, "data": data}, default=str)
    dead_queues: list[asyncio.Queue] = []
    for q in _subscribers.get(carrier_id, set()):
        try:
            q.put_nowait(f"event: {event_type}\ndata: {payload}\n\n")
        except asyncio.QueueFull:
            dead_queues.append(q)
    for q in dead_queues:
        _subscribers[carrier_id].discard(q)


async def _event_generator(
    request: Request, carrier_id: uuid.UUID
):
    """Yields SSE-formatted strings. Cleans up on disconnect."""
    queue: asyncio.Queue = asyncio.Queue(maxsize=256)
    _subscribers[carrier_id].add(queue)
    try:
        # Send initial connection event
        yield f"event: connected\ndata: {json.dumps({'carrier_id': str(carrier_id)})}\n\n"

        while True:
            # Check if client disconnected
            if await request.is_disconnected():
                break
            try:
                msg = await asyncio.wait_for(queue.get(), timeout=HEARTBEAT_INTERVAL)
                yield msg
            except asyncio.TimeoutError:
                # Heartbeat to keep connection alive
                yield ": heartbeat\n\n"
    finally:
        _subscribers[carrier_id].discard(queue)
        if not _subscribers[carrier_id]:
            del _subscribers[carrier_id]


@router.get("/stream")
async def operator_stream(
    request: Request,
    token: str | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
):
    """SSE stream for real-time updates. Accepts Bearer header OR ?token= query param.

    Events:
    - approval_new: new item in approval queue
    - approval_resolved: approval approved/rejected/edited
    - load_updated: load status changed
    - driver_location: driver GPS ping
    - inbox_new: new email classified
    - metrics_refresh: analytics data updated
    - subscription_changed: billing status changed
    """
    from src.auth.jwt import decode_access_token
    from sqlalchemy import select

    # Resolve token from query param or Authorization header
    raw_token = token
    if not raw_token:
        auth_header = request.headers.get("authorization", "")
        if auth_header.startswith("Bearer "):
            raw_token = auth_header[7:]

    if not raw_token:
        raise HTTPException(status_code=401, detail="Authentication required")

    try:
        payload = decode_access_token(raw_token)
        user_id = payload.get("sub")
        result = await db.execute(select(User).where(User.id == uuid.UUID(user_id)))
        user = result.scalar_one_or_none()
        if not user:
            raise HTTPException(status_code=401, detail="Invalid token")
        carrier_id = user.carrier_id
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid token")

    log.info("sse_client_connected", carrier_id=str(carrier_id))

    return StreamingResponse(
        _event_generator(request, carrier_id),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",  # Disable nginx buffering
        },
    )
