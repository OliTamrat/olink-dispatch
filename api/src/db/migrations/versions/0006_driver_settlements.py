"""Add driver_settlements table for payroll/paystub persistence.

Revision ID: 0006_driver_settlements
Revises: b78d6fb08bb9
Create Date: 2026-05-23
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID, JSONB

revision = "0006_driver_settlements"
down_revision = "b78d6fb08bb9"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "driver_settlements",
        sa.Column("id", UUID(as_uuid=True), primary_key=True, server_default=sa.text("gen_random_uuid()")),
        sa.Column("carrier_id", UUID(as_uuid=True), sa.ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False),
        sa.Column("driver_id", UUID(as_uuid=True), sa.ForeignKey("drivers.id", ondelete="SET NULL"), nullable=True),
        sa.Column("driver_name", sa.Text, nullable=False),
        sa.Column("driver_phone", sa.Text, nullable=True),
        sa.Column("truck_unit", sa.Text, nullable=True),
        sa.Column("carrier_name", sa.Text, nullable=True),
        sa.Column("period_start", sa.Date, nullable=False),
        sa.Column("period_end", sa.Date, nullable=False),
        sa.Column("loads", JSONB, nullable=False, server_default=sa.text("'[]'")),
        sa.Column("deductions", JSONB, nullable=False, server_default=sa.text("'[]'")),
        sa.Column("gross_pay", sa.Numeric(12, 2), nullable=False, server_default="0"),
        sa.Column("net_pay", sa.Numeric(12, 2), nullable=False, server_default="0"),
        sa.Column("status", sa.Text, nullable=False, server_default="'draft'"),
        sa.Column("notes", sa.Text, nullable=True),
        sa.Column("created_at", sa.TIMESTAMP(timezone=True), server_default=sa.text("now()")),
        sa.Column("updated_at", sa.TIMESTAMP(timezone=True), server_default=sa.text("now()")),
    )
    op.create_index("ix_driver_settlements_carrier_id", "driver_settlements", ["carrier_id"])
    op.create_index("ix_driver_settlements_driver_id",  "driver_settlements", ["driver_id"])


def downgrade() -> None:
    op.drop_index("ix_driver_settlements_driver_id",  "driver_settlements")
    op.drop_index("ix_driver_settlements_carrier_id", "driver_settlements")
    op.drop_table("driver_settlements")
