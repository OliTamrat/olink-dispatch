"""Samsara ELD integration.

Samsara targets mid-market and enterprise fleets. Strong real-time API.
API docs: https://developers.samsara.com/

Auth: API token per organization.
Base URL: https://api.samsara.com/

Week 4+ implementation. Stub only.
"""

from typing import Any

from src.integrations.eld.base import EldProvider


class SamsaraProvider(EldProvider):
    def __init__(self, api_token: str) -> None:
        self._token = api_token
        # TODO: build httpx.AsyncClient with Authorization: Bearer {api_token}

    async def get_current_location(self, eld_driver_id: str) -> dict[str, Any]:
        # GET /fleet/drivers/{id}/safety-score  (or /fleet/vehicles/stats for GPS)
        raise NotImplementedError("Samsara integration not yet implemented (Week 4)")

    async def get_hos_status(self, eld_driver_id: str) -> dict[str, Any]:
        # GET /fleet/hos/clocks
        raise NotImplementedError

    async def get_vehicles(self, carrier_id_external: str) -> list[dict[str, Any]]:
        # GET /fleet/vehicles
        raise NotImplementedError

    async def register_webhook(self, event_types: list[str], endpoint_url: str) -> str:
        # POST /webhooks
        raise NotImplementedError
