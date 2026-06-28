"""Add commission_rate to drivers table.

Per-driver commission percentage (e.g. 7.00 = 7%).
Seeded for Nehm Trucking: Getu 7%, Sisay 8%, Mesfin 10%.

Revision ID: 0014_driver_commission_rate
Revises: 0013_ifta_tables
Create Date: 2026-06-27
"""

import sqlalchemy as sa
from alembic import op

revision = "0014_driver_commission_rate"
down_revision = "0013_ifta_tables"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("drivers", sa.Column("commission_rate", sa.Numeric(5, 2), nullable=True))

    # Seed commission rates for Nehm Trucking drivers
    op.execute("""
        UPDATE drivers SET commission_rate = 7.00
        WHERE full_name = 'Getu Michael' AND commission_rate IS NULL;
    """)
    op.execute("""
        UPDATE drivers SET commission_rate = 8.00
        WHERE full_name = 'Sisay Beyene' AND commission_rate IS NULL;
    """)
    op.execute("""
        UPDATE drivers SET commission_rate = 10.00
        WHERE full_name = 'Mesfin Tebbeno' AND commission_rate IS NULL;
    """)


def downgrade() -> None:
    op.drop_column("drivers", "commission_rate")
