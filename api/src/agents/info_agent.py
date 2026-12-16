"""InfoAgent — handles info_request, check_call, document_request intents.

Pulls data exclusively from DB tools. Never invents values.
Passes structured data to ReplyComposerAgent for drafting.

Sensitivity tiering (Phase 1 trust hardening):
  - public:      company name, MC, DOT, address, contact_email, contact_phone
  - restricted:  insurance_cert_url (only for verified brokers)
  - never_auto:  w9_url, EIN, banking info (ALWAYS routes to approval regardless)

An insurance certificate whose policy end date (carrier.insurance_expiry) has
passed is never sent on its own: a document request goes to Approvals with the
date named, and other replies leave the certificate out.
"""

import logging
import re
import uuid
from dataclasses import dataclass
from datetime import date
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.db.models import Carrier, Driver, Load, Truck
from src.tools.carrier import get_carrier_packet
from src.tools.load import get_recent_loads
from src.utils.time import utcnow

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Sensitivity tiers
# ---------------------------------------------------------------------------

# Fields safe to share with any broker
PUBLIC_FIELDS = {"name", "mc_number", "dot_number", "address", "contact_email", "contact_phone"}

# Fields only shared with verified brokers
RESTRICTED_FIELDS = {"insurance_cert_url"}

# Fields that NEVER go out via auto-reply — always require human approval
NEVER_AUTO_FIELDS = {"w9_url", "ein"}

# Keywords in email body that indicate the sender is requesting never_auto data
NEVER_AUTO_KEYWORDS = [
    r"\bw[\-\s]?9\b",
    r"\bein\b",
    r"\btax\s*id\b",
    r"\btax\s*identification\b",
    r"\bbanking\b",
    r"\bbank\s*account\b",
    r"\brouting\s*number\b",
    r"\baccount\s*number\b",
    r"\bacht?\b",
    r"\bdirect\s*deposit\b",
]


@dataclass
class GatherResult:
    """Result from a gather_*_data function."""

    data: dict[str, Any]
    force_approval: bool  # True if never_auto fields were requested
    force_approval_reason: str


def _detect_sensitive_request(email_body: str) -> bool:
    """Check if the email body contains keywords requesting never_auto data."""
    body_lower = email_body.lower()
    for pattern in NEVER_AUTO_KEYWORDS:
        if re.search(pattern, body_lower):
            return True
    return False


def _insurance_lapsed(packet: dict[str, Any], today: date | None = None) -> date | None:
    """The policy end date when it has already passed, else None.

    Compared with today's UTC date, which turns over in the US evening, so the
    certificate is held back a few hours early rather than sent a day late.
    """
    expiry = packet.get("insurance_expiry")
    if not isinstance(expiry, date):
        return None
    return expiry if expiry < (today or utcnow().date()) else None


def _lapsed_reason(expiry: date) -> str:
    return (
        f"Insurance on file ran out on {expiry:%B} {expiry.day}, {expiry.year}. "
        "Check the certificate before any paperwork goes out."
    )


def _filter_carrier_packet(
    packet: dict[str, Any],
    broker_tier: str,
) -> dict[str, Any]:
    """Filter carrier packet based on broker verification tier.

    Args:
        packet: Full carrier packet from get_carrier_packet().
        broker_tier: 'verified', 'unverified', or 'pending'.

    Returns:
        Filtered packet with only the fields appropriate for the tier.
    """
    # Always include public fields
    allowed_fields = set(PUBLIC_FIELDS)

    if broker_tier == "verified":
        allowed_fields |= RESTRICTED_FIELDS

    # Never include never_auto fields in any auto-reply
    allowed_fields -= NEVER_AUTO_FIELDS
    # Never send a certificate for a policy that has run out
    if _insurance_lapsed(packet):
        allowed_fields -= RESTRICTED_FIELDS

    return {k: v for k, v in packet.items() if k in allowed_fields}


async def _get_available_trucks(
    db: AsyncSession, carrier_id: str
) -> list[dict[str, Any]]:
    """Return trucks with no driver currently assigned (proxy for available)."""
    result = await db.execute(
        select(Truck).where(
            Truck.carrier_id == uuid.UUID(carrier_id),  # type: ignore[arg-type]
            Truck.current_driver_id.is_(None),
            Truck.archived_at.is_(None),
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
    broker_tier: str = "unverified",
    email_body: str = "",
) -> GatherResult:
    """Gather carrier packet + available trucks for an info_request reply.

    Args:
        db: Async database session.
        carrier_id: UUID string of the carrier.
        broker_tier: 'verified', 'unverified', or 'pending'.
        email_body: The inbound email body text (for sensitive keyword detection).
    """
    # Check for never_auto keywords in the email body
    force_approval = _detect_sensitive_request(email_body)
    force_reason = ""
    if force_approval:
        force_reason = "Email requests sensitive data (W9/EIN/banking) — requires manual approval"

    carrier_packet = await get_carrier_packet(db, carrier_id)
    filtered_packet = _filter_carrier_packet(carrier_packet, broker_tier)
    available_trucks = await _get_available_trucks(db, carrier_id)

    logger.info(
        "info_request_data_gathered",
        extra={
            "carrier_id": carrier_id,
            "available_trucks": len(available_trucks),
            "broker_tier": broker_tier,
            "force_approval": force_approval,
        },
    )
    return GatherResult(
        data={
            "intent": "info_request",
            "carrier": filtered_packet,
            "available_trucks": available_trucks,
        },
        force_approval=force_approval,
        force_approval_reason=force_reason,
    )


async def gather_check_call_data(
    db: AsyncSession,
    carrier_id: str,
    load_number: str | None = None,
    broker_tier: str = "unverified",
    email_body: str = "",
) -> GatherResult:
    """Gather active load status for a check_call reply."""
    force_approval = _detect_sensitive_request(email_body)
    force_reason = ""
    if force_approval:
        force_reason = "Email requests sensitive data (W9/EIN/banking) — requires manual approval"

    carrier_packet = await get_carrier_packet(db, carrier_id)
    filtered_packet = _filter_carrier_packet(carrier_packet, broker_tier)
    load_status = await _get_active_load_for_thread(db, carrier_id, load_number)

    logger.info(
        "check_call_data_gathered",
        extra={"carrier_id": carrier_id, "load_number": load_number, "broker_tier": broker_tier},
    )
    return GatherResult(
        data={
            "intent": "check_call",
            "carrier": filtered_packet,
            "load": load_status,
        },
        force_approval=force_approval,
        force_approval_reason=force_reason,
    )


async def gather_document_request_data(
    db: AsyncSession,
    carrier_id: str,
    broker_tier: str = "unverified",
    email_body: str = "",
) -> GatherResult:
    """Gather document URLs (insurance cert, W9) for a document_request reply.

    W9 is NEVER included in auto-replies — always forces approval queue.
    Insurance cert is only included for verified brokers.
    """
    force_approval = _detect_sensitive_request(email_body)
    force_reason = ""
    if force_approval:
        force_reason = "Email requests sensitive data (W9/EIN/banking) — requires manual approval"

    carrier_packet = await get_carrier_packet(db, carrier_id)
    filtered_packet = _filter_carrier_packet(carrier_packet, broker_tier)
    lapsed = _insurance_lapsed(carrier_packet)
    if lapsed and not force_approval:
        force_approval = True
        force_reason = _lapsed_reason(lapsed)

    logger.info(
        "document_request_data_gathered",
        extra={"carrier_id": carrier_id, "broker_tier": broker_tier},
    )
    return GatherResult(
        data={
            "intent": "document_request",
            "carrier": filtered_packet,
        },
        force_approval=force_approval,
        force_approval_reason=force_reason,
    )
