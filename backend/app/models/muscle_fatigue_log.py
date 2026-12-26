from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    Double,
    ForeignKey,
    Index,
    Integer,
    String,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base

if TYPE_CHECKING:
    from app.models.training_session import TrainingSession
    from app.models.user import User


class MuscleFatigueLog(Base):
    """Per-muscle stimulus load log table for 72h fatigue and 28d ACWR tracking."""

    __tablename__ = "muscle_fatigue_logs"
    __table_args__ = (
        CheckConstraint(
            "muscle_key IN ('chest', 'shoulders', 'abs', 'quads', 'upper_back', "
            "'triceps', 'lower_back', 'glutes', 'hamstrings', 'calves')",
            name="ck_muscle_fatigue_logs_muscle_key",
        ),
        CheckConstraint(
            "role IN ('primary', 'secondary')",
            name="ck_muscle_fatigue_logs_role",
        ),
        CheckConstraint("raw_volume >= 0", name="ck_muscle_fatigue_logs_raw_volume"),
        CheckConstraint(
            "muscle_weight > 0 AND muscle_weight <= 1",
            name="ck_muscle_fatigue_logs_muscle_weight",
        ),
        CheckConstraint(
            "initial_fatigue_delta >= 0",
            name="ck_muscle_fatigue_logs_initial_fatigue_delta",
        ),
        Index("idx_fatigue_logs_user_time", "user_id", "recorded_at"),
        Index(
            "idx_fatigue_logs_user_muscle_time",
            "user_id",
            "muscle_key",
            "recorded_at",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )
    session_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("training_sessions.id", ondelete="SET NULL"),
        nullable=True,
    )
    muscle_key: Mapped[str] = mapped_column(String(32), nullable=False)
    exercise_code: Mapped[str] = mapped_column(String(32), nullable=False)
    stimulus_source: Mapped[str] = mapped_column(String(128), nullable=False)
    role: Mapped[str] = mapped_column(String(16), nullable=False)
    raw_volume: Mapped[float] = mapped_column(Double, nullable=False)
    muscle_weight: Mapped[float] = mapped_column(Double, nullable=False)
    initial_fatigue_delta: Mapped[float] = mapped_column(Double, nullable=False)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    user: Mapped["User"] = relationship(back_populates="muscle_fatigue_logs")
    session: Mapped["TrainingSession | None"] = relationship(back_populates="muscle_fatigue_logs")
