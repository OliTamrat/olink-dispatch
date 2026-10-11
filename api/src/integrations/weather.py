"""National Weather Service alerts (api.weather.gov — free, no key).

Used by the driver's day brief to mention an active alert near the route.
Only the alert's event name and area are used; never its forecast numbers,
so the brief cannot repeat a figure nobody computed (ADR-0020).
"""

from __future__ import annotations

import time
from dataclasses import dataclass

import httpx
import structlog

log = structlog.get_logger()

ALERTS_URL = "https://api.weather.gov/alerts/active"
# NWS asks every client to identify itself with a contact.
USER_AGENT = "OlinkDispatch/1.0 (olinkgo.us, support@olinkgo.us)"
_TTL_S = 900


@dataclass(frozen=True)
class Alert:
    id: str
    event: str      # "Winter Storm Warning"
    area: str       # first area named, e.g. "Licking"
    severity: str   # Extreme | Severe | Moderate | Minor | Unknown


_cache: dict[tuple[float, float], tuple[float, list[Alert]]] = {}


def parse_alerts(payload: dict[str, object]) -> list[Alert]:
    out: list[Alert] = []
    feats = payload.get("features")
    for f in feats if isinstance(feats, list) else []:
        p = f.get("properties") if isinstance(f, dict) else None
        if not isinstance(p, dict) or not p.get("event"):
            continue
        area = str(p.get("areaDesc") or "").split(";")[0].strip()
        out.append(Alert(
            id=str(p.get("id") or f.get("id") or p["event"]),
            event=str(p["event"]).strip(),
            area=area,
            severity=str(p.get("severity") or "Unknown"),
        ))
    return out


async def alerts_at(lat: float, lng: float) -> list[Alert]:
    """Active alerts covering a point; [] on any failure (the brief just omits weather)."""
    key = (round(lat, 2), round(lng, 2))
    hit = _cache.get(key)
    now = time.monotonic()
    if hit and now - hit[0] < _TTL_S:
        return hit[1]
    try:
        async with httpx.AsyncClient(timeout=6, headers={"User-Agent": USER_AGENT}) as c:
            r = await c.get(ALERTS_URL, params={"point": f"{key[0]},{key[1]}"})
            r.raise_for_status()
            alerts = parse_alerts(r.json())
    except Exception as e:  # noqa: BLE001 — weather is optional
        log.warning("nws_alerts_failed", error=str(e))
        alerts = []
    if len(_cache) > 1000:
        _cache.clear()
    _cache[key] = (now, alerts)
    return alerts


_RANK = {"Extreme": 0, "Severe": 1, "Moderate": 2, "Minor": 3}


async def alerts_along(points: list[tuple[float, float]], limit: int = 2) -> list[Alert]:
    """Alerts at a few points (deduplicated, most severe first). Minor alerts are dropped."""
    seen: dict[str, Alert] = {}
    for lat, lng in points:
        for a in await alerts_at(lat, lng):
            if a.severity in ("Extreme", "Severe", "Moderate"):
                seen.setdefault(a.id, a)
    return sorted(seen.values(), key=lambda a: _RANK.get(a.severity, 9))[:limit]
