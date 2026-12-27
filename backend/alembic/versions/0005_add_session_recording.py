"""add_session_recording

Revision ID: 0005_add_session_recording
Revises: 0004_add_user_profile_and_weekly_proposals
Create Date: 2026-12-27 19:45:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0005_add_session_recording"
down_revision: str | Sequence[str] | None = "0004_add_user_profile_and_weekly_proposals"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_RECORDING_MIME_CHECK = (
    "recording_mime_type IS NULL OR recording_mime_type IN ('video/webm', 'video/mp4')"
)
_RECORDING_SIZE_CHECK = (
    "recording_size_bytes IS NULL OR "
    "(recording_size_bytes > 0 AND recording_size_bytes <= 67108864)"
)
_RECORDING_DURATION_CHECK = (
    "recording_duration_ms IS NULL OR "
    "(recording_duration_ms > 0 AND recording_duration_ms <= 600000)"
)


def upgrade() -> None:
    with op.batch_alter_table("training_sessions", schema=None) as batch_op:
        batch_op.add_column(sa.Column("recording_path", sa.String(length=512), nullable=True))
        batch_op.add_column(sa.Column("recording_mime_type", sa.String(length=64), nullable=True))
        batch_op.add_column(sa.Column("recording_size_bytes", sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column("recording_duration_ms", sa.Integer(), nullable=True))
        batch_op.create_check_constraint(
            "ck_training_sessions_recording_mime_type",
            _RECORDING_MIME_CHECK,
        )
        batch_op.create_check_constraint(
            "ck_training_sessions_recording_size_bytes",
            _RECORDING_SIZE_CHECK,
        )
        batch_op.create_check_constraint(
            "ck_training_sessions_recording_duration_ms",
            _RECORDING_DURATION_CHECK,
        )


def downgrade() -> None:
    with op.batch_alter_table("training_sessions", schema=None) as batch_op:
        batch_op.drop_constraint(
            "ck_training_sessions_recording_duration_ms", type_="check"
        )
        batch_op.drop_constraint("ck_training_sessions_recording_size_bytes", type_="check")
        batch_op.drop_constraint("ck_training_sessions_recording_mime_type", type_="check")
        batch_op.drop_column("recording_duration_ms")
        batch_op.drop_column("recording_size_bytes")
        batch_op.drop_column("recording_mime_type")
        batch_op.drop_column("recording_path")
