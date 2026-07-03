"""Add carrier billing interval + stripe_events idempotency table.

- carriers.subscription_interval ('monthly'|'yearly', default 'monthly') so the
  chosen plan cadence survives renewals and drives the billing UI.
- stripe_events(event_id PK) — dedupe at-least-once webhook deliveries so a
  redelivered payment event can't extend a subscription twice.

Revision ID: 0024
Revises: 0023
Create Date: 2026-07-03
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0024"
down_revision = "0023"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "carriers",
        sa.Column(
            "subscription_interval", sa.Text(), nullable=False, server_default="monthly"
        ),
    )
    op.create_table(
        "stripe_events",
        sa.Column("event_id", sa.Text(), primary_key=True),
        sa.Column("event_type", sa.Text(), nullable=True),
        sa.Column("carrier_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
    )


def downgrade() -> None:
    op.drop_table("stripe_events")
    op.drop_column("carriers", "subscription_interval")
