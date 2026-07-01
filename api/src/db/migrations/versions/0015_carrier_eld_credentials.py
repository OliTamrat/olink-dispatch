"""Add ELD provider credentials to carriers + fix eld_events CHECK constraint.

Adds eld_provider_name and eld_credentials (JSONB) to carriers table so each
carrier can store their ELD provider choice and API key.

Also updates eld_events CHECK constraint to include 'ezlogz'.

Revision ID: 0015
Revises: 0014
Create Date: 2026-07-01
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB


revision: str = "0015"
down_revision: str = "0014"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Add ELD fields to carriers
    op.add_column("carriers", sa.Column("eld_provider_name", sa.Text(), nullable=True))
    op.add_column("carriers", sa.Column("eld_credentials", JSONB(), nullable=True))

    # Fix eld_events CHECK constraint to include 'ezlogz'
    op.drop_constraint("ck_eld_provider", "eld_events", type_="check")
    op.create_check_constraint(
        "ck_eld_provider",
        "eld_events",
        "eld_provider IN ('motive','samsara','keeptruckin','omnitracs',"
        "'platform_science','ezlogz','geotab','other')",
    )


def downgrade() -> None:
    op.drop_constraint("ck_eld_provider", "eld_events", type_="check")
    op.create_check_constraint(
        "ck_eld_provider",
        "eld_events",
        "eld_provider IN ('motive','samsara','keeptruckin','omnitracs',"
        "'platform_science','other')",
    )
    op.drop_column("carriers", "eld_credentials")
    op.drop_column("carriers", "eld_provider_name")
