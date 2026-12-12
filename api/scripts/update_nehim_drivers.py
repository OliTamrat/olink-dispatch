"""Update Nehim Trucking drivers with confirmed data (2026-05-20).

Driver details (names, phones, emails, trucks, VINs, ELD devices) come from
the privately kept roster; see _nehim_roster.py and set NEHIM_ROSTER_FILE.
A driver missing from the carrier is added with their truck.

Run from api/ directory:
    .venv\\Scripts\\python.exe scripts\\update_nehim_drivers.py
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
    return os.environ.get("DATABASE_DIRECT_URL") or os.environ.get("DATABASE_URL", "")


def seed() -> None:
    roster = load_roster()
    db_url = get_db_url()
    conn = psycopg2.connect(db_url, connect_timeout=15)
    conn.autocommit = False
    cur = conn.cursor()

    # Get carrier ID
    cur.execute("SELECT id FROM carriers WHERE name = %s", ("Nehim Trucking",))
    row = cur.fetchone()
    if not row:
        print("ERROR: Nehim Trucking not found.")
        conn.close()
        return
    carrier_id = str(row[0])
    print(f"Carrier: Nehim Trucking ({carrier_id})")

    updated = 0
    for d in roster["drivers"]:
        eld = "ezlogz" if d.get("eld_device_id") else "other"
        cur.execute("SELECT id FROM drivers WHERE carrier_id = %s AND full_name = %s",
                    (carrier_id, d["full_name"]))
        driver_row = cur.fetchone()

        if driver_row:
            driver_id = str(driver_row[0])
            cur.execute("""
                UPDATE drivers SET phone=%s, email=%s, eld_provider=%s WHERE id=%s
            """, (d["phone"], d.get("email"), eld, driver_id))
        else:
            driver_id = str(uuid.uuid4())
            cur.execute("""
                INSERT INTO drivers (id, carrier_id, full_name, phone, email, eld_provider, status)
                VALUES (%s, %s, %s, %s, %s, %s, %s)
            """, (driver_id, carrier_id, d["full_name"], d["phone"], d.get("email"),
                  eld, "available"))
            print(f"  Added driver {driver_id}")

        cur.execute("SELECT id FROM trucks WHERE carrier_id=%s AND unit_number=%s",
                    (carrier_id, d["unit"]))
        truck_row = cur.fetchone()
        if truck_row:
            cur.execute("""
                UPDATE trucks
                SET trailer_tag=%s, current_driver_id=%s, vin=%s, eld_device_id=%s,
                    eld_provider=%s
                WHERE id=%s
            """, (d["trailer"], driver_id, d.get("vin"), d.get("eld_device_id"), eld,
                  str(truck_row[0])))
            print(f"  Updated truck {d['unit']} ELD={d.get('eld_device_id')}")
        else:
            truck_id = str(uuid.uuid4())
            cur.execute("""
                INSERT INTO trucks (id, carrier_id, unit_number, trailer_tag, trailer_type,
                                   eld_provider, vin, eld_device_id, current_driver_id)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
            """, (truck_id, carrier_id, d["unit"], d["trailer"], "dry_van",
                  eld, d.get("vin"), d.get("eld_device_id"), driver_id))
            print(f"  Created truck {d['unit']} ELD={d.get('eld_device_id')}")
        updated += 1

    # Keep the operator user's name in step with the owner's confirmed name
    if roster.get("owner_name"):
        cur.execute("UPDATE users SET full_name=%s WHERE email=%s",
                    (roster["owner_name"], "nehmtrucking@gmail.com"))

    conn.commit()
    print(f"\nDone — {updated} drivers updated/added.")
    conn.close()


if __name__ == "__main__":
    seed()
