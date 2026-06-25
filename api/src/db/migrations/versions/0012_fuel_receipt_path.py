"""Add receipt_path to fuel_transactions for driver receipt photos.

Revision ID: 0012_fuel_receipt_path
Revises: 0011_device_tokens
Create Date: 2026-06-25
"""

import sqlalchemy as sa
from alembic import op

revision = "0012_fuel_receipt_path"
down_revision = "0011_device_tokens"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "fuel_transactions",
        sa.Column("receipt_path", sa.Text(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("fuel_transactions", "receipt_path")
