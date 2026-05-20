"""merge ezlogz branch into main

Revision ID: b78d6fb08bb9
Revises: 0004, 0005
Create Date: 2026-05-20 17:52:52.446919

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'b78d6fb08bb9'
down_revision: Union[str, None] = ('0004', '0005')
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
