"""add hashed_password to users

Revision ID: 0005
Revises: a86fb8f07b31
Create Date: 2026-05-19
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0005"
down_revision: Union[str, None] = "a86fb8f07b31"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("users", sa.Column("hashed_password", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "hashed_password")
