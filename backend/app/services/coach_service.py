"""Application service for FR-16 context-aware Coach Copilot chat orchestration."""

from __future__ import annotations

from datetime import UTC, datetime
from time import perf_counter

from sqlalchemy.orm import Session

from app.core.exceptions import AppError, InvalidPersonaError
from app.engines.coach_copilot import (
    MAX_HISTORY_TURNS,
    CoachContext,
    CoachProfileSnapshot,
    CoachSessionSnapshot,
    build_coach_context_and_citations,
    build_coach_llm_messages,
    build_deterministic_coach_reply,
    detect_coach_intent_and_constraints,
)
from app.engines.fatigue import evaluate_muscle_fatigue
from app.engines.profile_constraints import compute_bmi, derive_profile_constraints
from app.models.training_session import TrainingSession
from app.models.user import User
from app.repositories.analytics_repository import AnalyticsRepository
from app.repositories.dashboard_repository import DashboardRepository
from app.repositories.profile_repository import ProfileRepository
from app.repositories.session_repository import SessionRepository
from app.schemas.coach import (
    CoachAdaptSuggestion,
    CoachChatRequest,
    CoachChatResponse,
    CoachHistoryTurn,
)
from app.schemas.enums import (
    ChronicInjuryKey,
    CoachIntent,
    EquipmentKey,
    FallbackReason,
    FitnessLevel,
    OrchestrationSource,
    PersonaKey,
    PrimaryGoal,
    StateConstraintKey,
    VisionExerciseCode,
)
from app.schemas.plans import PlanAdaptRequest, PlanAdaptResponse
from app.services.analytics_service import AnalyticsService
from app.services.dashboard_service import orm_logs_to_fatigue_inputs
from app.services.llm_client import OpenAICompatibleLLMClient
from app.services.plan_orchestrator import PlanOrchestratorService

DEFAULT_ADAPT_CONSTRAINT = StateConstraintKey.POOR_SLEEP
RECENT_SESSION_LIMIT = 5


def _ensure_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


class CoachService:
    """Orchestrates real repository context, deterministic engine, LLM and plan adaptation."""

    def __init__(
        self,
        db: Session,
        dashboard_repo: DashboardRepository,
        session_repo: SessionRepository,
        analytics_repo: AnalyticsRepository,
        profile_repo: ProfileRepository,
        plan_orchestrator: PlanOrchestratorService,
        llm_client: OpenAICompatibleLLMClient,
    ) -> None:
        self._db = db
        self._dashboard_repo = dashboard_repo
        self._session_repo = session_repo
        self._analytics_repo = analytics_repo
        self._profile_repo = profile_repo
        self._plan_orchestrator = plan_orchestrator
        self._llm_client = llm_client

    def _resolve_user(self, persona_key: PersonaKey) -> User:
        user = self._dashboard_repo.get_user_by_persona_key(persona_key.value)
        if user is None:
            raise InvalidPersonaError(persona_key.value)
        return user

    def _to_session_snapshot(self, session: TrainingSession) -> CoachSessionSnapshot:
        rep_metrics = list(session.rep_metrics or [])
        anomaly_count = sum(1 for rep in rep_metrics if bool(rep.is_anomalous))
        error_summary = {
            str(key): int(value) for key, value in (session.error_summary or {}).items()
        }
        return CoachSessionSnapshot(
            session_id=int(session.id),
            exercise_code=VisionExerciseCode(session.exercise_code),
            exercise_name=session.exercise_name,
            ended_at=_ensure_utc(session.ended_at),
            overall_score=float(session.overall_score),
            valid_reps=int(session.valid_reps),
            inflection_rep_index=session.inflection_rep_index,
            anomaly_count=anomaly_count,
            rpe_score=session.rpe_score,
            error_summary=error_summary,
            weakness_summary=session.weakness_summary,
            next_set_advice=session.next_set_advice,
        )

    def _profile_snapshot(self, user: User) -> CoachProfileSnapshot:
        bmi, bmi_category = compute_bmi(float(user.height_cm), float(user.weight_kg))
        derived = derive_profile_constraints(user)
        return CoachProfileSnapshot(
            display_name=user.display_name,
            bmi=bmi,
            bmi_category=bmi_category,
            primary_goal=PrimaryGoal(user.primary_goal),
            fitness_level=FitnessLevel(user.fitness_level),
            chronic_injuries=tuple(ChronicInjuryKey(item) for item in user.chronic_injuries),
            derived_constraints=tuple(derived),
            available_equipment=tuple(EquipmentKey(item) for item in user.available_equipment),
            weekly_training_days=int(user.weekly_training_days),
            session_duration_min=int(user.session_duration_min),
        )

    def _build_context(
        self,
        *,
        user: User,
        persona_key: PersonaKey,
        now: datetime,
    ) -> CoachContext:
        fatigue_logs = self._dashboard_repo.list_recent_fatigue_logs(
            user_id=user.id,
            now=now,
            window_hours=72,
        )
        sessions_72h = self._dashboard_repo.count_recent_sessions(
            user_id=user.id,
            now=now,
            window_hours=72,
        )
        evaluation = evaluate_muscle_fatigue(
            orm_logs_to_fatigue_inputs(fatigue_logs),
            now=now,
            sessions_count_72h=sessions_72h,
        )

        _, raw_sessions = self._session_repo.list_sessions_for_user(
            user_id=user.id,
            limit=RECENT_SESSION_LIMIT,
        )
        session_snapshots = tuple(self._to_session_snapshot(item) for item in raw_sessions)

        analytics_service = AnalyticsService(self._db, self._analytics_repo)
        trends = analytics_service.get_trends(persona_key=persona_key, now=now)

        today_plan = self._dashboard_repo.get_today_plan(user_id=user.id, today=now.date())
        today_title = today_plan.title if today_plan is not None else "暂无今日课表"
        today_duration = (
            int(today_plan.estimated_duration_min) if today_plan is not None else 0
        )

        return CoachContext(
            persona_key=persona_key.value,
            display_name=user.display_name,
            readiness_score=evaluation.readiness_score,
            readiness_level=evaluation.readiness_level,
            readiness_label=evaluation.readiness_label,
            recommended_focus=evaluation.recommended_focus,
            load_summary=evaluation.load_72h_summary,
            muscles=evaluation.muscles,
            latest_session=session_snapshots[0] if session_snapshots else None,
            recent_sessions=session_snapshots,
            acwr_7d_28d=trends.acwr_7d_28d,
            consecutive_low_readiness_days=trends.consecutive_low_readiness_days,
            quality_score_2w_delta=trends.quality_score_2w_delta,
            risk_alerts=tuple(trends.risk_alerts),
            profile=self._profile_snapshot(user),
            today_plan_title=today_title,
            today_plan_duration_min=today_duration,
        )

    async def chat(
        self,
        payload: CoachChatRequest,
        *,
        now: datetime | None = None,
    ) -> CoachChatResponse:
        start = perf_counter()
        ref_now = _ensure_utc(now or datetime.now(UTC))
        user = self._resolve_user(payload.persona_key)

        detection = detect_coach_intent_and_constraints(payload.message)
        intent = detection.intent
        detected_constraints = list(detection.constraints)

        context = self._build_context(user=user, persona_key=payload.persona_key, now=ref_now)
        context_dict, citations = build_coach_context_and_citations(context)

        suggested_adapt: CoachAdaptSuggestion | None = None
        adapt_proposal: PlanAdaptResponse | None = None
        if intent == CoachIntent.PLAN_ADAPT_REQUEST:
            adapt_constraints = detected_constraints or [DEFAULT_ADAPT_CONSTRAINT]
            custom_note = payload.message[:200] if payload.message else "AI 教练对话调课请求"
            try:
                adapt_proposal = await self._plan_orchestrator.adapt_plan(
                    PlanAdaptRequest(
                        persona_key=payload.persona_key,
                        constraints=adapt_constraints,
                        custom_note=custom_note,
                    ),
                    now=ref_now,
                )
            except AppError:
                adapt_proposal = None
            suggested_adapt = CoachAdaptSuggestion(
                detected_constraints=adapt_constraints,
                custom_note=custom_note,
                proposal=adapt_proposal,
            )

        recent_history: list[CoachHistoryTurn] = list(payload.history)[-MAX_HISTORY_TURNS:]
        history_payload = [
            {"role": turn.role, "content": turn.content} for turn in recent_history
        ]
        system_prompt, user_payload = build_coach_llm_messages(
            message=payload.message,
            history=history_payload,
            intent=intent,
            context_dict=context_dict,
            constraints=detected_constraints,
            adapt_proposal=adapt_proposal,
            current_route=payload.current_route,
        )
        llm_result = await self._llm_client.request_coach_reply(
            system_prompt=system_prompt,
            user_payload=user_payload,
        )

        if llm_result.reply is not None:
            reply_text = llm_result.reply.reply
            follow_ups = list(llm_result.reply.follow_up_prompts)
            orchestration_source = OrchestrationSource.LLM
            fallback_reason: FallbackReason | None = None
        else:
            fallback_reason = llm_result.fallback_reason or FallbackReason.API_KEY_MISSING
            draft = build_deterministic_coach_reply(
                intent=intent,
                context=context,
                detected_constraints=detected_constraints,
                adapt_proposal=adapt_proposal,
            )
            reply_text = draft.reply
            follow_ups = list(draft.follow_up_prompts)
            orchestration_source = OrchestrationSource.RULE_FALLBACK

        latency_ms = max(0, int((perf_counter() - start) * 1000))
        return CoachChatResponse(
            persona_key=payload.persona_key,
            reply=reply_text,
            intent=intent,
            orchestration_source=orchestration_source,
            fallback_reason=fallback_reason,
            latency_ms=latency_ms,
            citations=list(citations),
            suggested_adapt=suggested_adapt,
            follow_up_prompts=follow_ups,
        )
