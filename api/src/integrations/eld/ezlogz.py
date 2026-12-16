"""Ezlogz ELD integration.

Ezlogz is an FMCSA-certified ELD provider used by Nehm Trucking.
Developer portal: https://developer.ezlogz.com
API base:         https://api.ezlogz.com/api/external/

Auth (per developer.ezlogz.com/reference/authentication.md):
  TWO headers are required:
    App-Key:      The per-fleet "External Fleet Key" from Ezlogz Dashboard →
                  Settings → Fleet Settings → External Fleet Keys. Each carrier
                  saves its own through POST /operator/eld/connect; it lives in
                  carriers.eld_credentials and is passed in as `app_key`. There
                  is no shared fleet key: a carrier without one is not connected.
    X-Client-Key: An integration credential issued by Ezlogz to companies
                  building on their API (ours, not the carrier's). Must be
                  requested from Ezlogz directly.
                  Set as EZLOGZ_CLIENT_KEY in environment/Secret Manager.

  Action: Email Ezlogz support and ask:
    "We are building a dispatch platform (Olink Dispatch) integrating with
    Ezlogz. We have the External Fleet Key for our carrier but we are getting
    403. Your API docs say an X-Client-Key is also required for integration
    partners. How do we obtain our X-Client-Key?"

Confirmed endpoints (all return JSON, PHP/7.2.33 backend):
  GET /drivers                               — list all fleet drivers
  GET /drivers/{id}                          — single driver
  GET /drivers_location                      — all driver GPS positions
  GET /drivers_location/{id}                 — single driver GPS
  GET /driver_location_history/{id}/{from}/{to} — history
  GET /vehicles                              — fleet vehicles
  GET /vehicle_location                      — all vehicle GPS
  GET /vehicle_location/{id}                 — single vehicle GPS
  GET /hos/{id}                              — Hours of Service
  GET /getDocuments                          — documents
"""

import asyncio
from datetime import datetime
from typing import Any

import httpx
import structlog

from src.config import settings

log = structlog.get_logger()

BASE_URL = "https://api.ezlogz.com/api/external"


def _auth_headers(app_key: str) -> dict[str, str]:
    """Build Ezlogz auth headers.

    Requires two headers per developer.ezlogz.com/reference/authentication.md:
      App-Key      — the carrier's own External Fleet Key (from eld_credentials)
      X-Client-Key — integration partner key issued by Ezlogz (EZLOGZ_CLIENT_KEY)
    """
    headers = {"App-Key": app_key}
    if settings.ezlogz_client_key:
        headers["X-Client-Key"] = settings.ezlogz_client_key
    return headers


def _check_auth_ready(app_key: str) -> None:
    if not app_key:
        raise RuntimeError("This carrier has no Ezlogz fleet key saved")
    if not settings.ezlogz_client_key:
        raise RuntimeError(
            "EZLOGZ_CLIENT_KEY not set — request this from Ezlogz support "
            "as an integration partner credential"
        )


class EzlogzClient:
    """Async HTTP client for the Ezlogz ELD API, for one carrier's fleet.

    `app_key` is that carrier's External Fleet Key. It is required: one fleet's
    key must never be used to read another carrier's drivers.
    """

    def __init__(self, app_key: str) -> None:
        _check_auth_ready(app_key)
        self._client = httpx.AsyncClient(
            base_url=BASE_URL,
            headers={"Accept": "application/json", **_auth_headers(app_key)},
            timeout=15.0,
        )

    async def __aenter__(self) -> "EzlogzClient":
        return self

    async def __aexit__(self, *_: Any) -> None:
        await self._client.aclose()

    async def _get(self, path: str, **params: Any) -> Any:
        res = await self._client.get(path, params=params)
        if res.status_code == 403:
            raise PermissionError(
                "Ezlogz API returned 403 Access Denied. "
                "The carrier's saved key must match the External Fleet Key "
                "shown in Ezlogz Admin → Fleet Settings."
            )
        res.raise_for_status()
        return res.json()

    # ------------------------------------------------------------------ #
    # Drivers                                                              #
    # ------------------------------------------------------------------ #

    async def get_drivers(self) -> list[dict[str, Any]]:
        """List all drivers in the fleet account."""
        data = await self._get("/drivers")
        return data if isinstance(data, list) else data.get("data", [])

    async def get_driver_location(self, ezlogz_driver_id: str) -> dict[str, Any]:
        """Current GPS position for one driver.

        Response shape (expected, pending confirmation):
          {id, lat, lng, speed, heading, timestamp, ...}
        """
        return await self._get(f"/drivers_location/{ezlogz_driver_id}")

    async def get_all_driver_locations(self) -> list[dict[str, Any]]:
        """Current GPS positions for all drivers."""
        data = await self._get("/drivers_location")
        return data if isinstance(data, list) else data.get("data", [])

    async def get_driver_location_history(
        self,
        ezlogz_driver_id: str,
        from_date: str,  # "YYYY-MM-DD"
        to_date: str,
    ) -> list[dict[str, Any]]:
        data = await self._get(f"/driver_location_history/{ezlogz_driver_id}/{from_date}/{to_date}")
        return data if isinstance(data, list) else data.get("data", [])

    async def get_hos(self, ezlogz_driver_id: str) -> dict[str, Any]:
        """Hours of Service status for one driver."""
        return await self._get(f"/hos/{ezlogz_driver_id}")

    # ------------------------------------------------------------------ #
    # Vehicles                                                             #
    # ------------------------------------------------------------------ #

    async def get_vehicles(self, _carrier_id: str = "") -> list[dict[str, Any]]:
        data = await self._get("/vehicles")
        return data if isinstance(data, list) else data.get("data", [])

    async def get_vehicle_location(self, vehicle_id: str) -> dict[str, Any]:
        return await self._get(f"/vehicle_location/{vehicle_id}")

    async def get_all_vehicle_locations(self) -> list[dict[str, Any]]:
        """Current GPS for all vehicles — normalized to internal schema."""
        data = await self._get("/vehicle_location")
        raw_list = data if isinstance(data, list) else data.get("data", [])
        return [parse_location(r) for r in raw_list]

    async def get_current_location(self, eld_driver_id: str) -> dict[str, Any]:
        """Current GPS for one driver — EldProvider interface."""
        raw = await self._get(f"/drivers_location/{eld_driver_id}")
        return parse_location(raw if isinstance(raw, dict) else {})

    async def get_hos_status(self, eld_driver_id: str) -> dict[str, Any]:
        """HOS status for one driver — EldProvider interface."""
        raw = await self._get(f"/hos/{eld_driver_id}")
        return parse_hos(raw if isinstance(raw, dict) else {})

    async def get_all_hos_clocks(self) -> list[dict[str, Any]]:
        """HOS for all drivers — fetches per-driver (Ezlogz has no bulk HOS)."""
        drivers = await self.get_drivers()
        results = []
        for d in drivers:
            did = str(d.get("id") or d.get("driver_id") or "")
            if not did:
                continue
            try:
                raw = await self._get(f"/hos/{did}")
                hos = parse_hos(raw if isinstance(raw, dict) else {})
                hos["eld_driver_id"] = did
                hos["driver_name"] = d.get("name", "")
                results.append(hos)
            except Exception:
                continue
        return results

    async def register_webhook(self, event_types: list[str], endpoint_url: str) -> str:
        """Not supported by Ezlogz API — returns empty string."""
        log.warning("ezlogz_webhooks_not_supported")
        return ""


# ------------------------------------------------------------------ #
# Helpers called by the operator API / background jobs               #
# ------------------------------------------------------------------ #


def parse_location(raw: dict[str, Any]) -> dict[str, Any]:
    """Normalize an Ezlogz location dict to our internal schema.

    Ezlogz field names are unconfirmed — update keys once API responds.
    Internal schema: {lat, lng, heading, speed_mph, recorded_at}
    """
    lat = raw.get("lat") or raw.get("latitude") or 0.0
    lng = raw.get("lng") or raw.get("longitude") or raw.get("lon") or 0.0
    heading  = raw.get("heading") or raw.get("direction")
    speed    = raw.get("speed") or raw.get("speed_mph")

    # Ezlogz speed is likely km/h — convert to mph
    speed_mph = float(speed) * 0.621371 if speed else None

    ts_raw = raw.get("timestamp") or raw.get("recorded_at") or raw.get("datetime")
    recorded_at = datetime.fromisoformat(str(ts_raw)) if ts_raw else datetime.utcnow()

    return {
        "lat":         float(lat),
        "lng":         float(lng),
        "heading":     float(heading) if heading is not None else None,
        "speed_mph":   speed_mph,
        "recorded_at": recorded_at,
    }


def parse_hos(raw: dict[str, Any]) -> dict[str, Any]:
    """Normalize Ezlogz HOS response to internal schema.

    Internal schema: {duty_status, drive_remaining_min, shift_remaining_min}
    """
    duty = raw.get("duty_status") or raw.get("status") or "unknown"
    return {
        "duty_status":        str(duty),
        "drive_remaining_min": raw.get("drive_remaining") or raw.get("drive_remaining_min"),
        "shift_remaining_min": raw.get("shift_remaining") or raw.get("shift_remaining_min"),
    }


async def sync_driver_locations(
    db_session: Any, carrier_id: str, app_key: str
) -> int:
    """Pull all driver GPS positions from Ezlogz and write to driver_current_location.

    `app_key` is this carrier's own fleet key (carriers.eld_credentials).

    Called by a background task or cron. Returns number of drivers updated.
    Requires ezlogz_driver_id set on Driver rows (stored in eld_driver_id column).

    TODO: wire this into a /cron/sync-locations endpoint once App-Id auth is resolved.
    """
    from datetime import timezone

    from sqlalchemy import select

    from src.db.models import Driver, DriverCurrentLocation, DriverLocation

    updated = 0
    try:
        async with EzlogzClient(app_key) as ez:
            locations = await ez.get_all_driver_locations()
    except PermissionError as e:
        log.error("ezlogz_sync_auth_failed", error=str(e))
        return 0
    except Exception as e:
        log.error("ezlogz_sync_failed", error=str(e))
        return 0

    # Build a lookup: ezlogz_driver_id → parsed location
    loc_map: dict[str, dict[str, Any]] = {}
    for raw in locations:
        eld_id = str(raw.get("id") or raw.get("driver_id") or "")
        if eld_id:
            loc_map[eld_id] = parse_location(raw)

    from sqlalchemy.ext.asyncio import AsyncSession
    session: AsyncSession = db_session

    result = await session.execute(
        select(Driver)
        .where(Driver.carrier_id == carrier_id)
        .where(Driver.eld_driver_id.isnot(None))
    )
    drivers = result.scalars().all()

    for driver in drivers:
        loc = loc_map.get(str(driver.eld_driver_id))
        if not loc:
            continue

        now = datetime.now(timezone.utc)

        # History
        session.add(DriverLocation(
            driver_id=driver.id,
            lat=loc["lat"], lng=loc["lng"],
            heading=loc["heading"], speed_mph=loc["speed_mph"],
            source="eld",
        ))

        # Upsert current
        cur_result = await session.execute(
            select(DriverCurrentLocation).where(DriverCurrentLocation.driver_id == driver.id)
        )
        cur_loc = cur_result.scalar_one_or_none()
        if cur_loc:
            cur_loc.lat         = loc["lat"]
            cur_loc.lng         = loc["lng"]
            cur_loc.heading     = loc["heading"]
            cur_loc.speed_mph   = loc["speed_mph"]
            cur_loc.source      = "eld"
            cur_loc.recorded_at = loc["recorded_at"]
        else:
            session.add(DriverCurrentLocation(
                driver_id=driver.id,
                carrier_id=carrier_id,
                lat=loc["lat"], lng=loc["lng"],
                heading=loc["heading"], speed_mph=loc["speed_mph"],
                source="eld",
                recorded_at=loc["recorded_at"],
            ))
        updated += 1

    await session.commit()
    log.info("ezlogz_sync_complete", updated=updated)
    return updated
