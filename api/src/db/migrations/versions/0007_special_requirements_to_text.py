"""Convert loads.special_requirements from TEXT[] to TEXT.

The ORM model maps this column as Text (str | None) but the initial
migration created it as TEXT[].  Convert in-place, joining any existing
array values with ' | ' so no data is lost.

Revision ID: 0007_special_requirements_to_text
Revises: 0006_driver_settlements
Create Date: 2026-05-23
"""

from alembic import op
import sqlalchemy as sa

revision = "0007_specreq_to_text"
down_revision = "0006_driver_settlements"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        ALTER TABLE loads
        ALTER COLUMN special_requirements
        TYPE TEXT
        USING array_to_string(special_requirements, ' | ')
    """)


def downgrade() -> None:
    op.execute("""
        ALTER TABLE loads
        ALTER COLUMN special_requirements
        TYPE TEXT[]
        USING string_to_array(special_requirements, ' | ')
    """)
