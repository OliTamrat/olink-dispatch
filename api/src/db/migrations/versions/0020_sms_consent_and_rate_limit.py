"""SMS consent tracking and rate-limit log for drivers.

Phase 6 trust hardening:
- drivers: sms_consent_at, sms_consent_language, sms_opted_out, sms_opted_out_at
- sms_send_log: lightweight table for per-driver SMS rate limiting

Revision ID: 0020
Revises: 0019
Create Date: 2026-07-01
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID


revision: str = "0020"
down_revision: str = "0019"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # -- drivers: SMS consent fields --
    op.add_column(
        "drivers",
        sa.Column("sms_consent_at", sa.DateTime(), nullable=True),
    )
    op.add_column(
        "drivers",
        sa.Column("sms_consent_language", sa.Text(), nullable=True),
    )
    op.add_column(
        "drivers",
        sa.Column("sms_opted_out", sa.Boolean(), server_default="false", nullable=False),
    )
    op.add_column(
        "drivers",
        sa.Column("sms_opted_out_at", sa.DateTime(), nullable=True),
    )

    # -- sms_send_log: lightweight rate-limit tracking --
    op.create_table(
        "sms_send_log",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column(
            "driver_id",
            UUID(as_uuid=True),
            sa.ForeignKey("drivers.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "carrier_id",
            UUID(as_uuid=True),
            sa.ForeignKey("carriers.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("message_body", sa.Text(), nullable=True),
        sa.Column("twilio_sid", sa.Text(), nullable=True),
        sa.Column("status", sa.Text(), server_default="sent", nullable=False),
        sa.Column("sent_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
    )
    op.create_index(
        "idx_sms_send_log_driver_sent",
        "sms_send_log",
        ["driver_id", "sent_at"],
    )


def downgrade() -> None:
    op.drop_index("idx_sms_send_log_driver_sent", table_name="sms_send_log")
    op.drop_table("sms_send_log")
    op.drop_column("drivers", "sms_opted_out_at")
    op.drop_column("drivers", "sms_opted_out")
    op.drop_column("drivers", "sms_consent_language")
    op.drop_column("drivers", "sms_consent_at")
