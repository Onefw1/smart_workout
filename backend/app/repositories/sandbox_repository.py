from datetime import datetime, timedelta

from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from app.models.muscle_fatigue_log import MuscleFatigueLog
from app.models.plan_revision import PlanRevision
from app.models.training_session import TrainingSession
from app.models.user import User
from app.models.weekly_plan_proposal import WeeklyPlanProposal
from app.models.workout_plan import WorkoutPlan


class SandboxRepository:
    """SQLAlchemy data access layer for sandbox personas and related aggregates."""

    def __init__(self, db: Session) -> None:
        self._db = db

    def list_users(self) -> list[User]:
        stmt = select(User).order_by(User.id.asc())
        return list(self._db.scalars(stmt).all())

    def get_user_by_persona_key(self, persona_key: str) -> User | None:
        stmt = select(User).where(User.persona_key == persona_key)
        return self._db.scalar(stmt)

    def get_active_user(self) -> User | None:
        stmt = select(User).where(User.is_active.is_(True)).limit(1)
        return self._db.scalar(stmt)

    def set_active_persona(self, persona_key: str, updated_at: datetime) -> User | None:
        target = self.get_user_by_persona_key(persona_key)
        if target is None:
            return None
        self._db.execute(update(User).values(is_active=False, updated_at=updated_at))
        target.is_active = True
        target.updated_at = updated_at
        self._db.flush()
        return target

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

    def count_sessions_for_user(self, user_id: int) -> int:
        stmt = select(func.count(TrainingSession.id)).where(TrainingSession.user_id == user_id)
        return int(self._db.scalar(stmt) or 0)

    def count_adopted_audit_logs_for_user(self, user_id: int) -> int:
        stmt = select(func.count(PlanRevision.id)).where(
            PlanRevision.user_id == user_id,
            PlanRevision.status == "adopted",
        )
        return int(self._db.scalar(stmt) or 0)

    def delete_user_domain_data(self, user_id: int) -> list[str]:
        """Delete workout plans, revisions, proposals, sessions, reps, and fatigue logs.

        Returns relative filenames of persisted training recordings so the caller can
        remove them after the database transaction commits.
        """
        self._db.execute(delete(MuscleFatigueLog).where(MuscleFatigueLog.user_id == user_id))
        self._db.execute(delete(WeeklyPlanProposal).where(WeeklyPlanProposal.user_id == user_id))
        self._db.execute(delete(PlanRevision).where(PlanRevision.user_id == user_id))
        sessions = list(
            self._db.scalars(
                select(TrainingSession).where(TrainingSession.user_id == user_id)
            ).all()
        )
        recording_paths = [
            session.recording_path for session in sessions if session.recording_path
        ]
        for session in sessions:
            self._db.delete(session)
        self._db.execute(delete(WorkoutPlan).where(WorkoutPlan.user_id == user_id))
        self._db.flush()
        return recording_paths
