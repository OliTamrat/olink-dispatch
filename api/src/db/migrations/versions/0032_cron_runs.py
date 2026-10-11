"""cron_runs: one row per scheduled job per slot, so a daily job runs once.

The API runs the daily subscription sweep itself off incoming requests, and the
GitHub workflow can call the same job. Whoever inserts (job, slot) first runs
it; everyone else skips (ADR-0018 addendum).

Revision ID: 0032
Revises: 0031
Create Date: 2026-10-11
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0032"
down_revision = "0031"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "cron_runs",
        sa.Column("job", sa.Text(), primary_key=True),
        sa.Column("slot", sa.Date(), primary_key=True),
        sa.Column("source", sa.Text(), nullable=True),
        sa.Column(
            "started_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("result", postgresql.JSONB(), nullable=True),
    )


def downgrade() -> None:
    op.drop_table("cron_runs")
