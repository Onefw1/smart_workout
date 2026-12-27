from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import (
    JSON,
    CheckConstraint,
    DateTime,
    Double,
    ForeignKey,
    Index,
    Integer,
    SmallInteger,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base

if TYPE_CHECKING:
    from app.models.muscle_fatigue_log import MuscleFatigueLog
    from app.models.rep_metric import RepMetric
    from app.models.user import User
    from app.models.workout_plan import WorkoutPlan


class TrainingSession(Base):
    """Single-set training session review archive."""

    __tablename__ = "training_sessions"
    __table_args__ = (
        CheckConstraint(
            "exercise_code IN ('squat', 'pushup', 'bicep_curl', 'shoulder_press', "
            "'lunge', 'glute_bridge')",
            name="ck_training_sessions_exercise_code",
        ),
        CheckConstraint(
            "input_source IN ('camera', 'sandbox_video')",
            name="ck_training_sessions_input_source",
        ),
        CheckConstraint("total_duration_ms > 0", name="ck_training_sessions_total_duration_ms"),
        CheckConstraint("valid_reps >= 1", name="ck_training_sessions_valid_reps"),
        CheckConstraint(
            "overall_score >= 0 AND overall_score <= 100",
            name="ck_training_sessions_overall_score",
        ),
        CheckConstraint(
            "inflection_rep_index IS NULL OR inflection_rep_index >= 2",
            name="ck_training_sessions_inflection_rep_index",
        ),
        CheckConstraint(
            "inflection_reason IS NULL OR inflection_reason IN "
            "('consecutive_score_drop', 'duration_spike_low_score')",
            name="ck_training_sessions_inflection_reason",
        ),
        CheckConstraint(
            "session_load_score >= 0",
            name="ck_training_sessions_session_load_score",
        ),
        CheckConstraint(
            "rpe_score IS NULL OR (rpe_score >= 1 AND rpe_score <= 10)",
            name="ck_training_sessions_rpe_score",
        ),
        CheckConstraint(
            "recording_mime_type IS NULL OR recording_mime_type IN ('video/webm', 'video/mp4')",
            name="ck_training_sessions_recording_mime_type",
        ),
        CheckConstraint(
            "recording_size_bytes IS NULL OR "
            "(recording_size_bytes > 0 AND recording_size_bytes <= 67108864)",
            name="ck_training_sessions_recording_size_bytes",
        ),
        CheckConstraint(
            "recording_duration_ms IS NULL OR "
            "(recording_duration_ms > 0 AND recording_duration_ms <= 600000)",
            name="ck_training_sessions_recording_duration_ms",
        ),
        Index("idx_training_sessions_user_ended", "user_id", "ended_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )
    workout_plan_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("workout_plans.id", ondelete="SET NULL"),
        nullable=True,
    )
    exercise_code: Mapped[str] = mapped_column(String(32), nullable=False)
    exercise_name: Mapped[str] = mapped_column(String(64), nullable=False)
    input_source: Mapped[str] = mapped_column(String(24), nullable=False)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    ended_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    total_duration_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    valid_reps: Mapped[int] = mapped_column(Integer, nullable=False)
    overall_score: Mapped[float] = mapped_column(Double, nullable=False)
    baseline_score: Mapped[float] = mapped_column(Double, nullable=False)
    baseline_duration_ms: Mapped[float] = mapped_column(Double, nullable=False)
    inflection_rep_index: Mapped[int | None] = mapped_column(Integer, nullable=True)
    inflection_reason: Mapped[str | None] = mapped_column(String(64), nullable=True)
    session_load_score: Mapped[float] = mapped_column(Double, nullable=False)
    rpe_score: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    error_summary: Mapped[dict[str, int]] = mapped_column(JSON, nullable=False)
    weakness_summary: Mapped[str] = mapped_column(Text, nullable=False)
    next_set_advice: Mapped[str] = mapped_column(Text, nullable=False)
    recording_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    recording_mime_type: Mapped[str | None] = mapped_column(String(64), nullable=True)
    recording_size_bytes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    recording_duration_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    user: Mapped["User"] = relationship(back_populates="training_sessions")
    workout_plan: Mapped["WorkoutPlan | None"] = relationship(back_populates="training_sessions")
    rep_metrics: Mapped[list["RepMetric"]] = relationship(
        back_populates="session",
        cascade="all, delete-orphan",
        order_by="RepMetric.rep_index",
    )
    muscle_fatigue_logs: Mapped[list["MuscleFatigueLog"]] = relationship(
        back_populates="session",
    )
