from __future__ import annotations

from datetime import UTC, datetime
from time import perf_counter

from sqlalchemy.orm import Session

from app.core.exceptions import (
    InvalidPersonaError,
    ResourceNotFoundError,
    RevisionStateConflictError,
)
from app.engines.fatigue import build_physiological_snapshot, evaluate_muscle_fatigue
from app.engines.plan_rules import (
    build_llm_prompt_messages,
    build_safety_context,
    deterministic_fallback_adapt,
    validate_and_guard_llm_proposal,
)
from app.engines.weekly_planner import derive_profile_constraints
from app.models.plan_revision import PlanRevision
from app.models.user import User
from app.models.workout_plan import WorkoutPlan
from app.repositories.plan_repository import PlanRepository
from app.schemas.analytics import AuditLogItem, AuditLogListResponse
from app.schemas.enums import (
    FallbackReason,
    MuscleGroupKey,
    OrchestrationSource,
    PersonaKey,
    PlanDayStatus,
    RevisionStatus,
    StateConstraintKey,
)
from app.schemas.plans import (
    PhysiologicalSnapshot,
    PlanAdaptRequest,
    PlanAdaptResponse,
    PlanDiffItem,
    PlanExerciseItem,
    PlanRevisionAdoptResponse,
    PlanRevisionDiscardResponse,
    PlanSnapshot,
    WeeklyPlanResponse,
)
from app.services.dashboard_service import orm_logs_to_fatigue_inputs, workout_plan_to_day_dto
from app.services.llm_client import OpenAICompatibleLLMClient


def _ensure_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


def _plan_to_snapshot(plan: WorkoutPlan) -> PlanSnapshot:
    return PlanSnapshot(
        title=plan.title,
        estimated_duration_min=int(plan.estimated_duration_min),
        total_volume_score=float(plan.total_volume_score),
        target_muscles=[MuscleGroupKey(m) for m in plan.target_muscles],
        exercises=[PlanExerciseItem.model_validate(item) for item in plan.exercises],
    )


class PlanOrchestratorService:
    """Hybrid adaptive workout plan orchestrator with deterministic guardrail & fallback."""

    def __init__(
        self,
        db: Session,
        repo: PlanRepository,
        llm_client: OpenAICompatibleLLMClient,
    ) -> None:
        self._db = db
        self._repo = repo
        self._llm_client = llm_client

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

    async def adapt_plan(
        self,
        payload: PlanAdaptRequest,
        *,
        now: datetime | None = None,
    ) -> PlanAdaptResponse:
        start = perf_counter()
        ref_now = _ensure_utc(now or datetime.now(UTC))
        user = self._resolve_user(payload.persona_key)

        if payload.plan_date is not None:
            target_plan = self._repo.get_plan_by_date(user.id, payload.plan_date)
        else:
            target_plan = self._repo.get_today_plan(user.id, ref_now.date())

        if target_plan is None:
            raise ResourceNotFoundError(
                "未找到目标日期的训练课表",
                details={
                    "persona_key": payload.persona_key.value,
                    "plan_date": payload.plan_date.isoformat() if payload.plan_date else None,
                },
            )

        before_snapshot = _plan_to_snapshot(target_plan)

        # Evaluate real-time 72h fatigue & readiness
        fatigue_logs = self._repo.list_recent_fatigue_logs(
            user_id=user.id,
            now=ref_now,
            window_hours=72,
        )
        evaluation = evaluate_muscle_fatigue(
            orm_logs_to_fatigue_inputs(fatigue_logs),
            now=ref_now,
        )
        physiological_snapshot = build_physiological_snapshot(evaluation)
        fatigue_map = {item.muscle_key: item for item in evaluation.muscles}

        # Merge persistent profile long-term constraints (injuries / no equipment) with
        # the request's temporary state constraints so they can never be bypassed.
        effective_constraints: list[StateConstraintKey] = list(
            dict.fromkeys(
                [
                    *derive_profile_constraints(user),
                    *payload.constraints,
                ]
            )
        )

        # Stage 1: Deterministic safety pre-filter
        safety_ctx = build_safety_context(
            base_plan=before_snapshot,
            fatigue_map=fatigue_map,
            readiness_score=evaluation.readiness_score,
            constraints=effective_constraints,
        )

        # Stage 2 & 3: Attempt LLM orchestration within strict timeout + guardrail validation
        system_prompt, user_payload = build_llm_prompt_messages(
            base_plan=before_snapshot,
            safety_ctx=safety_ctx,
            custom_note=payload.custom_note,
        )
        llm_result = await self._llm_client.request_plan_proposal(
            system_prompt=system_prompt,
            user_payload=user_payload,
        )

        if llm_result.proposal is not None:
            outcome = validate_and_guard_llm_proposal(
                proposal=llm_result.proposal,
                base_plan=before_snapshot,
                safety_ctx=safety_ctx,
            )
        else:
            reason = llm_result.fallback_reason or FallbackReason.API_KEY_MISSING
            outcome = deterministic_fallback_adapt(
                base_plan=before_snapshot,
                safety_ctx=safety_ctx,
                fallback_reason=reason,
            )

        latency_ms = max(0, int((perf_counter() - start) * 1000))

        revision_row = PlanRevision(
            user_id=user.id,
            workout_plan_id=target_plan.id,
            plan_date=target_plan.plan_date,
            status=RevisionStatus.PROPOSED.value,
            constraints=[c.value for c in effective_constraints],
            custom_note=payload.custom_note,
            orchestration_source=outcome.orchestration_source.value,
            fallback_reason=(
                outcome.fallback_reason.value if outcome.fallback_reason is not None else None
            ),
            guardrail_triggered=outcome.guardrail_triggered,
            guardrail_notes=list(outcome.guardrail_notes),
            reasoning_tags=list(outcome.reasoning_tags),
            explanation=outcome.explanation,
            physiological_snapshot=physiological_snapshot.model_dump(mode="json"),
            before_plan=before_snapshot.model_dump(mode="json"),
            after_plan=outcome.after_plan.model_dump(mode="json"),
            diff_items=[item.model_dump(mode="json") for item in outcome.diff_items],
            duration_delta_min=outcome.duration_delta_min,
            volume_delta_pct=outcome.volume_delta_pct,
            latency_ms=latency_ms,
            created_at=ref_now,
            adopted_at=None,
        )

        created = self._repo.create_plan_revision(revision_row)
        self._db.commit()

        return PlanAdaptResponse(
            revision_id=created.id,
            persona_key=PersonaKey(user.persona_key),
            plan_date=created.plan_date,
            status=RevisionStatus.PROPOSED,
            constraints=list(effective_constraints),
            custom_note=created.custom_note,
            orchestration_source=outcome.orchestration_source,
            fallback_reason=outcome.fallback_reason,
            is_fallback=(outcome.orchestration_source == OrchestrationSource.RULE_FALLBACK),
            guardrail_triggered=outcome.guardrail_triggered,
            guardrail_notes=list(outcome.guardrail_notes),
            latency_ms=latency_ms,
            reasoning_tags=list(outcome.reasoning_tags),
            explanation=outcome.explanation,
            physiological_snapshot=physiological_snapshot,
            before_plan=before_snapshot,
            after_plan=outcome.after_plan,
            diff_items=list(outcome.diff_items),
            duration_delta_min=outcome.duration_delta_min,
            volume_delta_pct=outcome.volume_delta_pct,
            created_at=ref_now,
        )

    def adopt_revision(
        self,
        *,
        revision_id: int,
        persona_key: PersonaKey,
        now: datetime | None = None,
    ) -> PlanRevisionAdoptResponse:
        ref_now = _ensure_utc(now or datetime.now(UTC))
        user = self._resolve_user(persona_key)

        revision = self._repo.get_revision_for_user(revision_id=revision_id, user_id=user.id)
        if revision is None:
            raise ResourceNotFoundError(
                "未找到指定的课表调优草案",
                details={"revision_id": revision_id, "persona_key": persona_key.value},
            )
        if revision.status != RevisionStatus.PROPOSED.value:
            raise RevisionStateConflictError(
                revision_id=revision.id,
                current_status=revision.status,
            )

        plan = self._repo.get_workout_plan_by_id(plan_id=revision.workout_plan_id, user_id=user.id)
        if plan is None:
            raise ResourceNotFoundError(
                "未找到草案关联的训练课表",
                details={"workout_plan_id": revision.workout_plan_id},
            )

        after_snapshot = PlanSnapshot.model_validate(revision.after_plan)
        plan.title = after_snapshot.title
        plan.status = PlanDayStatus.ADJUSTED.value
        plan.estimated_duration_min = after_snapshot.estimated_duration_min
        plan.total_volume_score = after_snapshot.total_volume_score
        plan.target_muscles = [m.value for m in after_snapshot.target_muscles]
        plan.exercises = [ex.model_dump(mode="json") for ex in after_snapshot.exercises]
        plan.updated_at = ref_now

        revision.status = RevisionStatus.ADOPTED.value
        revision.adopted_at = ref_now

        self._db.commit()
        self._db.refresh(plan)
        self._db.refresh(revision)

        return PlanRevisionAdoptResponse(
            revision_id=revision.id,
            status="adopted",
            adopted_at=ref_now,
            updated_plan=workout_plan_to_day_dto(plan),
        )

    def discard_revision(
        self,
        *,
        revision_id: int,
        persona_key: PersonaKey,
    ) -> PlanRevisionDiscardResponse:
        user = self._resolve_user(persona_key)
        revision = self._repo.get_revision_for_user(revision_id=revision_id, user_id=user.id)
        if revision is None:
            raise ResourceNotFoundError(
                "未找到指定的课表调优草案",
                details={"revision_id": revision_id, "persona_key": persona_key.value},
            )
        if revision.status != RevisionStatus.PROPOSED.value:
            raise RevisionStateConflictError(
                revision_id=revision.id,
                current_status=revision.status,
            )

        revision.status = RevisionStatus.DISCARDED.value
        self._db.commit()

        return PlanRevisionDiscardResponse(
            revision_id=revision.id,
            status="discarded",
        )

    def get_weekly_plan(
        self,
        *,
        persona_key: PersonaKey | None = None,
    ) -> WeeklyPlanResponse:
        user = self._resolve_user(persona_key)
        plans = self._repo.list_weekly_plans(user_id=user.id)
        if len(plans) != 7:
            raise ResourceNotFoundError(
                "当前角色缺少完整的 7 天周训练课表",
                details={"persona_key": user.persona_key, "found_days": len(plans)},
            )
        day_dtos = [workout_plan_to_day_dto(plan) for plan in plans]
        return WeeklyPlanResponse(
            persona_key=PersonaKey(user.persona_key),
            week_start_date=day_dtos[0].plan_date,
            week_end_date=day_dtos[-1].plan_date,
            days=day_dtos,
        )

    def list_audit_logs(
        self,
        *,
        persona_key: PersonaKey | None = None,
        limit: int = 20,
    ) -> AuditLogListResponse:
        user = self._resolve_user(persona_key)
        total, rows = self._repo.list_adopted_audit_logs(user_id=user.id, limit=limit)
        items: list[AuditLogItem] = []
        for row in rows:
            source = OrchestrationSource(row.orchestration_source)
            adopted_at = _ensure_utc(row.adopted_at or row.created_at)
            items.append(
                AuditLogItem(
                    revision_id=row.id,
                    plan_date=row.plan_date,
                    adopted_at=adopted_at,
                    status="adopted",
                    constraints=[StateConstraintKey(c) for c in row.constraints],
                    custom_note=row.custom_note,
                    orchestration_source=source,
                    fallback_reason=(
                        FallbackReason(row.fallback_reason)
                        if row.fallback_reason is not None
                        else None
                    ),
                    is_fallback=(source == OrchestrationSource.RULE_FALLBACK),
                    guardrail_triggered=bool(row.guardrail_triggered),
                    guardrail_notes=[str(n) for n in row.guardrail_notes],
                    reasoning_tags=[str(t) for t in row.reasoning_tags],
                    explanation=row.explanation,
                    physiological_snapshot=PhysiologicalSnapshot.model_validate(
                        row.physiological_snapshot
                    ),
                    before_plan=PlanSnapshot.model_validate(row.before_plan),
                    after_plan=PlanSnapshot.model_validate(row.after_plan),
                    diff_items=[PlanDiffItem.model_validate(d) for d in row.diff_items],
                    duration_delta_min=int(row.duration_delta_min),
                    volume_delta_pct=float(row.volume_delta_pct),
                )
            )
        return AuditLogListResponse(
            persona_key=PersonaKey(user.persona_key),
            total=total,
            items=items,
        )
