"""InfoAgent — handles info_request, check_call, document_request intents.

Pulls data exclusively from DB tools. Never invents values.
Passes structured data to ReplyComposerAgent for drafting.
"""

import logging
import uuid
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.db.models import Carrier, Driver, Load, Truck
from src.tools.carrier import get_carrier_packet
from src.tools.load import get_recent_loads

logger = logging.getLogger(__name__)


async def _get_available_trucks(
    db: AsyncSession, carrier_id: str
) -> list[dict[str, Any]]:
    """Return trucks with no driver currently assigned (proxy for available)."""
    result = await db.execute(
        select(Truck).where(
            Truck.carrier_id == uuid.UUID(carrier_id),  # type: ignore[arg-type]
            Truck.current_driver_id.is_(None),
        )
    )
    trucks = result.scalars().all()
    return [
        {
            "unit_number": t.unit_number,
            "trailer_type": t.trailer_type,
            "trailer_tag": t.trailer_tag,
            "plate_state": t.plate_state,
        }
        for t in trucks
    ]


async def _get_active_load_for_thread(
    db: AsyncSession, carrier_id: str, load_number: str | None
) -> dict[str, Any]:
    """Return active load status, optionally filtered by load_number."""
    stmt = (
        select(Load)
        .where(
            Load.carrier_id == uuid.UUID(carrier_id),  # type: ignore[arg-type]
            Load.status.in_(["assigned", "in_transit", "picked_up"]),
        )
        .order_by(Load.created_at.desc())
        .limit(1)
    )
    if load_number:
        stmt = stmt.where(Load.load_number == load_number)

    result = await db.execute(stmt)
    load = result.scalar_one_or_none()
    if not load:
        return {}

    driver: Driver | None = None
    if load.assigned_driver_id:
        dr = await db.execute(
            select(Driver).where(Driver.id == load.assigned_driver_id)
        )
        driver = dr.scalar_one_or_none()

    return {
        "load_number": load.load_number,
        "status": load.status,
        "pickup_location": load.pickup_location,
        "delivery_location": load.delivery_location,
        "pickup_time": load.pickup_time.isoformat() if load.pickup_time else None,
        "delivery_time": load.delivery_time.isoformat() if load.delivery_time else None,
        "driver_name": driver.full_name if driver else None,
        "driver_phone": driver.phone if driver else None,
    }


async def gather_info_request_data(
    db: AsyncSession,
    carrier_id: str,
) -> dict[str, Any]:
    """Gather carrier packet + available trucks for an info_request reply."""
    carrier_packet = await get_carrier_packet(db, carrier_id)
    available_trucks = await _get_available_trucks(db, carrier_id)

    logger.info(
        "info_request_data_gathered",
        extra={
            "carrier_id": carrier_id,
            "available_trucks": len(available_trucks),
        },
    )
    return {
        "intent": "info_request",
        "carrier": carrier_packet,
        "available_trucks": available_trucks,
    }


async def gather_check_call_data(
    db: AsyncSession,
    carrier_id: str,
    load_number: str | None = None,
) -> dict[str, Any]:
    """Gather active load status for a check_call reply."""
    carrier_packet = await get_carrier_packet(db, carrier_id)
    load_status = await _get_active_load_for_thread(db, carrier_id, load_number)

    logger.info(
        "check_call_data_gathered",
        extra={"carrier_id": carrier_id, "load_number": load_number},
    )
    return {
        "intent": "check_call",
        "carrier": carrier_packet,
        "load": load_status,
    }


async def gather_document_request_data(
    db: AsyncSession,
    carrier_id: str,
) -> dict[str, Any]:
    """Gather document URLs (insurance cert, W9) for a document_request reply."""
    carrier_packet = await get_carrier_packet(db, carrier_id)

    logger.info(
        "document_request_data_gathered",
        extra={"carrier_id": carrier_id},
    )
    return {
        "intent": "document_request",
        "carrier": {
            "name": carrier_packet.get("name"),
            "mc_number": carrier_packet.get("mc_number"),
            "insurance_cert_url": carrier_packet.get("insurance_cert_url"),
            "w9_url": carrier_packet.get("w9_url"),
        },
    }
