"""Seed script -- creates Nehim Trucking carrier + confirmed drivers and trucks.

Drivers come from the privately kept roster (see _nehim_roster.py);
set NEHIM_ROSTER_FILE first.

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

import psycopg2

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.dirname(__file__))

from _nehim_roster import load_roster  # noqa: E402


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

    roster = load_roster()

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
        roster.get("carrier_contact_phone"),
        "nehmtrucking@gmail.com",
        "gmail",
        "starter",
        "starter",
        "US",
    ))

    print("Seeded Nehim Trucking (carrier.id=" + carrier_id + ")")
    for d in roster["drivers"]:
        driver_id = str(uuid.uuid4())
        cur.execute("""
            INSERT INTO drivers
                (id, carrier_id, full_name, phone, email, eld_provider, status)
            VALUES (%s, %s, %s, %s, %s, %s, %s)
        """, (driver_id, carrier_id, d["full_name"], d["phone"], d.get("email"),
              "other", "available"))

        truck_id = str(uuid.uuid4())
        cur.execute("""
            INSERT INTO trucks
                (id, carrier_id, unit_number, trailer_tag, trailer_type,
                 eld_provider, current_driver_id)
            VALUES (%s, %s, %s, %s, %s, %s, %s)
        """, (truck_id, carrier_id, d["unit"], d["trailer"], "dry_van", "other", driver_id))
        print("  Driver " + driver_id + " on unit " + d["unit"] + " (truck " + truck_id + ")")

    conn.commit()
    print("  Next: run update_nehim_drivers.py to add VINs and ELD devices.")
    conn.close()


if __name__ == "__main__":
    seed()
