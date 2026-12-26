from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Double,
    Integer,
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
    training_sessions: Mapped[list["TrainingSession"]] = relationship(
        back_populates="user",
        cascade="all, delete-orphan",
    )
    muscle_fatigue_logs: Mapped[list["MuscleFatigueLog"]] = relationship(
        back_populates="user",
        cascade="all, delete-orphan",
    )
