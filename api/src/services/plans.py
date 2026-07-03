"""Subscription plan catalog — the single source of truth for pricing/features.

Serving pricing from the backend (rather than hard-coding it in each client)
keeps web, mobile, and the register page in sync and lets us change price points
without shipping a new app build. The actual charge is defined by the Stripe
Price objects (`STRIPE_PRICE_*`); the amounts here are for display only and
should mirror those prices. Annual is priced at 10× monthly (~2 months free).
"""

from __future__ import annotations

from typing import Any, TypedDict


class Plan(TypedDict):
    id: str
    name: str
    monthly_price: int      # USD/month, whole dollars (display only)
    yearly_price: int       # USD/year, whole dollars (display only)
    truck_range: str
    blurb: str
    features: list[str]


# Order matters — this is the order shown on the pricing/register UI.
PLANS: list[Plan] = [
    {
        "id": "starter",
        "name": "Starter",
        "monthly_price": 99,
        "yearly_price": 990,
        "truck_range": "1–5 trucks",
        "blurb": "Everything a small fleet needs to run AI dispatch.",
        "features": [
            "AI email triage + auto-replies",
            "Load offer drafts with rate analysis",
            "Driver PWA + SMS tracking",
            "Approval queue & audit log",
            "Up to 5 trucks",
        ],
    },
    {
        "id": "growth",
        "name": "Growth",
        "monthly_price": 249,
        "yearly_price": 2490,
        "truck_range": "6–20 trucks",
        "blurb": "Scale dispatch across a growing fleet.",
        "features": [
            "Everything in Starter",
            "AI Load Finder (load board search)",
            "Lane history & counter-offer intelligence",
            "Driver settlements & payroll",
            "Up to 20 trucks",
        ],
    },
    {
        "id": "enterprise",
        "name": "Enterprise",
        "monthly_price": 599,
        "yearly_price": 5990,
        "truck_range": "21+ trucks",
        "blurb": "Full platform for established carriers.",
        "features": [
            "Everything in Growth",
            "ELD integrations (Motive, Samsara)",
            "Priority support & onboarding",
            "Custom integrations",
            "Unlimited trucks",
        ],
    },
]

_PLAN_IDS = {p["id"] for p in PLANS}


def all_plans() -> list[dict[str, Any]]:
    """Public plan catalog for the pricing/register UI."""
    return [dict(p) for p in PLANS]


def plan_for_tier(tier: str) -> Plan | None:
    return next((p for p in PLANS if p["id"] == tier), None)


def is_valid_tier(tier: str) -> bool:
    """Whether `tier` is a paid, selectable plan (excludes 'trial')."""
    return tier in _PLAN_IDS
