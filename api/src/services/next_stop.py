"""The driver's next stop, and the road to it.

Home shows one next step: the stop the driver is heading to (or standing at),
the appointment, and how far / how long by road. Distance and time come from
Google Directions against the driver's real GPS fix — never estimated here. No
fix, no key or no route → the route is None and the app shows the appointment
alone.

Directions calls are cached per load, stop and ~1 km origin cell for five
minutes: Home polls, and a parked truck must not cost a Maps call a minute.
"""

from __future__ import annotations

import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any, Literal

StopKind = Literal["pickup", "delivery"]

# Statuses where the next stop is the pickup; every other active status heads
# to (or is at) the delivery.
_TO_PICKUP = {"dispatched", "at_pickup"}
_AT_STOP = {"at_pickup", "at_delivery"}

CACHE_TTL_S = 300
CACHE_MAX = 500
MAX_POINTS = 300


def next_stop_kind(status: str) -> StopKind:
    return "pickup" if status in _TO_PICKUP else "delivery"


def is_at_stop(status: str) -> bool:
    return status in _AT_STOP


def decode_polyline(encoded: str) -> list[tuple[float, float]]:
    """Google's encoded polyline format → [(lat, lng), …]."""
    points: list[tuple[float, float]] = []
    index = lat = lng = 0
    length = len(encoded)
    while index < length:
        deltas = []
        for _ in range(2):
            result = shift = 0
            while True:
                b = ord(encoded[index]) - 63
                index += 1
                result |= (b & 0x1F) << shift
                shift += 5
                if b < 0x20:
                    break
            deltas.append(~(result >> 1) if result & 1 else result >> 1)
        lat += deltas[0]
        lng += deltas[1]
        points.append((lat / 1e5, lng / 1e5))
    return points


Point = tuple[float, float]


def thin(points: list[Point], max_points: int = MAX_POINTS) -> list[Point]:
    """Keep at most `max_points`, always keeping both ends."""
    if len(points) <= max_points:
        return points
    step = (len(points) - 1) / (max_points - 1)
    return [points[round(i * step)] for i in range(max_points)]


@dataclass
class _Entry:
    at: float
    value: dict[str, Any] | None


RouteFetcher = Callable[[tuple[float, float], str], Awaitable[dict[str, Any]]]


class RouteCache:
    def __init__(self, ttl_s: float = CACHE_TTL_S, max_size: int = CACHE_MAX) -> None:
        self.ttl_s = ttl_s
        self.max_size = max_size
        self._d: dict[tuple[str, str, float, float], _Entry] = {}

    @staticmethod
    def key(load_id: str, stop: str, origin: tuple[float, float]) -> tuple[str, str, float, float]:
        # 0.01° ≈ 1.1 km: moving within a cell does not change a highway ETA
        # meaningfully, and it bounds the calls a polling app can cause.
        return (load_id, stop, round(origin[0], 2), round(origin[1], 2))

    async def get(
        self,
        load_id: str,
        stop: str,
        origin: tuple[float, float],
        address: str,
        fetch: RouteFetcher,
        now: float | None = None,
    ) -> dict[str, Any] | None:
        t = time.monotonic() if now is None else now
        k = self.key(load_id, stop, origin)
        hit = self._d.get(k)
        if hit is not None and t - hit.at < self.ttl_s:
            return hit.value
        try:
            raw = await fetch(origin, address)
            value: dict[str, Any] | None = {
                "distance_miles": raw["distance_miles"],
                "duration_min": raw["duration_minutes"],
                "points": [list(p) for p in thin(decode_polyline(raw["polyline"]))],
                "dest": list(raw["dest"]),
            }
        except Exception:
            # A failed lookup is cached too (briefly the same TTL) so a bad
            # address does not hammer Maps on every poll.
            value = None
        if len(self._d) >= self.max_size:
            self._d.pop(next(iter(self._d)))
        self._d[k] = _Entry(at=t, value=value)
        return value


route_cache = RouteCache()
