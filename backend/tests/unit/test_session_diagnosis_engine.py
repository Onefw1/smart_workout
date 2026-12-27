import base64

import pytest

from app.engines.session_diagnosis import (
    MAX_SNAPSHOT_BYTES,
    STABLE_INFLECTION_MESSAGE,
    RepDiagnosisInput,
    compute_rpe_calibration_factor,
    compute_session_fatigue_stimuli,
    diagnose_session,
    validate_snapshot_data_url,
)
from app.schemas.enums import (
    FormErrorCode,
    InflectionReason,
    MuscleGroupKey,
    VisionExerciseCode,
)


def test_inflection_point_sequences_a_b_c() -> None:
    """AC-09-1: Exact deterministic inflection detection on sequences A, B, and C."""
    # Sequence A: stable 10 reps (scores 86..92, durations 2000..2300 ms) -> None
    seq_a = [
        RepDiagnosisInput(
            rep_index=i,
            quality_score=86.0 + (i % 7),
            duration_ms=2000 + (i % 4) * 100,
            error_codes=(),
        )
        for i in range(1, 11)
    ]
    res_a = diagnose_session(VisionExerciseCode.SQUAT, seq_a)
    assert res_a.inflection_rep_index is None
    assert res_a.inflection_reason is None
    assert res_a.inflection_message == STABLE_INFLECTION_MESSAGE

    # Sequence B: first 3 reps avg score 90 / 2000 ms; reps 6, 7, 8 drop to 72, 66, 60 -> rep 6
    scores_b = [91.0, 90.0, 89.0, 86.0, 82.0, 72.0, 66.0, 60.0]
    seq_b = [
        RepDiagnosisInput(
            rep_index=idx,
            quality_score=score,
            duration_ms=2000,
            error_codes=(
                (FormErrorCode.SQUAT_INSUFFICIENT_DEPTH,) if score < 75.0 else ()
            ),
        )
        for idx, score in enumerate(scores_b, start=1)
    ]
    res_b = diagnose_session(VisionExerciseCode.SQUAT, seq_b)
    assert res_b.baseline_score == 90.0
    assert res_b.inflection_rep_index == 6
    assert res_b.inflection_reason == InflectionReason.CONSECUTIVE_SCORE_DROP
    assert res_b.inflection_message == "力竭拐点 Rep #6"
    assert res_b.error_summary["SQUAT_INSUFFICIENT_DEPTH"] == 3

    # Sequence C: first 3 reps avg score 88 / 2000 ms;
    # rep 5 duration 2800 ms (+40%) & score 70 -> rep 5
    seq_c = [
        RepDiagnosisInput(rep_index=1, quality_score=89.0, duration_ms=2000, error_codes=()),
        RepDiagnosisInput(rep_index=2, quality_score=88.0, duration_ms=2000, error_codes=()),
        RepDiagnosisInput(rep_index=3, quality_score=87.0, duration_ms=2000, error_codes=()),
        RepDiagnosisInput(rep_index=4, quality_score=84.0, duration_ms=2200, error_codes=()),
        RepDiagnosisInput(
            rep_index=5,
            quality_score=70.0,
            duration_ms=2800,
            error_codes=(FormErrorCode.PUSHUP_HIP_SAG_OR_PIKE,),
        ),
        RepDiagnosisInput(rep_index=6, quality_score=82.0, duration_ms=2100, error_codes=()),
    ]
    res_c = diagnose_session(VisionExerciseCode.PUSHUP, seq_c)
    assert res_c.baseline_score == 88.0
    assert res_c.baseline_duration_ms == 2000.0
    assert res_c.inflection_rep_index == 5
    assert res_c.inflection_reason == InflectionReason.DURATION_SPIKE_LOW_SCORE
    assert res_c.inflection_message == "力竭拐点 Rep #5"


def test_session_fatigue_stimuli_squat_and_pushup() -> None:
    """Verify docs/04-core-implementation.md §2.1 exact muscle stimulus deltas."""
    squat_plan = compute_session_fatigue_stimuli(
        exercise_code=VisionExerciseCode.SQUAT,
        valid_reps=10,
        overall_score=90.0,
    )
    assert squat_plan.raw_volume == 25.0
    assert squat_plan.strain_factor == 1.0
    assert squat_plan.session_load_score == 25.0
    deltas = {item.muscle_key: item.initial_fatigue_delta for item in squat_plan.stimuli}
    assert deltas[MuscleGroupKey.QUADS] == pytest.approx(18.75)
    assert deltas[MuscleGroupKey.GLUTES] == pytest.approx(13.75)
    assert deltas[MuscleGroupKey.HAMSTRINGS] == pytest.approx(6.25)

    # Low quality score amplifies strain_factor up to 1.4
    pushup_plan = compute_session_fatigue_stimuli(
        exercise_code=VisionExerciseCode.PUSHUP,
        valid_reps=10,
        overall_score=60.0,
    )
    assert pushup_plan.raw_volume == 24.0
    assert pushup_plan.strain_factor == pytest.approx(1.1)
    assert pushup_plan.session_load_score == pytest.approx(26.4)
    p_deltas = {item.muscle_key: item.initial_fatigue_delta for item in pushup_plan.stimuli}
    assert p_deltas[MuscleGroupKey.CHEST] == pytest.approx(19.8)
    assert p_deltas[MuscleGroupKey.TRICEPS] == pytest.approx(14.52)


def test_session_fatigue_stimuli_and_diagnosis_for_4_new_exercises() -> None:
    """Verify fatigue weights & diagnosis for bicep_curl, shoulder_press, lunge, glute_bridge."""
    # 1. bicep_curl (base_load=1.8): 10 reps @ 90 -> raw=18.0, strain=1.0
    curl_plan = compute_session_fatigue_stimuli(VisionExerciseCode.BICEP_CURL, 10, 90.0)
    assert curl_plan.raw_volume == pytest.approx(18.0)
    curl_deltas = {item.muscle_key: item.initial_fatigue_delta for item in curl_plan.stimuli}
    assert curl_deltas[MuscleGroupKey.UPPER_BACK] == pytest.approx(9.9)
    assert curl_deltas[MuscleGroupKey.SHOULDERS] == pytest.approx(8.1)
    assert curl_deltas[MuscleGroupKey.TRICEPS] == pytest.approx(3.6)

    # 2. shoulder_press (base_load=2.2): 10 reps @ 90 -> raw=22.0, strain=1.0
    press_plan = compute_session_fatigue_stimuli(VisionExerciseCode.SHOULDER_PRESS, 10, 90.0)
    assert press_plan.raw_volume == pytest.approx(22.0)
    press_deltas = {item.muscle_key: item.initial_fatigue_delta for item in press_plan.stimuli}
    assert press_deltas[MuscleGroupKey.SHOULDERS] == pytest.approx(16.5)
    assert press_deltas[MuscleGroupKey.TRICEPS] == pytest.approx(12.1)

    # 3. lunge (base_load=2.6): 10 reps @ 90 -> raw=26.0, strain=1.0
    lunge_plan = compute_session_fatigue_stimuli(VisionExerciseCode.LUNGE, 10, 90.0)
    assert lunge_plan.raw_volume == pytest.approx(26.0)
    lunge_deltas = {item.muscle_key: item.initial_fatigue_delta for item in lunge_plan.stimuli}
    assert lunge_deltas[MuscleGroupKey.QUADS] == pytest.approx(18.2)
    assert lunge_deltas[MuscleGroupKey.GLUTES] == pytest.approx(16.9)
    assert lunge_deltas[MuscleGroupKey.HAMSTRINGS] == pytest.approx(7.8)

    # 4. glute_bridge (base_load=1.6): 12 reps @ 90 -> raw=19.2, strain=1.0
    bridge_plan = compute_session_fatigue_stimuli(VisionExerciseCode.GLUTE_BRIDGE, 12, 90.0)
    assert bridge_plan.raw_volume == pytest.approx(19.2)
    bridge_deltas = {item.muscle_key: item.initial_fatigue_delta for item in bridge_plan.stimuli}
    assert bridge_deltas[MuscleGroupKey.GLUTES] == pytest.approx(12.48)
    assert bridge_deltas[MuscleGroupKey.HAMSTRINGS] == pytest.approx(5.76)

    # Diagnose all 4 new exercises with their respective form errors
    diag_cases = [
        (
            VisionExerciseCode.BICEP_CURL,
            "哑铃弯举",
            (FormErrorCode.BICEP_CURL_INSUFFICIENT_RANGE, FormErrorCode.BICEP_CURL_ELBOW_SWING),
        ),
        (
            VisionExerciseCode.SHOULDER_PRESS,
            "过头推举",
            (
                FormErrorCode.SHOULDER_PRESS_INCOMPLETE_LOCKOUT,
                FormErrorCode.SHOULDER_PRESS_TRUNK_LEAN,
            ),
        ),
        (
            VisionExerciseCode.LUNGE,
            "弓箭步蹲",
            (FormErrorCode.LUNGE_INSUFFICIENT_DEPTH, FormErrorCode.LUNGE_EXCESSIVE_LEAN),
        ),
        (
            VisionExerciseCode.GLUTE_BRIDGE,
            "仰卧臀桥",
            (
                FormErrorCode.GLUTE_BRIDGE_INCOMPLETE_EXTENSION,
                FormErrorCode.GLUTE_BRIDGE_INCOMPLETE_RESET,
            ),
        ),
    ]
    for ex_code, expected_name, err_pair in diag_cases:
        reps = [
            RepDiagnosisInput(rep_index=1, quality_score=92.0, duration_ms=2000, error_codes=()),
            RepDiagnosisInput(rep_index=2, quality_score=90.0, duration_ms=2050, error_codes=()),
            RepDiagnosisInput(
                rep_index=3, quality_score=74.0, duration_ms=2200, error_codes=(err_pair[0],)
            ),
            RepDiagnosisInput(
                rep_index=4, quality_score=72.0, duration_ms=2300, error_codes=(err_pair[1],)
            ),
        ]
        res = diagnose_session(ex_code, reps)
        assert res.exercise_name == expected_name
        assert res.error_summary[err_pair[0].value] == 1
        assert res.error_summary[err_pair[1].value] == 1
        assert res.weakness_summary
        assert res.next_set_advice


def test_snapshot_data_url_validation() -> None:
    small_payload = base64.b64encode(b"\xff\xd8\xff\xe0" + b"0" * 128).decode("ascii")
    valid = validate_snapshot_data_url(f"data:image/jpeg;base64,{small_payload}")
    assert valid.mime_type == "image/jpeg"
    assert valid.size_bytes == 132

    oversized_payload = base64.b64encode(b"x" * (MAX_SNAPSHOT_BYTES + 1)).decode("ascii")
    with pytest.raises(ValueError, match="150 KB"):
        validate_snapshot_data_url(f"data:image/webp;base64,{oversized_payload}")

    with pytest.raises(ValueError, match="格式无效"):
        validate_snapshot_data_url("data:text/plain;base64,aGVsbG8=")


def test_rpe_calibration_factor_and_fatigue_scaling() -> None:
    """AC-08-3: Verify exact RPE factor values (None/1/6/10) and fatigue delta scaling."""
    assert compute_rpe_calibration_factor(None) == pytest.approx(1.00)
    assert compute_rpe_calibration_factor(1) == pytest.approx(0.70)
    assert compute_rpe_calibration_factor(6) == pytest.approx(1.00)
    assert compute_rpe_calibration_factor(9) == pytest.approx(1.18)
    assert compute_rpe_calibration_factor(10) == pytest.approx(1.24)

    for bad_rpe in (0, 11, -2):
        with pytest.raises(ValueError, match="rpe_score"):
            compute_rpe_calibration_factor(bad_rpe)

    neutral = compute_session_fatigue_stimuli(
        VisionExerciseCode.SQUAT, valid_reps=10, overall_score=90.0, rpe_score=None
    )
    rpe_6 = compute_session_fatigue_stimuli(
        VisionExerciseCode.SQUAT, valid_reps=10, overall_score=90.0, rpe_score=6
    )
    rpe_1 = compute_session_fatigue_stimuli(
        VisionExerciseCode.SQUAT, valid_reps=10, overall_score=90.0, rpe_score=1
    )
    rpe_10 = compute_session_fatigue_stimuli(
        VisionExerciseCode.SQUAT, valid_reps=10, overall_score=90.0, rpe_score=10
    )

    assert neutral.rpe_factor == pytest.approx(1.00)
    assert rpe_6.rpe_factor == pytest.approx(1.00)
    assert rpe_1.rpe_factor == pytest.approx(0.70)
    assert rpe_10.rpe_factor == pytest.approx(1.24)

    n_quads = {s.muscle_key: s.initial_fatigue_delta for s in neutral.stimuli}[MuscleGroupKey.QUADS]
    q6 = {s.muscle_key: s.initial_fatigue_delta for s in rpe_6.stimuli}[MuscleGroupKey.QUADS]
    q1 = {s.muscle_key: s.initial_fatigue_delta for s in rpe_1.stimuli}[MuscleGroupKey.QUADS]
    q10 = {s.muscle_key: s.initial_fatigue_delta for s in rpe_10.stimuli}[MuscleGroupKey.QUADS]

    assert n_quads == pytest.approx(18.75)
    assert q6 == pytest.approx(18.75)
    assert q1 == pytest.approx(round(18.75 * 0.70, 4))
    assert q10 == pytest.approx(round(18.75 * 1.24, 4))
    assert q1 < q6 < q10


def test_high_rpe_low_score_appends_recovery_advice() -> None:
    """AC-08-3: rpe_score >= 9 AND overall_score < 80 appends deterministic recovery guidance."""
    low_score_reps = [
        RepDiagnosisInput(
            rep_index=i,
            quality_score=74.0,
            duration_ms=2200,
            error_codes=(FormErrorCode.SQUAT_INSUFFICIENT_DEPTH,),
        )
        for i in range(1, 5)
    ]
    high_score_reps = [
        RepDiagnosisInput(rep_index=i, quality_score=90.0, duration_ms=2000, error_codes=())
        for i in range(1, 5)
    ]

    triggered = diagnose_session(VisionExerciseCode.SQUAT, low_score_reps, rpe_score=9)
    assert "RPE 9" in triggered.next_set_advice
    assert "延长组间休息" in triggered.next_set_advice
    assert "降低下一组负荷" in triggered.next_set_advice

    # High RPE with high score (>= 80) should NOT append high-RPE low-score warning
    high_score_high_rpe = diagnose_session(VisionExerciseCode.SQUAT, high_score_reps, rpe_score=10)
    assert "RPE 10" not in high_score_high_rpe.next_set_advice

    # Moderate RPE (< 9) with low score should NOT append high-RPE warning
    low_score_mod_rpe = diagnose_session(VisionExerciseCode.SQUAT, low_score_reps, rpe_score=8)
    assert "RPE 8" not in low_score_mod_rpe.next_set_advice
