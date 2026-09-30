"""Office-staff pay: pay profiles, pay stubs, and who dispatched each load.

Payroll covered drivers only. Office employees (dispatchers, accountants) can now
have a pay setup — weekly salary, hourly rate and/or a commission percentage —
and weekly pay stubs built from it. Olink records pay; it does not withhold tax
or move money.

Commission needs to know which loads a dispatcher handled, which nothing stored:
loads.dispatched_by_user_id is set when someone assigns the first driver or
creates the load by hand. Existing loads stay NULL.

Revision ID: 0028
Revises: 0027
Create Date: 2026-09-30
"""

from alembic import op

revision = "0028"
down_revision = "0027"
branch_labels = None
depends_on = None

_TABLES = ("staff_pay_profiles", "staff_pay_stubs")


def upgrade() -> None:
    op.execute(
        "ALTER TABLE loads ADD COLUMN IF NOT EXISTS dispatched_by_user_id UUID "
        "REFERENCES users(id) ON DELETE SET NULL"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS idx_loads_dispatched_by "
        "ON loads (carrier_id, dispatched_by_user_id)"
    )
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS staff_pay_profiles (
            id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            carrier_id       UUID NOT NULL REFERENCES carriers(id) ON DELETE CASCADE,
            user_id          UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            worker_type      TEXT NOT NULL DEFAULT '1099',
            weekly_salary    NUMERIC(10,2),
            hourly_rate      NUMERIC(10,2),
            commission_pct   NUMERIC(5,2),
            commission_scope TEXT NOT NULL DEFAULT 'dispatched_by',
            notes            TEXT,
            created_at       TIMESTAMP DEFAULT now(),
            updated_at       TIMESTAMP DEFAULT now(),
            CONSTRAINT uq_staff_pay_profile UNIQUE (carrier_id, user_id),
            CONSTRAINT ck_staff_pay_worker_type CHECK (worker_type IN ('1099','w2')),
            CONSTRAINT ck_staff_pay_commission_scope
                CHECK (commission_scope IN ('dispatched_by','all_loads'))
        )
        """
    )
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS staff_pay_stubs (
            id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            carrier_id       UUID NOT NULL REFERENCES carriers(id) ON DELETE CASCADE,
            user_id          UUID REFERENCES users(id) ON DELETE SET NULL,
            employee_name    TEXT NOT NULL,
            employee_email   TEXT,
            worker_type      TEXT NOT NULL DEFAULT '1099',
            period_start     DATE NOT NULL,
            period_end       DATE NOT NULL,
            lines            JSONB NOT NULL DEFAULT '[]',
            gross_pay        NUMERIC(10,2) NOT NULL DEFAULT 0,
            deductions_total NUMERIC(10,2) NOT NULL DEFAULT 0,
            net_pay          NUMERIC(10,2) NOT NULL DEFAULT 0,
            status           TEXT NOT NULL DEFAULT 'draft',
            paid_at          TIMESTAMP,
            notes            TEXT,
            created_by       UUID REFERENCES users(id) ON DELETE SET NULL,
            created_at       TIMESTAMP DEFAULT now(),
            updated_at       TIMESTAMP DEFAULT now(),
            CONSTRAINT ck_staff_pay_stub_status CHECK (status IN ('draft','finalized','paid'))
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS idx_staff_pay_stub_carrier_user "
        "ON staff_pay_stubs (carrier_id, user_id)"
    )
    for table in _TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY {table}_tenant_isolation ON {table} "
            f"USING (carrier_id = current_setting('app.current_carrier_id', true)::uuid)"
        )


def downgrade() -> None:
    for table in _TABLES:
        op.execute(f"DROP POLICY IF EXISTS {table}_tenant_isolation ON {table}")
    op.execute("DROP TABLE IF EXISTS staff_pay_stubs")
    op.execute("DROP TABLE IF EXISTS staff_pay_profiles")
    op.execute("DROP INDEX IF EXISTS idx_loads_dispatched_by")
    op.execute("ALTER TABLE loads DROP COLUMN IF EXISTS dispatched_by_user_id")
