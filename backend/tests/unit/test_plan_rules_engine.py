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


def test_new_capsules_shoulder_lower_back_no_equipment_and_extreme_combos() -> None:
    """AC-03-4: Validate shoulder_discomfort, lower_back_tight, no_equipment & extreme combos."""
    fatigue_map = _fresh_fatigue_map()
    mixed_plan = build_plan_snapshot(
        "全身器械与自重混合课表",
        [
            make_plan_exercise_item(PlanExerciseCode.SQUAT),
            make_plan_exercise_item(PlanExerciseCode.PUSHUP),
            make_plan_exercise_item(PlanExerciseCode.SHOULDER_PRESS),
            make_plan_exercise_item(PlanExerciseCode.BICEP_CURL),
            make_plan_exercise_item(PlanExerciseCode.PLANK),
            make_plan_exercise_item(PlanExerciseCode.WALL_PUSHUP),
            make_plan_exercise_item(PlanExerciseCode.BAND_ROW),
        ],
    )

    # 1. shoulder_discomfort filters shoulder_press, pushup, wall_pushup
    ctx_shoulder = build_safety_context(
        mixed_plan,
        fatigue_map,
        readiness_score=85.0,
        constraints=[StateConstraintKey.SHOULDER_DISCOMFORT],
    )
    assert {
        PlanExerciseCode.SHOULDER_PRESS,
        PlanExerciseCode.PUSHUP,
        PlanExerciseCode.WALL_PUSHUP,
    }.issubset(ctx_shoulder.forbidden_exercises)
    out_shoulder = deterministic_fallback_adapt(
        mixed_plan, ctx_shoulder, FallbackReason.API_KEY_MISSING
    )
    shoulder_codes = {ex.exercise_code for ex in out_shoulder.after_plan.exercises}
    assert shoulder_codes.isdisjoint(
        {PlanExerciseCode.SHOULDER_PRESS, PlanExerciseCode.PUSHUP, PlanExerciseCode.WALL_PUSHUP}
    )
    assert "[肩部不适保护]" in out_shoulder.reasoning_tags
    assert len(out_shoulder.after_plan.exercises) >= 1

    # 2. lower_back_tight filters squat, lunge, plank
    back_plan = _build_35min_base_plan()
    ctx_back = build_safety_context(
        back_plan,
        fatigue_map,
        readiness_score=85.0,
        constraints=[StateConstraintKey.LOWER_BACK_TIGHT],
    )
    assert {
        PlanExerciseCode.SQUAT,
        PlanExerciseCode.LUNGE,
        PlanExerciseCode.PLANK,
    }.issubset(ctx_back.forbidden_exercises)
    out_back = deterministic_fallback_adapt(
        back_plan, ctx_back, FallbackReason.API_KEY_MISSING
    )
    back_codes = {ex.exercise_code for ex in out_back.after_plan.exercises}
    assert back_codes.isdisjoint(
        {PlanExerciseCode.SQUAT, PlanExerciseCode.LUNGE, PlanExerciseCode.PLANK}
    )
    assert "[下背僵硬保护]" in out_back.reasoning_tags
    assert any(
        code
        in {
            PlanExerciseCode.GLUTE_BRIDGE,
            PlanExerciseCode.BIRD_DOG,
            PlanExerciseCode.BICEP_CURL,
            PlanExerciseCode.BAND_ROW,
            PlanExerciseCode.DYNAMIC_STRETCH,
        }
        for code in back_codes
    )

    # 3. no_equipment filters bicep_curl, shoulder_press, band_row
    ctx_no_eq = build_safety_context(
        mixed_plan,
        fatigue_map,
        readiness_score=85.0,
        constraints=[StateConstraintKey.NO_EQUIPMENT],
    )
    assert {
        PlanExerciseCode.BICEP_CURL,
        PlanExerciseCode.SHOULDER_PRESS,
        PlanExerciseCode.BAND_ROW,
    }.issubset(ctx_no_eq.forbidden_exercises)
    out_no_eq = deterministic_fallback_adapt(
        mixed_plan, ctx_no_eq, FallbackReason.API_KEY_MISSING
    )
    for ex in out_no_eq.after_plan.exercises:
        assert EXERCISE_CATALOG[ex.exercise_code].requires_equipment is False
    assert "[纯徒手无器械]" in out_no_eq.reasoning_tags

    # 4. Multi-select combo: knee_discomfort + shoulder_discomfort + no_equipment
    ctx_triple = build_safety_context(
        mixed_plan,
        fatigue_map,
        readiness_score=82.0,
        constraints=[
            StateConstraintKey.KNEE_DISCOMFORT,
            StateConstraintKey.SHOULDER_DISCOMFORT,
            StateConstraintKey.NO_EQUIPMENT,
        ],
    )
    out_triple = deterministic_fallback_adapt(
        mixed_plan, ctx_triple, FallbackReason.API_KEY_MISSING
    )
    assert len(out_triple.after_plan.exercises) >= 1
    for ex in out_triple.after_plan.exercises:
        spec = EXERCISE_CATALOG[ex.exercise_code]
        assert spec.knee_load != KneeLoadLevel.HIGH
        assert spec.shoulder_load != "high"
        assert spec.requires_equipment is False
    assert "[膝盖微痛保护]" in out_triple.reasoning_tags
    assert "[肩部不适保护]" in out_triple.reasoning_tags
    assert "[纯徒手无器械]" in out_triple.reasoning_tags

    # 5. Extreme combo: ALL 6 constraints + red-zone quads/glutes/lower_back -> still non-empty safe
    for key, name in (
        (MuscleGroupKey.QUADS, "股四头肌"),
        (MuscleGroupKey.GLUTES, "臀大肌"),
        (MuscleGroupKey.LOWER_BACK, "下背竖脊肌"),
    ):
        fatigue_map[key] = MuscleFatigueItem(
            muscle_key=key,
            display_name=name,
            view_side=MuscleViewSide.FRONT if key == MuscleGroupKey.QUADS else MuscleViewSide.BACK,
            fatigue_score=85.0,
            level=FatigueLevel.RED,
            level_label="高疲劳/禁止超载",
            hours_to_green=40.0,
            effective_load_72h=85.0,
            last_stimulus_source="高容量下肢训练",
            last_stimulus_at=datetime(2026, 12, 26, 8, 0, tzinfo=UTC),
        )

    ctx_all = build_safety_context(
        mixed_plan,
        fatigue_map,
        readiness_score=36.0,
        constraints=list(StateConstraintKey),
    )
    out_all = deterministic_fallback_adapt(
        mixed_plan, ctx_all, FallbackReason.API_KEY_MISSING
    )
    assert len(out_all.after_plan.exercises) >= 1
    assert out_all.after_plan.estimated_duration_min <= 15
    for ex in out_all.after_plan.exercises:
        assert ex.exercise_code not in ctx_all.forbidden_exercises


def test_guardrail_intercepts_new_capsule_llm_hallucinations() -> None:
    """AC-03-4: Guardrail blocks LLM hallucinations violating shoulder/back/no_equipment rules."""
    base_plan = _build_35min_base_plan()
    fatigue_map = _fresh_fatigue_map()
    safety_ctx = build_safety_context(
        base_plan,
        fatigue_map,
        readiness_score=84.0,
        constraints=[
            StateConstraintKey.SHOULDER_DISCOMFORT,
            StateConstraintKey.LOWER_BACK_TIGHT,
            StateConstraintKey.NO_EQUIPMENT,
        ],
    )

    hallucinated_proposal = LLMPlanProposal(
        title="违规高肩压与器械方案",
        explanation="保留推举、哑铃弯举与深蹲以维持全身大肌群训练刺激。",
        reasoning_tags=["[大模型编排]", "[全身强化]"],
        exercises=[
            LLMExerciseProposal(
                exercise_code=PlanExerciseCode.SHOULDER_PRESS,
                sets=3,
                reps=10,
                duration_sec=0,
                estimated_min=8,
                reason_tag="[肩部强化]",
                reason_detail="过头推举训练肩部力量。",
            ),
            LLMExerciseProposal(
                exercise_code=PlanExerciseCode.BICEP_CURL,
                sets=3,
                reps=12,
                duration_sec=0,
                estimated_min=7,
                reason_tag="[手臂强化]",
                reason_detail="哑铃弯举训练手臂。",
            ),
            LLMExerciseProposal(
                exercise_code=PlanExerciseCode.SQUAT,
                sets=4,
                reps=12,
                duration_sec=0,
                estimated_min=10,
                reason_tag="[下肢强化]",
                reason_detail="自重深蹲训练下肢。",
            ),
        ],
    )

    outcome = validate_and_guard_llm_proposal(hallucinated_proposal, base_plan, safety_ctx)
    assert outcome.guardrail_triggered is True
    assert len(outcome.guardrail_notes) >= 3
    assert "[安全护栏修正]" in outcome.reasoning_tags
    assert "[肩部不适保护]" in outcome.reasoning_tags
    assert "[下背僵硬保护]" in outcome.reasoning_tags
    assert "[纯徒手无器械]" in outcome.reasoning_tags
    assert len(outcome.after_plan.exercises) >= 1
    for ex in outcome.after_plan.exercises:
        assert ex.exercise_code not in safety_ctx.forbidden_exercises
        spec = EXERCISE_CATALOG[ex.exercise_code]
        assert spec.shoulder_load != "high"
        assert spec.lower_back_load != "high"
        assert spec.requires_equipment is False
