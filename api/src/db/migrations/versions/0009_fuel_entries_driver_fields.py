"""Add odometer_miles and fleet_card columns to fuel_transactions for driver PWA sync.

Revision ID: 0009_fuel_entries_driver_fields
Revises: 0008_load_documents
Create Date: 2026-06-19
"""

from alembic import op
import sqlalchemy as sa

revision = "0009_fuel_entries_driver_fields"
down_revision = "0008_load_documents"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "fuel_transactions",
        sa.Column("odometer_miles", sa.Numeric(8, 1), nullable=True),
    )
    op.add_column(
        "fuel_transactions",
        sa.Column("fleet_card", sa.Boolean, nullable=False, server_default="false"),
    )
    op.create_index(
        "idx_fuel_driver_fleet_card",
        "fuel_transactions",
        ["driver_id", "fleet_card", "transacted_at"],
    )


def downgrade() -> None:
    op.drop_index("idx_fuel_driver_fleet_card", table_name="fuel_transactions")
    op.drop_column("fuel_transactions", "fleet_card")
    op.drop_column("fuel_transactions", "odometer_miles")
