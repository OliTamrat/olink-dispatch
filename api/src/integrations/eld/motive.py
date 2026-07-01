"""Motive (formerly KeepTruckin) ELD integration.

Motive is the #2 ELD provider for US fleets, strong in small/mid-market.
API docs: https://developer.gomotive.com/
Auth: OAuth 2.0 with scoped access tokens (self-serve developer portal signup)
Base URL: https://api.gomotive.com/v1

Key endpoints used:
  GET /users                    — list all drivers
  GET /users/{id}               — single driver
  GET /vehicle_locations        — real-time GPS for all vehicles
  GET /hos_clocks               — current HOS clocks for all drivers
  GET /vehicles                 — list all vehicles
  GET /ifta_trips               — IFTA trip data per vehicle
  POST /webhooks                — register event webhooks

Auth header: Authorization: Bearer {access_token}
Motive uses OAuth 2.0 — carriers authorize via OAuth flow, we store the access token.
For direct API key mode: Authorization: Bearer {api_key} (carrier generates in fleet settings).

Rate limits: Set at Motive's discretion, 429 with Retry-After header.
"""

from datetime import datetime, timezone
from typing import Any

import httpx
import structlog

from src.integrations.eld.base import EldProvider

log = structlog.get_logger()

BASE_URL = "https://api.gomotive.com/v1"


class MotiveProvider(EldProvider):
    """Async client for the Motive (KeepTruckin) REST API."""

    def __init__(self, api_key: str) -> None:
        self._api_key = api_key
        self._client = httpx.AsyncClient(
            base_url=BASE_URL,
            headers={
                "Authorization": f"Bearer {api_key}",
                "Accept": "application/json",
            },
            timeout=15.0,
        )

    async def close(self) -> None:
        await self._client.aclose()

    async def __aenter__(self) -> "MotiveProvider":
        return self

    async def __aexit__(self, *_: Any) -> None:
        await self.close()

    async def _get(self, path: str, **params: Any) -> Any:
        res = await self._client.get(path, params={k: v for k, v in params.items() if v is not None})
        if res.status_code == 401:
            raise PermissionError(
                "Motive API returned 401 Unauthorized. "
                "Check that the API key/token is valid and has not expired."
            )
        if res.status_code == 429:
            retry_after = res.headers.get("Retry-After", "60")
            log.warning("motive_rate_limited", retry_after=retry_after)
            raise httpx.HTTPStatusError(
                f"Rate limited. Retry after {retry_after}s",
                request=res.request,
                response=res,
            )
        res.raise_for_status()
        return res.json()

    async def _post(self, path: str, json: dict[str, Any]) -> Any:
        res = await self._client.post(path, json=json)
        res.raise_for_status()
        return res.json()

    # ------------------------------------------------------------------ #
    # EldProvider interface                                                #
    # ------------------------------------------------------------------ #

    async def get_current_location(self, eld_driver_id: str) -> dict[str, Any]:
        """Get current GPS location for a driver's vehicle.

        Motive tracks by vehicle — we look up the driver's current vehicle
        then fetch its location.
        """
        data = await self._get("/vehicle_locations", driver_ids=eld_driver_id, per_page=1)
        locations = data.get("vehicle_locations", [])
        if not locations:
            return {"lat": 0.0, "lng": 0.0, "heading": None, "speed_mph": None, "recorded_at": None}

        return _parse_vehicle_location(locations[0].get("vehicle_location", locations[0]))

    async def get_hos_status(self, eld_driver_id: str) -> dict[str, Any]:
        """Get current HOS clocks for a specific driver.

        GET /hos_clocks?driver_ids={id}
        """
        data = await self._get("/hos_clocks", driver_ids=eld_driver_id)
        clocks = data.get("hos_clocks", [])
        if not clocks:
            return {
                "duty_status": "unknown",
                "drive_remaining_min": None,
                "shift_remaining_min": None,
                "cycle_remaining_min": None,
            }

        clock = clocks[0].get("hos_clock", clocks[0])
        return _parse_hos_clock(clock)

    async def get_vehicles(self, carrier_id_external: str) -> list[dict[str, Any]]:
        """List all vehicles. Motive scopes by API token (carrier-level).

        carrier_id_external is not used — Motive uses the bearer token scope.
        """
        vehicles = []
        page = 1
        while True:
            data = await self._get("/vehicles", page_no=page, per_page=100)
            batch = data.get("vehicles", [])
            if not batch:
                break
            for v in batch:
                veh = v.get("vehicle", v)
                vehicles.append(_parse_vehicle(veh))
            pagination = data.get("pagination", {})
            if not pagination.get("next"):
                break
            page += 1
        return vehicles

    async def register_webhook(self, event_types: list[str], endpoint_url: str) -> str:
        """Register a webhook for ELD events.

        POST /webhooks
        Motive event types: vehicle.location_update, hos.violation, hos.duty_status_change, etc.
        """
        payload = {
            "webhook": {
                "url": endpoint_url,
                "event_types": event_types,
                "secret": "",  # Motive generates if empty
            }
        }
        data = await self._post("/webhooks", json=payload)
        webhook_id = str(data.get("webhook", {}).get("id", ""))
        log.info("motive_webhook_registered", webhook_id=webhook_id, event_types=event_types)
        return webhook_id

    # ------------------------------------------------------------------ #
    # Extended methods (beyond base interface)                             #
    # ------------------------------------------------------------------ #

    async def get_all_vehicle_locations(self) -> list[dict[str, Any]]:
        """Get real-time GPS locations for all vehicles."""
        data = await self._get("/vehicle_locations", per_page=100)
        locations = data.get("vehicle_locations", [])
        return [_parse_vehicle_location(l.get("vehicle_location", l)) for l in locations]

    async def get_all_hos_clocks(self) -> list[dict[str, Any]]:
        """Get HOS clocks for all drivers."""
        data = await self._get("/hos_clocks", per_page=100)
        clocks = data.get("hos_clocks", [])
        return [_parse_hos_clock(c.get("hos_clock", c)) for c in clocks]

    async def get_drivers(self) -> list[dict[str, Any]]:
        """List all drivers (users with driver role)."""
        drivers = []
        page = 1
        while True:
            data = await self._get("/users", role="driver", page_no=page, per_page=100)
            batch = data.get("users", [])
            if not batch:
                break
            for d in batch:
                user = d.get("user", d)
                drivers.append({
                    "eld_driver_id": str(user.get("id", "")),
                    "name": f"{user.get('first_name', '')} {user.get('last_name', '')}".strip(),
                    "email": user.get("email"),
                    "phone": user.get("phone"),
                    "driver_license_number": user.get("driver_license_number"),
                    "driver_license_state": user.get("driver_license_state"),
                    "status": user.get("status"),
                    "current_vehicle_id": str(user.get("current_vehicle", {}).get("id", "")) if user.get("current_vehicle") else None,
                })
            pagination = data.get("pagination", {})
            if not pagination.get("next"):
                break
            page += 1
        return drivers

    async def get_ifta_trips(
        self,
        start_date: str,
        end_date: str,
        vehicle_ids: list[str] | None = None,
    ) -> list[dict[str, Any]]:
        """Get IFTA trip data for fuel tax reporting.

        GET /ifta_trips?start_date=YYYY-MM-DD&end_date=YYYY-MM-DD
        Returns per-state mileage and fuel data.
        """
        params: dict[str, Any] = {
            "start_date": start_date,
            "end_date": end_date,
            "per_page": 100,
        }
        if vehicle_ids:
            params["vehicle_ids"] = ",".join(vehicle_ids)

        data = await self._get("/ifta_trips", **params)
        trips = data.get("ifta_trips", [])
        return [
            {
                "vehicle_id": str(t.get("vehicle", {}).get("id", "")),
                "vehicle_name": t.get("vehicle", {}).get("number", ""),
                "jurisdiction": t.get("jurisdiction", ""),
                "miles": t.get("distance"),
                "fuel_gallons": t.get("fuel_consumption"),
                "start_date": t.get("start_date"),
                "end_date": t.get("end_date"),
            }
            for t in trips
        ]

    async def get_vehicle_stats(self) -> list[dict[str, Any]]:
        """Get vehicle diagnostics — fuel level, odometer, engine hours."""
        data = await self._get("/vehicles", per_page=100)
        vehicles = data.get("vehicles", [])
        results = []
        for v in vehicles:
            veh = v.get("vehicle", v)
            metric = veh.get("current_metric", {}) or {}
            results.append({
                "vehicle_id": str(veh.get("id", "")),
                "vehicle_name": veh.get("number", ""),
                "fuel_percent": metric.get("fuel_remaining_percentage"),
                "odometer_miles": metric.get("odometer"),
                "engine_hours": metric.get("engine_hours"),
            })
        return results


# ------------------------------------------------------------------ #
# Helpers                                                              #
# ------------------------------------------------------------------ #


def _parse_vehicle_location(raw: dict[str, Any]) -> dict[str, Any]:
    """Normalize Motive vehicle location to internal schema."""
    return {
        "lat": raw.get("lat") or raw.get("latitude", 0.0),
        "lng": raw.get("lon") or raw.get("longitude", 0.0),
        "heading": raw.get("bearing") or raw.get("heading"),
        "speed_mph": raw.get("speed"),
        "recorded_at": _parse_timestamp(raw.get("located_at") or raw.get("time")),
        "vehicle_id": str(raw.get("vehicle", {}).get("id", "") if isinstance(raw.get("vehicle"), dict) else raw.get("vehicle_id", "")),
        "vehicle_name": raw.get("vehicle", {}).get("number", "") if isinstance(raw.get("vehicle"), dict) else "",
    }


def _parse_vehicle(raw: dict[str, Any]) -> dict[str, Any]:
    """Normalize Motive vehicle to internal schema."""
    return {
        "vehicle_id": str(raw.get("id", "")),
        "name": raw.get("number") or raw.get("name", ""),
        "vin": raw.get("vin"),
        "make": raw.get("make"),
        "model": raw.get("model"),
        "year": raw.get("year"),
        "license_plate": raw.get("license_plate_number"),
        "eld_device_serial": raw.get("eld_device", {}).get("serial", "") if raw.get("eld_device") else None,
    }


def _parse_hos_clock(clock: dict[str, Any]) -> dict[str, Any]:
    """Normalize Motive HOS clock to internal schema."""
    driver = clock.get("driver", {})
    return {
        "eld_driver_id": str(driver.get("id", "")) if driver else "",
        "driver_name": f"{driver.get('first_name', '')} {driver.get('last_name', '')}".strip() if driver else "",
        "duty_status": _normalize_duty_status(clock.get("duty_status", "unknown")),
        "drive_remaining_min": _seconds_to_minutes(clock.get("drive_remaining")),
        "shift_remaining_min": _seconds_to_minutes(clock.get("shift_remaining")),
        "cycle_remaining_min": _seconds_to_minutes(clock.get("cycle_remaining")),
    }


def _normalize_duty_status(status: str) -> str:
    """Map Motive duty status to our internal enum."""
    mapping = {
        "off_duty": "off_duty",
        "off": "off_duty",
        "sleeper": "sleeper",
        "sb": "sleeper",
        "sleeper_berth": "sleeper",
        "driving": "driving",
        "dr": "driving",
        "on_duty": "on_duty",
        "on": "on_duty",
        "on_duty_not_driving": "on_duty",
        "yard_moves": "ym",
        "ym": "ym",
        "personal_conveyance": "pc",
        "pc": "pc",
    }
    return mapping.get(status, status)


def _seconds_to_minutes(seconds: int | float | None) -> int | None:
    """Convert seconds to minutes."""
    if seconds is None:
        return None
    return max(0, int(float(seconds) / 60))


def _parse_timestamp(ts: str | None) -> datetime | None:
    if not ts:
        return None
    try:
        return datetime.fromisoformat(ts.replace("Z", "+00:00"))
    except (ValueError, AttributeError):
        return datetime.now(timezone.utc)
