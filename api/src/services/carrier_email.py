"""One dispatch mailbox address belongs to one carrier.

Gmail's push notifications name only the mailbox address, so the webhook finds
the carrier by `carriers.email_address`. Two carriers on one address would make
that lookup ambiguous: the inbox of one could be read for the other, or neither
would be read at all. Every place that sets the address checks here first.
Addresses are compared without regard to case or surrounding spaces.
"""

import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.db.models import Carrier

ADDRESS_IN_USE = (
    "This email address is already connected to another carrier in Dispatch. "
    "Use a different dispatch address, or contact support if it is yours."
)


def normalize_address(address: str | None) -> str:
    return (address or "").strip().lower()


async def address_taken(
    db: AsyncSession, address: str | None, except_carrier: uuid.UUID | None = None
) -> bool:
    """True when another carrier already uses this dispatch address."""
    wanted = normalize_address(address)
    if not wanted:
        return False
    q = select(Carrier.id).where(func.lower(func.trim(Carrier.email_address)) == wanted)
    if except_carrier is not None:
        q = q.where(Carrier.id != except_carrier)
    return (await db.execute(q.limit(1))).first() is not None
