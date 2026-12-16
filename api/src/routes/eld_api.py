"""ELD (Electronic Logging Device) integration API.

Unified endpoints that work across all ELD providers (Samsara, Motive, Ezlogz).
Carriers configure their ELD provider + credentials; these routes dispatch to the
correct provider client transparently.

Endpoints:
  GET  /operator/eld/providers             — list supported ELD providers
  GET  /operator/eld/status                — connection status for current carrier
  GET  /operator/eld/locations              — real-time GPS for all ELD-tracked vehicles
  GET  /operator/eld/hos                    — HOS clocks for all drivers
  GET  /operator/eld/vehicles               — vehicles registered in ELD system
  GET  /operator/eld/drivers                — drivers registered in ELD system
  GET  /operator/eld/drivers/{id}/location  — single driver location
  GET  /operator/eld/drivers/{id}/hos       — single driver HOS
  POST /operator/eld/connect                — save ELD provider credentials for carrier
  POST /operator/eld/sync                   — trigger manual sync of ELD data
"""

import uuid
from datetime import datetime, timezone
from typing import Any

import structlog
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.deps import CurrentUser
from src.db.models import Carrier, Driver, DriverCurrentLocation, DriverLocation, EldEvent
from src.db.session import get_db
from src.services.encryption import encrypt_json
from src.utils.time import utcnow

log = structlog.get_logger()

router = APIRouter()


# ------------------------------------------------------------------ #
# Schemas                                                              #
# ------------------------------------------------------------------ #


class EldConnectRequest(BaseModel):
    provider: str  # 'samsara' | 'motive' | 'ezlogz'
    api_key: str   # bearer token / API key


class EldProviderInfo(BaseModel):
    id: str
    name: str
    auth_type: str
    setup_url: str
    features: list[str]


SUPPORTED_PROVIDERS: list[dict[str, Any]] = [
    {
        "id": "samsara",
        "name": "Samsara",
        "auth_type": "bearer_token",
        "setup_url": "https://cloud.samsara.com/o/*/settings/api-tokens",
        "features": ["gps", "hos", "fuel", "dvir", "diagnostics", "webhooks"],
    },
    {
        "id": "motive",
        "name": "Motive (KeepTruckin)",
        "auth_type": "bearer_token",
        "setup_url": "https://developer.gomotive.com/",
        "features": ["gps", "hos", "ifta", "fuel", "dvir", "webhooks"],
    },
    {
        "id": "ezlogz",
        "name": "Ezlogz",
        "auth_type": "dual_key",
        "setup_url": "https://developer.ezlogz.com/",
        "features": ["gps", "hos", "vehicles"],
    },
]


# ------------------------------------------------------------------ #
# Provider factory                                                     #
# ------------------------------------------------------------------ #


async def _get_provider(carrier_id: uuid.UUID, db: AsyncSession) -> Any:
    """Resolve the ELD provider client for a carrier.

    Checks carrier.eld_provider field and the corresponding API key
    stored in carrier.eld_credentials (JSONB).
    """
    result = await db.execute(select(Carrier).where(Carrier.id == carrier_id))
    carrier = result.scalar_one_or_none()
    if not carrier:
        raise HTTPException(status_code=404, detail="Carrier not found")

    provider = getattr(carrier, "eld_provider_name", None) or ""
    creds = getattr(carrier, "eld_credentials", None) or {}

    if not provider or not creds:
        raise HTTPException(
            status_code=400,
            detail="No ELD provider configured. Use POST /operator/eld/connect first.",
        )

    api_key = creds.get("api_key", "")
    if not api_key:
        raise HTTPException(status_code=400, detail="ELD API key not configured")

    if provider == "samsara":
        from src.integrations.eld.samsara import SamsaraProvider
        return SamsaraProvider(api_token=api_key)
    elif provider == "motive":
        from src.integrations.eld.motive import MotiveProvider
        return MotiveProvider(api_key=api_key)
    elif provider == "ezlogz":
        from src.integrations.eld.ezlogz import EzlogzClient
        # The carrier's own fleet key. Never a shared one: that would read
        # another fleet's drivers and trucks.
        try:
            return EzlogzClient(app_key=api_key)
        except RuntimeError as e:
            raise HTTPException(status_code=503, detail=str(e)) from None
    else:
        raise HTTPException(status_code=400, detail=f"Unsupported ELD provider: {provider}")


# ------------------------------------------------------------------ #
# Routes                                                               #
# ------------------------------------------------------------------ #


@router.get("/eld/providers", response_model=list[EldProviderInfo])
async def list_providers(
    user: CurrentUser,
) -> list[dict[str, Any]]:
    """List all supported ELD providers and their capabilities."""
    return SUPPORTED_PROVIDERS


@router.get("/eld/status")
async def eld_status(
    user: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Check ELD connection status for the current carrier."""
    current_user, carrier_id = user
    result = await db.execute(select(Carrier).where(Carrier.id == carrier_id))
    carrier = result.scalar_one_or_none()

    provider = getattr(carrier, "eld_provider_name", None) or ""
    creds = getattr(carrier, "eld_credentials", None) or {}
    connected = bool(provider and creds.get("api_key"))

    status_detail: dict[str, Any] = {
        "connected": connected,
        "provider": provider or None,
        "provider_name": next((p["name"] for p in SUPPORTED_PROVIDERS if p["id"] == provider), None),
        "features": next((p["features"] for p in SUPPORTED_PROVIDERS if p["id"] == provider), []),
    }

    if connected:
        try:
            client = await _get_provider(carrier_id, db)
            async with client:
                # Quick health check — try fetching vehicles
                await client.get_vehicles("")
            status_detail["api_healthy"] = True
        except Exception as e:
            status_detail["api_healthy"] = False
            status_detail["error"] = str(e)

    return status_detail


@router.post("/eld/connect")
async def connect_eld(
    body: EldConnectRequest,
    user: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Save ELD provider credentials for the carrier.

    Validates the connection by making a test API call.
    """
    current_user, carrier_id = user

    if body.provider not in [p["id"] for p in SUPPORTED_PROVIDERS]:
        raise HTTPException(status_code=400, detail=f"Unsupported provider: {body.provider}")

    # Test the connection before saving
    try:
        if body.provider == "samsara":
            from src.integrations.eld.samsara import SamsaraProvider
            async with SamsaraProvider(api_token=body.api_key) as client:
                vehicles = await client.get_vehicles("")
                vehicle_count = len(vehicles)

        elif body.provider == "motive":
            from src.integrations.eld.motive import MotiveProvider
            async with MotiveProvider(api_key=body.api_key) as client:
                vehicles = await client.get_vehicles("")
                vehicle_count = len(vehicles)

        else:
            # Ezlogz: the key is saved as this carrier's own fleet key. It is
            # not test-called here because the partner key may not exist yet.
            vehicle_count = 0

    except PermissionError as e:
        raise HTTPException(status_code=401, detail=f"ELD authentication failed: {e}")
    except Exception as e:
        log.error("eld_connect_failed", provider=body.provider, error=str(e))
        raise HTTPException(status_code=400, detail=f"Connection test failed: {e}")

    # Save credentials to carrier record (plaintext + encrypted)
    creds_data = {"api_key": body.api_key, "connected_at": datetime.now(timezone.utc).isoformat()}
    await db.execute(
        update(Carrier)
        .where(Carrier.id == carrier_id)
        .values(
            eld_provider_name=body.provider,
            eld_credentials=creds_data,
            eld_credentials_encrypted=encrypt_json(creds_data),
        )
    )
    await db.commit()

    log.info("eld_connected", carrier_id=str(carrier_id), provider=body.provider, vehicles=vehicle_count)

    return {
        "status": "connected",
        "provider": body.provider,
        "vehicles_found": vehicle_count,
        "message": f"Successfully connected to {body.provider}. Found {vehicle_count} vehicles.",
    }


@router.get("/eld/locations")
async def eld_locations(
    user: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    """Get real-time GPS locations for all ELD-tracked vehicles."""
    _, carrier_id = user
    client = await _get_provider(carrier_id, db)
    async with client:
        return await client.get_all_vehicle_locations()


@router.get("/eld/hos")
async def eld_hos(
    user: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    """Get HOS clocks for all drivers."""
    _, carrier_id = user
    client = await _get_provider(carrier_id, db)
    async with client:
        return await client.get_all_hos_clocks()


@router.get("/eld/vehicles")
async def eld_vehicles(
    user: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    """List all vehicles from the ELD provider."""
    _, carrier_id = user
    client = await _get_provider(carrier_id, db)
    async with client:
        return await client.get_vehicles("")


@router.get("/eld/drivers")
async def eld_drivers(
    user: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    """List all drivers from the ELD provider."""
    _, carrier_id = user
    client = await _get_provider(carrier_id, db)
    async with client:
        return await client.get_drivers()


@router.get("/eld/drivers/{eld_driver_id}/location")
async def eld_driver_location(
    eld_driver_id: str,
    user: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Get current GPS location for a specific driver."""
    _, carrier_id = user
    client = await _get_provider(carrier_id, db)
    async with client:
        return await client.get_current_location(eld_driver_id)


@router.get("/eld/drivers/{eld_driver_id}/hos")
async def eld_driver_hos(
    eld_driver_id: str,
    user: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Get HOS status for a specific driver."""
    _, carrier_id = user
    client = await _get_provider(carrier_id, db)
    async with client:
        return await client.get_hos_status(eld_driver_id)


@router.post("/eld/sync")
async def eld_sync(
    user: CurrentUser,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Trigger a manual sync of ELD data (locations + HOS) into the database.

    This pulls all driver locations and HOS status from the ELD provider
    and writes them to driver_locations / driver_current_location / eld_events.
    """
    _, carrier_id = user
    client = await _get_provider(carrier_id, db)

    updated_locations = 0
    updated_hos = 0

    async with client:
        # --- Sync locations ---
        try:
            locations = await client.get_all_vehicle_locations()
            # Match ELD vehicles to our drivers by eld_driver_id
            result = await db.execute(
                select(Driver)
                .where(Driver.carrier_id == carrier_id)
                .where(Driver.eld_driver_id.isnot(None))
            )
            drivers = result.scalars().all()
            eld_id_to_driver = {str(d.eld_driver_id): d for d in drivers}

            for loc in locations:
                vehicle_id = loc.get("vehicle_id", "")
                # Try matching by vehicle assignment (driver.eld_driver_id could be vehicle or driver ID)
                driver = eld_id_to_driver.get(vehicle_id)
                if not driver:
                    continue

                now = utcnow()
                recorded_at = loc.get("recorded_at") or now

                # Append to location history
                db.add(DriverLocation(
                    driver_id=driver.id,
                    lat=loc.get("lat", 0.0),
                    lng=loc.get("lng", 0.0),
                    heading=loc.get("heading"),
                    speed_mph=loc.get("speed_mph"),
                    source="eld",
                ))

                # Upsert current location
                cur_result = await db.execute(
                    select(DriverCurrentLocation).where(DriverCurrentLocation.driver_id == driver.id)
                )
                cur_loc = cur_result.scalar_one_or_none()
                if cur_loc:
                    cur_loc.lat = loc.get("lat", 0.0)
                    cur_loc.lng = loc.get("lng", 0.0)
                    cur_loc.heading = loc.get("heading")
                    cur_loc.speed_mph = loc.get("speed_mph")
                    cur_loc.source = "eld"
                    cur_loc.recorded_at = recorded_at
                else:
                    db.add(DriverCurrentLocation(
                        driver_id=driver.id,
                        carrier_id=carrier_id,
                        lat=loc.get("lat", 0.0),
                        lng=loc.get("lng", 0.0),
                        heading=loc.get("heading"),
                        speed_mph=loc.get("speed_mph"),
                        source="eld",
                        recorded_at=recorded_at,
                    ))
                updated_locations += 1
        except Exception as e:
            log.error("eld_sync_locations_failed", error=str(e))

        # --- Sync HOS ---
        try:
            hos_list = await client.get_all_hos_clocks()
            result = await db.execute(
                select(Driver)
                .where(Driver.carrier_id == carrier_id)
                .where(Driver.eld_driver_id.isnot(None))
            )
            drivers = result.scalars().all()
            eld_id_to_driver = {str(d.eld_driver_id): d for d in drivers}

            # Determine provider name from carrier
            carrier_result = await db.execute(select(Carrier).where(Carrier.id == carrier_id))
            carrier = carrier_result.scalar_one()
            provider_name = getattr(carrier, "eld_provider_name", "other") or "other"

            for hos in hos_list:
                eld_id = hos.get("eld_driver_id", "")
                driver = eld_id_to_driver.get(eld_id)
                if not driver:
                    continue

                duty_status = hos.get("duty_status", "off_duty")
                db.add(EldEvent(
                    carrier_id=carrier_id,
                    driver_id=driver.id,
                    event_type="duty_status",
                    eld_provider=provider_name,
                    payload={
                        "duty_status": duty_status,
                        "drive_remaining_min": hos.get("drive_remaining_min"),
                        "shift_remaining_min": hos.get("shift_remaining_min"),
                        "cycle_remaining_min": hos.get("cycle_remaining_min"),
                    },
                    event_at=utcnow(),
                ))
                updated_hos += 1
        except Exception as e:
            log.error("eld_sync_hos_failed", error=str(e))

    await db.commit()
    log.info("eld_sync_complete", carrier_id=str(carrier_id), locations=updated_locations, hos=updated_hos)

    return {
        "status": "synced",
        "locations_updated": updated_locations,
        "hos_events_recorded": updated_hos,
    }
