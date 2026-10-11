"""Google Maps Distance Matrix + Geocoding integration.

Week 3 implementation. Stubs only for Week 1.
"""

from typing import Any

import httpx

from src.config import settings

DISTANCE_MATRIX_URL = "https://maps.googleapis.com/maps/api/distancematrix/json"
GEOCODE_URL = "https://maps.googleapis.com/maps/api/geocode/json"


async def get_distance_matrix(origin: str, destination: str) -> dict[str, Any]:
    """Return distance and duration between two locations.

    Returns dict with keys: distance_miles, duration_minutes.
    Note: Distance Matrix API limit is 100 elements/sec — batch for multiple drivers.
    """
    async with httpx.AsyncClient() as client:
        resp = await client.get(
            DISTANCE_MATRIX_URL,
            params={
                "origins": origin,
                "destinations": destination,
                "units": "imperial",
                "key": settings.maps_api_key,
            },
        )
        resp.raise_for_status()
        data = resp.json()

    try:
        element = data["rows"][0]["elements"][0]
        distance_m = element["distance"]["value"]  # meters
        duration_s = element["duration"]["value"]  # seconds
        return {
            "distance_miles": round(distance_m / 1609.34, 1),
            "duration_minutes": round(duration_s / 60),
        }
    except (KeyError, IndexError) as e:
        raise ValueError(f"Unexpected Maps API response: {data}") from e


async def geocode(address: str) -> tuple[float, float]:
    """Return (lat, lng) for a free-text address."""
    async with httpx.AsyncClient() as client:
        resp = await client.get(
            GEOCODE_URL,
            params={"address": address, "key": settings.maps_api_key},
        )
        resp.raise_for_status()
        data = resp.json()

    try:
        loc = data["results"][0]["geometry"]["location"]
        return loc["lat"], loc["lng"]
    except (KeyError, IndexError) as e:
        raise ValueError(f"Geocode failed for '{address}': {data}") from e


DIRECTIONS_URL = "https://maps.googleapis.com/maps/api/directions/json"


async def get_route(origin: tuple[float, float], destination: str) -> dict[str, Any]:
    """Driving route from a GPS point to an address.

    Returns distance_miles, duration_minutes, the encoded overview polyline and
    the destination's coordinates as Google resolved them. Raises ValueError on
    a response without a route (bad address, no road).
    """
    async with httpx.AsyncClient(timeout=10) as client:
        resp = await client.get(
            DIRECTIONS_URL,
            params={
                "origin": f"{origin[0]},{origin[1]}",
                "destination": destination,
                "mode": "driving",
                "units": "imperial",
                "key": settings.maps_api_key,
            },
        )
        resp.raise_for_status()
        data = resp.json()

    try:
        route = data["routes"][0]
        leg = route["legs"][0]
        end = leg["end_location"]
        return {
            "distance_miles": round(leg["distance"]["value"] / 1609.34, 1),
            "duration_minutes": round(leg["duration"]["value"] / 60),
            "polyline": route["overview_polyline"]["points"],
            "dest": (end["lat"], end["lng"]),
        }
    except (KeyError, IndexError) as e:
        raise ValueError(f"No route in Directions response: {data.get('status')}") from e
