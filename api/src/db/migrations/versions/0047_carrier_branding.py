"""A carrier's own logo and brand colour.

* `carriers.logo_path`: where the carrier's cleaned logo is kept in the private
  `load-documents` bucket ({carrier_id}/branding/logo-<hash>.png|jpg), or NULL.
* `carriers.brand_color`: the carrier's colour as #rrggbb, or NULL for Olink
  Dispatch's violet. Only colours readable on white are saved
  (src/services/branding.py), and the check below keeps the format honest.

Additive only: two nullable columns and a format check that every existing
row (all NULL) already meets.

Revision ID: 0047
Revises: 0046
Create Date: 2026-12-18
"""

import sqlalchemy as sa
from alembic import op

revision = "0047"
down_revision = "0046"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("carriers", sa.Column("logo_path", sa.Text(), nullable=True))
    op.add_column("carriers", sa.Column("brand_color", sa.Text(), nullable=True))
    op.create_check_constraint(
        "ck_carrier_brand_color",
        "carriers",
        "brand_color IS NULL OR brand_color ~ '^#[0-9a-f]{6}$'",
    )


def downgrade() -> None:
    op.drop_constraint("ck_carrier_brand_color", "carriers", type_="check")
    op.drop_column("carriers", "brand_color")
    op.drop_column("carriers", "logo_path")
