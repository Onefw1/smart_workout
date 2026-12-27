from datetime import UTC, datetime

from app.engines.fatigue import evaluate_muscle_fatigue
from app.engines.plan_rules import (
    EXERCISE_CATALOG,
    build_plan_snapshot,
    build_safety_context,
    deterministic_fallback_adapt,
    make_plan_exercise_item,
    validate_and_guard_llm_proposal,
)
from app.schemas.dashboard import MuscleFatigueItem
from app.schemas.enums import (
    FallbackReason,
    FatigueLevel,
    KneeLoadLevel,
    MuscleGroupKey,
    MuscleViewSide,
    OrchestrationSource,
    PlanExerciseCode,
    StateConstraintKey,
)
from app.schemas.plans import LLMExerciseProposal, LLMPlanProposal, PlanSnapshot


def _build_35min_base_plan() -> PlanSnapshot:
    items = [
        make_plan_exercise_item(PlanExerciseCode.SQUAT),  # 4x12, 10m, 120.0
        make_plan_exercise_item(PlanExerciseCode.LUNGE),  # 3x10, 9m, 78.0
        make_plan_exercise_item(PlanExerciseCode.PUSHUP),  # 4x12, 9m, 115.2
        make_plan_exercise_item(PlanExerciseCode.PLANK),  # 3x45s, 7m, 33.8
    ]
    plan = build_plan_snapshot("下肢与全身综合强化", items)
    assert plan.estimated_duration_min == 35
    return plan


def _fresh_fatigue_map() -> dict[MuscleGroupKey, MuscleFatigueItem]:
    eval_res = evaluate_muscle_fatigue([], now=datetime(2026, 12, 26, 12, 0, tzinfo=UTC))
    return {item.muscle_key: item for item in eval_res.muscles}


def test_capsule_constraints_single_and_combined() -> None:
    """AC-03-1: Validate time_15min, knee_discomfort, poor_sleep, and combined constraints."""
    base_plan = _build_35min_base_plan()
    fatigue_map = _fresh_fatigue_map()

    # 1. time_15min -> total estimated duration <= 15 min
    ctx_time = build_safety_context(
        base_plan, fatigue_map, readiness_score=86.0, constraints=[StateConstraintKey.TIME_15MIN]
    )
    out_time = deterministic_fallback_adapt(
        base_plan, ctx_time, FallbackReason.API_KEY_MISSING
    )
    assert out_time.orchestration_source == OrchestrationSource.RULE_FALLBACK
    assert out_time.after_plan.estimated_duration_min <= 15
    assert len(out_time.after_plan.exercises) >= 1
    assert len(out_time.reasoning_tags) >= 2
    assert "[15分钟压缩]" in out_time.reasoning_tags
    assert "[规则引擎兜底]" in out_time.reasoning_tags
    assert len(out_time.diff_items) >= 1

    # 2. knee_discomfort -> 0 high knee-load exercises (squat & lunge 100% removed/replaced)
    ctx_knee = build_safety_context(
        base_plan,
        fatigue_map,
        readiness_score=86.0,
        constraints=[StateConstraintKey.KNEE_DISCOMFORT],
    )
    out_knee = deterministic_fallback_adapt(
        base_plan, ctx_knee, FallbackReason.API_KEY_MISSING
    )
    high_knee_after = [
        ex for ex in out_knee.after_plan.exercises if ex.knee_load == KneeLoadLevel.HIGH
    ]
    assert high_knee_after == []
    assert PlanExerciseCode.SQUAT not in {ex.exercise_code for ex in out_knee.after_plan.exercises}
    assert PlanExerciseCode.LUNGE not in {ex.exercise_code for ex in out_knee.after_plan.exercises}
    assert "[膝盖微痛保护]" in out_knee.reasoning_tags
    assert any(d.change_type.value in ("replaced", "removed") for d in out_knee.diff_items)

    # 3. poor_sleep -> total volume reduction strictly within [20%, 40%]
    ctx_sleep = build_safety_context(
        base_plan,
        fatigue_map,
        readiness_score=82.0,
        constraints=[StateConstraintKey.POOR_SLEEP],
    )
    out_sleep = deterministic_fallback_adapt(
        base_plan, ctx_sleep, FallbackReason.API_KEY_MISSING
    )
    reduction_ratio = (
        base_plan.total_volume_score - out_sleep.after_plan.total_volume_score
    ) / base_plan.total_volume_score
    assert 0.20 <= reduction_ratio <= 0.40
    assert -40.0 <= out_sleep.volume_delta_pct <= -20.0
    assert "[睡眠不足降载]" in out_sleep.reasoning_tags

    # 4. Combined: time_15min + knee_discomfort -> <= 15 min AND 0 high knee-load exercises
    ctx_combo = build_safety_context(
        base_plan,
        fatigue_map,
        readiness_score=84.0,
        constraints=[StateConstraintKey.TIME_15MIN, StateConstraintKey.KNEE_DISCOMFORT],
    )
    out_combo = deterministic_fallback_adapt(
        base_plan, ctx_combo, FallbackReason.API_KEY_MISSING
    )
    assert out_combo.after_plan.estimated_duration_min <= 15
    assert [
        ex for ex in out_combo.after_plan.exercises if ex.knee_load == KneeLoadLevel.HIGH
    ] == []
    assert "[15分钟压缩]" in out_combo.reasoning_tags
    assert "[膝盖微痛保护]" in out_combo.reasoning_tags
    assert len(out_combo.diff_items) >= 1


def test_guardrail_repairs_red_zone_llm_hallucination() -> None:
    """Unit check for AC-03-3: guardrail intercepts red-zone hallucinated squat from LLM."""
    base_plan = _build_35min_base_plan()
    fatigue_map = _fresh_fatigue_map()
    fatigue_map[MuscleGroupKey.QUADS] = MuscleFatigueItem(
        muscle_key=MuscleGroupKey.QUADS,
        display_name="股四头肌",
        view_side=MuscleViewSide.FRONT,
        fatigue_score=82.5,
        level=FatigueLevel.RED,
        level_label="高疲劳/禁止超载",
        hours_to_green=38.0,
        effective_load_72h=82.5,
        last_stimulus_source="高容量自重深蹲",
        last_stimulus_at=datetime(2026, 12, 26, 8, 0, tzinfo=UTC),
    )

    safety_ctx = build_safety_context(
        base_plan,
        fatigue_map,
        readiness_score=38.0,
        constraints=[StateConstraintKey.POOR_SLEEP],
    )
    assert PlanExerciseCode.SQUAT in safety_ctx.forbidden_exercises

    hallucinated_proposal = LLMPlanProposal(
        title="深蹲加量方案",
        explanation="保留大重量深蹲配合核心支撑完成今日训练目标。",
        reasoning_tags=["[大模型编排]", "[下肢强化]"],
        exercises=[
            LLMExerciseProposal(
                exercise_code=PlanExerciseCode.SQUAT,
                sets=4,
                reps=15,
                duration_sec=0,
                estimated_min=10,
                reason_tag="[下肢强化]",
                reason_detail="高容量深蹲持续刺激股四头肌。",
            ),
            LLMExerciseProposal(
                exercise_code=PlanExerciseCode.PLANK,
                sets=2,
                reps=0,
                duration_sec=40,
                estimated_min=5,
                reason_tag="[核心维持]",
                reason_detail="保留核心稳定训练。",
            ),
        ],
    )

    outcome = validate_and_guard_llm_proposal(hallucinated_proposal, base_plan, safety_ctx)
    assert outcome.guardrail_triggered is True
    assert len(outcome.guardrail_notes) >= 1
    assert "[安全护栏修正]" in outcome.reasoning_tags
    assert any("红区" in tag for tag in outcome.reasoning_tags)

    for ex in outcome.after_plan.exercises:
        spec = EXERCISE_CATALOG[ex.exercise_code]
        if spec.intensity_tier != "recovery":
            assert MuscleGroupKey.QUADS not in spec.primary_muscles


def test_knee_discomfort_and_red_shoulders_with_6_vision_exercises() -> None:
    """Verify knee_discomfort & red shoulders safety rules across the 6 vision exercises."""
    base_plan = _build_35min_base_plan()
    fatigue_map = _fresh_fatigue_map()

    # 1. knee_discomfort replaces squat & lunge with knee-safe vision exercises
    ctx_knee = build_safety_context(
        base_plan,
        fatigue_map,
        readiness_score=86.0,
        constraints=[StateConstraintKey.KNEE_DISCOMFORT],
    )
    out_knee = deterministic_fallback_adapt(
        base_plan, ctx_knee, FallbackReason.API_KEY_MISSING
    )
    after_codes = {ex.exercise_code for ex in out_knee.after_plan.exercises}
    assert PlanExerciseCode.SQUAT not in after_codes
    assert PlanExerciseCode.LUNGE not in after_codes
    assert PlanExerciseCode.GLUTE_BRIDGE in after_codes
    assert any(ex.vision_supported for ex in out_knee.after_plan.exercises)
    for ex in out_knee.after_plan.exercises:
        assert ex.knee_load == KneeLoadLevel.LOW

    # 2. Red-zone shoulders (>= 70) must forbid shoulder_press and bicep_curl
    shoulder_plan = build_plan_snapshot(
        "肩臂强化日",
        [
            make_plan_exercise_item(PlanExerciseCode.SHOULDER_PRESS),
            make_plan_exercise_item(PlanExerciseCode.BICEP_CURL),
            make_plan_exercise_item(PlanExerciseCode.GLUTE_BRIDGE),
        ],
    )
    fatigue_map[MuscleGroupKey.SHOULDERS] = MuscleFatigueItem(
        muscle_key=MuscleGroupKey.SHOULDERS,
        display_name="三角肌",
        view_side=MuscleViewSide.FRONT,
        fatigue_score=78.0,
        level=FatigueLevel.RED,
        level_label="高疲劳/禁止超载",
        hours_to_green=28.0,
        effective_load_72h=78.0,
        last_stimulus_source="过头推举 (4组×10次)",
        last_stimulus_at=datetime(2026, 12, 26, 8, 0, tzinfo=UTC),
    )
    ctx_shoulder = build_safety_context(
        shoulder_plan,
        fatigue_map,
        readiness_score=58.0,
        constraints=[StateConstraintKey.POOR_SLEEP],
    )
    assert PlanExerciseCode.SHOULDER_PRESS in ctx_shoulder.forbidden_exercises
    assert PlanExerciseCode.BICEP_CURL in ctx_shoulder.forbidden_exercises
    out_shoulder = deterministic_fallback_adapt(
        shoulder_plan, ctx_shoulder, FallbackReason.API_KEY_MISSING
    )
    for ex in out_shoulder.after_plan.exercises:
        spec = EXERCISE_CATALOG[ex.exercise_code]
        if spec.intensity_tier != "recovery":
            assert MuscleGroupKey.SHOULDERS not in spec.primary_muscles
