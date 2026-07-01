"""Samsara ELD integration.

Samsara is the #1 fleet technology provider (G2 Spring 2026).
API docs: https://developers.samsara.com/
Auth: Bearer token (organization-level, self-service from Samsara dashboard)
Base URL: https://api.samsara.com

Key endpoints used:
  GET /fleet/drivers            — list all drivers
  GET /fleet/vehicles/locations — real-time GPS for all vehicles
  GET /fleet/hos/clocks         — current HOS clocks for all drivers
  GET /fleet/vehicles/stats     — vehicle stats (fuel, odometer, engine hours)
  GET /fleet/vehicles           — list all vehicles
  POST /webhooks                — register event webhooks
  GET /fleet/drivers/{id}/hos-clocks — single driver HOS

Rate limits: 200 req/sec global; per-endpoint limits vary.
"""

from datetime import datetime, timezone
from typing import Any

import httpx
import structlog

from src.integrations.eld.base import EldProvider

log = structlog.get_logger()

BASE_URL = "https://api.samsara.com"


class SamsaraProvider(EldProvider):
    """Async client for the Samsara REST API."""

    def __init__(self, api_token: str) -> None:
        self._token = api_token
        self._client = httpx.AsyncClient(
            base_url=BASE_URL,
            headers={
                "Authorization": f"Bearer {api_token}",
                "Accept": "application/json",
            },
            timeout=15.0,
        )

    async def close(self) -> None:
        await self._client.aclose()

    async def __aenter__(self) -> "SamsaraProvider":
        return self

    async def __aexit__(self, *_: Any) -> None:
        await self.close()

    async def _get(self, path: str, **params: Any) -> Any:
        res = await self._client.get(path, params={k: v for k, v in params.items() if v is not None})
        if res.status_code == 401:
            raise PermissionError(
                "Samsara API returned 401 Unauthorized. "
                "Check that the API token is valid and has not been revoked."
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
        """Get current GPS location for a specific driver's vehicle.

        Samsara tracks locations by vehicle, not driver directly.
        We use /fleet/vehicles/locations and filter by the driver assignment.
        For single-driver lookup, use /fleet/drivers/{id} to get assigned vehicle.
        """
        data = await self._get(f"/fleet/drivers/{eld_driver_id}")
        driver_data = data.get("data", {})
        vehicle = driver_data.get("currentVehicle") or {}
        vehicle_id = vehicle.get("id")

        if not vehicle_id:
            return {"lat": 0.0, "lng": 0.0, "heading": None, "speed_mph": None, "recorded_at": None}

        loc_data = await self._get("/fleet/vehicles/locations", vehicleIds=vehicle_id)
        locations = loc_data.get("data", [])
        if not locations:
            return {"lat": 0.0, "lng": 0.0, "heading": None, "speed_mph": None, "recorded_at": None}

        return _parse_vehicle_location(locations[0])

    async def get_hos_status(self, eld_driver_id: str) -> dict[str, Any]:
        """Get current HOS clocks for a driver.

        GET /fleet/drivers/{id}/hos-clocks
        Returns: drive time remaining, shift remaining, cycle remaining.
        """
        data = await self._get(f"/fleet/drivers/{eld_driver_id}/hos-clocks")
        clocks = data.get("data", {}).get("clocks", {})
        current_status = data.get("data", {}).get("currentDutyStatus", {})

        return {
            "duty_status": _normalize_duty_status(current_status.get("dutyStatus", "unknown")),
            "drive_remaining_min": _seconds_to_minutes(clocks.get("driveRemaining", {}).get("timeRemainingMs")),
            "shift_remaining_min": _seconds_to_minutes(clocks.get("shiftRemaining", {}).get("timeRemainingMs")),
            "cycle_remaining_min": _seconds_to_minutes(clocks.get("cycleRemaining", {}).get("timeRemainingMs")),
        }

    async def get_vehicles(self, carrier_id_external: str) -> list[dict[str, Any]]:
        """List all vehicles in the Samsara organization.

        carrier_id_external is not used — Samsara scopes by API token (org-level).
        """
        data = await self._get("/fleet/vehicles")
        vehicles = data.get("data", [])
        return [_parse_vehicle(v) for v in vehicles]

    async def register_webhook(self, event_types: list[str], endpoint_url: str) -> str:
        """Register a webhook for real-time ELD events.

        POST /webhooks
        Samsara event types: HosClockChange, HosViolation, VehicleLocation, etc.
        """
        payload = {
            "name": "Olink Dispatch ELD Events",
            "url": endpoint_url,
            "eventTypes": event_types,
        }
        data = await self._post("/webhooks", json=payload)
        webhook_id = data.get("data", {}).get("id", "")
        log.info("samsara_webhook_registered", webhook_id=webhook_id, event_types=event_types)
        return str(webhook_id)

    # ------------------------------------------------------------------ #
    # Extended methods (beyond base interface)                             #
    # ------------------------------------------------------------------ #

    async def get_all_vehicle_locations(self) -> list[dict[str, Any]]:
        """Get real-time GPS locations for all vehicles."""
        data = await self._get("/fleet/vehicles/locations")
        return [_parse_vehicle_location(v) for v in data.get("data", [])]

    async def get_all_hos_clocks(self) -> list[dict[str, Any]]:
        """Get HOS clocks for all drivers in the organization."""
        data = await self._get("/fleet/hos/clocks")
        results = []
        for entry in data.get("data", []):
            driver = entry.get("driver", {})
            clocks = entry.get("clocks", {})
            current_status = entry.get("currentDutyStatus", {})
            results.append({
                "eld_driver_id": str(driver.get("id", "")),
                "driver_name": driver.get("name", ""),
                "duty_status": _normalize_duty_status(current_status.get("dutyStatus", "unknown")),
                "drive_remaining_min": _seconds_to_minutes(clocks.get("driveRemaining", {}).get("timeRemainingMs")),
                "shift_remaining_min": _seconds_to_minutes(clocks.get("shiftRemaining", {}).get("timeRemainingMs")),
                "cycle_remaining_min": _seconds_to_minutes(clocks.get("cycleRemaining", {}).get("timeRemainingMs")),
            })
        return results

    async def get_vehicle_stats(self, vehicle_ids: list[str] | None = None) -> list[dict[str, Any]]:
        """Get vehicle stats: fuel level, odometer, engine hours.

        GET /fleet/vehicles/stats?types=engineStates,fuelPercents,obdOdometerMeters
        """
        params: dict[str, Any] = {"types": "engineStates,fuelPercents,obdOdometerMeters"}
        if vehicle_ids:
            params["vehicleIds"] = ",".join(vehicle_ids)

        data = await self._get("/fleet/vehicles/stats", **params)
        results = []
        for v in data.get("data", []):
            fuel = v.get("fuelPercents", [{}])
            odo = v.get("obdOdometerMeters", [{}])
            eng = v.get("engineStates", [{}])
            results.append({
                "vehicle_id": str(v.get("id", "")),
                "vehicle_name": v.get("name", ""),
                "fuel_percent": fuel[0].get("value") if fuel else None,
                "odometer_miles": _meters_to_miles(odo[0].get("value")) if odo else None,
                "engine_running": eng[0].get("value") == "On" if eng else None,
            })
        return results

    async def get_drivers(self) -> list[dict[str, Any]]:
        """List all drivers in the Samsara organization."""
        data = await self._get("/fleet/drivers")
        return [
            {
                "eld_driver_id": str(d.get("id", "")),
                "name": d.get("name", ""),
                "username": d.get("username"),
                "phone": d.get("phone"),
                "license_number": d.get("licenseNumber"),
                "license_state": d.get("licenseState"),
                "eld_status": d.get("eldSettings", {}).get("rulesets", [{}])[0].get("cycle", "") if d.get("eldSettings") else None,
                "current_vehicle_id": str(d.get("currentVehicle", {}).get("id", "")) if d.get("currentVehicle") else None,
            }
            for d in data.get("data", [])
        ]


# ------------------------------------------------------------------ #
# Helpers                                                              #
# ------------------------------------------------------------------ #


def _parse_vehicle_location(raw: dict[str, Any]) -> dict[str, Any]:
    """Normalize Samsara vehicle location to internal schema."""
    loc = raw.get("location", {})
    return {
        "lat": loc.get("latitude", 0.0),
        "lng": loc.get("longitude", 0.0),
        "heading": loc.get("heading"),
        "speed_mph": loc.get("speedMilesPerHour"),
        "recorded_at": _parse_timestamp(loc.get("time")),
        "vehicle_id": str(raw.get("id", "")),
        "vehicle_name": raw.get("name", ""),
    }


def _parse_vehicle(raw: dict[str, Any]) -> dict[str, Any]:
    """Normalize Samsara vehicle to internal schema."""
    return {
        "vehicle_id": str(raw.get("id", "")),
        "name": raw.get("name", ""),
        "vin": raw.get("vin"),
        "make": raw.get("make"),
        "model": raw.get("model"),
        "year": raw.get("year"),
        "license_plate": raw.get("licensePlate"),
        "eld_device_serial": raw.get("serial"),
    }


def _normalize_duty_status(status: str) -> str:
    """Map Samsara duty status to our internal enum."""
    mapping = {
        "off_duty": "off_duty",
        "offDuty": "off_duty",
        "sleeper": "sleeper",
        "sleeperBerth": "sleeper",
        "driving": "driving",
        "on_duty": "on_duty",
        "onDuty": "on_duty",
        "on_duty_not_driving": "on_duty",
        "yardMoves": "ym",
        "personalConveyance": "pc",
    }
    return mapping.get(status, status)


def _seconds_to_minutes(ms: int | None) -> int | None:
    """Convert milliseconds to minutes."""
    if ms is None:
        return None
    return max(0, int(ms / 60_000))


def _meters_to_miles(meters: float | None) -> float | None:
    if meters is None:
        return None
    return round(meters * 0.000621371, 1)


def _parse_timestamp(ts: str | None) -> datetime | None:
    if not ts:
        return None
    try:
        return datetime.fromisoformat(ts.replace("Z", "+00:00"))
    except (ValueError, AttributeError):
        return datetime.now(timezone.utc)
