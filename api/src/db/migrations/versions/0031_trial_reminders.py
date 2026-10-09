"""Trial reminders: remember when the "ends in 2 days" email went out.

The daily subscription cron emails a carrier once per period when it is about
to end (ADR-0018). This timestamp makes that idempotent; renewal clears it.

Revision ID: 0031
Revises: 0030
Create Date: 2026-10-09
"""

import sqlalchemy as sa
from alembic import op

revision = "0031"
down_revision = "0030"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "carriers",
        sa.Column("subscription_reminder_sent_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("carriers", "subscription_reminder_sent_at")
