from datetime import UTC, datetime, timedelta

import pytest

from app.engines.fatigue import (
    MUSCLE_METADATA_BY_KEY,
    FatigueLogInput,
    build_virtual_plan_fatigue_logs,
    clamp_fatigue_score,
    classify_fatigue_level,
    classify_readiness_level,
    compute_decayed_contribution,
    compute_readiness_score,
    evaluate_muscle_fatigue,
    simulate_muscle_fatigue,
)
from app.schemas.enums import (
    FatigueLevel,
    KneeLoadLevel,
    MuscleGroupKey,
    MuscleViewSide,
    PlanDayStatus,
    PlanExerciseCode,
    ReadinessLevel,
)
from app.schemas.plans import PlanExerciseItem


def test_72h_exponential_decay_and_color_boundaries() -> None:
    """AC-02-1: Verify 72h exponential decay monotonicity, <=0.01 accuracy & 3-color boundaries."""
    ref_now = datetime(2026, 12, 26, 12, 0, 0, tzinfo=UTC)

    # 1. Verify large muscle (quads, H=36h) across 0h, 24h, 48h, 72h, 80h
    quads_half_life = MUSCLE_METADATA_BY_KEY[MuscleGroupKey.QUADS].half_life_hours
    assert quads_half_life == 36.0
    delta_f = 80.0

    expected_by_hour = {
        0.0: 80.0 * (2.0 ** (0.0 / 36.0)),
        24.0: 80.0 * (2.0 ** (-24.0 / 36.0)),
        48.0: 80.0 * (2.0 ** (-48.0 / 36.0)),
        72.0: 80.0 * (2.0 ** (-72.0 / 36.0)),
        80.0: 0.0,  # Strictly outside 72h window
    }

    observed_scores: list[float] = []
    for hours_ago, expected in expected_by_hour.items():
        log = FatigueLogInput(
            muscle_key=MuscleGroupKey.QUADS,
            initial_fatigue_delta=delta_f,
            recorded_at=ref_now - timedelta(hours=hours_ago),
            stimulus_source=f"深蹲测试 ({hours_ago}h)",
            session_id=1,
        )
        result = evaluate_muscle_fatigue([log], now=ref_now)
        quads_item = next(m for m in result.muscles if m.muscle_key == MuscleGroupKey.QUADS)
        assert abs(quads_item.fatigue_score - expected) <= 0.01
        observed_scores.append(quads_item.fatigue_score)

    # Strictly monotonically decreasing from 0h -> 24h -> 48h -> 72h -> 80h (0.0)
    for earlier, later in zip(observed_scores[:-1], observed_scores[1:], strict=True):
        assert earlier > later
    assert observed_scores[-1] == 0.0

    # Future timestamp (< 0h elapsed) must contribute 0.0
    assert compute_decayed_contribution(50.0, -0.5, 36.0) == 0.0

    # 2. Verify small/core muscle (abs, H=28h) half-life accuracy
    abs_half_life = MUSCLE_METADATA_BY_KEY[MuscleGroupKey.ABS].half_life_hours
    assert abs_half_life == 28.0
    abs_eval = evaluate_muscle_fatigue(
        [
            FatigueLogInput(
                muscle_key=MuscleGroupKey.ABS,
                initial_fatigue_delta=60.0,
                recorded_at=ref_now - timedelta(hours=28),
                stimulus_source="平板支撑",
            )
        ],
        now=ref_now,
    )
    abs_item = next(m for m in abs_eval.muscles if m.muscle_key == MuscleGroupKey.ABS)
    assert abs(abs_item.fatigue_score - 30.0) <= 0.01

    # 3. Verify clamping [0, 100] and 100% accurate three-color boundary mapping
    boundary_cases = [
        (-5.0, 0.0, FatigueLevel.GREEN),
        (0.0, 0.0, FatigueLevel.GREEN),
        (39.0, 39.0, FatigueLevel.GREEN),
        (39.99, 39.99, FatigueLevel.GREEN),
        (40.0, 40.0, FatigueLevel.AMBER),
        (69.0, 69.0, FatigueLevel.AMBER),
        (69.99, 69.99, FatigueLevel.AMBER),
        (70.0, 70.0, FatigueLevel.RED),
        (100.0, 100.0, FatigueLevel.RED),
        (130.0, 100.0, FatigueLevel.RED),
    ]
    for raw_val, expected_clamped, expected_level in boundary_cases:
        assert clamp_fatigue_score(raw_val) == expected_clamped
        level, label = classify_fatigue_level(raw_val)
        assert level == expected_level
        assert label

    # 4. Verify overflow stimulus (> 100) clamps to 100.0 and produces valid hours_to_green
    overflow_eval = evaluate_muscle_fatigue(
        [
            FatigueLogInput(
                muscle_key=MuscleGroupKey.QUADS,
                initial_fatigue_delta=130.0,
                recorded_at=ref_now,
                stimulus_source="高负荷深蹲叠加",
            )
        ],
        now=ref_now,
    )
    quads_overflow = next(m for m in overflow_eval.muscles if m.muscle_key == MuscleGroupKey.QUADS)
    assert quads_overflow.fatigue_score == 100.0
    assert quads_overflow.level == FatigueLevel.RED
    assert 0.0 < quads_overflow.hours_to_green <= 72.0

    # Advancing time by hours_to_green + 0.1h drops quads into green (< 40)
    recovered_eval = evaluate_muscle_fatigue(
        [
            FatigueLogInput(
                muscle_key=MuscleGroupKey.QUADS,
                initial_fatigue_delta=130.0,
                recorded_at=ref_now,
                stimulus_source="高负荷深蹲叠加",
            )
        ],
        now=ref_now + timedelta(hours=quads_overflow.hours_to_green + 0.1),
    )
    quads_recovered = next(
        m for m in recovered_eval.muscles if m.muscle_key == MuscleGroupKey.QUADS
    )
    assert quads_recovered.fatigue_score < 40.0
    assert quads_recovered.level == FatigueLevel.GREEN
    assert quads_recovered.hours_to_green == 0.0


def test_readiness_score_and_10_muscle_view_partition() -> None:
    """Verify composite readiness formula, readiness levels, and 4 front / 6 back SVG mapping."""
    ref_now = datetime(2026, 12, 26, 12, 0, 0, tzinfo=UTC)

    # Empty logs -> readiness 100.0 optimal, 4 front + 6 back muscles
    empty_eval = evaluate_muscle_fatigue([], now=ref_now)
    assert len(empty_eval.muscles) == 10
    assert sum(1 for m in empty_eval.muscles if m.view_side == MuscleViewSide.FRONT) == 4
    assert sum(1 for m in empty_eval.muscles if m.view_side == MuscleViewSide.BACK) == 6
    assert empty_eval.readiness_score == 100.0
    assert empty_eval.readiness_level == ReadinessLevel.OPTIMAL
    assert empty_eval.load_72h_summary.green_muscle_count == 10
    assert empty_eval.load_72h_summary.amber_muscle_count == 0
    assert empty_eval.load_72h_summary.red_muscle_count == 0

    # Formula spot-check: 3 red muscles (80, 75, 70), rest 10 -> mean=29.5, top3=75.0, red=3
    # penalty = 0.45*29.5 + 0.55*75.0 + 4*3 = 13.275 + 41.25 + 12 = 66.525 -> readiness = 33.5
    scores = [80.0, 75.0, 70.0, 10.0, 10.0, 10.0, 10.0, 10.0, 10.0, 10.0]
    readiness = compute_readiness_score(scores)
    assert readiness == pytest.approx(33.5, abs=0.05)
    level, label = classify_readiness_level(readiness)
    assert level == ReadinessLevel.OVERTRAINED
    assert label == "过劳预警"

    assert classify_readiness_level(75.0)[0] == ReadinessLevel.OPTIMAL
    assert classify_readiness_level(50.0)[0] == ReadinessLevel.MODERATE
    assert classify_readiness_level(49.9)[0] == ReadinessLevel.OVERTRAINED


def test_timeline_simulation_monotonic_decay_and_plan_preview() -> None:
    """AC-02-5: Verify 0/24/48/72h decay, virtual plan projection & 48h combined determinism."""
    ref_now = datetime(2026, 12, 26, 12, 0, 0, tzinfo=UTC)
    history_logs = [
        FatigueLogInput(
            muscle_key=MuscleGroupKey.QUADS,
            initial_fatigue_delta=85.0,
            recorded_at=ref_now - timedelta(hours=6),
            stimulus_source="高负荷深蹲",
            session_id=10,
        ),
        FatigueLogInput(
            muscle_key=MuscleGroupKey.GLUTES,
            initial_fatigue_delta=78.0,
            recorded_at=ref_now - timedelta(hours=6),
            stimulus_source="高负荷深蹲",
            session_id=10,
        ),
        FatigueLogInput(
            muscle_key=MuscleGroupKey.CHEST,
            initial_fatigue_delta=35.0,
            recorded_at=ref_now - timedelta(hours=12),
            stimulus_source="标准俯卧撑",
            session_id=11,
        ),
    ]

    # 1. Pure timeline recovery across offset_hours = 0, 24, 48, 72
    offsets = (0, 24, 48, 72)
    results = [
        simulate_muscle_fatigue(history_logs, now=ref_now, offset_hours=h)
        for h in offsets
    ]

    assert results[0].offset_hours == 0
    assert results[0].preview_today_plan is False
    assert results[0].preview_applied is False
    assert results[0].readiness_delta == 0.0
    assert results[0].simulated_readiness_score == results[0].baseline_readiness_score
    assert all(m.fatigue_delta == 0.0 for m in results[0].muscles)

    quads_series = [
        next(m.fatigue_score for m in r.muscles if m.muscle_key == MuscleGroupKey.QUADS)
        for r in results
    ]
    readiness_series = [r.simulated_readiness_score for r in results]

    for earlier, later in zip(quads_series[:-1], quads_series[1:], strict=True):
        assert earlier > later
    for earlier_r, later_r in zip(readiness_series[:-1], readiness_series[1:], strict=True):
        assert later_r > earlier_r

    # Verify delta signs & rounding precision at +48h
    res_48 = results[2]
    quads_48 = next(m for m in res_48.muscles if m.muscle_key == MuscleGroupKey.QUADS)
    assert quads_48.fatigue_delta < 0.0
    assert res_48.readiness_delta > 0.0
    assert res_48.readiness_delta == round(
        res_48.simulated_readiness_score - res_48.baseline_readiness_score, 1
    )

    # 2. Virtual projection math for rep-based, timed, and stretch exercises
    planned_exercises = [
        PlanExerciseItem(
            exercise_code=PlanExerciseCode.PUSHUP,
            name="标准俯卧撑",
            sets=3,
            reps=10,
            duration_sec=0,
            estimated_min=8,
            volume_score=72.0,
            knee_load=KneeLoadLevel.LOW,
            vision_supported=True,
            primary_muscles=[MuscleGroupKey.CHEST, MuscleGroupKey.TRICEPS],
            secondary_muscles=[MuscleGroupKey.SHOULDERS, MuscleGroupKey.ABS],
        ),
        PlanExerciseItem(
            exercise_code=PlanExerciseCode.PLANK,
            name="平板支撑",
            sets=3,
            reps=0,
            duration_sec=40,
            estimated_min=6,
            volume_score=30.0,
            knee_load=KneeLoadLevel.LOW,
            vision_supported=False,
            primary_muscles=[MuscleGroupKey.ABS],
            secondary_muscles=[MuscleGroupKey.SHOULDERS, MuscleGroupKey.LOWER_BACK],
        ),
        PlanExerciseItem(
            exercise_code=PlanExerciseCode.DYNAMIC_STRETCH,
            name="全身动态拉伸恢复",
            sets=2,
            reps=0,
            duration_sec=180,
            estimated_min=8,
            volume_score=12.0,
            knee_load=KneeLoadLevel.LOW,
            vision_supported=False,
            primary_muscles=[MuscleGroupKey.HAMSTRINGS, MuscleGroupKey.LOWER_BACK],
            secondary_muscles=[MuscleGroupKey.SHOULDERS, MuscleGroupKey.CALVES],
        ),
    ]

    virtual_logs = build_virtual_plan_fatigue_logs(planned_exercises, now=ref_now)
    # Pushup: 3 * 10 * 2.4 = 72.0 -> chest weight 0.75 => 54.0
    pushup_chest = next(
        log
        for log in virtual_logs
        if log.muscle_key == MuscleGroupKey.CHEST and "标准俯卧撑" in log.stimulus_source
    )
    assert pushup_chest.initial_fatigue_delta == pytest.approx(54.0, abs=1e-4)
    assert pushup_chest.session_id is None
    assert pushup_chest.recorded_at == ref_now

    # Plank: 3 * (40 / 10.0) * 2.5 = 30.0 -> abs weight 0.70 => 21.0
    plank_abs = next(
        log
        for log in virtual_logs
        if log.muscle_key == MuscleGroupKey.ABS and "平板支撑" in log.stimulus_source
    )
    assert plank_abs.initial_fatigue_delta == pytest.approx(21.0, abs=1e-4)

    # Dynamic stretch: estimated_min(8) * 0.5 = 4.0 -> hamstrings weight 0.10 => 0.4
    stretch_hamstrings = next(
        log
        for log in virtual_logs
        if log.muscle_key == MuscleGroupKey.HAMSTRINGS and "拉伸" in log.stimulus_source
    )
    assert stretch_hamstrings.initial_fatigue_delta == pytest.approx(0.4, abs=1e-4)

    # 3. preview_today_plan=True at offset_hours=0 increases target muscles
    preview_0 = simulate_muscle_fatigue(
        history_logs,
        now=ref_now,
        offset_hours=0,
        preview_today_plan=True,
        planned_exercises=planned_exercises,
        plan_status=PlanDayStatus.SCHEDULED_TODAY,
    )
    assert preview_0.preview_today_plan is True
    assert preview_0.preview_applied is True
    chest_0 = next(m for m in preview_0.muscles if m.muscle_key == MuscleGroupKey.CHEST)
    triceps_0 = next(m for m in preview_0.muscles if m.muscle_key == MuscleGroupKey.TRICEPS)
    abs_0 = next(m for m in preview_0.muscles if m.muscle_key == MuscleGroupKey.ABS)
    assert chest_0.fatigue_delta > 0.0
    assert triceps_0.fatigue_delta > 0.0
    assert abs_0.fatigue_delta > 0.0
    assert preview_0.readiness_delta < 0.0

    # 4. Combined "preview_today_plan=True + 48h decay" determinism & exact decay
    combo_a = simulate_muscle_fatigue(
        history_logs,
        now=ref_now,
        offset_hours=48,
        preview_today_plan=True,
        planned_exercises=planned_exercises,
        plan_status=PlanDayStatus.SCHEDULED_TODAY,
    )
    combo_b = simulate_muscle_fatigue(
        history_logs,
        now=ref_now,
        offset_hours=48,
        preview_today_plan=True,
        planned_exercises=planned_exercises,
        plan_status=PlanDayStatus.SCHEDULED_TODAY,
    )
    assert combo_a == combo_b
    assert combo_a.preview_applied is True
    assert combo_a.calculated_at == ref_now + timedelta(hours=48)

    chest_combo = next(m for m in combo_a.muscles if m.muscle_key == MuscleGroupKey.CHEST)
    assert chest_combo.fatigue_score < chest_0.fatigue_score
    # Expected chest at +48h: historical 35*2^(-(12+48)/36) + virtual 54*2^(-48/36)
    expected_chest_48 = round(
        35.0 * (2.0 ** (-60.0 / 36.0)) + 54.0 * (2.0 ** (-48.0 / 36.0)), 2
    )
    assert chest_combo.fatigue_score == pytest.approx(expected_chest_48, abs=0.01)

    # 5. Rest / completed plans must NOT apply virtual preview
    for blocked_status in (PlanDayStatus.REST, PlanDayStatus.COMPLETED):
        blocked = simulate_muscle_fatigue(
            history_logs,
            now=ref_now,
            offset_hours=0,
            preview_today_plan=True,
            planned_exercises=planned_exercises,
            plan_status=blocked_status,
        )
        assert blocked.preview_today_plan is True
        assert blocked.preview_applied is False
        assert blocked.readiness_delta == 0.0
        assert all(m.fatigue_delta == 0.0 for m in blocked.muscles)

    # 6. Out-of-range offset_hours rejected
    with pytest.raises(ValueError, match="offset_hours"):
        simulate_muscle_fatigue(history_logs, now=ref_now, offset_hours=-1)
    with pytest.raises(ValueError, match="offset_hours"):
        simulate_muscle_fatigue(history_logs, now=ref_now, offset_hours=73)
