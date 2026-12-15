"""QuickBooks Online: the carrier's connection and each invoice's payment there.

* `carriers.accounting`: the QuickBooks connection, or NULL. Holds the
  company id (realm), the company name, the encrypted refresh token, the
  "Freight" item Dispatch bills with, and how the last sync went. Access
  tokens are never stored.
* `invoices.quickbooks_payment_id`: the payment Dispatch recorded in
  QuickBooks for a paid invoice, so it's recorded once. (`quickbooks_id`, the
  invoice there, has existed since 0002.)

Additive only: two nullable columns.

Revision ID: 0044
Revises: 0043
Create Date: 2026-12-15
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0044"
down_revision = "0043"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("carriers", sa.Column("accounting", JSONB(), nullable=True))
    op.add_column("invoices", sa.Column("quickbooks_payment_id", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("invoices", "quickbooks_payment_id")
    op.drop_column("carriers", "accounting")
