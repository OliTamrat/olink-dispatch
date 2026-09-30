"""Add staff_invites table for office-employee onboarding.

Until now the only way to add an office user to a carrier was a seed script run
against the database. The owner can now invite an employee by email with a role;
the employee opens a single-use link, sets a password, and gets a user_roles row
on that carrier. Only a SHA-256 of the token is stored.

Row-level security matches the other tenant tables (migration 0021).

Revision ID: 0027
Revises: 0026
Create Date: 2026-09-30
"""

from alembic import op

revision = "0027"
down_revision = "0026"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS staff_invites (
            id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            carrier_id       UUID NOT NULL REFERENCES carriers(id) ON DELETE CASCADE,
            email            TEXT NOT NULL,
            full_name        TEXT NOT NULL,
            role             TEXT NOT NULL,
            token_hash       TEXT NOT NULL UNIQUE,
            invited_by       UUID REFERENCES users(id) ON DELETE SET NULL,
            expires_at       TIMESTAMP NOT NULL,
            accepted_at      TIMESTAMP,
            accepted_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
            revoked_at       TIMESTAMP,
            created_at       TIMESTAMP DEFAULT now(),
            CONSTRAINT ck_staff_invite_role CHECK (
                role IN ('owner','dispatcher','driver_manager','accountant','read_only')
            )
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS idx_staff_invite_carrier ON staff_invites (carrier_id)"
    )
    # At most one pending invite per email per carrier.
    op.execute(
        """
        CREATE UNIQUE INDEX IF NOT EXISTS uq_staff_invite_pending
            ON staff_invites (carrier_id, lower(email))
            WHERE accepted_at IS NULL AND revoked_at IS NULL
        """
    )
    op.execute("ALTER TABLE staff_invites ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE staff_invites FORCE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY staff_invites_tenant_isolation ON staff_invites "
        "USING (carrier_id = current_setting('app.current_carrier_id', true)::uuid)"
    )


def downgrade() -> None:
    op.execute("DROP POLICY IF EXISTS staff_invites_tenant_isolation ON staff_invites")
    op.execute("DROP INDEX IF EXISTS uq_staff_invite_pending")
    op.execute("DROP INDEX IF EXISTS idx_staff_invite_carrier")
    op.execute("DROP TABLE IF EXISTS staff_invites")
