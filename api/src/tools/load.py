"""Tools: get_load_status, get_recent_loads, update_load_status."""

from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.db.models import Load


async def get_load_status(
    db: AsyncSession, carrier_id: str, load_number: str
) -> dict[str, Any]:
    """Return current status for a load. Filters by carrier_id."""
    stmt = (
        select(Load)
        .where(Load.carrier_id == carrier_id)  # type: ignore[arg-type]
        .where(Load.load_number == load_number)
    )
    result = await db.execute(stmt)
    load = result.scalar_one_or_none()
    if load is None:
        return {}
    return {
        "id": str(load.id),
        "load_number": load.load_number,
        "status": load.status,
        "pickup_location": load.pickup_location,
        "delivery_location": load.delivery_location,
        "pickup_time": load.pickup_time.isoformat() if load.pickup_time else None,
        "delivery_time": load.delivery_time.isoformat() if load.delivery_time else None,
    }


async def get_recent_loads(
    db: AsyncSession,
    carrier_id: str,
    driver_id: str | None = None,
    limit: int = 10,
) -> list[dict[str, Any]]:
    """Return recent loads for a carrier, optionally filtered by driver."""
    stmt = (
        select(Load)
        .where(Load.carrier_id == carrier_id)  # type: ignore[arg-type]
        .order_by(Load.created_at.desc())
        .limit(limit)
    )
    if driver_id:
        stmt = stmt.where(Load.assigned_driver_id == driver_id)  # type: ignore[arg-type]
    result = await db.execute(stmt)
    loads = result.scalars().all()
    return [
        {
            "id": str(l.id),
            "load_number": l.load_number,
            "status": l.status,
            "pickup_location": l.pickup_location,
            "delivery_location": l.delivery_location,
            "broker_name": l.broker_name,
        }
        for l in loads
    ]


async def update_load_status(
    db: AsyncSession, carrier_id: str, load_id: str, new_status: str
) -> bool:
    """Update load status. Returns True on success."""
    result = await db.execute(
        select(Load)
        .where(Load.carrier_id == carrier_id)  # type: ignore[arg-type]
        .where(Load.id == load_id)  # type: ignore[arg-type]
    )
    load = result.scalar_one_or_none()
    if load is None:
        return False
    load.status = new_status
    await db.commit()
    return True
