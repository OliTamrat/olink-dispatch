"""Add agent_actions audit table and carrier confidence threshold.

Phase 2 trust hardening: Auditability, Confidence Gating & Templated Retrieval.
- agent_actions: full audit trail for every AI-processed email
- carriers.agent_confidence_threshold: per-carrier confidence gate

Revision ID: 0017
Revises: 0016
Create Date: 2026-07-01
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY, UUID


revision: str = "0017"
down_revision: str = "0016"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # -- agent_actions table --
    op.create_table(
        "agent_actions",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column(
            "carrier_id",
            UUID(as_uuid=True),
            sa.ForeignKey("carriers.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "email_message_id",
            UUID(as_uuid=True),
            sa.ForeignKey("email_messages.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "thread_id",
            UUID(as_uuid=True),
            sa.ForeignKey("email_threads.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("intent", sa.Text(), nullable=True),
        sa.Column("classifier_confidence", sa.Float(), nullable=True),
        sa.Column("action", sa.Text(), nullable=False),
        sa.Column("fields_sent", ARRAY(sa.Text()), nullable=True),
        sa.Column("outbound_body", sa.Text(), nullable=True),
        sa.Column("broker_verification_status", sa.Text(), nullable=True),
        sa.Column("model_version", sa.Text(), nullable=True),
        sa.Column("prompt_version", sa.Text(), nullable=True),
        sa.Column("latency_ms", sa.Integer(), nullable=True),
        sa.Column("llm_cost_usd", sa.Float(), nullable=True),
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.now()),
        sa.CheckConstraint(
            "action IN ('auto_reply', 'drafted', 'escalated', 'suppressed')",
            name="ck_agent_action_type",
        ),
    )
    op.create_index("idx_agent_actions_carrier", "agent_actions", ["carrier_id", "created_at"])
    op.create_index("idx_agent_actions_thread", "agent_actions", ["thread_id"])
    op.create_index("idx_agent_actions_intent", "agent_actions", ["intent", "action"])

    # -- carrier confidence threshold --
    op.add_column(
        "carriers",
        sa.Column(
            "agent_confidence_threshold",
            sa.Float(),
            server_default="0.85",
            nullable=False,
        ),
    )


def downgrade() -> None:
    op.drop_column("carriers", "agent_confidence_threshold")
    op.drop_index("idx_agent_actions_intent", table_name="agent_actions")
    op.drop_index("idx_agent_actions_thread", table_name="agent_actions")
    op.drop_index("idx_agent_actions_carrier", table_name="agent_actions")
    op.drop_table("agent_actions")
