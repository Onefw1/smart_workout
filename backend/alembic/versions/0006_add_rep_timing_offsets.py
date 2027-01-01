"""add_rep_timing_offsets

Revision ID: 0006_add_rep_timing_offsets
Revises: 0005_add_session_recording
Create Date: 2026-12-31 20:30:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0006_add_rep_timing_offsets"
down_revision: str | Sequence[str] | None = "0005_add_session_recording"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_START_OFFSET_CHECK = "start_offset_ms IS NULL OR start_offset_ms >= 0"
_END_OFFSET_CHECK = "end_offset_ms IS NULL OR end_offset_ms >= 0"
_OFFSET_RANGE_CHECK = (
    "start_offset_ms IS NULL OR end_offset_ms IS NULL OR end_offset_ms >= start_offset_ms"
)


def upgrade() -> None:
    with op.batch_alter_table("rep_metrics", schema=None) as batch_op:
        batch_op.add_column(sa.Column("start_offset_ms", sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column("end_offset_ms", sa.Integer(), nullable=True))
        batch_op.create_check_constraint(
            "ck_rep_metrics_start_offset_ms",
            _START_OFFSET_CHECK,
        )
        batch_op.create_check_constraint(
            "ck_rep_metrics_end_offset_ms",
            _END_OFFSET_CHECK,
        )
        batch_op.create_check_constraint(
            "ck_rep_metrics_offset_range",
            _OFFSET_RANGE_CHECK,
        )


def downgrade() -> None:
    with op.batch_alter_table("rep_metrics", schema=None) as batch_op:
        batch_op.drop_constraint("ck_rep_metrics_offset_range", type_="check")
        batch_op.drop_constraint("ck_rep_metrics_end_offset_ms", type_="check")
        batch_op.drop_constraint("ck_rep_metrics_start_offset_ms", type_="check")
        batch_op.drop_column("end_offset_ms")
        batch_op.drop_column("start_offset_ms")
