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


_DRIVER_CONSTRAINTS = ["ck_driver_eld_provider", "drivers_eld_provider_check"]
_TRUCK_CONSTRAINTS  = ["ck_truck_eld_provider",  "trucks_eld_provider_check"]


def upgrade() -> None:
    for c in _DRIVER_CONSTRAINTS:
        op.execute(f"ALTER TABLE drivers DROP CONSTRAINT IF EXISTS {c}")
        op.execute(f"ALTER TABLE drivers ADD CONSTRAINT {c} CHECK (eld_provider IN {_NEW})")
    for c in _TRUCK_CONSTRAINTS:
        op.execute(f"ALTER TABLE trucks DROP CONSTRAINT IF EXISTS {c}")
        op.execute(f"ALTER TABLE trucks ADD CONSTRAINT {c} CHECK (eld_provider IN {_NEW})")


def downgrade() -> None:
    for c in _DRIVER_CONSTRAINTS:
        op.execute(f"ALTER TABLE drivers DROP CONSTRAINT IF EXISTS {c}")
        op.execute(f"ALTER TABLE drivers ADD CONSTRAINT {c} CHECK (eld_provider IN {_OLD})")
    for c in _TRUCK_CONSTRAINTS:
        op.execute(f"ALTER TABLE trucks DROP CONSTRAINT IF EXISTS {c}")
        op.execute(f"ALTER TABLE trucks ADD CONSTRAINT {c} CHECK (eld_provider IN {_OLD})")
