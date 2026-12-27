from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy.orm import Session

from app.core.exceptions import InvalidPersonaError, ResourceNotFoundError
from app.engines.analytics import SessionTrendInput, evaluate_analytics_trends
from app.models.user import User
from app.repositories.analytics_repository import AnalyticsRepository
from app.schemas.analytics import AnalyticsTrendsResponse
from app.schemas.enums import PersonaKey
from app.services.dashboard_service import orm_logs_to_fatigue_inputs

# Converts 7-day raw plan volume_score sum onto the same unit scale as weekly initial_fatigue_delta
PLANNED_VOLUME_TO_WEEKLY_LOAD_SCALE = 0.20


def _ensure_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


class AnalyticsService:
    """Application service for 4-week historical trends, 2-week forecast, and risk alerts."""

    def __init__(self, db: Session, repo: AnalyticsRepository) -> None:
        self._db = db
        self._repo = repo

    def _resolve_user(self, persona_key: PersonaKey | None) -> User:
        if persona_key is not None:
            user = self._repo.get_user_by_persona_key(persona_key.value)
            if user is None:
                raise InvalidPersonaError(persona_key.value)
            return user

        active_user = self._repo.get_active_user()
        if active_user is None:
            raise ResourceNotFoundError("当前未找到激活的演示沙盒角色")
        return active_user

    def get_trends(
        self,
        *,
        persona_key: PersonaKey | None = None,
        now: datetime | None = None,
    ) -> AnalyticsTrendsResponse:
        ref_now = _ensure_utc(now or datetime.now(UTC))
        user = self._resolve_user(persona_key)

        raw_logs = self._repo.list_fatigue_logs_for_history(
            user_id=user.id,
            now=ref_now,
            lookback_days=31,
        )
        raw_sessions = self._repo.list_sessions_for_history(
            user_id=user.id,
            now=ref_now,
            lookback_days=28,
        )
        weekly_plans = self._repo.list_weekly_plans(user_id=user.id)

        fatigue_inputs = orm_logs_to_fatigue_inputs(raw_logs)
        session_inputs = [
            SessionTrendInput(
                ended_at=_ensure_utc(sess.ended_at),
                overall_score=float(sess.overall_score),
            )
            for sess in raw_sessions
        ]

        plan_volume_sum = sum(float(plan.total_volume_score) for plan in weekly_plans)
        planned_weekly_load = (
            round(plan_volume_sum * PLANNED_VOLUME_TO_WEEKLY_LOAD_SCALE, 1)
            if plan_volume_sum > 0.0
            else float(user.baseline_weekly_load)
        )

        result = evaluate_analytics_trends(
            fatigue_inputs,
            session_inputs,
            planned_weekly_load=planned_weekly_load,
            now=ref_now,
        )

        return AnalyticsTrendsResponse(
            persona_key=PersonaKey(user.persona_key),
            calculated_at=result.calculated_at,
            history_weeks=list(result.history_weeks),
            forecast_weeks=list(result.forecast_weeks),
            acwr_7d_28d=result.acwr_7d_28d,
            consecutive_low_readiness_days=result.consecutive_low_readiness_days,
            quality_score_2w_delta=result.quality_score_2w_delta,
            risk_alerts=list(result.risk_alerts),
        )
