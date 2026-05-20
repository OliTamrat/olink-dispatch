"""Seed script -- creates Nehim Trucking carrier + confirmed drivers and trucks.

Run from api/ directory:
    .venv\\Scripts\\python.exe scripts\\seed_nehim.py

Data sources:
  - RateConfirmation.pdf, Load_Confirmation_86678.pdf (2026-05-20)
  - NEHM.pdf Excel template (pay structure, driver list)
  - NFI check-call email (load 3162467, 2026-05-20)
"""

import os
import sys
import uuid
from urllib.parse import unquote

import psycopg2

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))


def get_db_url() -> str:
    from dotenv import load_dotenv
    load_dotenv(os.path.join(os.path.dirname(__file__), "..", ".env"))
    url = os.environ.get("DATABASE_DIRECT_URL") or os.environ.get("DATABASE_URL", "")
    return url


def seed() -> None:
    db_url = get_db_url()
    conn = psycopg2.connect(db_url, connect_timeout=15)
    conn.autocommit = False
    cur = conn.cursor()

    # Idempotent check
    cur.execute("SELECT id FROM carriers WHERE name = %s", ("Nehim Trucking",))
    if cur.fetchone():
        print("Nehim Trucking already seeded -- skipping.")
        conn.close()
        return

    carrier_id = str(uuid.uuid4())
    cur.execute("""
        INSERT INTO carriers
            (id, name, mc_number, dot_number, address, contact_email, contact_phone,
             email_address, email_provider, isolation_tier, subscription_tier, country)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
    """, (
        carrier_id,
        "Nehim Trucking",
        "MC-1219813",
        "3596118",
        "12215 Braxfield Ct #6, Rockville, MD 20852",
        "nehmtrucking@gmail.com",
        "+12029458518",
        "nehmtrucking@gmail.com",
        "gmail",
        "starter",
        "starter",
        "US",
    ))

    # Driver 1 -- Mesfin Tebbeno
    mesfin_id = str(uuid.uuid4())
    cur.execute("""
        INSERT INTO drivers
            (id, carrier_id, full_name, phone, email, eld_provider, status)
        VALUES (%s, %s, %s, %s, %s, %s, %s)
    """, (mesfin_id, carrier_id, "Mesfin Tebbeno",
          "+17173303104", "mesfin.tebbeno@yahoo.com", "other", "available"))

    truck_180_id = str(uuid.uuid4())
    cur.execute("""
        INSERT INTO trucks
            (id, carrier_id, unit_number, trailer_tag, trailer_type,
             eld_provider, current_driver_id)
        VALUES (%s, %s, %s, %s, %s, %s, %s)
    """, (truck_180_id, carrier_id, "180", "2345", "dry_van", "other", mesfin_id))

    # Driver 2 -- Ayu (owner / also drives truck 1616)
    ayu_id = str(uuid.uuid4())
    cur.execute("""
        INSERT INTO drivers
            (id, carrier_id, full_name, phone, eld_provider, status)
        VALUES (%s, %s, %s, %s, %s, %s)
    """, (ayu_id, carrier_id, "Ayu", "+12029458518", "other", "available"))

    truck_1616_id = str(uuid.uuid4())
    cur.execute("""
        INSERT INTO trucks
            (id, carrier_id, unit_number, trailer_tag, trailer_type,
             eld_provider, current_driver_id)
        VALUES (%s, %s, %s, %s, %s, %s, %s)
    """, (truck_1616_id, carrier_id, "1616", "0237", "dry_van", "other", ayu_id))

    # Driver 3 -- Sisay Beyene (payroll, phone TBD)
    sisay_id = str(uuid.uuid4())
    cur.execute("""
        INSERT INTO drivers
            (id, carrier_id, full_name, phone, eld_provider, status)
        VALUES (%s, %s, %s, %s, %s, %s)
    """, (sisay_id, carrier_id, "Sisay Beyene", "+10000000000", "other", "available"))

    conn.commit()
    print("Seeded Nehim Trucking (carrier.id=" + carrier_id + ")")
    print("  Drivers: Mesfin Tebbeno (" + mesfin_id + ")")
    print("           Ayu            (" + ayu_id + ")")
    print("           Sisay Beyene   (" + sisay_id + ")")
    print("  Trucks:  unit 180  (" + truck_180_id + ")")
    print("           unit 1616 (" + truck_1616_id + ")")
    print("  WARNING: EIN, CDL numbers, Sisay phone, Ayu full name still needed.")
    conn.close()


if __name__ == "__main__":
    seed()
