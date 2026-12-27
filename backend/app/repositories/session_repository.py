from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.models.muscle_fatigue_log import MuscleFatigueLog
from app.models.rep_metric import RepMetric
from app.models.training_session import TrainingSession
from app.models.user import User
from app.models.workout_plan import WorkoutPlan


class SessionRepository:
    """SQLAlchemy data access layer for training sessions, rep metrics, and fatigue logs."""

    def __init__(self, db: Session) -> None:
        self._db = db

    def get_user_by_persona_key(self, persona_key: str) -> User | None:
        stmt = select(User).where(User.persona_key == persona_key)
        return self._db.scalar(stmt)

    def get_active_user(self) -> User | None:
        stmt = select(User).where(User.is_active.is_(True)).limit(1)
        return self._db.scalar(stmt)

    def get_workout_plan_for_user(self, user_id: int, workout_plan_id: int) -> WorkoutPlan | None:
        stmt = select(WorkoutPlan).where(
            WorkoutPlan.id == workout_plan_id,
            WorkoutPlan.user_id == user_id,
        )
        return self._db.scalar(stmt)

    def create_session_bundle(
        self,
        *,
        session_row: TrainingSession,
        rep_rows: list[RepMetric],
        fatigue_rows: list[MuscleFatigueLog],
    ) -> TrainingSession:
        self._db.add(session_row)
        self._db.flush()

        for rep in rep_rows:
            rep.session_id = session_row.id
        self._db.add_all(rep_rows)

        for log in fatigue_rows:
            log.session_id = session_row.id
        self._db.add_all(fatigue_rows)

        self._db.flush()
        return session_row

    def list_sessions_for_user(
        self,
        *,
        user_id: int,
        limit: int,
    ) -> tuple[int, list[TrainingSession]]:
        count_stmt = select(func.count(TrainingSession.id)).where(
            TrainingSession.user_id == user_id
        )
        total = int(self._db.scalar(count_stmt) or 0)

        stmt = (
            select(TrainingSession)
            .options(selectinload(TrainingSession.rep_metrics))
            .where(TrainingSession.user_id == user_id)
            .order_by(TrainingSession.ended_at.desc(), TrainingSession.id.desc())
            .limit(limit)
        )
        items = list(self._db.scalars(stmt).all())
        return total, items

    def get_session_for_user(
        self,
        *,
        session_id: int,
        user_id: int,
    ) -> TrainingSession | None:
        stmt = (
            select(TrainingSession)
            .options(selectinload(TrainingSession.rep_metrics))
            .where(
                TrainingSession.id == session_id,
                TrainingSession.user_id == user_id,
            )
        )
        return self._db.scalar(stmt)

    def update_session_recording(
        self,
        *,
        session_id: int,
        user_id: int,
        recording_path: str,
        recording_mime_type: str,
        recording_size_bytes: int,
        recording_duration_ms: int,
    ) -> TrainingSession | None:
        session = self.get_session_for_user(session_id=session_id, user_id=user_id)
        if session is None:
            return None
        session.recording_path = recording_path
        session.recording_mime_type = recording_mime_type
        session.recording_size_bytes = recording_size_bytes
        session.recording_duration_ms = recording_duration_ms
        self._db.flush()
        return session
