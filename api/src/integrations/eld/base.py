"""Abstract ELD provider interface.

ELD providers (Motive, Samsara) implement this. The dispatch platform
receives HOS events, GPS pings, and DVIR reports through this interface.
"""

from abc import ABC, abstractmethod
from typing import Any


class EldProvider(ABC):
    """Abstract interface for ELD/telematics providers."""

    @abstractmethod
    async def get_current_location(self, eld_driver_id: str) -> dict[str, Any]:
        """Return current GPS position for a driver.

        Returns: {lat, lng, heading, speed_mph, recorded_at}
        """
        ...

    @abstractmethod
    async def get_hos_status(self, eld_driver_id: str) -> dict[str, Any]:
        """Return current Hours of Service status for a driver.

        Returns: {duty_status, drive_remaining_min, shift_remaining_min, cycle_remaining_min}
        """
        ...

    @abstractmethod
    async def get_vehicles(self, carrier_id_external: str) -> list[dict[str, Any]]:
        """List all vehicles registered under a carrier's ELD account."""
        ...

    @abstractmethod
    async def register_webhook(self, event_types: list[str], endpoint_url: str) -> str:
        """Register a webhook for real-time ELD events. Returns webhook ID."""
        ...
