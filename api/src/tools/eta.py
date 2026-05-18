"""Tool: get_driver_eta — uses Maps Distance Matrix + last known driver location.

Week 3 implementation. Stub only for Week 1.
"""

from typing import Any


async def get_driver_eta(driver_id: str, destination: str) -> dict[str, Any]:
    """Return ETA dict: {'eta_minutes': int, 'distance_miles': float, 'last_location': str}.

    Uses Google Maps Distance Matrix API against the driver's latest location row.
    """
    # TODO(week-3): query driver_locations for latest lat/lng, call Maps API
    raise NotImplementedError("get_driver_eta not yet implemented (Week 3)")
