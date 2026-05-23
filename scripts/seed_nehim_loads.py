"""
Olink Dispatch — Nehim Trucking Weekly Load Seed (May 19-23 2026)
=================================================================
Seeds 10 delivered loads for Ayele Kassaye + Getu Michael
so the AI Payroll can be tested under the Nehim Trucking carrier.

Usage:
    cd api
    uv run python ../scripts/seed_nehim_loads.py
"""

import asyncio
import os
import sys
from datetime import datetime

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "api"))

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from src.config import settings
from src.db.models import Carrier, Driver, Load

CARRIER_NAME = "Nehim Trucking"

def dt(date_str: str, hour: int = 8) -> datetime:
    return datetime(int(date_str[:4]), int(date_str[5:7]), int(date_str[8:]), hour, 0, 0)


# ── Ayele Kassaye — 5 loads, Dry van, Southeast/Mid-Atlantic ─────────────────

AYELE_LOADS = [
    {
        "load_number":       "NHM-2605-001",
        "pickup_location":   "Laurel, MD",
        "pickup_time":       dt("2026-05-19", 6),
        "delivery_location": "Philadelphia, PA",
        "delivery_time":     dt("2026-05-19", 12),
        "broker_name":       "FastFreight Logistics LLC",
        "broker_email":      "dispatch@fastfreightlogistics.com",
        "commodity":         "General Freight",
        "weight_lbs":        40000,
        "rate":              1050.00,
        "status":            "delivered",
        "driver_instructions": "Check in gate 3. Driver must have TWIC card.",
    },
    {
        "load_number":       "NHM-2605-002",
        "pickup_location":   "Philadelphia, PA",
        "pickup_time":       dt("2026-05-19", 15),
        "delivery_location": "York, PA",
        "delivery_time":     dt("2026-05-19", 19),
        "broker_name":       "Summit Transport Brokers",
        "broker_email":      "loads@summittransport.com",
        "commodity":         "Packaged Goods",
        "weight_lbs":        36000,
        "rate":              850.00,
        "status":            "delivered",
        "driver_instructions": "Receiver closes at 6pm sharp.",
    },
    {
        "load_number":       "NHM-2605-003",
        "pickup_location":   "York, PA",
        "pickup_time":       dt("2026-05-20", 7),
        "delivery_location": "Richmond, VA",
        "delivery_time":     dt("2026-05-20", 15),
        "broker_name":       "CrossCountry Brokerage Inc",
        "broker_email":      "carriers@crosscountrybrokerage.com",
        "commodity":         "Auto Parts",
        "weight_lbs":        44000,
        "rate":              1375.00,
        "status":            "delivered",
        "driver_instructions": "No food or beverages in trailer. Dock B.",
    },
    {
        "load_number":       "NHM-2605-004",
        "pickup_location":   "Richmond, VA",
        "pickup_time":       dt("2026-05-21", 6),
        "delivery_location": "Raleigh, NC",
        "delivery_time":     dt("2026-05-21", 14),
        "broker_name":       "FastFreight Logistics LLC",
        "broker_email":      "dispatch@fastfreightlogistics.com",
        "commodity":         "Consumer Electronics",
        "weight_lbs":        28000,
        "rate":              1650.00,
        "status":            "delivered",
        "driver_instructions": "High value load. GPS tracking active. No overnight parking.",
    },
    {
        "load_number":       "NHM-2605-005",
        "pickup_location":   "Raleigh, NC",
        "pickup_time":       dt("2026-05-22", 7),
        "delivery_location": "Washington, DC",
        "delivery_time":     dt("2026-05-23", 9),
        "broker_name":       "Prime Routes LLC",
        "broker_email":      "freight@primeroutes.com",
        "commodity":         "Furniture",
        "weight_lbs":        38000,
        "rate":              1900.00,
        "status":            "delivered",
        "driver_instructions": "Liftgate required. White glove delivery — call 1hr ahead.",
    },
]
# Ayele gross: $1,050 + $850 + $1,375 + $1,650 + $1,900 = $6,825


# ── Getu Michael — 5 loads, Reefer/Dry van, Northeast ────────────────────────

GETU_LOADS = [
    {
        "load_number":       "NHM-2605-006",
        "pickup_location":   "Baltimore, MD",
        "pickup_time":       dt("2026-05-19", 5),
        "delivery_location": "New York, NY",
        "delivery_time":     dt("2026-05-19", 12),
        "broker_name":       "Velocity Freight Services",
        "broker_email":      "ops@velocityfreight.com",
        "commodity":         "Fresh Produce",
        "weight_lbs":        42000,
        "rate":              1350.00,
        "status":            "delivered",
        "driver_instructions": "Reefer 34F. Temp log required at delivery.",
    },
    {
        "load_number":       "NHM-2605-007",
        "pickup_location":   "New York, NY",
        "pickup_time":       dt("2026-05-20", 6),
        "delivery_location": "Boston, MA",
        "delivery_time":     dt("2026-05-20", 13),
        "broker_name":       "Summit Transport Brokers",
        "broker_email":      "loads@summittransport.com",
        "commodity":         "Seafood",
        "weight_lbs":        30000,
        "rate":              1175.00,
        "status":            "delivered",
        "driver_instructions": "Keep reefer at 28F. Delivery at fish pier — early morning preferred.",
    },
    {
        "load_number":       "NHM-2605-008",
        "pickup_location":   "Boston, MA",
        "pickup_time":       dt("2026-05-21", 8),
        "delivery_location": "Hartford, CT",
        "delivery_time":     dt("2026-05-21", 12),
        "broker_name":       "CrossCountry Brokerage Inc",
        "broker_email":      "carriers@crosscountrybrokerage.com",
        "commodity":         "Medical Equipment",
        "weight_lbs":        18000,
        "rate":              875.00,
        "status":            "delivered",
        "driver_instructions": "Inside delivery required. Hospital dock — call security on arrival.",
    },
    {
        "load_number":       "NHM-2605-009",
        "pickup_location":   "Hartford, CT",
        "pickup_time":       dt("2026-05-21", 14),
        "delivery_location": "Newark, NJ",
        "delivery_time":     dt("2026-05-21", 18),
        "broker_name":       "FastFreight Logistics LLC",
        "broker_email":      "dispatch@fastfreightlogistics.com",
        "commodity":         "Retail Merchandise",
        "weight_lbs":        35000,
        "rate":              925.00,
        "status":            "delivered",
        "driver_instructions": "Tight dock on Route 1. Call ahead 45 min.",
    },
    {
        "load_number":       "NHM-2605-010",
        "pickup_location":   "Newark, NJ",
        "pickup_time":       dt("2026-05-22", 5),
        "delivery_location": "Pittsburgh, PA",
        "delivery_time":     dt("2026-05-23", 7),
        "broker_name":       "Prime Routes LLC",
        "broker_email":      "freight@primeroutes.com",
        "commodity":         "Industrial Parts",
        "weight_lbs":        44000,
        "rate":              2050.00,
        "status":            "delivered",
        "driver_instructions": "Heavy freight. Secure with 8 straps minimum.",
    },
]
# Getu gross: $1,350 + $1,175 + $875 + $925 + $2,050 = $6,375


async def seed(session: AsyncSession) -> None:
    res = await session.execute(select(Carrier).where(Carrier.name == CARRIER_NAME))
    carrier = res.scalar_one_or_none()
    if not carrier:
        print(f"Carrier '{CARRIER_NAME}' not found.")
        return
    print(f"Carrier: {carrier.name}  (id={carrier.id})")

    dr_res = await session.execute(select(Driver).where(Driver.carrier_id == carrier.id))
    all_drivers = {d.full_name: d for d in dr_res.scalars().all()}

    ayele = all_drivers.get("Ayele Kassaye")
    getu  = all_drivers.get("Getu Michael")

    if not ayele:
        print("Driver 'Ayele Kassaye' not found in Nehim Trucking.")
        return
    if not getu:
        print("Driver 'Getu Michael' not found in Nehim Trucking.")
        return

    print(f"Driver 1: {ayele.full_name}  (id={ayele.id})")
    print(f"Driver 2: {getu.full_name}   (id={getu.id})")

    existing = await session.execute(
        select(Load).where(Load.carrier_id == carrier.id, Load.load_number == "NHM-2605-001")
    )
    if existing.scalar_one_or_none():
        print("Nehim weekly loads already seeded — skipping.")
        return

    ayele_total = 0.0
    for ld in AYELE_LOADS:
        session.add(Load(carrier_id=carrier.id, assigned_driver_id=ayele.id, **ld))
        ayele_total += ld["rate"]
    print(f"Seeded {len(AYELE_LOADS)} loads for Ayele Kassaye  (gross ${ayele_total:,.2f})")

    getu_total = 0.0
    for ld in GETU_LOADS:
        session.add(Load(carrier_id=carrier.id, assigned_driver_id=getu.id, **ld))
        getu_total += ld["rate"]
    print(f"Seeded {len(GETU_LOADS)} loads for Getu Michael    (gross ${getu_total:,.2f})")

    await session.commit()
    print(f"""
Done! (Week of May 19-23, 2026)

  Ayele Kassaye  — 5 loads — Gross: ${ayele_total:>8,.2f}
  Getu Michael   — 5 loads — Gross: ${getu_total:>8,.2f}
  Combined               Gross: ${ayele_total + getu_total:>8,.2f}
""")


async def main() -> None:
    direct_url = settings.migration_database_url.replace("postgresql://", "postgresql+asyncpg://", 1)
    engine = create_async_engine(direct_url, echo=False)
    async with async_sessionmaker(engine)() as session:
        await seed(session)
    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
