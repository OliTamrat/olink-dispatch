"""Truck-legal routing, provider-agnostic.

Trimble PC*MILER was the original provider, but the key request was not
granted, so OpenRouteService is now the default. ORS is free (2,000
requests/day, no card), and its `driving-hgv` profile routes against the
OSM height, weight, width and length restrictions rather than car roads.

Provider order is deliberate:
  1. OpenRouteService — when `ors_api_key` is set
  2. Trimble PC*MILER  — when `trimble_api_key` is set, if the key ever arrives
  3. Nothing           — return None and say why

There is deliberately **no car-routing fallback**. A car route for a 13'6"
trailer is a bridge strike, and a wrong route rendered with the same
confidence as a right one is worse than no route at all. This mirrors how
HOS refuses to estimate clocks (`services/hos.py`).

Costs the provider does not measure are returned as None, never as 0. ORS
reports distance and time only; it does not price fuel or tolls, so those
come back null and the apps render an em dash rather than "$0".
"""

from typing import Any

import httpx
import structlog

from src.config import settings
from src.integrations.trimble import get_truck_route as _trimble_route

log = structlog.get_logger()

# OpenRouteService moved its API to api.heigit.org and removed the old
# api.openrouteservice.org host on 2026-11-24; the old host now refuses every
# call, so the route preview failed for every address. Same key, same services.
ORS_GEOCODE_URL = "https://api.heigit.org/pelias/v1/search"
ORS_DIRECTIONS_URL = "https://api.heigit.org/openrouteservice/v2/directions/driving-hgv"
_TIMEOUT = httpx.Timeout(20.0)

# A standard US tractor + 53' dry van, in the metric units ORS expects.
# These are the legal maxima a carrier may run without a permit, so routing
# avoids anything that would refuse this vehicle.
TRUCK_RESTRICTIONS = {
    "height": 4.11,     # 13'6"
    "width": 2.60,      # 102"
    "length": 21.95,    # 72' overall
    "weight": 36.29,    # 80,000 lb, in tonnes
    "axleload": 9.07,   # 20,000 lb, in tonnes
    "hazmat": False,
}

__all__ = ["get_truck_route", "routing_provider"]


def routing_provider() -> str | None:
    """Which provider will serve a request, or None when none is configured."""
    if settings.ors_api_key:
        return "OpenRouteService"
    if settings.trimble_api_key:
        return "Trimble PC*MILER"
    return None


async def _ors_geocode(
    client: httpx.AsyncClient, address: str, key: str
) -> dict[str, Any] | None:
    """Resolve a free-text address to coordinates via ORS (Pelias)."""
    try:
        resp = await client.get(
            ORS_GEOCODE_URL,
            params={"api_key": key, "text": address, "size": 1},
        )
        if resp.status_code != 200:
            log.warning("ors_geocode_status", address=address, status=resp.status_code)
            return None
        features = (resp.json() or {}).get("features") or []
        if not features:
            return None
        feat = features[0]
        lon, lat = feat["geometry"]["coordinates"][:2]
        props = feat.get("properties") or {}
        return {
            "lat": float(lat),
            "lng": float(lon),
            "city": props.get("locality") or props.get("county") or "",
            "state": props.get("region_a") or props.get("region") or "",
        }
    except Exception:
        log.warning("ors_geocode_failed", address=address)
        return None


async def _ors_route(
    origin: str, destination: str, load_rate: float | None, key: str
) -> dict[str, Any] | None:
    async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
        start = await _ors_geocode(client, origin, key)
        end = await _ors_geocode(client, destination, key)
        if not start or not end:
            log.info("ors_geocode_empty", origin=origin, destination=destination)
            return None

        try:
            resp = await client.post(
                ORS_DIRECTIONS_URL,
                headers={"Authorization": key, "Content-Type": "application/json"},
                json={
                    "coordinates": [
                        [start["lng"], start["lat"]],
                        [end["lng"], end["lat"]],
                    ],
                    "units": "mi",
                    "options": {
                        "vehicle_type": "hgv",
                        "profile_params": {"restrictions": TRUCK_RESTRICTIONS},
                    },
                },
            )
            if resp.status_code != 200:
                log.warning(
                    "ors_route_status",
                    status=resp.status_code,
                    body=resp.text[:300],
                )
                return None
            data = resp.json()
        except Exception:
            log.warning("ors_route_failed", origin=origin, destination=destination)
            return None

    routes = data.get("routes") or []
    if not routes:
        return None
    summary = (routes[0] or {}).get("summary") or {}
    total_miles = float(summary.get("distance") or 0)
    total_seconds = float(summary.get("duration") or 0)
    if total_miles <= 0:
        return None

    total_minutes = int(round(total_seconds / 60))
    hours, minutes = divmod(total_minutes, 60)

    return {
        "totalMiles": round(total_miles, 1),
        "totalTime": f"{hours}:{minutes:02d}",
        "totalTimeMinutes": total_minutes,
        # ORS measures distance and time, not money. Null, not zero — a
        # fabricated $0.00 fuel estimate reads as a measurement.
        "fuelCost": None,
        "tollCost": None,
        "ratePerMile": round(load_rate / total_miles, 2)
        if load_rate and total_miles > 0
        else None,
        "stops": [start, end],
        "provider": "OpenRouteService",
        "restrictionsApplied": True,
    }


async def get_truck_route(
    origin: str,
    destination: str,
    load_rate: float | None = None,
) -> dict[str, Any] | None:
    """Truck-legal route between two places, or None when it cannot be built."""
    if settings.ors_api_key:
        return await _ors_route(origin, destination, load_rate, settings.ors_api_key)

    if settings.trimble_api_key:
        route = await _trimble_route(origin, destination, load_rate)
        if route is not None:
            route.setdefault("provider", "Trimble PC*MILER")
            route.setdefault("restrictionsApplied", True)
        return route

    log.info("routing_no_provider_configured")
    return None
