"""Add ezlogz to eld_provider check constraints on drivers and trucks.

Revision ID: 0004
Revises: 0003
Create Date: 2026-05-20
"""

from typing import Sequence, Union

from alembic import op

revision: str = "0004"
down_revision: Union[str, None] = "0003"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_OLD = "('motive','samsara','omnitracs','platform_science','other')"
_NEW = "('motive','samsara','omnitracs','platform_science','ezlogz','other')"


def upgrade() -> None:
    op.execute("ALTER TABLE drivers DROP CONSTRAINT IF EXISTS ck_driver_eld_provider")
    op.execute(
        f"ALTER TABLE drivers ADD CONSTRAINT ck_driver_eld_provider "
        f"CHECK (eld_provider IN {_NEW})"
    )
    op.execute("ALTER TABLE trucks DROP CONSTRAINT IF EXISTS ck_truck_eld_provider")
    op.execute(
        f"ALTER TABLE trucks ADD CONSTRAINT ck_truck_eld_provider "
        f"CHECK (eld_provider IN {_NEW})"
    )


def downgrade() -> None:
    op.execute("ALTER TABLE drivers DROP CONSTRAINT IF EXISTS ck_driver_eld_provider")
    op.execute(
        f"ALTER TABLE drivers ADD CONSTRAINT ck_driver_eld_provider "
        f"CHECK (eld_provider IN {_OLD})"
    )
    op.execute("ALTER TABLE trucks DROP CONSTRAINT IF EXISTS ck_truck_eld_provider")
    op.execute(
        f"ALTER TABLE trucks ADD CONSTRAINT ck_truck_eld_provider "
        f"CHECK (eld_provider IN {_OLD})"
    )
