"""Seed script — creates Nehim Trucking carrier + placeholder drivers and truck.

Run after `alembic upgrade head`:
    cd api
    uv run python scripts/seed_nehim.py

Fill in real values from Nehim before running against production.
See HANDOVER.md §11 for the full list of data to collect.
"""

import asyncio
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from src.config import settings
from src.db.models import Carrier, Driver, Truck


async def seed() -> None:
    engine = create_async_engine(settings.async_database_url)
    Session = async_sessionmaker(engine, expire_on_commit=False)

    async with Session() as db:
        # Idempotent: skip if carrier already exists
        result = await db.execute(select(Carrier).where(Carrier.name == "Nehim Trucking"))
        if result.scalar_one_or_none() is not None:
            print("Nehim Trucking already seeded — skipping.")
            return

        carrier = Carrier(
            name="Nehim Trucking",
            # --- Fill these in from Nehim ---
            mc_number="MC-XXXXXX",       # TODO: get from Nehim
            dot_number="XXXXXXX",        # TODO: get from Nehim
            ein="XX-XXXXXXX",            # TODO: get from Nehim
            address="[Address]",         # TODO: get from Nehim
            contact_email="nehim@example.com",   # TODO: get from Nehim
            contact_phone="+1XXXXXXXXXX",        # TODO: get from Nehim
            insurance_cert_url=None,     # TODO: upload to GCS, paste URL here
            w9_url=None,                 # TODO: upload to GCS, paste URL here
            gmail_address=None,          # TODO: get dispatch inbox from Nehim
        )
        db.add(carrier)
        await db.flush()

        # Placeholder driver — replace with real data from Nehim (HANDOVER.md §11 Q2)
        driver = Driver(
            carrier_id=carrier.id,
            full_name="[Driver Name]",       # TODO
            phone="+1XXXXXXXXXX",            # TODO
            email=None,
            cdl_number=None,                 # TODO
            cdl_state=None,                  # TODO
            status="available",
        )
        db.add(driver)
        await db.flush()

        # Placeholder truck — replace with real data from Nehim
        truck = Truck(
            carrier_id=carrier.id,
            unit_number="TRUCK-01",          # TODO
            trailer_tag="[Trailer Tag]",     # TODO — brokers ask for this
            trailer_type="dry_van",          # TODO: confirm with Nehim
            current_driver_id=driver.id,
        )
        db.add(truck)

        await db.commit()
        print(f"Seeded Nehim Trucking (carrier.id={carrier.id})")
        print("  WARNING: All TODO fields must be filled in before going live.")

    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(seed())
