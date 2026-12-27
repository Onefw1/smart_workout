from datetime import date, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.muscle_fatigue_log import MuscleFatigueLog
from app.models.plan_revision import PlanRevision
from app.models.user import User
from app.models.workout_plan import WorkoutPlan


class PlanRepository:
    """SQLAlchemy data access layer for workout plans, revisions, and adopted audit logs."""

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

    def get_plan_by_date(self, user_id: int, plan_date: date) -> WorkoutPlan | None:
        stmt = select(WorkoutPlan).where(
            WorkoutPlan.user_id == user_id,
            WorkoutPlan.plan_date == plan_date,
        )
        return self._db.scalar(stmt)

    def get_today_plan(self, user_id: int, today: date) -> WorkoutPlan | None:
        exact = self.get_plan_by_date(user_id, today)
        if exact is not None:
            return exact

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

    def get_workout_plan_by_id(self, plan_id: int, user_id: int) -> WorkoutPlan | None:
        stmt = select(WorkoutPlan).where(
            WorkoutPlan.id == plan_id,
            WorkoutPlan.user_id == user_id,
        )
        return self._db.scalar(stmt)

    def create_plan_revision(self, revision: PlanRevision) -> PlanRevision:
        self._db.add(revision)
        self._db.flush()
        return revision

    def get_revision_for_user(self, revision_id: int, user_id: int) -> PlanRevision | None:
        stmt = select(PlanRevision).where(
            PlanRevision.id == revision_id,
            PlanRevision.user_id == user_id,
        )
        return self._db.scalar(stmt)

    def list_adopted_audit_logs(
        self,
        user_id: int,
        *,
        limit: int = 20,
    ) -> tuple[int, list[PlanRevision]]:
        count_stmt = select(func.count(PlanRevision.id)).where(
            PlanRevision.user_id == user_id,
            PlanRevision.status == "adopted",
        )
        total = int(self._db.scalar(count_stmt) or 0)

        rows_stmt = (
            select(PlanRevision)
            .where(
                PlanRevision.user_id == user_id,
                PlanRevision.status == "adopted",
            )
            .order_by(PlanRevision.adopted_at.desc(), PlanRevision.id.desc())
            .limit(limit)
        )
        rows = list(self._db.scalars(rows_stmt).all())
        return total, rows
