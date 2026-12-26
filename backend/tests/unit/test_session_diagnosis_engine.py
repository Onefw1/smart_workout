import base64

import pytest

from app.engines.session_diagnosis import (
    MAX_SNAPSHOT_BYTES,
    STABLE_INFLECTION_MESSAGE,
    RepDiagnosisInput,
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
