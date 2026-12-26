from datetime import date, datetime
from typing import TYPE_CHECKING, Any

from sqlalchemy import (
    JSON,
    CheckConstraint,
    Date,
    DateTime,
    Double,
    ForeignKey,
    Index,
    Integer,
    SmallInteger,
    String,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base

if TYPE_CHECKING:
    from app.models.plan_revision import PlanRevision
    from app.models.training_session import TrainingSession
    from app.models.user import User


class WorkoutPlan(Base):
    """Daily / weekly workout schedule table."""

    __tablename__ = "workout_plans"
    __table_args__ = (
        UniqueConstraint("user_id", "plan_date", name="uq_workout_plans_user_date"),
        CheckConstraint("day_of_week BETWEEN 1 AND 7", name="ck_workout_plans_day_of_week"),
        CheckConstraint(
            "status IN ('completed', 'scheduled_today', 'adjusted', 'upcoming', 'rest')",
            name="ck_workout_plans_status",
        ),
        CheckConstraint(
            "estimated_duration_min >= 0",
            name="ck_workout_plans_estimated_duration_min",
        ),
        CheckConstraint(
            "total_volume_score >= 0",
            name="ck_workout_plans_total_volume_score",
        ),
        Index("idx_workout_plans_user_date", "user_id", "plan_date"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )
    plan_date: Mapped[date] = mapped_column(Date, nullable=False)
    day_of_week: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    title: Mapped[str] = mapped_column(String(128), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    estimated_duration_min: Mapped[int] = mapped_column(Integer, nullable=False)
    total_volume_score: Mapped[float] = mapped_column(Double, nullable=False)
    target_muscles: Mapped[list[str]] = mapped_column(JSON, nullable=False)
    exercises: Mapped[list[dict[str, Any]]] = mapped_column(JSON, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    user: Mapped["User"] = relationship(back_populates="workout_plans")
    revisions: Mapped[list["PlanRevision"]] = relationship(
        back_populates="workout_plan",
        cascade="all, delete-orphan",
    )
    training_sessions: Mapped[list["TrainingSession"]] = relationship(
        back_populates="workout_plan",
    )
