"""ROI instrumentation: tenant_metrics_daily table + carrier baseline fields.

Phase 5 trust hardening:
- tenant_metrics_daily: daily rollup of agent actions for ROI reporting
- carriers: manual_reply_latency_min, weekly_dispatch_hours baselines

Revision ID: 0019
Revises: 0018
Create Date: 2026-07-01
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID


revision: str = "0019"
down_revision: str = "0018"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # -- tenant_metrics_daily: daily rollup table --
    op.create_table(
        "tenant_metrics_daily",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column(
            "carrier_id",
            UUID(as_uuid=True),
            sa.ForeignKey("carriers.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("date", sa.Date(), nullable=False),
        sa.Column("emails_processed", sa.Integer(), server_default="0", nullable=False),
        sa.Column("emails_auto_replied", sa.Integer(), server_default="0", nullable=False),
        sa.Column("emails_drafted", sa.Integer(), server_default="0", nullable=False),
        sa.Column("emails_escalated", sa.Integer(), server_default="0", nullable=False),
        sa.Column("emails_suppressed", sa.Integer(), server_default="0", nullable=False),
        sa.Column("auto_reply_rate", sa.Float(), nullable=True),
        sa.Column("median_reply_latency_ms", sa.Integer(), nullable=True),
        sa.Column("drafts_approved", sa.Integer(), server_default="0", nullable=False),
        sa.Column("drafts_edited", sa.Integer(), server_default="0", nullable=False),
        sa.Column("drafts_rejected", sa.Integer(), server_default="0", nullable=False),
        sa.Column("loads_booked", sa.Integer(), server_default="0", nullable=False),
        sa.Column("total_llm_cost_usd", sa.Float(), server_default="0", nullable=False),
        sa.Column("total_sms_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("total_sms_cost_usd", sa.Float(), server_default="0", nullable=False),
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("carrier_id", "date", name="uq_tenant_metrics_carrier_date"),
    )
    op.create_index(
        "idx_tenant_metrics_carrier_date",
        "tenant_metrics_daily",
        ["carrier_id", "date"],
    )

    # -- carriers: baseline fields for ROI computation --
    op.add_column(
        "carriers",
        sa.Column("manual_reply_latency_min", sa.Float(), nullable=True),
    )
    op.add_column(
        "carriers",
        sa.Column("weekly_dispatch_hours", sa.Float(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("carriers", "weekly_dispatch_hours")
    op.drop_column("carriers", "manual_reply_latency_min")
    op.drop_index("idx_tenant_metrics_carrier_date", table_name="tenant_metrics_daily")
    op.drop_table("tenant_metrics_daily")
