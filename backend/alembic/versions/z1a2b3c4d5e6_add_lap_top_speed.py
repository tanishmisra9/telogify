"""add lap_top_speed

Revision ID: z1a2b3c4d5e6
Revises: y0z1a2b3c4d5
Create Date: 2026-11-28 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "z1a2b3c4d5e6"
down_revision: Union[str, Sequence[str], None] = "y0z1a2b3c4d5"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "lap_top_speed",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("session_id", sa.Integer(), nullable=False),
        sa.Column("driver", sa.String(), nullable=False),
        sa.Column("lap", sa.Integer(), nullable=False),
        sa.Column("top_speed_kmh", sa.Float(), nullable=False),
        sa.Column("gap_ahead_s", sa.Float(), nullable=True),
        sa.ForeignKeyConstraint(["session_id"], ["session.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_lap_top_speed_session_id", "lap_top_speed", ["session_id"])
    op.create_index("ix_lap_top_speed_driver", "lap_top_speed", ["driver"])


def downgrade() -> None:
    op.drop_index("ix_lap_top_speed_driver", table_name="lap_top_speed")
    op.drop_index("ix_lap_top_speed_session_id", table_name="lap_top_speed")
    op.drop_table("lap_top_speed")
