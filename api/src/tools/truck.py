"""Tool: get_truck_info."""

from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.db.models import Truck


async def get_truck_info(
    db: AsyncSession,
    carrier_id: str,
    unit_number: str | None = None,
    driver_id: str | None = None,
) -> dict[str, Any]:
    """Return truck info by unit number or assigned driver. Always filters by carrier_id."""
    stmt = select(Truck).where(
        Truck.carrier_id == carrier_id,  # type: ignore[arg-type]
        Truck.archived_at.is_(None),
    )
    if unit_number:
        stmt = stmt.where(Truck.unit_number == unit_number)
    elif driver_id:
        stmt = stmt.where(Truck.current_driver_id == driver_id)  # type: ignore[arg-type]
    else:
        return {}

    result = await db.execute(stmt)
    truck = result.scalar_one_or_none()
    if truck is None:
        return {}
    return {
        "id": str(truck.id),
        "unit_number": truck.unit_number,
        "plate": truck.plate,
        "plate_state": truck.plate_state,
        "trailer_tag": truck.trailer_tag,
        "trailer_type": truck.trailer_type,
        "vin": truck.vin,
    }
