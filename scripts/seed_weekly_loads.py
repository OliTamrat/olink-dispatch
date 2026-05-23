"""
Olink Dispatch — Weekly Load Seed (May 19-23 2026)
===================================================
Seeds 10 delivered loads for 2 drivers (5 each) under Get It Trucking LLC
so the AI Payroll auto-fill has real data to pull from.

Usage (run from repo root):
    cd api
    uv run python ../scripts/seed_weekly_loads.py

Safe to re-run: skips if loads already seeded for this period.
"""

import asyncio
import os
import sys
from datetime import datetime, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "api"))

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from src.config import settings
from src.db.models import Broker, Carrier, Driver, Load

CARRIER_NAME = "Get It Trucking LLC"

# One complete work week: May 19-23, 2026
# All loads are 'delivered' so they qualify for payroll settlement

def dt(date_str: str, hour: int = 8) -> datetime:
    """Return a naive UTC datetime (DB column is TIMESTAMP WITHOUT TIME ZONE)."""
    return datetime(
        int(date_str[:4]), int(date_str[5:7]), int(date_str[8:]),
        hour, 0, 0,
    )


# ── Driver 1: Abebe Girma — 5 loads ──────────────────────────────────────────
# Dry van runs along I-95 / I-85 corridor

ABEBE_LOADS = [
    {
        "load_number":       "GIT-2605-001",
        "pickup_location":   "Sterling, VA",
        "pickup_time":       dt("2026-05-19", 7),
        "delivery_location": "Harrisburg, PA",
        "delivery_time":     dt("2026-05-19", 14),
        "broker_name":       "FastFreight Logistics LLC",
        "broker_email":      "dispatch@fastfreightlogistics.com",
        "commodity":         "General Freight",
        "weight_lbs":        42000,
        "rate":              925.00,
        "status":            "delivered",
        "driver_instructions": "Dock door 7. Call receiver 30 min out.",
    },
    {
        "load_number":       "GIT-2605-002",
        "pickup_location":   "Harrisburg, PA",
        "pickup_time":       dt("2026-05-20", 6),
        "delivery_location": "Baltimore, MD",
        "delivery_time":     dt("2026-05-20", 11),
        "broker_name":       "Summit Transport Brokers",
        "broker_email":      "loads@summittransport.com",
        "commodity":         "Packaged Foods",
        "weight_lbs":        38000,
        "rate":              725.00,
        "status":            "delivered",
        "driver_instructions": "Temperature log required. FSMA compliant trailer only.",
    },
    {
        "load_number":       "GIT-2605-003",
        "pickup_location":   "Baltimore, MD",
        "pickup_time":       dt("2026-05-20", 14),
        "delivery_location": "Richmond, VA",
        "delivery_time":     dt("2026-05-20", 19),
        "broker_name":       "FastFreight Logistics LLC",
        "broker_email":      "dispatch@fastfreightlogistics.com",
        "commodity":         "Auto Parts",
        "weight_lbs":        35000,
        "rate":              875.00,
        "status":            "delivered",
        "driver_instructions": "Check-in at gate B. Load is floor loaded.",
    },
    {
        "load_number":       "GIT-2605-004",
        "pickup_location":   "Richmond, VA",
        "pickup_time":       dt("2026-05-21", 6),
        "delivery_location": "Charlotte, NC",
        "delivery_time":     dt("2026-05-22", 10),
        "broker_name":       "CrossCountry Brokerage Inc",
        "broker_email":      "carriers@crosscountrybrokerage.com",
        "commodity":         "Home Goods",
        "weight_lbs":        44000,
        "rate":              1850.00,
        "status":            "delivered",
        "driver_instructions": "Liftgate required at delivery. White glove handling.",
    },
    {
        "load_number":       "GIT-2605-005",
        "pickup_location":   "Charlotte, NC",
        "pickup_time":       dt("2026-05-22", 13),
        "delivery_location": "Washington, DC",
        "delivery_time":     dt("2026-05-23", 9),
        "broker_name":       "Prime Routes LLC",
        "broker_email":      "freight@primeroutes.com",
        "commodity":         "Electronics",
        "weight_lbs":        28000,
        "rate":              1975.00,
        "status":            "delivered",
        "driver_instructions": "High-value cargo. GPS tracking required. No drop & hook.",
    },
]
# Abebe gross: $925 + $725 + $875 + $1,850 + $1,975 = $6,350


# ── Driver 2: Kebede Haile — 5 loads ─────────────────────────────────────────
# Reefer/dry van runs along I-95 Northeast corridor

KEBEDE_LOADS = [
    {
        "load_number":       "GIT-2605-006",
        "pickup_location":   "Washington, DC",
        "pickup_time":       dt("2026-05-19", 5),
        "delivery_location": "Newark, NJ",
        "delivery_time":     dt("2026-05-19", 13),
        "broker_name":       "Summit Transport Brokers",
        "broker_email":      "loads@summittransport.com",
        "commodity":         "Fresh Produce",
        "weight_lbs":        40000,
        "rate":              1250.00,
        "status":            "delivered",
        "driver_instructions": "Reefer set at 34°F. Temp log required at delivery.",
    },
    {
        "load_number":       "GIT-2605-007",
        "pickup_location":   "Newark, NJ",
        "pickup_time":       dt("2026-05-20", 5),
        "delivery_location": "Boston, MA",
        "delivery_time":     dt("2026-05-20", 12),
        "broker_name":       "FastFreight Logistics LLC",
        "broker_email":      "dispatch@fastfreightlogistics.com",
        "commodity":         "Dairy Products",
        "weight_lbs":        36000,
        "rate":              1150.00,
        "status":            "delivered",
        "driver_instructions": "Appointment 08:00. Do not arrive early — no yard space.",
    },
    {
        "load_number":       "GIT-2605-008",
        "pickup_location":   "Boston, MA",
        "pickup_time":       dt("2026-05-21", 6),
        "delivery_location": "Providence, RI",
        "delivery_time":     dt("2026-05-21", 9),
        "broker_name":       "CrossCountry Brokerage Inc",
        "broker_email":      "carriers@crosscountrybrokerage.com",
        "commodity":         "Medical Supplies",
        "weight_lbs":        18000,
        "rate":              650.00,
        "status":            "delivered",
        "driver_instructions": "Short haul. Receiver open 7am-5pm. Photo BOL required.",
    },
    {
        "load_number":       "GIT-2605-009",
        "pickup_location":   "Providence, RI",
        "pickup_time":       dt("2026-05-21", 12),
        "delivery_location": "New York, NY",
        "delivery_time":     dt("2026-05-21", 17),
        "broker_name":       "Velocity Freight Services",
        "broker_email":      "ops@velocityfreight.com",
        "commodity":         "Retail Merchandise",
        "weight_lbs":        32000,
        "rate":              1100.00,
        "status":            "delivered",
        "driver_instructions": "Delivery in Brooklyn. Tight dock — call ahead.",
    },
    {
        "load_number":       "GIT-2605-010",
        "pickup_location":   "New York, NY",
        "pickup_time":       dt("2026-05-22", 6),
        "delivery_location": "Pittsburgh, PA",
        "delivery_time":     dt("2026-05-23", 8),
        "broker_name":       "Prime Routes LLC",
        "broker_email":      "freight@primeroutes.com",
        "commodity":         "Steel Coils",
        "weight_lbs":        44000,
        "rate":              2175.00,
        "status":            "delivered",
        "driver_instructions": "Coil kit required. Tarping mandatory. Scale before delivery.",
    },
]
# Kebede gross: $1,250 + $1,150 + $650 + $1,100 + $2,175 = $6,325


async def seed(session: AsyncSession) -> None:
    # Resolve carrier
    res = await session.execute(select(Carrier).where(Carrier.name == CARRIER_NAME))
    carrier = res.scalar_one_or_none()
    if not carrier:
        print(f"❌ Carrier '{CARRIER_NAME}' not found. Run seed_dev.py first.")
        return

    print(f"✓ Carrier: {carrier.name}  (id={carrier.id})")

    # Resolve drivers by name
    dr_res = await session.execute(select(Driver).where(Driver.carrier_id == carrier.id))
    all_drivers = {d.full_name: d for d in dr_res.scalars().all()}

    abebe  = all_drivers.get("Abebe Girma")
    kebede = all_drivers.get("Kebede Haile")

    if not abebe:
        print("❌ Driver 'Abebe Girma' not found. Run seed_dev.py first.")
        return
    if not kebede:
        print("❌ Driver 'Kebede Haile' not found. Run seed_dev.py first.")
        return

    print(f"✓ Driver 1: {abebe.full_name}  (id={abebe.id})")
    print(f"✓ Driver 2: {kebede.full_name}  (id={kebede.id})")

    # Check if already seeded
    existing = await session.execute(
        select(Load).where(
            Load.carrier_id == carrier.id,
            Load.load_number == "GIT-2605-001",
        )
    )
    if existing.scalar_one_or_none():
        print("✓ Weekly loads already seeded — skipping. Delete loads manually to re-seed.")
        return

    # Seed Abebe's loads
    abebe_total = 0.0
    for ld in ABEBE_LOADS:
        session.add(Load(
            carrier_id=carrier.id,
            assigned_driver_id=abebe.id,
            **ld,
        ))
        abebe_total += ld["rate"]
    print(f"✓ Seeded {len(ABEBE_LOADS)} loads for Abebe Girma  (gross ${abebe_total:,.2f})")

    # Seed Kebede's loads
    kebede_total = 0.0
    for ld in KEBEDE_LOADS:
        session.add(Load(
            carrier_id=carrier.id,
            assigned_driver_id=kebede.id,
            **ld,
        ))
        kebede_total += ld["rate"]
    print(f"✓ Seeded {len(KEBEDE_LOADS)} loads for Kebede Haile (gross ${kebede_total:,.2f})")

    await session.commit()

    print(f"""
✅ Weekly seed complete! (Week of May 19–23, 2026)

  Abebe Girma  — 5 loads — Gross: ${abebe_total:>8,.2f}
  Kebede Haile — 5 loads — Gross: ${kebede_total:>8,.2f}
  ─────────────────────────────────────────
  Combined                  Gross: ${abebe_total + kebede_total:>8,.2f}

To test AI Payroll:
  1. Go to /payroll → New Settlement
  2. Select "Abebe Girma", set period May 19 – May 23, 2026
  3. Click "AI Auto-Fill" — should pull 5 loads + suggest deductions
  4. Repeat for Kebede Haile
""")


async def main() -> None:
    direct_url = settings.migration_database_url.replace(
        "postgresql://", "postgresql+asyncpg://", 1
    )
    engine = create_async_engine(direct_url, echo=False)
    session_factory = async_sessionmaker(engine, expire_on_commit=False)
    async with session_factory() as session:
        await seed(session)
    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
