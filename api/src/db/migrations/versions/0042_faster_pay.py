"""Faster pay: payment follow-ups drafted for overdue invoices.

* `invoice_followups`: a polite payment follow-up the daily job drafts for an
  invoice the broker hasn't paid on time (a day, a week and two weeks past
  due). It is never sent on its own: someone in the office sends or skips it.

Additive only: one new table.

Revision ID: 0042
Revises: 0041
Create Date: 2026-12-15
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

revision = "0042"
down_revision = "0041"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "invoice_followups",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "carrier_id",
            UUID(as_uuid=True),
            sa.ForeignKey("carriers.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "invoice_id",
            UUID(as_uuid=True),
            sa.ForeignKey("invoices.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("step", sa.Integer(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False, server_default="pending"),
        sa.Column("to_email", sa.Text()),
        sa.Column("subject", sa.Text(), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("days_overdue", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.Column("decided_at", sa.DateTime()),
        sa.Column(
            "decided_by_user_id",
            UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
        ),
        sa.Column("message_id", sa.Text()),
        sa.CheckConstraint(
            "status IN ('pending','sent','skipped')", name="ck_invoice_followup_status"
        ),
        sa.CheckConstraint("step IN (1,2,3)", name="ck_invoice_followup_step"),
        sa.UniqueConstraint("invoice_id", "step", name="uq_invoice_followup_step"),
    )
    op.create_index(
        "idx_invoice_followups_carrier", "invoice_followups", ["carrier_id", "status"]
    )

    # Same tenant isolation as every carrier-owned table (see 0035 trailers).
    op.execute("ALTER TABLE invoice_followups ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE invoice_followups FORCE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY invoice_followups_tenant_isolation ON invoice_followups "
        "USING (carrier_id = current_setting('app.current_carrier_id', true)::uuid)"
    )


def downgrade() -> None:
    op.execute("DROP POLICY IF EXISTS invoice_followups_tenant_isolation ON invoice_followups")
    op.drop_table("invoice_followups")
