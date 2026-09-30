"""Masked taxpayer IDs for drivers and office staff.

Pay statements print a masked SSN/EIN ("SSN xxx-xx-1234"). Only the type and
the last four digits are stored — never the full number — and the CHECK
constraints make it impossible to save anything longer.

Revision ID: 0030
Revises: 0029
Create Date: 2026-09-30
"""

from alembic import op

revision = "0030"
down_revision = "0029"
branch_labels = None
depends_on = None

_TABLES = ("drivers", "staff_pay_profiles")


def upgrade() -> None:
    for table in _TABLES:
        op.execute(f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS tax_id_type TEXT")
        op.execute(f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS tax_id_last4 TEXT")
        op.execute(
            f"ALTER TABLE {table} ADD CONSTRAINT ck_{table}_tax_id_type "
            f"CHECK (tax_id_type IS NULL OR tax_id_type IN ('ssn','ein'))"
        )
        op.execute(
            f"ALTER TABLE {table} ADD CONSTRAINT ck_{table}_tax_id_last4 "
            f"CHECK (tax_id_last4 IS NULL OR tax_id_last4 ~ '^[0-9]{{4}}$')"
        )


def downgrade() -> None:
    for table in _TABLES:
        op.execute(f"ALTER TABLE {table} DROP CONSTRAINT IF EXISTS ck_{table}_tax_id_last4")
        op.execute(f"ALTER TABLE {table} DROP CONSTRAINT IF EXISTS ck_{table}_tax_id_type")
        op.execute(f"ALTER TABLE {table} DROP COLUMN IF EXISTS tax_id_last4")
        op.execute(f"ALTER TABLE {table} DROP COLUMN IF EXISTS tax_id_type")
