"""Tools: update_driver_location."""

from sqlalchemy.ext.asyncio import AsyncSession

from src.db.models import DriverLocation


async def update_driver_location(
    db: AsyncSession,
    driver_id: str,
    lat: float,
    lng: float,
    load_status: str,
    source: str,
    heading: float | None = None,
    speed_mph: float | None = None,
) -> bool:
    """Insert a new location row for a driver. Returns True on success."""
    import uuid as _uuid

    loc = DriverLocation(
        driver_id=_uuid.UUID(driver_id),
        lat=lat,
        lng=lng,
        heading=heading,
        speed_mph=speed_mph,
        load_status=load_status,
        source=source,
    )
    db.add(loc)
    await db.commit()
    return True
