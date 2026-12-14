"""Owner tools: truck costs, the maintenance log and the insurance renewal date.

* `truck_costs`: money the carrier spends to run its trucks, paid once or every
  week or month, for one truck, one load or the whole fleet. The profit report
  takes these off what the trucks earned.
* `maintenance_records`: services done on a truck or trailer, what they cost
  and when the next one is due. The due dates drive maintenance reminders.
* `carriers.insurance_expiry`: when the carrier's insurance policy runs out,
  so it can be reminded with the CDL, medical card and registration dates the
  fleet tables already hold.

Additive only: two new tables and one nullable column.

Revision ID: 0039
Revises: 0038
Create Date: 2026-12-14
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

revision = "0039"
down_revision = "0038"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("carriers", sa.Column("insurance_expiry", sa.Date(), nullable=True))

    op.create_table(
        "truck_costs",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "carrier_id",
            UUID(as_uuid=True),
            sa.ForeignKey("carriers.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("truck_id", UUID(as_uuid=True), sa.ForeignKey("trucks.id", ondelete="SET NULL")),
        sa.Column("load_id", UUID(as_uuid=True), sa.ForeignKey("loads.id", ondelete="SET NULL")),
        sa.Column("category", sa.Text(), nullable=False),
        sa.Column("label", sa.Text()),
        sa.Column("amount", sa.Numeric(10, 2), nullable=False),
        sa.Column("repeats", sa.Text(), nullable=False, server_default="once"),
        sa.Column("starts_on", sa.Date(), nullable=False),
        sa.Column("ends_on", sa.Date()),
        sa.Column("vendor", sa.Text()),
        sa.Column("notes", sa.Text()),
        sa.Column(
            "created_by_user_id",
            UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
        ),
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint(
            "category IN ('truck_payment','insurance','repair','tires','tolls','permits',"
            "'parking','registration','other')",
            name="ck_truck_cost_category",
        ),
        sa.CheckConstraint("repeats IN ('once','weekly','monthly')", name="ck_truck_cost_repeats"),
        sa.CheckConstraint("amount > 0", name="ck_truck_cost_amount"),
    )
    op.create_index("idx_truck_costs_carrier", "truck_costs", ["carrier_id", "starts_on"])
    op.create_index("idx_truck_costs_truck", "truck_costs", ["truck_id"])

    op.create_table(
        "maintenance_records",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "carrier_id",
            UUID(as_uuid=True),
            sa.ForeignKey("carriers.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("truck_id", UUID(as_uuid=True), sa.ForeignKey("trucks.id", ondelete="CASCADE")),
        sa.Column(
            "trailer_id", UUID(as_uuid=True), sa.ForeignKey("trailers.id", ondelete="CASCADE")
        ),
        sa.Column("service", sa.Text(), nullable=False),
        sa.Column("label", sa.Text()),
        sa.Column("performed_on", sa.Date(), nullable=False),
        sa.Column("odometer_miles", sa.Integer()),
        sa.Column("cost", sa.Numeric(10, 2)),
        sa.Column("vendor", sa.Text()),
        sa.Column("notes", sa.Text()),
        sa.Column("next_due_on", sa.Date()),
        sa.Column("next_due_miles", sa.Integer()),
        sa.Column(
            "created_by_user_id",
            UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
        ),
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint(
            "service IN ('oil_change','pm_service','tires','brakes','inspection','repair','other')",
            name="ck_maintenance_service",
        ),
        sa.CheckConstraint("num_nonnulls(truck_id, trailer_id) = 1", name="ck_maintenance_unit"),
        sa.CheckConstraint("cost IS NULL OR cost >= 0", name="ck_maintenance_cost"),
    )
    op.create_index(
        "idx_maintenance_carrier", "maintenance_records", ["carrier_id", "performed_on"]
    )
    op.create_index("idx_maintenance_truck", "maintenance_records", ["truck_id"])
    op.create_index("idx_maintenance_trailer", "maintenance_records", ["trailer_id"])

    # Same tenant isolation as every carrier-owned table (see 0035 trailers).
    for table in ("truck_costs", "maintenance_records"):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY {table}_tenant_isolation ON {table} "
            "USING (carrier_id = current_setting('app.current_carrier_id', true)::uuid)"
        )


def downgrade() -> None:
    for table in ("truck_costs", "maintenance_records"):
        op.execute(f"DROP POLICY IF EXISTS {table}_tenant_isolation ON {table}")
    op.drop_table("maintenance_records")
    op.drop_table("truck_costs")
    op.drop_column("carriers", "insurance_expiry")
