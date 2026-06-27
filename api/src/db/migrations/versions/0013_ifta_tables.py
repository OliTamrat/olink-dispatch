"""Add IFTA tables: ifta_tax_rates, driver_state_mileage, ifta_returns.

Revision ID: 0013_ifta_tables
Revises: 0012_fuel_receipt_path
Create Date: 2026-06-27
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0013_ifta_tables"
down_revision = "0012_fuel_receipt_path"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "ifta_tax_rates",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("quarter", sa.Text(), nullable=False),
        sa.Column("state", sa.Text(), nullable=False),
        sa.Column("diesel_rate", sa.Numeric(8, 4), nullable=False),
        sa.Column("surcharge", sa.Numeric(8, 4), server_default="0"),
        sa.UniqueConstraint("quarter", "state", name="uq_ifta_rate_quarter_state"),
    )

    op.create_table(
        "driver_state_mileage",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text("gen_random_uuid()")),
        sa.Column("carrier_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False),
        sa.Column("driver_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("drivers.id", ondelete="CASCADE"), nullable=False),
        sa.Column("truck_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("trucks.id"), nullable=True),
        sa.Column("quarter", sa.Text(), nullable=False),
        sa.Column("state", sa.Text(), nullable=False),
        sa.Column("miles", sa.Numeric(10, 2), server_default="0"),
        sa.Column("updated_at", sa.DateTime(), server_default=sa.func.now()),
        sa.UniqueConstraint("carrier_id", "driver_id", "quarter", "state", name="uq_state_mileage"),
    )
    op.create_index("idx_state_mileage_carrier_quarter", "driver_state_mileage", ["carrier_id", "quarter"])

    op.create_table(
        "ifta_returns",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text("gen_random_uuid()")),
        sa.Column("carrier_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False),
        sa.Column("quarter", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), server_default="'draft'"),
        sa.Column("total_miles", sa.Numeric(10, 2), server_default="0"),
        sa.Column("total_gallons", sa.Numeric(10, 3), server_default="0"),
        sa.Column("fleet_mpg", sa.Numeric(6, 2), server_default="0"),
        sa.Column("net_tax_due", sa.Numeric(10, 2), server_default="0"),
        sa.Column("line_items", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.now()),
        sa.Column("filed_at", sa.DateTime(), nullable=True),
        sa.UniqueConstraint("carrier_id", "quarter", name="uq_ifta_return_carrier_quarter"),
    )
    op.create_index("idx_ifta_returns_carrier", "ifta_returns", ["carrier_id"])

    # Seed Q2 2026 diesel tax rates for common states
    op.execute("""
        INSERT INTO ifta_tax_rates (quarter, state, diesel_rate, surcharge) VALUES
        ('2026-Q2', 'AL', 0.2900, 0), ('2026-Q2', 'AZ', 0.2600, 0),
        ('2026-Q2', 'AR', 0.2850, 0), ('2026-Q2', 'CA', 0.6810, 0),
        ('2026-Q2', 'CO', 0.2050, 0), ('2026-Q2', 'CT', 0.4530, 0),
        ('2026-Q2', 'DE', 0.2200, 0), ('2026-Q2', 'FL', 0.3560, 0),
        ('2026-Q2', 'GA', 0.3270, 0), ('2026-Q2', 'ID', 0.3200, 0),
        ('2026-Q2', 'IL', 0.6170, 0), ('2026-Q2', 'IN', 0.5400, 0.1100),
        ('2026-Q2', 'IA', 0.3250, 0), ('2026-Q2', 'KS', 0.2600, 0),
        ('2026-Q2', 'KY', 0.2460, 0.0200), ('2026-Q2', 'LA', 0.2000, 0),
        ('2026-Q2', 'MD', 0.3615, 0), ('2026-Q2', 'MA', 0.2400, 0),
        ('2026-Q2', 'MI', 0.4170, 0), ('2026-Q2', 'MN', 0.2850, 0),
        ('2026-Q2', 'MS', 0.1800, 0), ('2026-Q2', 'MO', 0.1950, 0),
        ('2026-Q2', 'NE', 0.2840, 0), ('2026-Q2', 'NV', 0.2700, 0),
        ('2026-Q2', 'NJ', 0.4850, 0), ('2026-Q2', 'NM', 0.2100, 0),
        ('2026-Q2', 'NY', 0.3969, 0), ('2026-Q2', 'NC', 0.3820, 0),
        ('2026-Q2', 'OH', 0.4700, 0), ('2026-Q2', 'OK', 0.1900, 0),
        ('2026-Q2', 'OR', 0.3800, 0), ('2026-Q2', 'PA', 0.7410, 0),
        ('2026-Q2', 'SC', 0.2800, 0), ('2026-Q2', 'TN', 0.2700, 0),
        ('2026-Q2', 'TX', 0.2000, 0), ('2026-Q2', 'UT', 0.3200, 0),
        ('2026-Q2', 'VA', 0.2990, 0.0620), ('2026-Q2', 'WA', 0.4940, 0),
        ('2026-Q2', 'WV', 0.3570, 0), ('2026-Q2', 'WI', 0.3290, 0)
        ON CONFLICT (quarter, state) DO NOTHING;
    """)


def downgrade() -> None:
    op.drop_table("ifta_returns")
    op.drop_table("driver_state_mileage")
    op.drop_table("ifta_tax_rates")
