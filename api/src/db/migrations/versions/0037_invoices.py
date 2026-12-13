"""Invoices: bill a delivered load, send it, and track it until paid.

The `invoices` table has existed since the first schema but nothing wrote to
it. This adds what billing a broker actually needs:

* every charge line (linehaul, fuel, detention, lumper, truck order not used
  and one free line), the total, and who it is billed to, copied from the load
  when the invoice is made so later edits to the load don't silently change a
  sent invoice;
* when and to whom it was sent, terms and due date, what was paid and when,
  why it was disputed or voided;
* on `carriers`: the invoice number series, default terms, where payment goes
  (remit-to) and the factoring company, its email for submissions and its fee.

Additive only: new nullable columns plus two unique indexes. The indexes are
created only when existing rows already satisfy them, so this can't fail on
old data.

Revision ID: 0037
Revises: 0036
Create Date: 2026-12-13
"""

import sqlalchemy as sa
from alembic import op

revision = "0037"
down_revision = "0036"
branch_labels = None
depends_on = None

_INVOICE_COLUMNS = (
    ("lumper_amount", sa.Numeric(10, 2)),
    ("tonu_amount", sa.Numeric(10, 2)),
    ("other_amount", sa.Numeric(10, 2)),
    ("other_label", sa.Text()),
    ("detention_detail", sa.Text()),
    ("total_amount", sa.Numeric(10, 2)),
    ("bill_to_name", sa.Text()),
    ("bill_to_email", sa.Text()),
    ("bill_to_address", sa.Text()),
    ("reference", sa.Text()),
    ("notes", sa.Text()),
    ("terms_days", sa.Integer()),
    ("sent_to", sa.Text()),
    ("factored_at", sa.DateTime()),
    ("paid_amount", sa.Numeric(10, 2)),
    ("disputed_reason", sa.Text()),
    ("void_reason", sa.Text()),
    ("voided_at", sa.DateTime()),
    ("updated_at", sa.DateTime()),
)

_CARRIER_COLUMNS = (
    ("invoice_prefix", sa.Text()),
    ("invoice_next_number", sa.Integer()),
    ("invoice_terms_days", sa.Integer()),
    ("remit_to", sa.Text()),
    ("factoring_company", sa.Text()),
    ("factoring_email", sa.Text()),
    ("factoring_fee_pct", sa.Numeric(5, 3)),
    ("factoring_remit_to", sa.Text()),
)


def upgrade() -> None:
    for name, col_type in _INVOICE_COLUMNS:
        op.add_column("invoices", sa.Column(name, col_type, nullable=True))
    op.add_column(
        "invoices",
        sa.Column(
            "created_by_user_id",
            sa.UUID(),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    for name, col_type in _CARRIER_COLUMNS:
        op.add_column("carriers", sa.Column(name, col_type, nullable=True))

    op.execute("CREATE INDEX IF NOT EXISTS idx_invoices_carrier_status ON invoices (carrier_id, status)")
    op.execute("CREATE INDEX IF NOT EXISTS idx_invoices_load ON invoices (load_id)")
    # One live invoice per load, and invoice numbers unique per carrier. Only
    # when the rows already there allow it.
    op.execute(
        """
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM invoices WHERE status <> 'void'
            GROUP BY load_id HAVING count(*) > 1
          ) THEN
            CREATE UNIQUE INDEX IF NOT EXISTS uq_invoices_live_load
              ON invoices (load_id) WHERE status <> 'void';
          END IF;
          IF NOT EXISTS (
            SELECT 1 FROM invoices WHERE invoice_number IS NOT NULL
            GROUP BY carrier_id, invoice_number HAVING count(*) > 1
          ) THEN
            CREATE UNIQUE INDEX IF NOT EXISTS uq_invoices_number
              ON invoices (carrier_id, invoice_number) WHERE invoice_number IS NOT NULL;
          END IF;
        END $$;
        """
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS uq_invoices_number")
    op.execute("DROP INDEX IF EXISTS uq_invoices_live_load")
    op.execute("DROP INDEX IF EXISTS idx_invoices_load")
    op.execute("DROP INDEX IF EXISTS idx_invoices_carrier_status")
    for name, _ in reversed(_CARRIER_COLUMNS):
        op.drop_column("carriers", name)
    op.drop_column("invoices", "created_by_user_id")
    for name, _ in reversed(_INVOICE_COLUMNS):
        op.drop_column("invoices", name)
