"""Ezlogz ELD integration.

Ezlogz is an FMCSA-certified ELD provider used by small US fleets.
Website: https://ezlogz.com

API status (as of 2026-05-20): NO documented public REST API found.
Before implementing, contact Ezlogz support to confirm:
  - Whether they expose a fleet/GPS API or webhook
  - Authentication method (API key, OAuth, etc.)
  - Rate limits and endpoint structure

If Ezlogz confirms an API, implement against this stub.
If no API available, Nehim Trucking falls back to:
  - Driver PWA (Next.js) for GPS check-ins (primary)
  - Twilio SMS fallback for location updates

Known Ezlogz data we want:
  - Current driver GPS location (lat, lng, speed, heading)
  - HOS status (duty_status, drive_remaining_min)
  - Vehicle list per fleet account

Contact: support@ezlogz.com or their in-app chat.
Ask for: "Fleet API or webhook integration for GPS and HOS data"
"""

from typing import Any

from src.integrations.eld.base import EldProvider


class EzlogzProvider(EldProvider):
    """Ezlogz ELD integration — stub pending API confirmation from Ezlogz."""

    BASE_URL = "https://api.ezlogz.com"  # Unconfirmed — verify with Ezlogz support

    def __init__(self, api_key: str) -> None:
        self._api_key = api_key
        # TODO: build httpx.AsyncClient once API details are confirmed
        # Headers likely: {"Authorization": f"Bearer {api_key}"} or {"X-API-Key": api_key}

    async def get_current_location(self, eld_driver_id: str) -> dict[str, Any]:
        """Return current GPS position for a driver.

        Likely endpoint (unconfirmed): GET /v1/drivers/{eld_driver_id}/location
        Expected response shape: {lat, lng, heading, speed_mph, recorded_at}
        """
        raise NotImplementedError(
            "Ezlogz API not yet confirmed. Contact support@ezlogz.com "
            "to request fleet GPS API access before implementing."
        )

    async def get_hos_status(self, eld_driver_id: str) -> dict[str, Any]:
        """Return HOS status for a driver.

        Likely endpoint (unconfirmed): GET /v1/drivers/{eld_driver_id}/hos
        Expected: {duty_status, drive_remaining_min, shift_remaining_min, cycle_remaining_min}
        """
        raise NotImplementedError("Ezlogz API not yet confirmed.")

    async def get_vehicles(self, carrier_id_external: str) -> list[dict[str, Any]]:
        """List vehicles registered in this Ezlogz fleet account."""
        raise NotImplementedError("Ezlogz API not yet confirmed.")

    async def register_webhook(self, event_types: list[str], endpoint_url: str) -> str:
        """Register webhook for real-time GPS/HOS events. Returns webhook ID."""
        raise NotImplementedError("Ezlogz API not yet confirmed.")
