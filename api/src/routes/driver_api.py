"""Driver PWA API — location updates, status changes, load info.

Called by the Next.js driver PWA.
Week 3 implementation.
"""

import structlog
from fastapi import APIRouter

log = structlog.get_logger()
router = APIRouter()


@router.get("/status")
async def driver_status() -> dict[str, str]:
    """Placeholder — Week 3 implementation."""
    return {"status": "not_implemented", "phase": "week-3"}
