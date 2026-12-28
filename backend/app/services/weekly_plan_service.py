"""Application service orchestrating the 4-stage Xiaohongshu weekly plan pipeline (FR-14)."""

from __future__ import annotations

from datetime import UTC, datetime
from time import perf_counter
from typing import Any

from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.exceptions import (
    InvalidPersonaError,
    ResourceNotFoundError,
    RevisionStateConflictError,
)
from app.engines.fatigue import build_physiological_snapshot, evaluate_muscle_fatigue
from app.engines.weekly_planner import (
    ProposedDayExercise,
    ProposedWeekDay,
    UserProfileInput,
    WeeklyPlanDraft,
    WeeklyPlanOutcome,
    build_rule_weekly_plan,
    compute_bmi,
    derive_profile_constraints,
    enforce_weekly_guardrails,
    match_curated_guides,
    match_exercise_alias,
)
from app.models.plan_revision import PlanRevision
from app.models.user import User
from app.models.weekly_plan_proposal import WeeklyPlanProposal
from app.models.workout_plan import WorkoutPlan
from app.repositories.weekly_proposal_repository import WeeklyProposalRepository
from app.schemas.enums import (
    ChronicInjuryKey,
    DiffChangeType,
    EquipmentKey,
    FallbackReason,
    FitnessLevel,
    MuscleGroupKey,
    OrchestrationSource,
    PersonaKey,
    PipelineStageStatus,
    PlanDayStatus,
    PrimaryGoal,
    ProfileGender,
    RevisionStatus,
    StateConstraintKey,
)
from app.schemas.plans import (
    PipelineStageTrace,
    PlanDiffItem,
    PlanSnapshot,
    WeeklyLLMSynthesis,
    WeeklyPlanGenerateRequest,
    WeeklyPlanGenerateResponse,
    WeeklyPlanProposalAdoptResponse,
    WeeklyPlanProposalDiscardResponse,
    WeeklyPlanResponse,
    WorkoutPlanDay,
)
from app.services.dashboard_service import orm_logs_to_fatigue_inputs, workout_plan_to_day_dto
from app.services.llm_client import OpenAICompatibleLLMClient
from app.services.xhs_collector import XhsCollector

WEEKLY_TAG = "[整周计划生成]"

_WEEKLY_SYSTEM_PROMPT = (
    "你是居家健身小红书攻略提纯与 7 天训练周计划编排专家。"
    "请基于用户画像、长期伤病/器械约束、当前 72h 疲劳红区肌群、既有周课表以及参考攻略，"
    "只输出一个紧凑 JSON 对象（禁止 Markdown、禁止多余空格与换行），字段固定为："
    "split_summary, key_takeaways, pitfalls, exercise_alignments, days。"
    "要求："
    "1. days 必须恰好 7 天，day_of_week 为 1..7；非 completed 可编辑日中的训练日数量必须严格等于 "
    "editable_training_day_target（后端已算好，直接照用，不要自行重新计算）；"
    "若该值为 0，则所有非 completed 天均 is_rest=true 且 exercises=[]。"
    "2. 每个训练日最多 4 个动作，优先复合动作与参考攻略高频动作；"
    "禁止为红区高疲劳肌群安排高负荷动作，禁止包含画像长期伤病或无器械禁忌动作。"
    "3. 每个动作对象仅含 raw_name、sets、reps、duration_sec、estimated_min 五个字段，"
    "且必须为合法整数：sets 1..10、reps 0..100、duration_sec 0..600、estimated_min 1..60；"
    "计时动作 reps=0，其余动作 duration_sec=0；严禁把 sets 或 estimated_min 填为 0。"
    "4. split_summary 不超过 60 字；key_takeaways 与 pitfalls 各最多 3 条且每条不超过 20 字；"
    "exercise_alignments 固定返回空数组 []。"
    "5. 对 before_week 中 status=completed 的天，必须原样返回其 title 与 is_rest，"
    "并按 before_week.exercises 原顺序逐个复制每个动作："
    "raw_name 取 name，sets/reps/duration_sec/estimated_min 取原值，"
    "禁止增删、替换动作或把数值改成 0；"
    "其余非 completed 天按 editable_training_day_target 规则安排。"
    "可充分检查后再输出，确保 JSON 字段完整、数值合法、严格通过校验。"
)


def _ensure_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


class WeeklyPlanService:
    """Orchestrates collector + LLM synthesis/fallback + guardrails + proposal adoption."""

    def __init__(
        self,
        db: Session,
        repo: WeeklyProposalRepository,
        llm_client: OpenAICompatibleLLMClient,
        collector: XhsCollector,
        settings: Settings,
    ) -> None:
        self._db = db
        self._repo = repo
        self._llm_client = llm_client
        self._collector = collector
        self._settings = settings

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

    def _load_weekly_plans(self, user: User) -> list[WorkoutPlan]:
        plans = self._repo.list_weekly_plans(user.id)
        if len(plans) != 7:
            raise ResourceNotFoundError(
                "当前角色缺少完整的 7 天周训练课表",
                details={"persona_key": user.persona_key, "found_days": len(plans)},
            )
        return plans

    def _to_profile_input(self, user: User) -> UserProfileInput:
        return UserProfileInput(
            display_name=user.display_name,
            gender=ProfileGender(user.gender),
            age=int(user.age),
            height_cm=float(user.height_cm),
            weight_kg=float(user.weight_kg),
            fitness_level=FitnessLevel(user.fitness_level),
            primary_goal=PrimaryGoal(user.primary_goal),
            custom_goal_note=user.custom_goal_note,
            weekly_training_days=int(user.weekly_training_days),
            session_duration_min=int(user.session_duration_min),
            available_equipment=tuple(EquipmentKey(e) for e in user.available_equipment),
            chronic_injuries=tuple(ChronicInjuryKey(i) for i in user.chronic_injuries),
        )

    def _profile_snapshot(
        self,
        user: User,
        profile: UserProfileInput,
    ) -> dict[str, Any]:
        bmi, bmi_category = compute_bmi(profile.height_cm, profile.weight_kg)
        derived = derive_profile_constraints(profile)
        return {
            "persona_key": user.persona_key,
            "display_name": profile.display_name,
            "gender": profile.gender.value,
            "age": profile.age,
            "height_cm": profile.height_cm,
            "weight_kg": profile.weight_kg,
            "bmi": bmi,
            "bmi_category": bmi_category,
            "fitness_level": profile.fitness_level.value,
            "primary_goal": profile.primary_goal.value,
            "custom_goal_note": profile.custom_goal_note,
            "weekly_training_days": profile.weekly_training_days,
            "session_duration_min": profile.session_duration_min,
            "available_equipment": [item.value for item in profile.available_equipment],
            "chronic_injuries": [item.value for item in profile.chronic_injuries],
            "derived_constraints": [item.value for item in derived],
        }

    def _build_llm_prompt(
        self,
        *,
        profile: UserProfileInput,
        before_week: list[WorkoutPlanDay],
        source_guides: list[dict[str, Any]],
        fatigue_map: dict[MuscleGroupKey, Any],
        constraints: list[StateConstraintKey],
        payload: WeeklyPlanGenerateRequest,
        search_query: str,
    ) -> tuple[str, dict[str, object]]:
        red_muscles = [
            item.muscle_key.value
            for item in fatigue_map.values()
            if float(item.fatigue_score) >= 70.0
        ]
        completed_days_count = sum(
            1 for day in before_week if day.status == PlanDayStatus.COMPLETED
        )
        editable_day_count = len(before_week) - completed_days_count
        editable_training_day_target = max(
            0,
            min(profile.weekly_training_days - completed_days_count, editable_day_count),
        )
        user_payload: dict[str, object] = {
            "profile": {
                "gender": profile.gender.value,
                "age": profile.age,
                "height_cm": profile.height_cm,
                "weight_kg": profile.weight_kg,
                "fitness_level": profile.fitness_level.value,
                "primary_goal": profile.primary_goal.value,
                "custom_goal_note": profile.custom_goal_note,
                "weekly_training_days": profile.weekly_training_days,
                "session_duration_min": profile.session_duration_min,
                "available_equipment": [e.value for e in profile.available_equipment],
                "chronic_injuries": [i.value for i in profile.chronic_injuries],
                "long_term_constraints": [c.value for c in constraints],
            },
            "custom_goal_input": payload.custom_goal_input,
            "completed_days_count": completed_days_count,
            "editable_training_day_target": editable_training_day_target,
            "search_query": search_query,
            "red_muscles": red_muscles,
            "source_guides": source_guides,
            "pasted_note_text": payload.pasted_note_text,
            "before_week": [
                {
                    "plan_date": day.plan_date.isoformat(),
                    "day_of_week": day.day_of_week,
                    "day_label": day.day_label,
                    "status": day.status.value,
                    "title": day.title,
                    "is_rest": day.status == PlanDayStatus.REST,
                    "estimated_duration_min": day.estimated_duration_min,
                    "exercises": [
                        {
                            "name": ex.name,
                            "sets": ex.sets,
                            "reps": ex.reps,
                            "duration_sec": ex.duration_sec,
                            "estimated_min": ex.estimated_min,
                        }
                        for ex in day.exercises
                    ],
                }
                for day in before_week
            ],
        }
        return _WEEKLY_SYSTEM_PROMPT, user_payload

    def _draft_from_synthesis(self, synthesis: WeeklyLLMSynthesis) -> WeeklyPlanDraft:
        days: list[ProposedWeekDay] = []
        raw_names: list[str] = []
        for day in synthesis.days:
            proposed_exercises: list[ProposedDayExercise] = []
            for ex in day.exercises:
                raw_name = ex.resolved_name
                raw_names.append(raw_name)
                matched = match_exercise_alias(raw_name)
                proposed_exercises.append(
                    ProposedDayExercise(
                        exercise_code=matched if matched is not None else raw_name,
                        sets=_clamp(ex.sets, 1, 10),
                        reps=_clamp(ex.reps, 0, 100),
                        duration_sec=_clamp(ex.duration_sec, 0, 600),
                        estimated_min=_clamp(ex.estimated_min, 1, 60),
                        raw_name=raw_name,
                    )
                )
            days.append(
                ProposedWeekDay(
                    day_of_week=day.day_of_week,
                    title=day.title.strip() or f"周{day.day_of_week}训练",
                    is_rest=day.is_rest,
                    exercises=tuple(proposed_exercises),
                )
            )
        return WeeklyPlanDraft(
            split_summary=synthesis.split_summary.strip(),
            key_takeaways=tuple(synthesis.key_takeaways),
            pitfalls=tuple(synthesis.pitfalls),
            raw_exercise_names=tuple(raw_names),
            days=tuple(days),
        )

    async def generate_weekly_plan(
        self,
        payload: WeeklyPlanGenerateRequest,
        *,
        now: datetime | None = None,
    ) -> WeeklyPlanGenerateResponse:
        start = perf_counter()
        ref_now = _ensure_utc(now or datetime.now(UTC))
        user = self._resolve_user(payload.persona_key)
        plans = self._load_weekly_plans(user)
        before_days = [workout_plan_to_day_dto(plan) for plan in plans]
        profile = self._to_profile_input(user)
        profile_snapshot = self._profile_snapshot(user, profile)

        fatigue_logs = self._repo.list_recent_fatigue_logs(
            user_id=user.id,
            now=ref_now,
            window_hours=72,
        )
        evaluation = evaluate_muscle_fatigue(
            orm_logs_to_fatigue_inputs(fatigue_logs),
            now=ref_now,
        )
        fatigue_map = {item.muscle_key: item for item in evaluation.muscles}

        # -------- Stages 1 & 2: guide discovery + public SSR parse --------
        collected = await self._collector.collect_guides(
            profile,
            custom_goal_input=payload.custom_goal_input,
            enable_online_search=payload.enable_online_search,
            pasted_note_urls=list(payload.pasted_note_urls),
            pasted_note_text=payload.pasted_note_text,
        )

        # -------- Stage 3: LLM structured synthesis (<= 8.0s) or rule fallback --------
        llm_started = perf_counter()
        constraints = derive_profile_constraints(profile)
        system_prompt, user_payload = self._build_llm_prompt(
            profile=profile,
            before_week=before_days,
            source_guides=[g.model_dump(mode="json") for g in collected.source_guides],
            fatigue_map=fatigue_map,
            constraints=constraints,
            payload=payload,
            search_query=collected.search_query,
        )
        llm_result = await self._llm_client.request_weekly_synthesis(
            system_prompt=system_prompt,
            user_payload=user_payload,
        )

        outcome: WeeklyPlanOutcome
        if llm_result.synthesis is not None:
            draft = self._draft_from_synthesis(llm_result.synthesis)
            outcome = enforce_weekly_guardrails(
                draft=draft,
                profile=profile,
                before_week=before_days,
                fatigue_map=fatigue_map,
                readiness_score=evaluation.readiness_score,
                now=ref_now,
                custom_goal_input=payload.custom_goal_input,
                search_query=collected.search_query,
                orchestration_source=OrchestrationSource.LLM,
                fallback_reason=None,
            )
            llm_status = PipelineStageStatus.OK
            llm_detail = "大模型返回合法 7 天 JSON 并通过 Pydantic v2 严格校验与结构化提纯"
        else:
            fallback_reason = llm_result.fallback_reason or FallbackReason.API_KEY_MISSING
            matched_guides = match_curated_guides(profile, payload.custom_goal_input, top_k=3)
            outcome = build_rule_weekly_plan(
                profile=profile,
                before_week=before_days,
                fatigue_map=fatigue_map,
                readiness_score=evaluation.readiness_score,
                now=ref_now,
                custom_goal_input=payload.custom_goal_input,
                matched_guides=matched_guides,
                pasted_note_text=payload.pasted_note_text,
                search_query=collected.search_query,
                fallback_reason=fallback_reason,
            )
            llm_status = PipelineStageStatus.DEGRADED
            llm_detail = (
                f"大模型不可用或输出校验失败（{fallback_reason.value}），"
                "已无缝回退纯 Python 确定性规则引擎生成合规 7 天计划"
            )
        llm_stage = PipelineStageTrace(
            stage_key="llm_synthesize",
            label="阶段 3 · LLM 结构化提纯与周分化汇总",
            status=llm_status,
            duration_ms=max(0, int((perf_counter() - llm_started) * 1000)),
            detail=llm_detail,
        )

        # -------- Stage 4: colloquial exercise alignment + deterministic guardrails --------
        align_started = perf_counter()
        alignment_count = len(outcome.extracted_insights.exercise_alignments)
        guardrail_note_count = len(outcome.guardrail_notes)
        align_detail = (
            f"已完成 {alignment_count} 项口语动作别名对齐至标准 EXERCISE_CATALOG，"
            f"并通过个人画像长期约束与 72h 红区安全护栏复核"
            f"（保留已完成历史天 {outcome.preserved_completed_days} 天）"
        )
        if outcome.guardrail_triggered:
            align_detail += f"；护栏自动修正 {guardrail_note_count} 项风险"
        align_stage = PipelineStageTrace(
            stage_key="align_guardrail",
            label="阶段 4 · 动作目录对齐与确定性安全护栏",
            status=PipelineStageStatus.OK,
            duration_ms=max(0, int((perf_counter() - align_started) * 1000)),
            detail=align_detail,
        )

        pipeline_stages = [
            collected.discover_stage,
            collected.ssr_stage,
            llm_stage,
            align_stage,
        ]
        latency_ms = max(0, int((perf_counter() - start) * 1000))

        proposal = WeeklyPlanProposal(
            user_id=user.id,
            status=RevisionStatus.PROPOSED.value,
            profile_snapshot=profile_snapshot,
            custom_goal_input=payload.custom_goal_input,
            source_guides=[g.model_dump(mode="json") for g in collected.source_guides],
            extracted_insights=outcome.extracted_insights.model_dump(mode="json"),
            pipeline_stages=[stage.model_dump(mode="json") for stage in pipeline_stages],
            orchestration_source=outcome.orchestration_source.value,
            fallback_reason=(
                outcome.fallback_reason.value if outcome.fallback_reason is not None else None
            ),
            guardrail_triggered=outcome.guardrail_triggered,
            guardrail_notes=list(outcome.guardrail_notes),
            before_week=[day.model_dump(mode="json") for day in outcome.before_week],
            after_week=[day.model_dump(mode="json") for day in outcome.after_week],
            day_diffs=[diff.model_dump(mode="json") for diff in outcome.day_diffs],
            latency_ms=latency_ms,
            created_at=ref_now,
            adopted_at=None,
        )
        created = self._repo.create_proposal(proposal)
        self._db.commit()

        return WeeklyPlanGenerateResponse(
            proposal_id=created.id,
            persona_key=PersonaKey(user.persona_key),
            status=RevisionStatus.PROPOSED,
            orchestration_source=outcome.orchestration_source,
            fallback_reason=outcome.fallback_reason,
            is_fallback=(outcome.orchestration_source == OrchestrationSource.RULE_FALLBACK),
            guardrail_triggered=outcome.guardrail_triggered,
            guardrail_notes=list(outcome.guardrail_notes),
            pipeline_stages=pipeline_stages,
            source_guides=collected.source_guides,
            extracted_insights=outcome.extracted_insights,
            before_week=list(outcome.before_week),
            after_week=list(outcome.after_week),
            day_diffs=list(outcome.day_diffs),
            preserved_completed_days=outcome.preserved_completed_days,
            latency_ms=latency_ms,
            created_at=ref_now,
        )

    def _build_weekly_snapshot(
        self,
        title: str,
        days: list[WorkoutPlanDay],
    ) -> PlanSnapshot:
        exercises = [ex for day in days for ex in day.exercises]
        target_muscles = sorted(
            {muscle for day in days for muscle in day.target_muscles},
            key=lambda item: item.value,
        )
        return PlanSnapshot(
            title=title,
            estimated_duration_min=sum(day.estimated_duration_min for day in days),
            total_volume_score=round(sum(day.total_volume_score for day in days), 1),
            target_muscles=target_muscles,
            exercises=exercises,
        )

    def _build_weekly_diff_items(
        self,
        changed_pairs: list[tuple[WorkoutPlanDay, WorkoutPlanDay]],
    ) -> list[PlanDiffItem]:
        items: list[PlanDiffItem] = []
        for before_day, after_day in changed_pairs:
            before_ex = before_day.exercises[0] if before_day.exercises else None
            after_ex = after_day.exercises[0] if after_day.exercises else None
            if before_ex is None and after_ex is None:
                continue
            if before_ex is None:
                change_type = DiffChangeType.ADDED
            elif after_ex is None:
                change_type = DiffChangeType.REMOVED
            elif before_ex.exercise_code == after_ex.exercise_code:
                change_type = DiffChangeType.MODIFIED
            else:
                change_type = DiffChangeType.REPLACED
            items.append(
                PlanDiffItem(
                    change_type=change_type,
                    before_exercise=before_ex,
                    after_exercise=after_ex,
                    sets_delta=(after_ex.sets if after_ex else 0)
                    - (before_ex.sets if before_ex else 0),
                    reps_delta=(after_ex.reps if after_ex else 0)
                    - (before_ex.reps if before_ex else 0),
                    duration_delta_min=(
                        after_day.estimated_duration_min - before_day.estimated_duration_min
                    ),
                    reason_tag=WEEKLY_TAG,
                    reason_detail=(
                        f"{after_day.day_label}：{before_day.title} → {after_day.title}"
                        f"（共 {len(after_day.exercises)} 项动作）"
                    ),
                )
            )
        return items

    def adopt_weekly_proposal(
        self,
        *,
        proposal_id: int,
        persona_key: PersonaKey,
        now: datetime | None = None,
    ) -> WeeklyPlanProposalAdoptResponse:
        ref_now = _ensure_utc(now or datetime.now(UTC))
        user = self._resolve_user(persona_key)
        proposal = self._repo.get_proposal_for_user(proposal_id=proposal_id, user_id=user.id)
        if proposal is None:
            raise ResourceNotFoundError(
                "未找到指定的整周计划草案",
                details={"proposal_id": proposal_id, "persona_key": persona_key.value},
            )
        if proposal.status != RevisionStatus.PROPOSED.value:
            raise RevisionStateConflictError(
                revision_id=proposal.id,
                current_status=proposal.status,
            )

        plans = self._load_weekly_plans(user)
        before_days = [workout_plan_to_day_dto(plan) for plan in plans]
        after_week_models = [WorkoutPlanDay.model_validate(item) for item in proposal.after_week]
        after_by_date = {day.plan_date: day for day in after_week_models}
        after_by_dow = {day.day_of_week: day for day in after_week_models}

        updated_days_count = 0
        preserved_completed_days = 0
        changed_pairs: list[tuple[WorkoutPlanDay, WorkoutPlanDay]] = []
        updated_plan_dates: set[Any] = set()

        try:
            for plan, before_day in zip(plans, before_days, strict=True):
                if plan.status == PlanDayStatus.COMPLETED.value:
                    preserved_completed_days += 1
                    continue
                after_day = after_by_date.get(plan.plan_date) or after_by_dow.get(
                    int(plan.day_of_week)
                )
                if after_day is None:
                    continue
                plan.title = after_day.title
                plan.status = after_day.status.value
                plan.estimated_duration_min = after_day.estimated_duration_min
                plan.total_volume_score = after_day.total_volume_score
                plan.target_muscles = [m.value for m in after_day.target_muscles]
                plan.exercises = [ex.model_dump(mode="json") for ex in after_day.exercises]
                plan.updated_at = ref_now
                updated_days_count += 1
                updated_plan_dates.add(plan.plan_date)
                changed_pairs.append(
                    (before_day, after_day.model_copy(update={"plan_id": plan.id}))
                )

            plans.sort(key=lambda item: item.plan_date)
            before_by_date = {day.plan_date: day for day in before_days}
            post_days = [
                workout_plan_to_day_dto(plan)
                if plan.plan_date in updated_plan_dates
                else before_by_date[plan.plan_date].model_copy(update={"plan_id": plan.id})
                for plan in plans
            ]
            before_snapshot = self._build_weekly_snapshot("整周训练课表（采纳前）", before_days)
            after_snapshot = self._build_weekly_snapshot("整周训练课表（采纳后）", post_days)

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

            target_plan = next(
                (
                    plan
                    for plan in plans
                    if plan.status
                    in (
                        PlanDayStatus.SCHEDULED_TODAY.value,
                        PlanDayStatus.ADJUSTED.value,
                    )
                ),
                next((plan for plan in plans if plan.plan_date == ref_now.date()), plans[0]),
            )

            profile = self._to_profile_input(user)
            derived_constraints = derive_profile_constraints(profile)
            reasoning_tags = [WEEKLY_TAG]
            if proposal.orchestration_source == OrchestrationSource.RULE_FALLBACK.value:
                reasoning_tags.append("[规则引擎兜底]")
            if proposal.guardrail_triggered:
                reasoning_tags.append("[安全护栏修正]")

            before_volume = before_snapshot.total_volume_score
            after_volume = after_snapshot.total_volume_score
            volume_delta_pct = (
                round((after_volume - before_volume) / before_volume * 100.0, 1)
                if before_volume > 0.0
                else 0.0
            )
            duration_delta_min = sum(
                after_day.estimated_duration_min - before_day.estimated_duration_min
                for before_day, after_day in changed_pairs
            )
            custom_note = (proposal.custom_goal_input or "").strip()[:200] or None
            explanation = (
                f"采纳第 {proposal.id} 号整周计划草案（来源：{proposal.orchestration_source}）："
                f"自动保留 {preserved_completed_days} 个已完成历史天，更新 {updated_days_count} 个"
                "未完成训练/休息日；个人画像长期伤病与器械保护底线及 72h 红区安全护栏已全量生效。"
            )

            revision = PlanRevision(
                user_id=user.id,
                workout_plan_id=target_plan.id,
                plan_date=target_plan.plan_date,
                status=RevisionStatus.ADOPTED.value,
                constraints=[item.value for item in derived_constraints],
                custom_note=custom_note,
                orchestration_source=proposal.orchestration_source,
                fallback_reason=proposal.fallback_reason,
                guardrail_triggered=bool(proposal.guardrail_triggered),
                guardrail_notes=[str(note) for note in proposal.guardrail_notes],
                reasoning_tags=reasoning_tags,
                explanation=explanation,
                physiological_snapshot=physiological_snapshot.model_dump(mode="json"),
                before_plan=before_snapshot.model_dump(mode="json"),
                after_plan=after_snapshot.model_dump(mode="json"),
                diff_items=[
                    item.model_dump(mode="json")
                    for item in self._build_weekly_diff_items(changed_pairs)
                ],
                duration_delta_min=duration_delta_min,
                volume_delta_pct=volume_delta_pct,
                latency_ms=int(proposal.latency_ms),
                created_at=ref_now,
                adopted_at=ref_now,
            )
            created_revision = self._repo.create_audit_revision(revision)
            self._repo.mark_proposal_adopted(proposal, adopted_at=ref_now)
            self._db.commit()
            self._db.refresh(created_revision)
        except Exception:
            self._db.rollback()
            raise

        plans_sorted = sorted(plans, key=lambda item: item.plan_date)
        day_dtos = [workout_plan_to_day_dto(plan) for plan in plans_sorted]
        weekly_plan = WeeklyPlanResponse(
            persona_key=PersonaKey(user.persona_key),
            week_start_date=day_dtos[0].plan_date,
            week_end_date=day_dtos[-1].plan_date,
            days=day_dtos,
        )
        return WeeklyPlanProposalAdoptResponse(
            proposal_id=proposal.id,
            persona_key=PersonaKey(user.persona_key),
            status="adopted",
            adopted_at=ref_now,
            updated_days_count=updated_days_count,
            preserved_completed_days=preserved_completed_days,
            audit_revision_id=created_revision.id,
            weekly_plan=weekly_plan,
        )

    def discard_weekly_proposal(
        self,
        *,
        proposal_id: int,
        persona_key: PersonaKey,
    ) -> WeeklyPlanProposalDiscardResponse:
        user = self._resolve_user(persona_key)
        proposal = self._repo.get_proposal_for_user(proposal_id=proposal_id, user_id=user.id)
        if proposal is None:
            raise ResourceNotFoundError(
                "未找到指定的整周计划草案",
                details={"proposal_id": proposal_id, "persona_key": persona_key.value},
            )
        if proposal.status != RevisionStatus.PROPOSED.value:
            raise RevisionStateConflictError(
                revision_id=proposal.id,
                current_status=proposal.status,
            )

        try:
            self._repo.mark_proposal_discarded(proposal)
            self._db.commit()
        except Exception:
            self._db.rollback()
            raise

        return WeeklyPlanProposalDiscardResponse(
            proposal_id=proposal.id,
            status="discarded",
            message="整周计划草案已放弃，周课表与审计日志保持零变更",
        )


def _clamp(value: int, lower: int, upper: int) -> int:
    return max(lower, min(upper, value))


__all__ = ["WeeklyPlanService"]
