"""Tool: get_carrier_packet — returns public carrier info for broker replies."""

from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.db.models import Carrier


async def get_carrier_packet(db: AsyncSession, carrier_id: str) -> dict[str, Any]:
    """Return MC, DOT, EIN, address, contact, insurance URL, W9 URL for a carrier.

    Only returns fields safe to share with brokers (no gmail_oauth, no EIN in some contexts).
    """
    result = await db.execute(select(Carrier).where(Carrier.id == carrier_id))  # type: ignore[arg-type]
    carrier = result.scalar_one_or_none()
    if carrier is None:
        return {}
    return {
        "name": carrier.name,
        "mc_number": carrier.mc_number,
        "dot_number": carrier.dot_number,
        "address": carrier.address,
        "contact_email": carrier.contact_email,
        "contact_phone": carrier.contact_phone,
        "insurance_cert_url": carrier.insurance_cert_url,
        # Internal: never sent (not in any sharing tier); lets the reply hold
        # back a certificate whose policy has run out.
        "insurance_expiry": carrier.insurance_expiry,
        "w9_url": carrier.w9_url,
    }
