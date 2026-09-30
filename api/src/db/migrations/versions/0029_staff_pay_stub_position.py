"""Record the employee's position on each staff pay stub.

A pay stub is a record of what someone was paid *as* something. The role is
snapshotted when the stub is created so a later promotion doesn't rewrite old
stubs. Existing rows stay NULL and fall back to the person's current role.

Revision ID: 0029
Revises: 0028
Create Date: 2026-09-30
"""

from alembic import op

revision = "0029"
down_revision = "0028"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE staff_pay_stubs ADD COLUMN IF NOT EXISTS position TEXT")


def downgrade() -> None:
    op.execute("ALTER TABLE staff_pay_stubs DROP COLUMN IF EXISTS position")
