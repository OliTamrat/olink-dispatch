"""Add dispatch-detail fields to loads.

Manual load creation only captured route/rate/commodity basics. Dispatchers
also book against the equipment type, total miles (drives the $/mi figure on
rate decisions), the broker's pickup/delivery reference numbers (gate checks
fail without them), and a reefer set-point. All nullable — existing loads and
the email-extraction pipeline are unaffected.

Revision ID: 0025
Revises: 0024
Create Date: 2026-07-26
"""

import sqlalchemy as sa
from alembic import op

revision = "0025"
down_revision = "0024"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("loads", sa.Column("equipment_type", sa.Text(), nullable=True))
    op.add_column("loads", sa.Column("miles", sa.Integer(), nullable=True))
    op.add_column("loads", sa.Column("pickup_number", sa.Text(), nullable=True))
    op.add_column("loads", sa.Column("delivery_number", sa.Text(), nullable=True))
    op.add_column("loads", sa.Column("temperature_f", sa.Integer(), nullable=True))


def downgrade() -> None:
    op.drop_column("loads", "temperature_f")
    op.drop_column("loads", "delivery_number")
    op.drop_column("loads", "pickup_number")
    op.drop_column("loads", "miles")
    op.drop_column("loads", "equipment_type")
