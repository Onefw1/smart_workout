from pathlib import Path

import pytest
from sqlalchemy import inspect, select

from app.core.config import get_settings
from app.core.database import get_engine, get_session_factory, reset_database_engine
from app.models import (
    MuscleFatigueLog,
    PlanRevision,
    RepMetric,
    TrainingSession,
    User,
    WorkoutPlan,
)
from app.seeds.init_db import ensure_seeded
from tests.integration.conftest import BACKEND_ROOT, run_alembic_upgrade


def test_alembic_upgrade_head_on_empty_sqlite_and_pg_compat(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """AC-NFR-04: Clean SQLite Alembic migration, idempotent seeding, and PG dialect portability."""
    db_file = tmp_path / "blank_verify.db"
    db_url = f"sqlite:///{db_file.as_posix()}"
    monkeypatch.setenv("DATABASE_URL", db_url)
    get_settings.cache_clear()
    reset_database_engine()

    try:
        run_alembic_upgrade(db_url)

        inspector = inspect(get_engine())
        table_names = set(inspector.get_table_names())
        expected_tables = {
            "users",
            "workout_plans",
            "plan_revisions",
            "weekly_plan_proposals",
            "training_sessions",
            "rep_metrics",
            "muscle_fatigue_logs",
            "alembic_version",
        }
        assert expected_tables.issubset(table_names)

        # Verify profile and avatar columns exist on users (migration 0004)
        user_cols = {col["name"]: col for col in inspector.get_columns("users")}
        expected_profile_cols = {
            "avatar_data",
            "gender",
            "age",
            "height_cm",
            "weight_kg",
            "primary_goal",
            "custom_goal_note",
            "weekly_training_days",
            "session_duration_min",
            "available_equipment",
            "chronic_injuries",
        }
        assert expected_profile_cols.issubset(user_cols.keys())
        assert user_cols["avatar_data"]["nullable"] is True
        assert user_cols["custom_goal_note"]["nullable"] is True

        # Verify rpe_score column exists on training_sessions (migration 0003)
        session_cols = {col["name"]: col for col in inspector.get_columns("training_sessions")}
        assert "rpe_score" in session_cols
        assert session_cols["rpe_score"]["nullable"] is True

        # Verify recording metadata columns exist on training_sessions (migration 0005)
        expected_recording_cols = {
            "recording_path",
            "recording_mime_type",
            "recording_size_bytes",
            "recording_duration_ms",
        }
        assert expected_recording_cols.issubset(session_cols.keys())
        for col_name in expected_recording_cols:
            assert session_cols[col_name]["nullable"] is True

        # Verify all 8 documented indexes exist
        expected_indexes = {
            "workout_plans": {"idx_workout_plans_user_date"},
            "plan_revisions": {"idx_plan_revisions_audit", "idx_plan_revisions_plan"},
            "weekly_plan_proposals": {"idx_weekly_proposals_user_created"},
            "training_sessions": {"idx_training_sessions_user_ended"},
            "rep_metrics": {"idx_rep_metrics_session_rep"},
            "muscle_fatigue_logs": {
                "idx_fatigue_logs_user_time",
                "idx_fatigue_logs_user_muscle_time",
            },
        }
        for tbl, idx_set in expected_indexes.items():
            actual_idx = {idx["name"] for idx in inspector.get_indexes(tbl)}
            assert idx_set.issubset(actual_idx), f"Missing indexes on {tbl}: {idx_set - actual_idx}"

        # Static PG compatibility check across all migration files
        versions_dir = BACKEND_ROOT / "alembic" / "versions"
        migration_files = list(versions_dir.glob("*.py"))
        assert len(migration_files) >= 1
        for mig in migration_files:
            content = mig.read_text(encoding="utf-8")
            assert "AUTOINCREMENT" not in content.upper()
            assert "sa.text('0')" not in content
            assert 'sa.text("0")' not in content

        # First seed populates both personas; second seed is strictly idempotent
        with get_session_factory()() as db:
            first_run = ensure_seeded(db)
            assert first_run == {
                "normal_trainee": "created",
                "overtrained_alert": "created",
            }
            second_run = ensure_seeded(db)
            assert second_run == {
                "normal_trainee": "skipped",
                "overtrained_alert": "skipped",
            }

            users = list(db.scalars(select(User).order_by(User.id.asc())).all())
            assert [u.persona_key for u in users] == ["normal_trainee", "overtrained_alert"]
            assert users[0].is_active is True
            assert users[1].is_active is False

            for user in users:
                plans = list(
                    db.scalars(select(WorkoutPlan).where(WorkoutPlan.user_id == user.id)).all()
                )
                sessions = list(
                    db.scalars(
                        select(TrainingSession).where(TrainingSession.user_id == user.id)
                    ).all()
                )
                revisions = list(
                    db.scalars(select(PlanRevision).where(PlanRevision.user_id == user.id)).all()
                )
                fatigue_logs = list(
                    db.scalars(
                        select(MuscleFatigueLog).where(MuscleFatigueLog.user_id == user.id)
                    ).all()
                )
                assert len(plans) == 7
                assert len(sessions) >= 2
                assert len(revisions) >= 2
                assert len(fatigue_logs) >= 9

            normal = users[0]
            assert normal.avatar_data == "preset:emerald_bolt"
            assert normal.gender == "male"
            assert normal.primary_goal == "fat_loss"
            assert "bodyweight" in normal.available_equipment
            assert normal.chronic_injuries == []
            normal_sessions = list(
                db.scalars(
                    select(TrainingSession)
                    .where(TrainingSession.user_id == normal.id)
                    .order_by(TrainingSession.ended_at.desc())
                ).all()
            )
            assert all(s.rpe_score in (6, 7) for s in normal_sessions)

            overtrained = users[1]
            assert overtrained.avatar_data == "preset:crimson_core"
            assert overtrained.gender == "female"
            assert overtrained.primary_goal == "muscle_gain"
            assert overtrained.chronic_injuries == ["knee"]
            assert overtrained.avatar_data != normal.avatar_data
            overtrained_sessions = list(
                db.scalars(
                    select(TrainingSession)
                    .where(TrainingSession.user_id == overtrained.id)
                    .order_by(TrainingSession.ended_at.desc())
                ).all()
            )
            latest = overtrained_sessions[0]
            assert latest.inflection_rep_index == 6
            assert latest.rpe_score == 9
            reps = list(
                db.scalars(select(RepMetric).where(RepMetric.session_id == latest.id)).all()
            )
            assert len(reps) == 8
            snapshots = [r for r in reps if r.snapshot_data_url is not None]
            assert 1 <= len(snapshots) <= 5
    finally:
        reset_database_engine()
        get_settings.cache_clear()
