"""Add broker verification fields and carrier verification_strictness.

Security hardening Phase 1: Sender verification layer.
- brokers: domains (TEXT[]), status (verified/pending/blocked), verified_at, verified_by
- carriers: verification_strictness (strict/standard/permissive)

Revision ID: 0016
Revises: 0015
Create Date: 2026-07-01
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY


revision: str = "0016"
down_revision: str = "0015"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # -- Broker verification columns --
    op.add_column(
        "brokers",
        sa.Column("domains", ARRAY(sa.Text()), nullable=True),
    )
    op.add_column(
        "brokers",
        sa.Column("verification_status", sa.Text(), server_default="pending", nullable=False),
    )
    op.add_column(
        "brokers",
        sa.Column("verified_at", sa.DateTime(), nullable=True),
    )
    op.add_column(
        "brokers",
        sa.Column("verified_by", sa.Text(), nullable=True),
    )
    op.create_check_constraint(
        "ck_broker_verification_status",
        "brokers",
        "verification_status IN ('verified','pending','blocked')",
    )

    # -- Carrier verification strictness --
    op.add_column(
        "carriers",
        sa.Column(
            "verification_strictness",
            sa.Text(),
            server_default="standard",
            nullable=False,
        ),
    )
    op.create_check_constraint(
        "ck_carrier_verification_strictness",
        "carriers",
        "verification_strictness IN ('strict','standard','permissive')",
    )


def downgrade() -> None:
    op.drop_constraint("ck_carrier_verification_strictness", "carriers", type_="check")
    op.drop_column("carriers", "verification_strictness")

    op.drop_constraint("ck_broker_verification_status", "brokers", type_="check")
    op.drop_column("brokers", "verified_by")
    op.drop_column("brokers", "verified_at")
    op.drop_column("brokers", "verification_status")
    op.drop_column("brokers", "domains")
