"""Motive (formerly KeepTruckin) ELD integration.

Motive is the largest ELD provider for small/medium US fleets.
API docs: https://developer.gomotive.com/

Auth: API key per carrier (carriers generate a key in Motive fleet settings)
Base URL: https://api.gomotive.com/v1/

Week 4+ implementation. Stub only.
"""

from typing import Any

from src.integrations.eld.base import EldProvider


class MotiveProvider(EldProvider):
    def __init__(self, api_key: str) -> None:
        self._api_key = api_key
        # TODO: build httpx.AsyncClient with Authorization: Token {api_key}

    async def get_current_location(self, eld_driver_id: str) -> dict[str, Any]:
        # GET /vehicle_locations?driver_id={eld_driver_id}
        raise NotImplementedError("Motive integration not yet implemented (Week 4)")

    async def get_hos_status(self, eld_driver_id: str) -> dict[str, Any]:
        # GET /hours_of_service/{eld_driver_id}
        raise NotImplementedError

    async def get_vehicles(self, carrier_id_external: str) -> list[dict[str, Any]]:
        # GET /vehicles
        raise NotImplementedError

    async def register_webhook(self, event_types: list[str], endpoint_url: str) -> str:
        # POST /webhooks
        raise NotImplementedError
