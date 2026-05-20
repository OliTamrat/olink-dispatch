"""Update Nehim Trucking drivers with confirmed data (2026-05-20).

Confirmed from Nehim:
  - Sisay Beyene: phone (202) 345-1588, truck 124, trailer 0104193, email Ethiosis@gmail.com
  - Getu Michael: NEW driver, phone (301) 258-9700, truck 1012, trailer 53123, email getu01@gmail.com
  - Mesfin Tebbeno: phone (717) 330-3104, truck 180, trailer 2345, email mesfin.tebbeno@yahoo.com
  - Ayele Kassaye: owner/dispatcher, truck 1616, trailer 3702, phone 202-945-8518

Confirmed ELD devices from Ezlogz "Manage Fleet" screen (2026-05-20):
  Unit 1616 → ELD ID 3934,  VIN 3AKJGLD56ESFL9896
  Unit 1012 → ELD ID 14303, VIN 1FUJA6CK06PW37755
  Unit 180  → ELD ID 15909, VIN 3AKJHHDR7KSB4448
  Unit 124  → NOT Ezlogz-compatible; Sisay tracked via Driver PWA only

Run from api/ directory:
    .venv\\Scripts\\python.exe scripts\\update_nehim_drivers.py
"""

import os
import sys
import uuid

import psycopg2

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))


def get_db_url() -> str:
    from dotenv import load_dotenv
    load_dotenv(os.path.join(os.path.dirname(__file__), "..", ".env"))
    return os.environ.get("DATABASE_DIRECT_URL") or os.environ.get("DATABASE_URL", "")


DRIVERS = [
    {
        "full_name": "Mesfin Tebbeno",
        "phone": "+17173303104",
        "email": "mesfin.tebbeno@yahoo.com",
        "unit": "180",
        "trailer": "2345",
        "vin": "3AKJHHDR7KSB4448",
        "eld_device_id": "15909",
    },
    {
        "full_name": "Sisay Beyene",
        "phone": "+12023451588",
        "email": "Ethiosis@gmail.com",
        "unit": "124",
        "trailer": "0104193",
        "vin": None,          # not registered in Ezlogz yet
        "eld_device_id": None,
    },
    {
        "full_name": "Ayele Kassaye",
        "phone": "+12029458518",
        "email": "Nehmtrucking@gmail.com",
        "unit": "1616",
        "trailer": "3702",
        "vin": "3AKJGLD56ESFL9896",
        "eld_device_id": "3934",
    },
]

NEW_DRIVER = {
    "full_name": "Getu Michael",
    "phone": "+13012589700",
    "email": "getu01@gmail.com",
    "unit": "1012",
    "trailer": "53123",
    "vin": "1FUJA6CK06PW37755",
    "eld_device_id": "14303",
}


def seed() -> None:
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
    for d in DRIVERS:
        cur.execute("SELECT id FROM drivers WHERE carrier_id = %s AND full_name = %s",
                    (carrier_id, d["full_name"]))
        driver_row = cur.fetchone()

        if driver_row:
            driver_id = str(driver_row[0])
            cur.execute("""
                UPDATE drivers SET phone=%s, email=%s WHERE id=%s
            """, (d["phone"], d["email"], driver_id))

            # Update truck
            cur.execute("SELECT id FROM trucks WHERE carrier_id=%s AND unit_number=%s",
                        (carrier_id, d["unit"]))
            truck_row = cur.fetchone()
            if truck_row:
                cur.execute("""
                    UPDATE trucks
                    SET trailer_tag=%s, current_driver_id=%s, vin=%s, eld_device_id=%s,
                        eld_provider='ezlogz'
                    WHERE id=%s
                """, (d["trailer"], driver_id, d["vin"], d["eld_device_id"], str(truck_row[0])))
                print(f"  Updated {d['full_name']} + truck {d['unit']} VIN={d['vin']} ELD={d['eld_device_id']}")
            else:
                # Create truck
                truck_id = str(uuid.uuid4())
                cur.execute("""
                    INSERT INTO trucks (id, carrier_id, unit_number, trailer_tag, trailer_type,
                                       eld_provider, vin, eld_device_id, current_driver_id)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                """, (truck_id, carrier_id, d["unit"], d["trailer"], "dry_van",
                      "ezlogz", d["vin"], d["eld_device_id"], driver_id))
                print(f"  Created truck {d['unit']} VIN={d['vin']} ELD={d['eld_device_id']}")
            updated += 1
        else:
            print(f"  WARNING: Driver {d['full_name']} not found — skipping")

    # Add Getu Michael if not already present
    cur.execute("SELECT id FROM drivers WHERE carrier_id=%s AND full_name=%s",
                (carrier_id, NEW_DRIVER["full_name"]))
    if cur.fetchone():
        print(f"  {NEW_DRIVER['full_name']} already exists — skipping")
    else:
        getu_id = str(uuid.uuid4())
        cur.execute("""
            INSERT INTO drivers (id, carrier_id, full_name, phone, email, eld_provider, status)
            VALUES (%s, %s, %s, %s, %s, %s, %s)
        """, (getu_id, carrier_id, NEW_DRIVER["full_name"],
              NEW_DRIVER["phone"], NEW_DRIVER["email"], "ezlogz", "available"))
        truck_id = str(uuid.uuid4())
        cur.execute("""
            INSERT INTO trucks (id, carrier_id, unit_number, trailer_tag, trailer_type,
                               eld_provider, vin, eld_device_id, current_driver_id)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
        """, (truck_id, carrier_id, NEW_DRIVER["unit"], NEW_DRIVER["trailer"],
              "dry_van", "ezlogz", NEW_DRIVER["vin"], NEW_DRIVER["eld_device_id"], getu_id))
        print(f"  Added {NEW_DRIVER['full_name']} + truck {NEW_DRIVER['unit']}/trailer {NEW_DRIVER['trailer']}")
        updated += 1

    # Mark Ezlogz drivers (all except Sisay whose truck is not ELD-compatible)
    cur.execute(
        "UPDATE drivers SET eld_provider='ezlogz' WHERE carrier_id=%s AND phone != '+12023451588'",
        (carrier_id,),
    )
    cur.execute(
        "UPDATE drivers SET eld_provider='other' WHERE carrier_id=%s AND phone = '+12023451588'",
        (carrier_id,),
    )
    cur.execute("UPDATE trucks SET eld_provider='other' WHERE unit_number='124'")
    print("  Set eld_provider=ezlogz on Nehim drivers; Sisay (unit 124) stays as 'other' (PWA tracking)")

    # Also update operator user email to match Ayele's confirmed name
    cur.execute("UPDATE users SET full_name=%s WHERE email=%s",
                ("Ayele Kassaye", "nehmtrucking@gmail.com"))

    conn.commit()
    print(f"\nDone — {updated} drivers updated/added.")
    conn.close()


if __name__ == "__main__":
    seed()
