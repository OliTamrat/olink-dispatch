"""Inbox fraud shield.

* `email_threads.risk_flags`: the fraud warnings found on a thread's emails
  (look-alike sender, changed payment details, a broker whose FMCSA record just
  changed), written in our own words. A thread with any warning never gets an
  automatic reply.
* `carriers.fraud_domains`: sender domains the office marked as fraud, so the
  next email from one is flagged straight away.

Additive only: two nullable columns.

Revision ID: 0041
Revises: 0040
Create Date: 2026-12-15
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ARRAY, JSONB

revision = "0041"
down_revision = "0040"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("email_threads", sa.Column("risk_flags", JSONB(), nullable=True))
    op.add_column("carriers", sa.Column("fraud_domains", ARRAY(sa.Text()), nullable=True))


def downgrade() -> None:
    op.drop_column("carriers", "fraud_domains")
    op.drop_column("email_threads", "risk_flags")
