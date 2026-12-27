"""add_user_profile_and_weekly_proposals

Revision ID: 0004_add_user_profile_and_weekly_proposals
Revises: 0003_add_session_rpe_score
Create Date: 2026-12-27 15:40:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0004_add_user_profile_and_weekly_proposals"
down_revision: str | Sequence[str] | None = "0003_add_session_rpe_score"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("users", schema=None) as batch_op:
        batch_op.add_column(sa.Column("avatar_data", sa.Text(), nullable=True))
        batch_op.add_column(
            sa.Column(
                "gender",
                sa.String(length=24),
                nullable=False,
                server_default="prefer_not_to_say",
            )
        )
        batch_op.add_column(
            sa.Column(
                "age",
                sa.SmallInteger(),
                nullable=False,
                server_default="26",
            )
        )
        batch_op.add_column(
            sa.Column(
                "height_cm",
                sa.Double(),
                nullable=False,
                server_default="172.0",
            )
        )
        batch_op.add_column(
            sa.Column(
                "weight_kg",
                sa.Double(),
                nullable=False,
                server_default="68.0",
            )
        )
        batch_op.add_column(
            sa.Column(
                "primary_goal",
                sa.String(length=32),
                nullable=False,
                server_default="fat_loss",
            )
        )
        batch_op.add_column(
            sa.Column(
                "custom_goal_note",
                sa.String(length=300),
                nullable=True,
            )
        )
        batch_op.add_column(
            sa.Column(
                "weekly_training_days",
                sa.SmallInteger(),
                nullable=False,
                server_default="4",
            )
        )
        batch_op.add_column(
            sa.Column(
                "session_duration_min",
                sa.SmallInteger(),
                nullable=False,
                server_default="35",
            )
        )
        batch_op.add_column(
            sa.Column(
                "available_equipment",
                sa.JSON(),
                nullable=False,
                server_default='["bodyweight"]',
            )
        )
        batch_op.add_column(
            sa.Column(
                "chronic_injuries",
                sa.JSON(),
                nullable=False,
                server_default="[]",
            )
        )
        batch_op.create_check_constraint(
            "ck_users_gender",
            "gender IN ('male', 'female', 'other', 'prefer_not_to_say')",
        )
        batch_op.create_check_constraint("ck_users_age", "age BETWEEN 14 AND 85")
        batch_op.create_check_constraint(
            "ck_users_height_cm",
            "height_cm BETWEEN 120 AND 230",
        )
        batch_op.create_check_constraint(
            "ck_users_weight_kg",
            "weight_kg BETWEEN 30 AND 200",
        )
        batch_op.create_check_constraint(
            "ck_users_primary_goal",
            "primary_goal IN ('fat_loss', 'muscle_gain', 'posture_correction', "
            "'core_strength', 'recovery_wellness')",
        )
        batch_op.create_check_constraint(
            "ck_users_weekly_training_days",
            "weekly_training_days BETWEEN 2 AND 6",
        )
        batch_op.create_check_constraint(
            "ck_users_session_duration_min",
            "session_duration_min BETWEEN 15 AND 90",
        )

    op.create_table(
        "weekly_plan_proposals",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(length=24), nullable=False),
        sa.Column("profile_snapshot", sa.JSON(), nullable=False),
        sa.Column("custom_goal_input", sa.String(length=300), nullable=True),
        sa.Column("source_guides", sa.JSON(), nullable=False),
        sa.Column("extracted_insights", sa.JSON(), nullable=False),
        sa.Column("pipeline_stages", sa.JSON(), nullable=False),
        sa.Column("orchestration_source", sa.String(length=24), nullable=False),
        sa.Column("fallback_reason", sa.String(length=64), nullable=True),
        sa.Column(
            "guardrail_triggered",
            sa.Boolean(),
            server_default=sa.false(),
            nullable=False,
        ),
        sa.Column("guardrail_notes", sa.JSON(), nullable=False),
        sa.Column("before_week", sa.JSON(), nullable=False),
        sa.Column("after_week", sa.JSON(), nullable=False),
        sa.Column("day_diffs", sa.JSON(), nullable=False),
        sa.Column("latency_ms", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("adopted_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "status IN ('proposed', 'adopted', 'discarded')",
            name="ck_weekly_plan_proposals_status",
        ),
        sa.CheckConstraint(
            "orchestration_source IN ('llm', 'rule_fallback')",
            name="ck_weekly_plan_proposals_orchestration_source",
        ),
        sa.CheckConstraint(
            "latency_ms >= 0",
            name="ck_weekly_plan_proposals_latency_ms",
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "idx_weekly_proposals_user_created",
        "weekly_plan_proposals",
        ["user_id", "created_at"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("idx_weekly_proposals_user_created", table_name="weekly_plan_proposals")
    op.drop_table("weekly_plan_proposals")

    with op.batch_alter_table("users", schema=None) as batch_op:
        batch_op.drop_constraint("ck_users_session_duration_min", type_="check")
        batch_op.drop_constraint("ck_users_weekly_training_days", type_="check")
        batch_op.drop_constraint("ck_users_primary_goal", type_="check")
        batch_op.drop_constraint("ck_users_weight_kg", type_="check")
        batch_op.drop_constraint("ck_users_height_cm", type_="check")
        batch_op.drop_constraint("ck_users_age", type_="check")
        batch_op.drop_constraint("ck_users_gender", type_="check")
        batch_op.drop_column("chronic_injuries")
        batch_op.drop_column("available_equipment")
        batch_op.drop_column("session_duration_min")
        batch_op.drop_column("weekly_training_days")
        batch_op.drop_column("custom_goal_note")
        batch_op.drop_column("primary_goal")
        batch_op.drop_column("weight_kg")
        batch_op.drop_column("height_cm")
        batch_op.drop_column("age")
        batch_op.drop_column("gender")
        batch_op.drop_column("avatar_data")
