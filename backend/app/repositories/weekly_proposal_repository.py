from datetime import datetime, timedelta

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.models.muscle_fatigue_log import MuscleFatigueLog
from app.models.plan_revision import PlanRevision
from app.models.user import User
from app.models.weekly_plan_proposal import WeeklyPlanProposal
from app.models.workout_plan import WorkoutPlan


class WeeklyProposalRepository:
    """SQLAlchemy data access layer for weekly plan proposals and related domain records."""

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

    def create_proposal(self, proposal: WeeklyPlanProposal) -> WeeklyPlanProposal:
        self._db.add(proposal)
        self._db.flush()
        return proposal

    def get_proposal_for_user(
        self,
        proposal_id: int,
        user_id: int,
    ) -> WeeklyPlanProposal | None:
        stmt = select(WeeklyPlanProposal).where(
            WeeklyPlanProposal.id == proposal_id,
            WeeklyPlanProposal.user_id == user_id,
        )
        return self._db.scalar(stmt)

    def list_proposals_for_user(
        self,
        user_id: int,
        *,
        limit: int = 20,
    ) -> list[WeeklyPlanProposal]:
        stmt = (
            select(WeeklyPlanProposal)
            .where(WeeklyPlanProposal.user_id == user_id)
            .order_by(WeeklyPlanProposal.created_at.desc(), WeeklyPlanProposal.id.desc())
            .limit(limit)
        )
        return list(self._db.scalars(stmt).all())

    def mark_proposal_adopted(
        self,
        proposal: WeeklyPlanProposal,
        *,
        adopted_at: datetime,
    ) -> WeeklyPlanProposal:
        proposal.status = "adopted"
        proposal.adopted_at = adopted_at
        self._db.flush()
        return proposal

    def mark_proposal_discarded(
        self,
        proposal: WeeklyPlanProposal,
    ) -> WeeklyPlanProposal:
        proposal.status = "discarded"
        self._db.flush()
        return proposal

    def create_audit_revision(self, revision: PlanRevision) -> PlanRevision:
        self._db.add(revision)
        self._db.flush()
        return revision

    def delete_proposals_for_user(self, user_id: int) -> int:
        result = self._db.execute(
            delete(WeeklyPlanProposal).where(WeeklyPlanProposal.user_id == user_id)
        )
        self._db.flush()
        return int(result.rowcount or 0)
