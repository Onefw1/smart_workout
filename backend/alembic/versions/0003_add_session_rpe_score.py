"""add_session_rpe_score

Revision ID: 0003_add_session_rpe_score
Revises: 0002_expand_vision_exercises
Create Date: 2026-12-27 14:30:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0003_add_session_rpe_score"
down_revision: str | Sequence[str] | None = "0002_expand_vision_exercises"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_RPE_SCORE_CHECK = "rpe_score IS NULL OR (rpe_score >= 1 AND rpe_score <= 10)"


def upgrade() -> None:
    with op.batch_alter_table("training_sessions", schema=None) as batch_op:
        batch_op.add_column(sa.Column("rpe_score", sa.SmallInteger(), nullable=True))
        batch_op.create_check_constraint(
            "ck_training_sessions_rpe_score",
            _RPE_SCORE_CHECK,
        )


def downgrade() -> None:
    with op.batch_alter_table("training_sessions", schema=None) as batch_op:
        batch_op.drop_constraint("ck_training_sessions_rpe_score", type_="check")
        batch_op.drop_column("rpe_score")
