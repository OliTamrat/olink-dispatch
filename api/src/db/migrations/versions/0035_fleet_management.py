"""Fleet management: remove (archive) drivers and trucks, and a trailers table.

Until now drivers and trucks could only be added by Olink with a seed script.
A carrier now adds, edits and removes them from the dashboard and the Dispatch
app. Removing keeps the row (and every load, settlement and fuel entry that
points at it) and stamps `archived_at`; an archived driver can no longer sign
in to the Driver app, and archived drivers and trucks drop out of every
"who can take this load" list. Restoring clears the stamp.

Also adds the fields the edit forms need for renewals (driver medical card,
truck registration and annual inspection) and a free-text note on each.

Trailers were a `trailer_type` / `trailer_tag` pair on the truck. A fleet swaps
trailers between trucks, so they get their own table, with the truck they are
hooked to (optional). Row-level security matches the other tenant tables
(migration 0021).

Additive only: new nullable columns and a new table. Existing rows are untouched.

Revision ID: 0035
Revises: 0034
Create Date: 2026-12-13
"""

import sqlalchemy as sa
from alembic import op

revision = "0035"
down_revision = "0034"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Drivers
    op.add_column("drivers", sa.Column("archived_at", sa.DateTime(), nullable=True))
    op.add_column(
        "drivers",
        sa.Column(
            "archived_by_user_id",
            sa.UUID(),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.add_column("drivers", sa.Column("medical_card_expiry", sa.Date(), nullable=True))
    op.add_column("drivers", sa.Column("notes", sa.Text(), nullable=True))

    # Trucks
    op.add_column("trucks", sa.Column("archived_at", sa.DateTime(), nullable=True))
    op.add_column("trucks", sa.Column("registration_expiry", sa.Date(), nullable=True))
    op.add_column("trucks", sa.Column("inspection_due", sa.Date(), nullable=True))
    op.add_column("trucks", sa.Column("notes", sa.Text(), nullable=True))

    # Trailers
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS trailers (
            id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            carrier_id          UUID NOT NULL REFERENCES carriers(id) ON DELETE CASCADE,
            unit_number         TEXT NOT NULL,
            trailer_type        TEXT,
            length_ft           INTEGER,
            vin                 TEXT,
            plate               TEXT,
            plate_state         TEXT,
            year                INTEGER,
            make                TEXT,
            registration_expiry DATE,
            inspection_due      DATE,
            current_truck_id    UUID REFERENCES trucks(id) ON DELETE SET NULL,
            notes               TEXT,
            archived_at         TIMESTAMP,
            created_at          TIMESTAMP DEFAULT now(),
            CONSTRAINT ck_trailer_type CHECK (
                trailer_type IN ('dry_van','reefer','flatbed','step_deck','other')
            )
        )
        """
    )
    op.execute("CREATE INDEX IF NOT EXISTS idx_trailers_carrier ON trailers (carrier_id)")
    op.execute("ALTER TABLE trailers ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE trailers FORCE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY trailers_tenant_isolation ON trailers "
        "USING (carrier_id = current_setting('app.current_carrier_id', true)::uuid)"
    )


def downgrade() -> None:
    op.execute("DROP POLICY IF EXISTS trailers_tenant_isolation ON trailers")
    op.execute("DROP INDEX IF EXISTS idx_trailers_carrier")
    op.execute("DROP TABLE IF EXISTS trailers")
    for col in ("notes", "inspection_due", "registration_expiry", "archived_at"):
        op.drop_column("trucks", col)
    for col in ("notes", "medical_card_expiry", "archived_by_user_id", "archived_at"):
        op.drop_column("drivers", col)
