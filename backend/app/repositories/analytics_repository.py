from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.muscle_fatigue_log import MuscleFatigueLog
from app.models.training_session import TrainingSession
from app.models.user import User
from app.models.workout_plan import WorkoutPlan


class AnalyticsRepository:
    """SQLAlchemy data access layer for 4-week trend aggregation and 2-week forecasting."""

    def __init__(self, db: Session) -> None:
        self._db = db

    def get_user_by_persona_key(self, persona_key: str) -> User | None:
        stmt = select(User).where(User.persona_key == persona_key)
        return self._db.scalar(stmt)

    def get_active_user(self) -> User | None:
        stmt = select(User).where(User.is_active.is_(True)).limit(1)
        return self._db.scalar(stmt)

    def list_fatigue_logs_for_history(
        self,
        user_id: int,
        now: datetime,
        *,
        lookback_days: int = 31,
    ) -> list[MuscleFatigueLog]:
        """Fetch 28 days + 72h buffer (31 days) so day-0..day-27 replay is exact."""
        cutoff = now - timedelta(days=lookback_days)
        stmt = (
            select(MuscleFatigueLog)
            .where(
                MuscleFatigueLog.user_id == user_id,
                MuscleFatigueLog.recorded_at >= cutoff,
                MuscleFatigueLog.recorded_at <= now,
            )
            .order_by(MuscleFatigueLog.recorded_at.asc())
        )
        return list(self._db.scalars(stmt).all())

    def list_sessions_for_history(
        self,
        user_id: int,
        now: datetime,
        *,
        lookback_days: int = 28,
    ) -> list[TrainingSession]:
        cutoff = now - timedelta(days=lookback_days)
        stmt = (
            select(TrainingSession)
            .where(
                TrainingSession.user_id == user_id,
                TrainingSession.ended_at >= cutoff,
                TrainingSession.ended_at <= now,
            )
            .order_by(TrainingSession.ended_at.asc())
        )
        return list(self._db.scalars(stmt).all())

    def list_weekly_plans(self, user_id: int) -> list[WorkoutPlan]:
        stmt = (
            select(WorkoutPlan)
            .where(WorkoutPlan.user_id == user_id)
            .order_by(WorkoutPlan.plan_date.desc())
            .limit(7)
        )
        plans = list(self._db.scalars(stmt).all())
        plans.sort(key=lambda item: item.plan_date)
        return plans
