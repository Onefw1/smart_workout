"""expand_vision_exercises

Revision ID: 0002_expand_vision_exercises
Revises: 0001_initial_schema
Create Date: 2026-12-27 11:45:00.000000
"""

from collections.abc import Sequence

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0002_expand_vision_exercises"
down_revision: str | Sequence[str] | None = "0001_initial_schema"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_OLD_EXERCISE_CHECK = "exercise_code IN ('squat', 'pushup')"
_NEW_EXERCISE_CHECK = (
    "exercise_code IN ('squat', 'pushup', 'bicep_curl', 'shoulder_press', "
    "'lunge', 'glute_bridge')"
)


def upgrade() -> None:
    with op.batch_alter_table("training_sessions", schema=None) as batch_op:
        batch_op.drop_constraint("ck_training_sessions_exercise_code", type_="check")
        batch_op.create_check_constraint(
            "ck_training_sessions_exercise_code",
            _NEW_EXERCISE_CHECK,
        )


def downgrade() -> None:
    with op.batch_alter_table("training_sessions", schema=None) as batch_op:
        batch_op.drop_constraint("ck_training_sessions_exercise_code", type_="check")
        batch_op.create_check_constraint(
            "ck_training_sessions_exercise_code",
            _OLD_EXERCISE_CHECK,
        )
