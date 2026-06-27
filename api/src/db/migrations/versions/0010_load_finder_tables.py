"""Add Load Finder tables: load_search_profiles, load_board_cache, load_bids.

Revision ID: 0010_load_finder_tables
Revises: 0009_fuel_entries_driver_fields
Create Date: 2026-06-27
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0010_load_finder_tables"
down_revision = "0009_fuel_entries_driver_fields"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "load_search_profiles",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text("gen_random_uuid()")),
        sa.Column("carrier_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("origin_city", sa.Text()),
        sa.Column("origin_state", sa.Text()),
        sa.Column("origin_radius_miles", sa.Integer(), server_default="150"),
        sa.Column("destination_city", sa.Text()),
        sa.Column("destination_state", sa.Text()),
        sa.Column("destination_radius_miles", sa.Integer(), server_default="150"),
        sa.Column("equipment_types", postgresql.ARRAY(sa.Text()), server_default="{}"),
        sa.Column("min_rate", sa.Numeric()),
        sa.Column("min_rpm", sa.Numeric()),
        sa.Column("max_deadhead_miles", sa.Integer(), server_default="100"),
        sa.Column("min_weight_lbs", sa.Integer()),
        sa.Column("max_weight_lbs", sa.Integer()),
        sa.Column("preferred_brokers", postgresql.ARRAY(sa.Text()), server_default="{}"),
        sa.Column("excluded_brokers", postgresql.ARRAY(sa.Text()), server_default="{}"),
        sa.Column("is_default", sa.Boolean(), server_default="false"),
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(), server_default=sa.func.now()),
    )
    op.create_index("ix_load_search_profiles_carrier", "load_search_profiles", ["carrier_id"])

    op.create_table(
        "load_board_cache",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text("gen_random_uuid()")),
        sa.Column("carrier_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False),
        sa.Column("source", sa.Text(), nullable=False),
        sa.Column("external_load_id", sa.Text(), nullable=False),
        sa.Column("origin_city", sa.Text()),
        sa.Column("origin_state", sa.Text()),
        sa.Column("destination_city", sa.Text()),
        sa.Column("destination_state", sa.Text()),
        sa.Column("pickup_date", sa.Date()),
        sa.Column("delivery_date", sa.Date()),
        sa.Column("rate", sa.Numeric()),
        sa.Column("rate_per_mile", sa.Numeric()),
        sa.Column("miles", sa.Integer()),
        sa.Column("weight_lbs", sa.Integer()),
        sa.Column("equipment_type", sa.Text()),
        sa.Column("commodity", sa.Text()),
        sa.Column("broker_name", sa.Text()),
        sa.Column("broker_email", sa.Text()),
        sa.Column("broker_phone", sa.Text()),
        sa.Column("broker_mc", sa.Text()),
        sa.Column("special_instructions", sa.Text()),
        sa.Column("raw_json", postgresql.JSONB()),
        sa.Column("ai_score", sa.Numeric()),
        sa.Column("ai_verdict", sa.Text()),
        sa.Column("market_rate_avg", sa.Numeric()),
        sa.Column("status", sa.Text(), server_default="'new'"),
        sa.Column("fetched_at", sa.DateTime(), server_default=sa.func.now()),
        sa.Column("expires_at", sa.DateTime()),
        sa.UniqueConstraint("carrier_id", "source", "external_load_id", name="uq_load_board_cache_source_ext"),
    )
    op.create_index("ix_load_board_cache_carrier", "load_board_cache", ["carrier_id"])

    op.create_table(
        "load_bids",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text("gen_random_uuid()")),
        sa.Column("carrier_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("carriers.id", ondelete="CASCADE"), nullable=False),
        sa.Column("cache_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("load_board_cache.id")),
        sa.Column("load_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("loads.id")),
        sa.Column("broker_email", sa.Text(), nullable=False),
        sa.Column("bid_rate", sa.Numeric()),
        sa.Column("email_draft", sa.Text(), nullable=False),
        sa.Column("email_sent", sa.Boolean(), server_default="false"),
        sa.Column("sent_at", sa.DateTime()),
        sa.Column("broker_response", sa.Text()),
        sa.Column("response_rate", sa.Numeric()),
        sa.Column("responded_at", sa.DateTime()),
        sa.Column("created_at", sa.DateTime(), server_default=sa.func.now()),
    )
    op.create_index("ix_load_bids_carrier", "load_bids", ["carrier_id"])


def downgrade() -> None:
    op.drop_table("load_bids")
    op.drop_table("load_board_cache")
    op.drop_table("load_search_profiles")
