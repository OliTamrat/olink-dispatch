"""Load changes: stops, detention, lumper, truck-order-not-used, cancel.

Until now a load had one pickup and one delivery, written once when it was
booked, and there was no way to change or cancel it afterwards.

`load_stops` holds every stop of a load in order (pickup or delivery), with the
appointment window and the times the truck got there and left. The first
pickup and the last delivery are copied back onto `loads.pickup_*` and
`loads.delivery_*`, so every existing screen, report and the Driver app keep
working with no change. A load with no rows here is the old two-stop load.

Detention is billed from those arrival and departure times: hours past the
free time, times the hourly rate agreed with the broker. The office can type a
different total (`detention_amount`) when the broker agrees another figure.
Lumper is the unloading fee paid at the dock, with who paid it, so it can be
billed back to the broker or paid back to the driver. A truck order not used
(TONU) fee is the amount the broker pays when they cancel after the truck was
sent.

Cancelling keeps the load and stamps when, who and why.

Additive only: new nullable columns and a new table. Existing rows are untouched.

Revision ID: 0036
Revises: 0035
Create Date: 2026-12-13
"""

import sqlalchemy as sa
from alembic import op

revision = "0036"
down_revision = "0035"
branch_labels = None
depends_on = None

_LOAD_COLUMNS = (
    ("detention_rate", sa.Numeric(10, 2)),
    ("detention_free_hours", sa.Numeric(5, 2)),
    ("detention_amount", sa.Numeric(10, 2)),
    ("lumper_amount", sa.Numeric(10, 2)),
    ("lumper_paid_by", sa.Text()),
    ("tonu_amount", sa.Numeric(10, 2)),
    ("cancelled_at", sa.DateTime()),
    ("cancel_reason", sa.Text()),
)


def upgrade() -> None:
    for name, col_type in _LOAD_COLUMNS:
        op.add_column("loads", sa.Column(name, col_type, nullable=True))
    op.add_column(
        "loads",
        sa.Column(
            "cancelled_by_user_id",
            sa.UUID(),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.create_check_constraint(
        "ck_load_lumper_paid_by",
        "loads",
        "lumper_paid_by IS NULL OR lumper_paid_by IN ('driver','carrier','broker','shipper')",
    )

    op.execute(
        """
        CREATE TABLE IF NOT EXISTS load_stops (
            id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            carrier_id    UUID NOT NULL REFERENCES carriers(id) ON DELETE CASCADE,
            load_id       UUID NOT NULL REFERENCES loads(id) ON DELETE CASCADE,
            seq           INTEGER NOT NULL,
            kind          TEXT NOT NULL,
            location      TEXT NOT NULL,
            appt_start    TIMESTAMP,
            appt_end      TIMESTAMP,
            reference     TEXT,
            contact_phone TEXT,
            notes         TEXT,
            arrived_at    TIMESTAMP,
            departed_at   TIMESTAMP,
            created_at    TIMESTAMP DEFAULT now(),
            CONSTRAINT ck_load_stop_kind CHECK (kind IN ('pickup','delivery')),
            CONSTRAINT uq_load_stop_seq UNIQUE (load_id, seq) DEFERRABLE INITIALLY DEFERRED
        )
        """
    )
    op.execute("CREATE INDEX IF NOT EXISTS idx_load_stops_load ON load_stops (load_id, seq)")
    op.execute("CREATE INDEX IF NOT EXISTS idx_load_stops_carrier ON load_stops (carrier_id)")
    op.execute("ALTER TABLE load_stops ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE load_stops FORCE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY load_stops_tenant_isolation ON load_stops "
        "USING (carrier_id = current_setting('app.current_carrier_id', true)::uuid)"
    )


def downgrade() -> None:
    op.execute("DROP POLICY IF EXISTS load_stops_tenant_isolation ON load_stops")
    op.execute("DROP INDEX IF EXISTS idx_load_stops_carrier")
    op.execute("DROP INDEX IF EXISTS idx_load_stops_load")
    op.execute("DROP TABLE IF EXISTS load_stops")
    op.drop_constraint("ck_load_lumper_paid_by", "loads", type_="check")
    op.drop_column("loads", "cancelled_by_user_id")
    for name, _ in reversed(_LOAD_COLUMNS):
        op.drop_column("loads", name)
