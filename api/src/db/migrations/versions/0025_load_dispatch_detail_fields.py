"""Add dispatch-detail fields to loads.

Manual load creation only captured route/rate/commodity basics. Dispatchers
also book against the equipment type, total miles (drives the $/mi figure on
rate decisions), the broker's pickup/delivery reference numbers (gate checks
fail without them), and a reefer set-point. All nullable — existing loads and
the email-extraction pipeline are unaffected.

IF NOT EXISTS guards: the prod loads table already carried a hand-added
"miles" column (created outside alembic via the SQL editor), which made the
plain add_column fail with DuplicateColumn and roll the whole migration
back. This revision has never successfully applied anywhere, so making it
idempotent is safe.

Revision ID: 0025
Revises: 0024
Create Date: 2026-07-26
"""

from alembic import op

revision = "0025"
down_revision = "0024"
branch_labels = None
depends_on = None

_COLUMNS = [
    ("equipment_type", "text"),
    ("miles", "integer"),
    ("pickup_number", "text"),
    ("delivery_number", "text"),
    ("temperature_f", "integer"),
]


def upgrade() -> None:
    for name, ddl_type in _COLUMNS:
        op.execute(f"alter table loads add column if not exists {name} {ddl_type}")


def downgrade() -> None:
    for name, _ in reversed(_COLUMNS):
        op.execute(f"alter table loads drop column if exists {name}")
