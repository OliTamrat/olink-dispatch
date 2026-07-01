"""Multi-tenant hardening: RLS, encrypted credential columns, per-tenant agent config.

Phase 7 trust hardening:
- Enable Row-Level Security on all tenant-scoped tables
- Add encrypted credential columns to carriers
- Add per-tenant auto_reply_intents and sms_max_per_driver_day to carriers

Revision ID: 0021
Revises: 0020
Create Date: 2026-07-01
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY, UUID


revision: str = "0021"
down_revision: str = "0020"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


# Tables with carrier_id that can use the standard RLS policy.
# NOTE: email_messages and approval_queue do NOT have carrier_id —
# they're isolated via FK to email_threads which has carrier_id.
# driver_locations also has no carrier_id (only driver_id).
STANDARD_RLS_TABLES = [
    "user_roles",
    "drivers",
    "trucks",
    "loads",
    "load_documents",
    "brokers",
    "broker_contacts",
    "email_threads",
    "documents",
    "invoices",
    "fuel_transactions",
    "driver_current_location",
    "eld_events",
    "load_board_postings",
    "notification_settings",
    "notification_log",
    "device_tokens",
    "webhook_subscriptions",
    "webhook_deliveries",
    "api_keys",
    "agent_actions",
    "failed_emails",
    "tenant_metrics_daily",
    "sms_send_log",
    "driver_settlements",
    "load_search_profiles",
    "load_board_cache",
    "load_bids",
    "rate_confirmations",
    "driver_state_mileage",
    "ifta_returns",
]

# Tables where carrier_id is nullable (audit_log) — need a slightly different policy
NULLABLE_CARRIER_TABLES = [
    "audit_log",
]

# lane_rates has carrier_id nullable — needs nullable-aware policy
NULLABLE_FK_TABLES = [
    "lane_rates",
]


def upgrade() -> None:
    # ------------------------------------------------------------------ #
    # 1. Enable RLS on all tenant-scoped tables                           #
    # ------------------------------------------------------------------ #

    for table in STANDARD_RLS_TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY {table}_tenant_isolation ON {table} "
            f"USING (carrier_id = current_setting('app.current_carrier_id', true)::uuid)"
        )

    # audit_log: carrier_id is nullable — allow rows where carrier_id IS NULL
    # (system-level audit entries) OR matches the current tenant
    for table in NULLABLE_CARRIER_TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY {table}_tenant_isolation ON {table} "
            f"USING (carrier_id IS NULL OR "
            f"carrier_id = current_setting('app.current_carrier_id', true)::uuid)"
        )

    # lane_rates: carrier_id is nullable FK — allow shared rates (NULL carrier)
    # plus tenant-specific rates
    for table in NULLABLE_FK_TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY {table}_tenant_isolation ON {table} "
            f"USING (carrier_id IS NULL OR "
            f"carrier_id = current_setting('app.current_carrier_id', true)::uuid)"
        )

    # ------------------------------------------------------------------ #
    # 2. Encrypted credential columns on carriers                         #
    # ------------------------------------------------------------------ #

    op.add_column(
        "carriers",
        sa.Column("email_oauth_encrypted", sa.Text(), nullable=True),
    )
    op.add_column(
        "carriers",
        sa.Column("eld_credentials_encrypted", sa.Text(), nullable=True),
    )

    # ------------------------------------------------------------------ #
    # 3. Per-tenant agent config columns                                   #
    # ------------------------------------------------------------------ #

    op.add_column(
        "carriers",
        sa.Column(
            "auto_reply_intents",
            ARRAY(sa.Text()),
            nullable=True,
            comment="Per-tenant override of auto-reply intent allowlist. NULL = system default.",
        ),
    )
    op.add_column(
        "carriers",
        sa.Column(
            "sms_max_per_driver_day",
            sa.Integer(),
            server_default="6",
            nullable=False,
            comment="Per-tenant SMS cap per driver per day.",
        ),
    )


def downgrade() -> None:
    # Remove per-tenant agent config columns
    op.drop_column("carriers", "sms_max_per_driver_day")
    op.drop_column("carriers", "auto_reply_intents")

    # Remove encrypted credential columns
    op.drop_column("carriers", "eld_credentials_encrypted")
    op.drop_column("carriers", "email_oauth_encrypted")

    # Drop RLS policies and disable RLS
    all_tables = STANDARD_RLS_TABLES + NULLABLE_CARRIER_TABLES + NULLABLE_FK_TABLES
    for table in all_tables:
        op.execute(f"DROP POLICY IF EXISTS {table}_tenant_isolation ON {table}")
        op.execute(f"ALTER TABLE {table} DISABLE ROW LEVEL SECURITY")
