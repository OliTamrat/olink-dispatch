"""carriers.driver_brief_push: send drivers the morning day brief (default on).

The driver app's day brief (ADR-0020) is pushed once each morning, around
5 AM on the carrier's clock. A carrier can turn it off; it starts on.

Revision ID: 0034
Revises: 0033
Create Date: 2026-10-11
"""

import sqlalchemy as sa
from alembic import op

revision = "0034"
down_revision = "0033"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "carriers",
        sa.Column("driver_brief_push", sa.Boolean(), nullable=False, server_default=sa.true()),
    )


def downgrade() -> None:
    op.drop_column("carriers", "driver_brief_push")
