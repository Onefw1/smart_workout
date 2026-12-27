from datetime import date, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.muscle_fatigue_log import MuscleFatigueLog
from app.models.training_session import TrainingSession
from app.models.user import User
from app.models.workout_plan import WorkoutPlan


class DashboardRepository:
    """SQLAlchemy data access layer for Dashboard KPI overview & 72h fatigue heatmap."""

    def __init__(self, db: Session) -> None:
        self._db = db

    def get_user_by_persona_key(self, persona_key: str) -> User | None:
        stmt = select(User).where(User.persona_key == persona_key)
        return self._db.scalar(stmt)

    def get_active_user(self) -> User | None:
        stmt = select(User).where(User.is_active.is_(True)).limit(1)
        return self._db.scalar(stmt)

    def list_recent_fatigue_logs(
        self,
        user_id: int,
        now: datetime,
        window_hours: int = 72,
    ) -> list[MuscleFatigueLog]:
        cutoff = now - timedelta(hours=window_hours)
        stmt = (
            select(MuscleFatigueLog)
            .where(
                MuscleFatigueLog.user_id == user_id,
                MuscleFatigueLog.recorded_at >= cutoff,
                MuscleFatigueLog.recorded_at <= now,
            )
            .order_by(MuscleFatigueLog.recorded_at.desc())
        )
        return list(self._db.scalars(stmt).all())

    def count_recent_sessions(
        self,
        user_id: int,
        now: datetime,
        window_hours: int = 72,
    ) -> int:
        cutoff = now - timedelta(hours=window_hours)
        stmt = select(func.count(TrainingSession.id)).where(
            TrainingSession.user_id == user_id,
            TrainingSession.ended_at >= cutoff,
            TrainingSession.ended_at <= now,
        )
        return int(self._db.scalar(stmt) or 0)

    def get_today_plan(self, user_id: int, today: date) -> WorkoutPlan | None:
        exact_stmt = select(WorkoutPlan).where(
            WorkoutPlan.user_id == user_id,
            WorkoutPlan.plan_date == today,
        )
        plan = self._db.scalar(exact_stmt)
        if plan is not None:
            return plan

        active_stmt = (
            select(WorkoutPlan)
            .where(
                WorkoutPlan.user_id == user_id,
                WorkoutPlan.status.in_(("scheduled_today", "adjusted")),
            )
            .order_by(WorkoutPlan.plan_date.desc())
            .limit(1)
        )
        plan = self._db.scalar(active_stmt)
        if plan is not None:
            return plan

        fallback_stmt = (
            select(WorkoutPlan)
            .where(WorkoutPlan.user_id == user_id)
            .order_by(WorkoutPlan.plan_date.desc())
            .limit(1)
        )
        return self._db.scalar(fallback_stmt)
