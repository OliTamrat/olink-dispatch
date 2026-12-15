"""Driver pay types: per mile, percent of the load, or a weekly salary.

Until now every driver was paid the load minus their dispatch fee (the
owner-operator model). Company drivers are paid other ways, so each driver now
has a pay type:

* `dispatch_fee` (default, every existing driver): load pay minus their own
  dispatch fee rate (`commission_rate`). Nothing about these drivers changes.
* `percent`: a share of each load's pay (`pay_rate` is the percent, 0-100).
* `per_mile`: loaded miles times `pay_rate` dollars a mile.
* `salary`: `pay_rate` dollars a week, whatever is hauled.

`fuel_from_pay` says whether fleet-card fuel comes out of the driver's pay.
NULL means the usual rule for the pay type: yes for dispatch-fee drivers, no
for the others, whose fuel the carrier pays.

Additive only: three nullable or defaulted columns.

Revision ID: 0043
Revises: 0042
Create Date: 2026-12-15
"""

import sqlalchemy as sa
from alembic import op

revision = "0043"
down_revision = "0042"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "drivers",
        sa.Column("pay_type", sa.Text(), nullable=False, server_default="dispatch_fee"),
    )
    op.add_column("drivers", sa.Column("pay_rate", sa.Numeric(10, 4), nullable=True))
    op.add_column("drivers", sa.Column("fuel_from_pay", sa.Boolean(), nullable=True))
    op.create_check_constraint(
        "ck_driver_pay_type",
        "drivers",
        "pay_type IN ('dispatch_fee','percent','per_mile','salary')",
    )
    op.create_check_constraint(
        "ck_driver_pay_rate",
        "drivers",
        "pay_rate IS NULL OR pay_rate >= 0",
    )


def downgrade() -> None:
    op.drop_constraint("ck_driver_pay_rate", "drivers", type_="check")
    op.drop_constraint("ck_driver_pay_type", "drivers", type_="check")
    op.drop_column("drivers", "fuel_from_pay")
    op.drop_column("drivers", "pay_rate")
    op.drop_column("drivers", "pay_type")
