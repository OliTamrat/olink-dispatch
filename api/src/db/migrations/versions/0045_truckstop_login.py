"""Truckstop load search: the carrier's own Truckstop login, encrypted.

* `carriers.truckstop_login_encrypted`: the carrier's Truckstop user name,
  password and integration ID as one AES-256-GCM encrypted JSON string
  (src/services/encryption.py), or NULL. Saved and cleared by the owner in
  Settings; the password is never sent back.

Additive only: one nullable column.

Revision ID: 0045
Revises: 0044
Create Date: 2026-12-16
"""

import sqlalchemy as sa
from alembic import op

revision = "0045"
down_revision = "0044"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("carriers", sa.Column("truckstop_login_encrypted", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("carriers", "truckstop_login_encrypted")
