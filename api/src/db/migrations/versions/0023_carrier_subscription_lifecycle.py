"""Add subscription lifecycle columns to carriers (status, period end, enforced).

Existing carriers backfill to status='active', period_end=NULL (no expiry),
enforced=false — so nothing is locked out until real billing is turned on.

Revision ID: 0023
Revises: 0022
Create Date: 2026-07-03
"""

import sqlalchemy as sa
from alembic import op

revision = "0023"
down_revision = "0022"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "carriers",
        sa.Column("subscription_status", sa.Text(), nullable=False, server_default="active"),
    )
    op.add_column(
        "carriers",
        sa.Column("subscription_current_period_end", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "carriers",
        sa.Column("subscription_enforced", sa.Boolean(), nullable=False, server_default="false"),
    )
    op.create_index(
        "idx_carrier_sub_period_end",
        "carriers",
        ["subscription_status", "subscription_current_period_end"],
    )


def downgrade() -> None:
    op.drop_index("idx_carrier_sub_period_end", table_name="carriers")
    op.drop_column("carriers", "subscription_enforced")
    op.drop_column("carriers", "subscription_current_period_end")
    op.drop_column("carriers", "subscription_status")
