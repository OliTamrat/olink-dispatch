"""
Olink Dispatch — Dev Seed Script
=================================
Creates one full carrier profile plus test brokers.

Usage (run from repo root):
    cd api
    SEED_OWNER_EMAIL=you@example.com SEED_OWNER_PASSWORD='...' uv run python ../scripts/seed_dev.py

Both variables are optional. Without SEED_OWNER_EMAIL the owner is
owner@example.com; without SEED_OWNER_PASSWORD a random password is generated
and printed once. No real address or password lives in this file.

What it creates:
  - 1 Carrier:  Get It Trucking LLC
  - 1 User:     SEED_OWNER_EMAIL (owner/dispatcher)
  - 5 Drivers:  full profiles, CDL, status, language
  - 5 Trucks:   mixed trailer types, plate states, ELD
  - 5 Brokers:  realistic brokerage companies with primary contact
  - 5 Broker contacts (one per broker)

Re-running is safe: checks for existing carrier by name and skips if found.
To add a NEW carrier company, change CARRIER_NAME below and re-run.
"""

import asyncio
import os
import secrets
import sys
from datetime import date, datetime, timezone
from typing import Any

# Allow running from repo root or scripts/
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "api"))

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy import select

from src.auth.jwt import hash_password
from src.config import settings
from src.db.models import (
    Base, Broker, BrokerContact, Carrier, Driver, Truck, User, UserRole,
)

# ─────────────────────────────────────────────
# CONFIG — change these to onboard a new carrier
# ─────────────────────────────────────────────

CARRIER_NAME = "Get It Trucking LLC"
OWNER_EMAIL  = os.environ.get("SEED_OWNER_EMAIL", "owner@example.com")

CARRIER: dict[str, Any] = {
    "name":              "Get It Trucking LLC",
    "mc_number":         "MC-987654",
    "dot_number":        "4567890",
    "ein":               "87-1234567",
    "address":           "8120 Fenton St, Silver Spring, MD 20910",
    "contact_email":     "dispatch@getittrucking.com",
    "contact_phone":     "+13015550100",
    "insurance_cert_url":"https://storage.example.com/getit/insurance_cert.pdf",
    "w9_url":            "https://storage.example.com/getit/w9.pdf",
    "email_address":     "dispatch@getittrucking.com",
    "email_provider":    "gmail",
    "subscription_tier": "trial",
    "isolation_tier":    "starter",
    "timezone":          "America/New_York",
    "fleet_size_estimate": 5,
    "country":           "US",
}

# Dev login password. Read from the environment so no password is committed.
OWNER_PASSWORD_FROM_ENV = bool(os.environ.get("SEED_OWNER_PASSWORD"))
OWNER_PASSWORD = os.environ.get("SEED_OWNER_PASSWORD") or secrets.token_urlsafe(12)

OWNER_USER: dict[str, Any] = {
    "email":     OWNER_EMAIL,
    "full_name": "Oli Tamrat",
    "phone":     "+12022945648",
}

DRIVERS: list[dict[str, Any]] = [
    {
        "full_name": "Abebe Girma",
        "email":     "abebe.girma@getittrucking.com",
        "phone":     "+12025550201",
        "cdl_number":"MD-CDL-224401",
        "cdl_state": "MD",
        "cdl_expiry": date(2027, 8, 15),
        "preferred_language": "en",
        "eld_provider": "motive",
        "eld_driver_id": "DRV-GIT-001",
        "status": "available",
    },
    {
        "full_name": "Kebede Haile",
        "email":     "kebede.haile@getittrucking.com",
        "phone":     "+12025550202",
        "cdl_number":"VA-CDL-889902",
        "cdl_state": "VA",
        "cdl_expiry": date(2026, 12, 1),
        "preferred_language": "en",
        "eld_provider": "motive",
        "eld_driver_id": "DRV-GIT-002",
        "status": "available",
    },
    {
        "full_name": "Tigist Bekele",
        "email":     "tigist.bekele@getittrucking.com",
        "phone":     "+12025550203",
        "cdl_number":"MD-CDL-331103",
        "cdl_state": "MD",
        "cdl_expiry": date(2028, 3, 20),
        "preferred_language": "es",
        "eld_provider": "samsara",
        "eld_driver_id": "DRV-GIT-003",
        "status": "available",
    },
    {
        "full_name": "Yonas Tesfaye",
        "email":     "yonas.tesfaye@getittrucking.com",
        "phone":     "+12025550204",
        "cdl_number":"PA-CDL-556604",
        "cdl_state": "PA",
        "cdl_expiry": date(2027, 6, 10),
        "preferred_language": "en",
        "eld_provider": "motive",
        "eld_driver_id": "DRV-GIT-004",
        "status": "on_load",
    },
    {
        "full_name": "Meron Alemu",
        "email":     "meron.alemu@getittrucking.com",
        "phone":     "+12025550205",
        "cdl_number":"MD-CDL-778805",
        "cdl_state": "MD",
        "cdl_expiry": date(2026, 9, 30),
        "preferred_language": "es",
        "eld_provider": "samsara",
        "eld_driver_id": "DRV-GIT-005",
        "status": "off_duty",
    },
]

TRUCKS: list[dict[str, Any]] = [
    {
        "unit_number": "GIT-101",
        "vin":         "1HTMMAAM4AH123401",
        "plate":       "MD-GIT101",
        "plate_state": "MD",
        "trailer_tag": "TRL-501",
        "trailer_type": "dry_van",
        "year":        2021,
        "make":        "Freightliner",
        "model":       "Cascadia",
        "gross_weight_lbs": 80000,
        "eld_provider": "motive",
        "eld_device_id": "MOTIVE-TRK-101",
    },
    {
        "unit_number": "GIT-102",
        "vin":         "1HTMMAAM4AH123402",
        "plate":       "MD-GIT102",
        "plate_state": "MD",
        "trailer_tag": "TRL-502",
        "trailer_type": "reefer",
        "year":        2022,
        "make":        "Kenworth",
        "model":       "T680",
        "gross_weight_lbs": 80000,
        "eld_provider": "motive",
        "eld_device_id": "MOTIVE-TRK-102",
    },
    {
        "unit_number": "GIT-103",
        "vin":         "1HTMMAAM4AH123403",
        "plate":       "VA-GIT103",
        "plate_state": "VA",
        "trailer_tag": "TRL-503",
        "trailer_type": "flatbed",
        "year":        2020,
        "make":        "Peterbilt",
        "model":       "579",
        "gross_weight_lbs": 80000,
        "eld_provider": "samsara",
        "eld_device_id": "SAMSARA-TRK-103",
    },
    {
        "unit_number": "GIT-104",
        "vin":         "1HTMMAAM4AH123404",
        "plate":       "MD-GIT104",
        "plate_state": "MD",
        "trailer_tag": "TRL-504",
        "trailer_type": "dry_van",
        "year":        2023,
        "make":        "Volvo",
        "model":       "VNL 860",
        "gross_weight_lbs": 80000,
        "eld_provider": "samsara",
        "eld_device_id": "SAMSARA-TRK-104",
    },
    {
        "unit_number": "GIT-105",
        "vin":         "1HTMMAAM4AH123405",
        "plate":       "PA-GIT105",
        "plate_state": "PA",
        "trailer_tag": "TRL-505",
        "trailer_type": "step_deck",
        "year":        2019,
        "make":        "International",
        "model":       "LT625",
        "gross_weight_lbs": 80000,
        "eld_provider": "motive",
        "eld_device_id": "MOTIVE-TRK-105",
    },
]

# Broker data (name, MC, DOT, credit_score, payment_terms, primary_contact)
BROKERS: list[dict[str, Any]] = [
    {
        "company_name":   "FastFreight Logistics LLC",
        "mc_number":      "MC-201001",
        "dot_number":     "3001001",
        "scac_code":      "FFLG",
        "credit_score":   92,
        "payment_terms":  30,
        "is_preferred":   True,
        "notes":          "Top-paying broker, pays on time. Primary lane: Mid-Atlantic → Midwest.",
        "contact": {
            "full_name": "Marcus Webb",
            "email":     "dispatch@fastfreightlogistics.com",
            "phone":     "+17035550301",
        },
    },
    {
        "company_name":   "Summit Transport Brokers",
        "mc_number":      "MC-202002",
        "dot_number":     "3002002",
        "scac_code":      "SUMB",
        "credit_score":   85,
        "payment_terms":  21,
        "is_preferred":   True,
        "notes":          "Reliable. Mostly reefer loads to Southeast.",
        "contact": {
            "full_name": "Jennifer Park",
            "email":     "loads@summittransport.com",
            "phone":     "+14045550302",
        },
    },
    {
        "company_name":   "Velocity Freight Services",
        "mc_number":      "MC-203003",
        "dot_number":     "3003003",
        "scac_code":      "VLFS",
        "credit_score":   78,
        "payment_terms":  45,
        "is_preferred":   False,
        "notes":          "Decent rates, slower payment. Flatbed specialist.",
        "contact": {
            "full_name": "Derek Okafor",
            "email":     "ops@velocityfreight.com",
            "phone":     "+12815550303",
        },
    },
    {
        "company_name":   "CrossCountry Brokerage Inc",
        "mc_number":      "MC-204004",
        "dot_number":     "3004004",
        "scac_code":      "CCBI",
        "credit_score":   88,
        "payment_terms":  28,
        "is_preferred":   True,
        "notes":          "High volume broker. Primarily dry van, coast-to-coast.",
        "contact": {
            "full_name": "Sandra Liu",
            "email":     "carriers@crosscountrybrokerage.com",
            "phone":     "+13125550304",
        },
    },
    {
        "company_name":   "Prime Routes LLC",
        "mc_number":      "MC-205005",
        "dot_number":     "3005005",
        "scac_code":      "PRTL",
        "credit_score":   71,
        "payment_terms":  35,
        "is_preferred":   False,
        "notes":          "New broker, building relationship. Good lane overlap with our DC/MD area.",
        "contact": {
            "full_name": "Caleb Harris",
            "email":     "freight@primeroutes.com",
            "phone":     "+17185550305",
        },
    },
]


# ─────────────────────────────────────────────
# SEEDER
# ─────────────────────────────────────────────

async def seed(session: AsyncSession) -> None:
    # ── Carrier ──────────────────────────────────────────────────────────────
    existing = await session.execute(
        select(Carrier).where(Carrier.name == CARRIER_NAME)
    )
    carrier = existing.scalar_one_or_none()

    if carrier is not None:
        print(f"✓ Carrier '{CARRIER_NAME}' already exists (id={carrier.id}) — skipping carrier creation.")
    else:
        carrier = Carrier(**CARRIER)
        session.add(carrier)
        await session.flush()
        print(f"✓ Created carrier: {carrier.name}  (id={carrier.id})")

    # ── Owner user ────────────────────────────────────────────────────────────
    password_written = False
    existing_user = await session.execute(
        select(User).where(User.email == OWNER_EMAIL)
    )
    user = existing_user.scalar_one_or_none()

    if user is None:
        user = User(**OWNER_USER, is_active=True, hashed_password=hash_password(OWNER_PASSWORD))
        password_written = True
        session.add(user)
        await session.flush()
        print(f"✓ Created user: {user.email}  (id={user.id})")
    else:
        # Ensure password is set even on re-run
        if not user.hashed_password:
            user.hashed_password = hash_password(OWNER_PASSWORD)
            password_written = True
            print(f"✓ Set password for existing user '{OWNER_EMAIL}'")
        else:
            print(f"✓ User '{OWNER_EMAIL}' already exists (id={user.id})")

    # ── User role (owner) ─────────────────────────────────────────────────────
    existing_role = await session.execute(
        select(UserRole).where(
            UserRole.user_id == user.id,
            UserRole.carrier_id == carrier.id,
            UserRole.role == "owner",
        )
    )
    if existing_role.scalar_one_or_none() is None:
        session.add(UserRole(user_id=user.id, carrier_id=carrier.id, role="owner"))
        session.add(UserRole(user_id=user.id, carrier_id=carrier.id, role="dispatcher"))
        print(f"✓ Assigned roles owner + dispatcher to {OWNER_EMAIL}")
    else:
        print(f"✓ Roles already assigned for {OWNER_EMAIL}")

    # ── Drivers ───────────────────────────────────────────────────────────────
    existing_drivers = await session.execute(
        select(Driver).where(Driver.carrier_id == carrier.id)
    )
    if existing_drivers.scalars().all():
        print(f"✓ Drivers already seeded for this carrier — skipping.")
    else:
        for d in DRIVERS:
            session.add(Driver(carrier_id=carrier.id, **d))
        print(f"✓ Created {len(DRIVERS)} drivers")

    await session.flush()

    # ── Trucks ────────────────────────────────────────────────────────────────
    existing_trucks = await session.execute(
        select(Truck).where(Truck.carrier_id == carrier.id)
    )
    if existing_trucks.scalars().all():
        print(f"✓ Trucks already seeded for this carrier — skipping.")
    else:
        for t in TRUCKS:
            session.add(Truck(carrier_id=carrier.id, **t))
        print(f"✓ Created {len(TRUCKS)} trucks")

    # ── Brokers ───────────────────────────────────────────────────────────────
    existing_brokers = await session.execute(
        select(Broker).where(Broker.carrier_id == carrier.id)
    )
    if existing_brokers.scalars().all():
        print(f"✓ Brokers already seeded for this carrier — skipping.")
    else:
        for b in BROKERS:
            contact_data = b.pop("contact")
            broker = Broker(carrier_id=carrier.id, **b)
            session.add(broker)
            await session.flush()
            session.add(BrokerContact(
                broker_id=broker.id,
                carrier_id=carrier.id,
                is_primary=True,
                **contact_data,
            ))
        print(f"✓ Created {len(BROKERS)} brokers with primary contacts")

    await session.commit()
    print("\n✅ Seed complete!")
    print(f"   Carrier ID:  {carrier.id}")
    print(f"   Login email: {OWNER_EMAIL}")
    if not password_written:
        print("   Password:    unchanged (this user already had one)")
    elif OWNER_PASSWORD_FROM_ENV:
        print("   Password:    the value of SEED_OWNER_PASSWORD")
    else:
        print(f"   Password:    {OWNER_PASSWORD}  (generated; set SEED_OWNER_PASSWORD to choose one)")
    print(f"\n   Login → POST /auth/token  (form: username={OWNER_EMAIL} password=<the password above>)")
    print(f"\n   Next step → connect Gmail:")
    print(f"   https://olink-dispatch-api-nrbngyuukq-ue.a.run.app/gmail/auth?carrier_id={carrier.id}")


async def main() -> None:
    # Must use direct connection (port 5432), not the pgBouncer pooler (port 6543).
    # The pooler rejects asyncpg prepared statements.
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
