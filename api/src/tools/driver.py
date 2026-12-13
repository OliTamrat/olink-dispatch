"""Tools: get_driver_info, find_available_drivers."""

from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.db.models import Driver


async def get_driver_info(
    db: AsyncSession,
    carrier_id: str,
    driver_id: str | None = None,
    name: str | None = None,
) -> dict[str, Any]:
    """Return driver info by ID or name. Always filters by carrier_id."""
    stmt = select(Driver).where(
        Driver.carrier_id == carrier_id,  # type: ignore[arg-type]
        Driver.archived_at.is_(None),
    )
    if driver_id:
        stmt = stmt.where(Driver.id == driver_id)  # type: ignore[arg-type]
    elif name:
        stmt = stmt.where(Driver.full_name.ilike(f"%{name}%"))
    else:
        return {}

    result = await db.execute(stmt)
    driver = result.scalar_one_or_none()
    if driver is None:
        return {}
    return {
        "id": str(driver.id),
        "full_name": driver.full_name,
        "email": driver.email,
        "phone": driver.phone,
        "status": driver.status,
    }


async def find_available_drivers(
    db: AsyncSession,
    carrier_id: str,
    near_location: str | None = None,
    equipment_type: str | None = None,
) -> list[dict[str, Any]]:
    """Return available drivers for a carrier.

    near_location and equipment_type filtering added in Week 3.
    """
    stmt = (
        select(Driver)
        .where(Driver.carrier_id == carrier_id)  # type: ignore[arg-type]
        .where(Driver.status == "available")
        .where(Driver.archived_at.is_(None))
    )
    result = await db.execute(stmt)
    drivers = result.scalars().all()
    return [
        {"id": str(d.id), "full_name": d.full_name, "phone": d.phone, "status": d.status}
        for d in drivers
    ]
