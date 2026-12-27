from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    DateTime,
    Double,
    Integer,
    SmallInteger,
    String,
    Text,
    false,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base

if TYPE_CHECKING:
    from app.models.muscle_fatigue_log import MuscleFatigueLog
    from app.models.plan_revision import PlanRevision
    from app.models.training_session import TrainingSession
    from app.models.weekly_plan_proposal import WeeklyPlanProposal
    from app.models.workout_plan import WorkoutPlan


class User(Base):
    """Demo sandbox persona profile table."""

    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint(
            "persona_key IN ('normal_trainee', 'overtrained_alert')",
            name="ck_users_persona_key",
        ),
        CheckConstraint(
            "baseline_weekly_load >= 0",
            name="ck_users_baseline_weekly_load",
        ),
        CheckConstraint(
            "gender IN ('male', 'female', 'other', 'prefer_not_to_say')",
            name="ck_users_gender",
        ),
        CheckConstraint(
            "age BETWEEN 14 AND 85",
            name="ck_users_age",
        ),
        CheckConstraint(
            "height_cm BETWEEN 120 AND 230",
            name="ck_users_height_cm",
        ),
        CheckConstraint(
            "weight_kg BETWEEN 30 AND 200",
            name="ck_users_weight_kg",
        ),
        CheckConstraint(
            "primary_goal IN ('fat_loss', 'muscle_gain', 'posture_correction', "
            "'core_strength', 'recovery_wellness')",
            name="ck_users_primary_goal",
        ),
        CheckConstraint(
            "weekly_training_days BETWEEN 2 AND 6",
            name="ck_users_weekly_training_days",
        ),
        CheckConstraint(
            "session_duration_min BETWEEN 15 AND 90",
            name="ck_users_session_duration_min",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    persona_key: Mapped[str] = mapped_column(String(32), nullable=False, unique=True)
    display_name: Mapped[str] = mapped_column(String(64), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    fitness_level: Mapped[str] = mapped_column(String(32), nullable=False)
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=false(),
    )
    baseline_weekly_load: Mapped[float] = mapped_column(Double, nullable=False)
    avatar_data: Mapped[str | None] = mapped_column(Text, nullable=True)
    gender: Mapped[str] = mapped_column(
        String(24),
        nullable=False,
        default="prefer_not_to_say",
        server_default="prefer_not_to_say",
    )
    age: Mapped[int] = mapped_column(
        SmallInteger,
        nullable=False,
        default=26,
        server_default="26",
    )
    height_cm: Mapped[float] = mapped_column(
        Double,
        nullable=False,
        default=172.0,
        server_default="172.0",
    )
    weight_kg: Mapped[float] = mapped_column(
        Double,
        nullable=False,
        default=68.0,
        server_default="68.0",
    )
    primary_goal: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="fat_loss",
        server_default="fat_loss",
    )
    custom_goal_note: Mapped[str | None] = mapped_column(String(300), nullable=True)
    weekly_training_days: Mapped[int] = mapped_column(
        SmallInteger,
        nullable=False,
        default=4,
        server_default="4",
    )
    session_duration_min: Mapped[int] = mapped_column(
        SmallInteger,
        nullable=False,
        default=35,
        server_default="35",
    )
    available_equipment: Mapped[list[str]] = mapped_column(
        JSON,
        nullable=False,
        default=lambda: ["bodyweight"],
        server_default='["bodyweight"]',
    )
    chronic_injuries: Mapped[list[str]] = mapped_column(
        JSON,
        nullable=False,
        default=list,
        server_default="[]",
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    workout_plans: Mapped[list["WorkoutPlan"]] = relationship(
        back_populates="user",
        cascade="all, delete-orphan",
    )
    plan_revisions: Mapped[list["PlanRevision"]] = relationship(
        back_populates="user",
        cascade="all, delete-orphan",
    )
    weekly_plan_proposals: Mapped[list["WeeklyPlanProposal"]] = relationship(
        back_populates="user",
        cascade="all, delete-orphan",
    )
    training_sessions: Mapped[list["TrainingSession"]] = relationship(
        back_populates="user",
        cascade="all, delete-orphan",
    )
    muscle_fatigue_logs: Mapped[list["MuscleFatigueLog"]] = relationship(
        back_populates="user",
        cascade="all, delete-orphan",
    )
