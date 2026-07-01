"""Add trace_id column to agent_actions for per-email trace correlation.

Phase 8 observability: every pipeline execution gets a unique trace_id
stored alongside the agent action, enabling end-to-end log correlation.

Revision ID: 0022
Revises: 0021
"""

from alembic import op
import sqlalchemy as sa


# revision identifiers
revision = "0022"
down_revision = "0021"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "agent_actions",
        sa.Column("trace_id", sa.Text(), nullable=True),
    )
    op.create_index("idx_agent_actions_trace_id", "agent_actions", ["trace_id"])


def downgrade() -> None:
    op.drop_index("idx_agent_actions_trace_id", table_name="agent_actions")
    op.drop_column("agent_actions", "trace_id")
