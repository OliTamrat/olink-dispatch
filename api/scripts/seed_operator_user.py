"""Seed script -- creates the Nehim Trucking operator user (the owner) for JWT login.

Run AFTER seed_nehim.py:
    .venv\\Scripts\\python.exe scripts\\seed_operator_user.py

Requires the login in the environment (never commit it):
    set NEHIM_OPERATOR_EMAIL=owner@example.com
    set NEHIM_OPERATOR_PASSWORD=YourSecurePassword
    set NEHIM_OPERATOR_NAME=Owner name
    set NEHIM_OPERATOR_PHONE=+1...
"""

import os
import sys
import uuid

import bcrypt
import psycopg2

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

OPERATOR_EMAIL = os.getenv("NEHIM_OPERATOR_EMAIL", "")
OPERATOR_NAME = os.getenv("NEHIM_OPERATOR_NAME", "Owner (Nehim Trucking)")
INITIAL_PASSWORD = os.getenv("NEHIM_OPERATOR_PASSWORD", "")
OPERATOR_PHONE = os.getenv("NEHIM_OPERATOR_PHONE") or None


def get_db_url() -> str:
    from dotenv import load_dotenv
    load_dotenv(os.path.join(os.path.dirname(__file__), "..", ".env"))
    url = os.environ.get("DATABASE_DIRECT_URL") or os.environ.get("DATABASE_URL", "")
    return url


def seed() -> None:
    if not OPERATOR_EMAIL or not INITIAL_PASSWORD:
        print("ERROR: set NEHIM_OPERATOR_EMAIL and NEHIM_OPERATOR_PASSWORD first.")
        sys.exit(1)

    db_url = get_db_url()
    conn = psycopg2.connect(db_url, connect_timeout=15)
    conn.autocommit = False
    cur = conn.cursor()

    # Resolve carrier
    cur.execute("SELECT id FROM carriers WHERE name = %s", ("Nehim Trucking",))
    row = cur.fetchone()
    if not row:
        print("ERROR: Nehim Trucking not found. Run seed_nehim.py first.")
        conn.close()
        return
    carrier_id = str(row[0])

    # Idempotent check
    cur.execute("SELECT id FROM users WHERE email = %s", (OPERATOR_EMAIL,))
    if cur.fetchone():
        print("Operator user already exists -- skipping.")
        conn.close()
        return

    hashed = bcrypt.hashpw(INITIAL_PASSWORD.encode(), bcrypt.gensalt()).decode()
    user_id = str(uuid.uuid4())

    cur.execute("""
        INSERT INTO users (id, email, full_name, phone, hashed_password, is_active)
        VALUES (%s, %s, %s, %s, %s, %s)
    """, (user_id, OPERATOR_EMAIL, OPERATOR_NAME, OPERATOR_PHONE, hashed, True))

    role_id = str(uuid.uuid4())
    cur.execute("""
        INSERT INTO user_roles (id, user_id, carrier_id, role, granted_by)
        VALUES (%s, %s, %s, %s, %s)
    """, (role_id, user_id, carrier_id, "owner", user_id))

    conn.commit()
    print("Created operator user (id=" + user_id + ")")
    print("  Email:   " + OPERATOR_EMAIL)
    print("  Carrier: Nehim Trucking (id=" + carrier_id + ")")
    print("  Role:    owner")
    print()
    print("  POST /auth/token")
    print("    username=" + OPERATOR_EMAIL)
    print("    password=<value of NEHIM_OPERATOR_PASSWORD>")
    print()
    print("  IMPORTANT: Change the password after first login.")
    conn.close()


if __name__ == "__main__":
    seed()
