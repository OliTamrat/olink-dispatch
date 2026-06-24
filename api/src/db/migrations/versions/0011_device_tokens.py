"""Add device_tokens table for Expo push notifications.

Stores one Expo push token per native-app install. Either user_id (operator
app) or driver_id (driver app) is populated. Scoped by carrier_id.

Revision ID: 0011_device_tokens
Revises: 0009_fuel_entries_driver_fields
Create Date: 2026-06-24

Note: migration 0010 is reserved for the Phase A Load Finder (not yet
committed). If that lands first, rebase this revision's down_revision onto it.
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0011_device_tokens"
down_revision = "0009_fuel_entries_driver_fields"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "device_tokens",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("carrier_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("driver_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("token", sa.Text(), nullable=False),
        sa.Column("platform", sa.Text(), nullable=True),
        sa.Column("role", sa.Text(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True),
            server_default=sa.func.now(), nullable=False,
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True),
            server_default=sa.func.now(), nullable=False,
        ),
        sa.Column("last_used_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["carrier_id"], ["carriers.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["driver_id"], ["drivers.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("token", name="uq_device_token"),
        sa.CheckConstraint("role IN ('operator','driver')", name="ck_device_token_role"),
        sa.CheckConstraint("platform IN ('ios','android','web')", name="ck_device_token_platform"),
    )
    op.create_index("idx_device_token_carrier", "device_tokens", ["carrier_id"])
    op.create_index("idx_device_token_driver", "device_tokens", ["driver_id"])
    op.create_index("idx_device_token_user", "device_tokens", ["user_id"])


def downgrade() -> None:
    op.drop_index("idx_device_token_user", table_name="device_tokens")
    op.drop_index("idx_device_token_driver", table_name="device_tokens")
    op.drop_index("idx_device_token_carrier", table_name="device_tokens")
    op.drop_table("device_tokens")
