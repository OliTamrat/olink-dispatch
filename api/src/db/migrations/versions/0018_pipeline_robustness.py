"""Pipeline robustness: idempotent ingestion, processing state machine, dead-letter queue.

Phase 4 trust hardening:
- email_messages: processing_status state machine, processing_attempts, processing_error
- failed_emails: dead-letter queue for emails that exceed max retry attempts

Revision ID: 0018
Revises: 0017
Create Date: 2026-07-01
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID


revision: str = "0018"
down_revision: str = "0017"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # -- email_messages: processing state machine columns --
    op.add_column(
        "email_messages",
        sa.Column(
            "processing_status",
            sa.Text(),
            server_default="received",
            nullable=False,
        ),
    )
    op.create_check_constraint(
        "ck_msg_processing_status",
        "email_messages",
        "processing_status IN ('received','classified','replied','queued','done','failed')",
    )
    op.add_column(
        "email_messages",
        sa.Column("processing_attempts", sa.Integer(), server_default="0", nullable=False),
    )
    op.add_column(
        "email_messages",
        sa.Column("processing_error", sa.Text(), nullable=True),
    )

    # gmail_message_id already has a unique constraint from the original schema,
    # so no need to add another UNIQUE on it.

    # -- failed_emails: dead-letter queue --
    op.create_table(
        "failed_emails",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column(
            "carrier_id",
            UUID(as_uuid=True),
            sa.ForeignKey("carriers.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "thread_id",
            UUID(as_uuid=True),
            sa.ForeignKey("email_threads.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "message_id",
            UUID(as_uuid=True),
            sa.ForeignKey("email_messages.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("provider_message_id", sa.Text(), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("error_type", sa.Text(), nullable=True),
        sa.Column("attempts", sa.Integer(), server_default="1", nullable=False),
        sa.Column("resolved", sa.Boolean(), server_default="false", nullable=False),
        sa.Column("resolved_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("idx_failed_emails_carrier", "failed_emails", ["carrier_id", "resolved"])


def downgrade() -> None:
    op.drop_index("idx_failed_emails_carrier", table_name="failed_emails")
    op.drop_table("failed_emails")
    op.drop_constraint("ck_msg_processing_status", "email_messages", type_="check")
    op.drop_column("email_messages", "processing_error")
    op.drop_column("email_messages", "processing_attempts")
    op.drop_column("email_messages", "processing_status")
