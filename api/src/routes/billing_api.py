"""Public billing metadata — pricing catalog for the marketing/register UI.

Unauthenticated on purpose: the pricing table and the plan picker on the signup
page need it before a user has an account. Amounts are display-only; the real
charge is defined by the Stripe Price objects.
"""

from typing import Any

from fastapi import APIRouter

from src.integrations import stripe_client
from src.services.plans import all_plans

router = APIRouter()


@router.get("/plans")
async def list_plans() -> dict[str, Any]:
    """Return the subscription plan catalog + whether live billing is configured."""
    return {"plans": all_plans(), "billing_enabled": stripe_client.is_configured()}
