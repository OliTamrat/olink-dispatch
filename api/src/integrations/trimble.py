"""Trimble PC*MILER truck routing, called server-side.

The mobile app used to hold the Trimble key and call these endpoints directly.
An API key shipped inside an app bundle is not a secret — anyone who extracts
the IPA has it, and Trimble bills per request, so a leaked key spends the
carrier's quota. Routing now runs here, behind the operator's JWT, and the key
stays in Secret Manager.
"""

from typing import Any

import httpx
import structlog

from src.config import settings

log = structlog.get_logger()

ROUTE_BASE = "https://pcmiler.alk.com/apis/rest/v1.0/Service.svc"
GEOCODE_BASE = "https://singlesearch.alk.com/NA/api"
_TIMEOUT = httpx.Timeout(15.0)

__all__ = ["get_truck_route"]


async def _geocode(client: httpx.AsyncClient, address: str, key: str) -> dict[str, Any] | None:
    try:
        resp = await client.get(
            f"{GEOCODE_BASE}/search",
            params={"query": address, "authToken": key, "maxResults": 1},
        )
        if resp.status_code != 200:
            return None
        loc = (resp.json() or {}).get("Locations", [{}])[0]
        coords = loc.get("Coords")
        if not coords:
            return None
        return {
            "lat": float(coords["Lat"]),
            "lng": float(coords["Lon"]),
            "city": (loc.get("Address") or {}).get("City") or "",
            "state": (loc.get("Address") or {}).get("State") or "",
        }
    except Exception:
        log.warning("trimble_geocode_failed", address=address)
        return None


async def get_truck_route(
    origin: str,
    destination: str,
    load_rate: float | None = None,
) -> dict[str, Any] | None:
    """Truck-legal route between two places, or None when it cannot be built.

    Returns the same shape the mobile client used to assemble itself, so the app
    only had to change where it fetches from.
    """
    key = settings.trimble_api_key
    if not key:
        log.info("trimble_key_unset")
        return None

    async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
        start = await _geocode(client, origin, key)
        end = await _geocode(client, destination, key)
        if not start or not end:
            return None

        stops = f"{start['lng']},{start['lat']};{end['lng']},{end['lat']}"
        try:
            resp = await client.get(
                f"{ROUTE_BASE}/route/routeReports",
                params={
                    "stops": stops,
                    "reports": "Mileage",
                    "vehicleType": "Truck",
                    "routeType": "Practical",
                    "authToken": key,
                },
            )
            if resp.status_code != 200:
                return None
            data = resp.json()
        except Exception:
            log.warning("trimble_route_failed", origin=origin, destination=destination)
            return None

    report = data[0] if isinstance(data, list) and data else data
    lines = (report or {}).get("ReportLines") or []
    if len(lines) < 2:
        return None

    last = lines[-1]
    total_miles = float(last.get("TMiles") or 0)
    total_time = last.get("THours") or "0:00"
    toll_cost = float(last.get("TTolls") or 0)
    cost_mile = float(last.get("TCostMile") or 0)

    hours, _, minutes = total_time.partition(":")
    try:
        total_minutes = int(hours or 0) * 60 + int(minutes or 0)
    except ValueError:
        total_minutes = 0

    return {
        "totalMiles": round(total_miles, 1),
        "totalTime": total_time,
        "totalTimeMinutes": total_minutes,
        "fuelCost": round(cost_mile, 2),
        "tollCost": round(toll_cost, 2),
        "ratePerMile": round(load_rate / total_miles, 2)
        if load_rate and total_miles > 0
        else None,
        "stops": [start, end],
    }
