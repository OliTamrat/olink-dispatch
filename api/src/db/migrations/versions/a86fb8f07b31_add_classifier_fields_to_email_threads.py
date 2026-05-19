"""add classifier_confidence and agent columns to email_threads and loads

Revision ID: a86fb8f07b31
Revises: 0003
Create Date: 2026-05-19

Only adds columns that are referenced in Week-2 ORM models but were not in
the initial migration. All other detected differences (TIMESTAMP/DateTime
cosmetic changes, index renames) are intentionally excluded — they are not
real schema changes.
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "a86fb8f07b31"
down_revision: Union[str, None] = "0003"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # email_threads — agent classification results
    op.add_column(
        "email_threads",
        sa.Column("classifier_confidence", sa.Float(), nullable=True),
    )

    # loads — new optional text fields
    op.add_column(
        "loads",
        sa.Column("driver_instructions", sa.Text(), nullable=True),
    )
    op.add_column(
        "loads",
        sa.Column("special_requirements", postgresql.ARRAY(sa.Text()), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("loads", "special_requirements")
    op.drop_column("loads", "driver_instructions")
    op.drop_column("email_threads", "classifier_confidence")
