"""Broker records the carrier keeps, and the FMCSA check on each one.

The `brokers` table has existed since the first schema and the email pipeline
reads it to decide whether a sender is a known broker, but nothing ever wrote
to it, so every broker email arrived as a new sender. This adds what a
dispatcher needs to keep a broker list:

* the broker's main contact and the email and address invoices go to;
* the result of the last FMCSA check: a short verdict, when it ran and what
  FMCSA returned, so a reader can see why it says what it says;
* when the record was last changed.

Additive only: new nullable columns and one index.

Revision ID: 0038
Revises: 0037
Create Date: 2026-12-13
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0038"
down_revision = "0037"
branch_labels = None
depends_on = None

_COLUMNS = (
    ("contact_name", sa.Text()),
    ("email", sa.Text()),
    ("phone", sa.Text()),
    ("billing_email", sa.Text()),
    ("billing_address", sa.Text()),
    ("fmcsa_status", sa.Text()),
    ("fmcsa_checked_at", sa.DateTime()),
    ("fmcsa_data", JSONB()),
    ("updated_at", sa.DateTime()),
)


def upgrade() -> None:
    for name, col_type in _COLUMNS:
        op.add_column("brokers", sa.Column(name, col_type, nullable=True))
    op.execute("CREATE INDEX IF NOT EXISTS idx_brokers_carrier ON brokers (carrier_id)")
    op.execute("CREATE INDEX IF NOT EXISTS idx_loads_broker ON loads (broker_id)")


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS idx_loads_broker")
    op.execute("DROP INDEX IF EXISTS idx_brokers_carrier")
    for name, _ in reversed(_COLUMNS):
        op.drop_column("brokers", name)
