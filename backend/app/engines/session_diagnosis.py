"""Pure Python deterministic session diagnosis, inflection detection, and fatigue stimulus engine.

Strictly adheres to AGENTS.md §3.2:
- Zero FastAPI, SQLAlchemy, ORM model, network, or implicit clock dependencies.
- Implements docs/04-core-implementation.md §2.1 & §4.2 verbatim.
"""

from __future__ import annotations

import base64
import binascii
import re
from collections.abc import Sequence
from dataclasses import dataclass

from app.schemas.enums import (
    FormErrorCode,
    InflectionReason,
    MuscleGroupKey,
    VisionExerciseCode,
)

MAX_SNAPSHOTS_PER_SESSION = 5
MAX_SNAPSHOT_BYTES = 153600  # 150 KB

_DATA_URL_PATTERN = re.compile(
    r"^data:(image/(?:jpeg|webp|png));base64,([A-Za-z0-9+/=\s]+)$",
    re.IGNORECASE,
)

INFLECTION_SCORE_DROP_THRESHOLD = 15.0
INFLECTION_DURATION_SPIKE_RATIO = 1.35
INFLECTION_LOW_SCORE_THRESHOLD = 75.0
STABLE_INFLECTION_MESSAGE = "全程动作稳定，未出现明显力竭拐点"

RPE_NEUTRAL_SCORE = 6
RPE_STEP_COEFFICIENT = 0.06
RPE_FACTOR_MIN = 0.70
RPE_FACTOR_MAX = 1.25
HIGH_RPE_RECOVERY_THRESHOLD = 9
HIGH_RPE_LOW_SCORE_THRESHOLD = 80.0


@dataclass(frozen=True)
class ExerciseMuscleStimulusSpec:
    muscle_key: MuscleGroupKey
    role: str  # "primary" | "secondary"
    weight: float


@dataclass(frozen=True)
class VisionExerciseSpec:
    code: VisionExerciseCode
    display_name: str
    base_load: float
    muscles: tuple[ExerciseMuscleStimulusSpec, ...]


@dataclass(frozen=True)
class ErrorExplanationSpec:
    error_code: FormErrorCode
    label: str
    biomechanics_cause: str
    correction_cue: str


VISION_EXERCISE_SPECS: dict[VisionExerciseCode, VisionExerciseSpec] = {
    VisionExerciseCode.SQUAT: VisionExerciseSpec(
        code=VisionExerciseCode.SQUAT,
        display_name="自重深蹲",
        base_load=2.5,
        muscles=(
            ExerciseMuscleStimulusSpec(MuscleGroupKey.QUADS, "primary", 0.75),
            ExerciseMuscleStimulusSpec(MuscleGroupKey.GLUTES, "primary", 0.55),
            ExerciseMuscleStimulusSpec(MuscleGroupKey.HAMSTRINGS, "secondary", 0.25),
            ExerciseMuscleStimulusSpec(MuscleGroupKey.ABS, "secondary", 0.20),
            ExerciseMuscleStimulusSpec(MuscleGroupKey.LOWER_BACK, "secondary", 0.20),
        ),
    ),
    VisionExerciseCode.PUSHUP: VisionExerciseSpec(
        code=VisionExerciseCode.PUSHUP,
        display_name="标准俯卧撑",
        base_load=2.4,
        muscles=(
            ExerciseMuscleStimulusSpec(MuscleGroupKey.CHEST, "primary", 0.75),
            ExerciseMuscleStimulusSpec(MuscleGroupKey.TRICEPS, "primary", 0.55),
            ExerciseMuscleStimulusSpec(MuscleGroupKey.SHOULDERS, "secondary", 0.35),
            ExerciseMuscleStimulusSpec(MuscleGroupKey.ABS, "secondary", 0.25),
        ),
    ),
    VisionExerciseCode.BICEP_CURL: VisionExerciseSpec(
        code=VisionExerciseCode.BICEP_CURL,
        display_name="哑铃弯举",
        base_load=1.8,
        muscles=(
            ExerciseMuscleStimulusSpec(MuscleGroupKey.UPPER_BACK, "primary", 0.55),
            ExerciseMuscleStimulusSpec(MuscleGroupKey.SHOULDERS, "primary", 0.45),
            ExerciseMuscleStimulusSpec(MuscleGroupKey.TRICEPS, "secondary", 0.20),
            ExerciseMuscleStimulusSpec(MuscleGroupKey.ABS, "secondary", 0.15),
        ),
    ),
    VisionExerciseCode.SHOULDER_PRESS: VisionExerciseSpec(
        code=VisionExerciseCode.SHOULDER_PRESS,
        display_name="过头推举",
        base_load=2.2,
        muscles=(
            ExerciseMuscleStimulusSpec(MuscleGroupKey.SHOULDERS, "primary", 0.75),
            ExerciseMuscleStimulusSpec(MuscleGroupKey.TRICEPS, "primary", 0.55),
            ExerciseMuscleStimulusSpec(MuscleGroupKey.UPPER_BACK, "secondary", 0.25),
            ExerciseMuscleStimulusSpec(MuscleGroupKey.ABS, "secondary", 0.25),
        ),
    ),
    VisionExerciseCode.LUNGE: VisionExerciseSpec(
        code=VisionExerciseCode.LUNGE,
        display_name="弓箭步蹲",
        base_load=2.6,
        muscles=(
            ExerciseMuscleStimulusSpec(MuscleGroupKey.QUADS, "primary", 0.70),
            ExerciseMuscleStimulusSpec(MuscleGroupKey.GLUTES, "primary", 0.65),
            ExerciseMuscleStimulusSpec(MuscleGroupKey.HAMSTRINGS, "secondary", 0.30),
            ExerciseMuscleStimulusSpec(MuscleGroupKey.CALVES, "secondary", 0.20),
        ),
    ),
    VisionExerciseCode.GLUTE_BRIDGE: VisionExerciseSpec(
        code=VisionExerciseCode.GLUTE_BRIDGE,
        display_name="仰卧臀桥",
        base_load=1.6,
        muscles=(
            ExerciseMuscleStimulusSpec(MuscleGroupKey.GLUTES, "primary", 0.65),
            ExerciseMuscleStimulusSpec(MuscleGroupKey.HAMSTRINGS, "secondary", 0.30),
            ExerciseMuscleStimulusSpec(MuscleGroupKey.ABS, "secondary", 0.15),
        ),
    ),
}

FORM_ERROR_EXPLANATIONS: dict[FormErrorCode, ErrorExplanationSpec] = {
    FormErrorCode.SQUAT_INSUFFICIENT_DEPTH: ErrorExplanationSpec(
        error_code=FormErrorCode.SQUAT_INSUFFICIENT_DEPTH,
        label="下蹲深度不足",
        biomechanics_cause="髋膝屈曲幅度未达标（最小膝角 > 105°），臀腿离心募集不充分。",
        correction_cue="下蹲再深一点，控制髋部后坐直至大腿尽量平行地面。",
    ),
    FormErrorCode.SQUAT_EXCESSIVE_LEAN: ErrorExplanationSpec(
        error_code=FormErrorCode.SQUAT_EXCESSIVE_LEAN,
        label="躯干过度前倾",
        biomechanics_cause="躯干前倾角超过 45°，核心刚性不足或踝背屈受限导致腰椎剪切负荷升高。",
        correction_cue="保持挺胸收腹，目视前方，减少上半身过度前倾。",
    ),
    FormErrorCode.SQUAT_KNEE_VALGUS: ErrorExplanationSpec(
        error_code=FormErrorCode.SQUAT_KNEE_VALGUS,
        label="膝盖内扣代偿",
        biomechanics_cause="膝踝水平间距比低于 0.78，臀中肌外展控制不足导致膝关节内翻应力增大。",
        correction_cue="下蹲与站起全程保持膝盖顺着脚尖方向外展，避免向内塌陷。",
    ),
    FormErrorCode.PUSHUP_INSUFFICIENT_DEPTH: ErrorExplanationSpec(
        error_code=FormErrorCode.PUSHUP_INSUFFICIENT_DEPTH,
        label="下放深度不足",
        biomechanics_cause="屈肘最低点角度大于 100°，胸大肌与肱三头肌有效行程偏短。",
        correction_cue="稳定控制胸部向地面下放，确保波谷屈肘角度不超过 100°。",
    ),
    FormErrorCode.PUSHUP_HIP_SAG_OR_PIKE: ErrorExplanationSpec(
        error_code=FormErrorCode.PUSHUP_HIP_SAG_OR_PIKE,
        label="塌腰或翘臀失稳",
        biomechanics_cause="肩-髋-踝身体直线角小于 160°，核心与臀部抗伸展稳定不足。",
        correction_cue="夹紧臀部并收紧腹壁，从头到脚踝全程维持一条直线。",
    ),
    FormErrorCode.PUSHUP_FAST_ECCENTRIC: ErrorExplanationSpec(
        error_code=FormErrorCode.PUSHUP_FAST_ECCENTRIC,
        label="离心下放过快",
        biomechanics_cause="下降离心阶段耗时低于 400 ms，依赖重力自由下落易增加肩肘冲击。",
        correction_cue="有意识放慢下放速度，保持至少 1 秒的可控离心节奏。",
    ),
    FormErrorCode.BICEP_CURL_INSUFFICIENT_RANGE: ErrorExplanationSpec(
        error_code=FormErrorCode.BICEP_CURL_INSUFFICIENT_RANGE,
        label="上举幅度不足",
        biomechanics_cause="弯举顶峰最小肘角大于 60°，肱二头肌缩短峰位募集不充分。",
        correction_cue="上举至顶峰时继续屈肘并短暂挤压肱二头肌，确保肘角不大于 60°。",
    ),
    FormErrorCode.BICEP_CURL_ELBOW_SWING: ErrorExplanationSpec(
        error_code=FormErrorCode.BICEP_CURL_ELBOW_SWING,
        label="肘部前移/借力晃动",
        biomechanics_cause=(
            "上臂垂直偏移角超过 30° 或躯干摆动角超过 20°，三角肌前束与惯性代偿明显。"
        ),
        correction_cue="双肘轻贴身体两侧固定不动，收紧核心避免后仰晃动借力。",
    ),
    FormErrorCode.SHOULDER_PRESS_INCOMPLETE_LOCKOUT: ErrorExplanationSpec(
        error_code=FormErrorCode.SHOULDER_PRESS_INCOMPLETE_LOCKOUT,
        label="顶部未推直",
        biomechanics_cause="推举顶峰最大肘角小于 160°，三角肌中前束与肱三头肌顶峰行程未完成。",
        correction_cue="保持肩胛下沉稳定，向上充分伸肘至顶峰肘角不小于 160°。",
    ),
    FormErrorCode.SHOULDER_PRESS_TRUNK_LEAN: ErrorExplanationSpec(
        error_code=FormErrorCode.SHOULDER_PRESS_TRUNK_LEAN,
        label="躯干过度后仰/侧倾",
        biomechanics_cause="躯干垂直倾角超过 20°，腰椎超伸或单侧代偿易引发下背负荷过大。",
        correction_cue="夹紧臀部并下压肋骨锁定核心，避免顶髋后仰或身体侧倾。",
    ),
    FormErrorCode.LUNGE_INSUFFICIENT_DEPTH: ErrorExplanationSpec(
        error_code=FormErrorCode.LUNGE_INSUFFICIENT_DEPTH,
        label="下蹲深度不足",
        biomechanics_cause="前侧主导膝关节波谷角大于 105°，股四头肌与臀大肌离心拉伸不足。",
        correction_cue="保持前后脚距稳定，垂直下沉重心直至前侧膝角达到 90°–105°。",
    ),
    FormErrorCode.LUNGE_EXCESSIVE_LEAN: ErrorExplanationSpec(
        error_code=FormErrorCode.LUNGE_EXCESSIVE_LEAN,
        label="躯干过度前倾",
        biomechanics_cause="躯干前倾角超过 30°，重心前移导致前侧膝关节剪切力升高。",
        correction_cue="挺胸抬头保持躯干接近垂直地面，重心均匀落在双腿之间。",
    ),
    FormErrorCode.GLUTE_BRIDGE_INCOMPLETE_EXTENSION: ErrorExplanationSpec(
        error_code=FormErrorCode.GLUTE_BRIDGE_INCOMPLETE_EXTENSION,
        label="顶峰髋部未充分伸直",
        biomechanics_cause="顶峰最大肩-髋-膝夹角小于 165°，臀大肌顶峰缩短收缩不充分。",
        correction_cue="脚跟稳定蹬地发力，顶起髋部使肩-髋-膝尽量呈一条直线（≥ 165°）。",
    ),
    FormErrorCode.GLUTE_BRIDGE_INCOMPLETE_RESET: ErrorExplanationSpec(
        error_code=FormErrorCode.GLUTE_BRIDGE_INCOMPLETE_RESET,
        label="下放未复位",
        biomechanics_cause="离心下放阶段最小髋角大于 132° 即提前反弹，有效伸髋行程缩水。",
        correction_cue="控制节奏将臀部充分下放接近垫面（髋角 ≤ 132°）后再发起下一次顶髋。",
    ),
}


@dataclass(frozen=True)
class RepDiagnosisInput:
    rep_index: int
    quality_score: float
    duration_ms: int
    error_codes: tuple[FormErrorCode, ...]


@dataclass(frozen=True)
class SessionDiagnosisResult:
    exercise_name: str
    valid_reps: int
    overall_score: float
    baseline_score: float
    baseline_duration_ms: float
    inflection_rep_index: int | None
    inflection_reason: InflectionReason | None
    inflection_message: str
    error_summary: dict[str, int]
    weakness_summary: str
    next_set_advice: str


@dataclass(frozen=True)
class MuscleStimulusRecord:
    muscle_key: MuscleGroupKey
    exercise_code: str
    stimulus_source: str
    role: str
    raw_volume: float
    muscle_weight: float
    initial_fatigue_delta: float


@dataclass(frozen=True)
class SessionFatiguePlan:
    raw_volume: float
    strain_factor: float
    rpe_factor: float
    session_load_score: float
    stimuli: tuple[MuscleStimulusRecord, ...]


@dataclass(frozen=True)
class ValidatedSnapshot:
    mime_type: str
    size_bytes: int


def compute_rpe_calibration_factor(rpe_score: int | None) -> float:
    """Compute deterministic subjective fatigue multiplier from optional RPE (1..10)."""
    if rpe_score is None:
        return 1.0
    if isinstance(rpe_score, bool) or not isinstance(rpe_score, int) or not (1 <= rpe_score <= 10):
        raise ValueError(f"rpe_score must be an integer in [1, 10] or None, got {rpe_score!r}")
    raw = 1.0 + (rpe_score - RPE_NEUTRAL_SCORE) * RPE_STEP_COEFFICIENT
    clamped = max(RPE_FACTOR_MIN, min(RPE_FACTOR_MAX, raw))
    return round(clamped, 2)


def get_error_explanation(error_code: FormErrorCode) -> ErrorExplanationSpec:
    return FORM_ERROR_EXPLANATIONS[error_code]


def format_inflection_message(inflection_rep_index: int | None) -> str:
    if inflection_rep_index is None:
        return STABLE_INFLECTION_MESSAGE
    return f"力竭拐点 Rep #{inflection_rep_index}"


def detect_inflection_point(
    ordered_reps: Sequence[RepDiagnosisInput],
) -> tuple[float, float, int | None, InflectionReason | None]:
    """Deterministic fatigue inflection detection per docs/04-core-implementation.md §4.2."""
    n = len(ordered_reps)
    if n == 0:
        raise ValueError("ordered_reps must contain at least one repetition")

    baseline_count = min(3, n)
    baseline_slice = ordered_reps[:baseline_count]
    baseline_score = round(
        sum(rep.quality_score for rep in baseline_slice) / baseline_count,
        2,
    )
    baseline_duration_ms = round(
        sum(rep.duration_ms for rep in baseline_slice) / baseline_count,
        2,
    )

    for idx in range(1, n):  # idx=1 corresponds to 2nd rep (k >= 2)
        current_rep = ordered_reps[idx]
        # Branch 1: consecutive_score_drop (>= 2 consecutive reps dropping >= 15 points)
        if idx + 1 < n:
            next_rep = ordered_reps[idx + 1]
            if (
                baseline_score - current_rep.quality_score >= INFLECTION_SCORE_DROP_THRESHOLD
                and baseline_score - next_rep.quality_score >= INFLECTION_SCORE_DROP_THRESHOLD
            ):
                return (
                    baseline_score,
                    baseline_duration_ms,
                    current_rep.rep_index,
                    InflectionReason.CONSECUTIVE_SCORE_DROP,
                )

        # Branch 2: duration_spike_low_score (duration >= 1.35x baseline AND score < 75)
        if (
            current_rep.duration_ms >= INFLECTION_DURATION_SPIKE_RATIO * baseline_duration_ms
            and current_rep.quality_score < INFLECTION_LOW_SCORE_THRESHOLD
        ):
            return (
                baseline_score,
                baseline_duration_ms,
                current_rep.rep_index,
                InflectionReason.DURATION_SPIKE_LOW_SCORE,
            )

    return baseline_score, baseline_duration_ms, None, None


def diagnose_session(
    exercise_code: VisionExerciseCode,
    reps: Sequence[RepDiagnosisInput],
    rpe_score: int | None = None,
) -> SessionDiagnosisResult:
    """Compute overall score, fatigue inflection point, error summary, and coaching diagnosis."""
    if not reps:
        raise ValueError("reps must contain at least one repetition")

    ordered_reps = sorted(reps, key=lambda item: item.rep_index)
    spec = VISION_EXERCISE_SPECS[exercise_code]
    valid_reps = len(ordered_reps)

    raw_overall = sum(rep.quality_score for rep in ordered_reps) / valid_reps
    overall_score = round(max(0.0, min(100.0, raw_overall)), 1)

    baseline_score, baseline_duration_ms, inflection_rep_index, inflection_reason = (
        detect_inflection_point(ordered_reps)
    )
    inflection_message = format_inflection_message(inflection_rep_index)

    counts: dict[FormErrorCode, int] = {}
    for rep in ordered_reps:
        for code in rep.error_codes:
            counts[code] = counts.get(code, 0) + 1

    # Deterministic ordering: frequency descending, then error code ascending
    sorted_errors = sorted(counts.items(), key=lambda pair: (-pair[1], pair[0].value))
    error_summary: dict[str, int] = {code.value: count for code, count in sorted_errors}

    if not sorted_errors:
        weakness_summary = (
            f"本组 {spec.display_name}（{valid_reps} 次）全程未检出明显动作代偿，"
            f"综合质量分 {overall_score:.1f} 分，动作控制稳定。"
        )
        next_set_advice = (
            "保持当前发力节奏与关节轨迹，下一组可维持相同次数或在组间休息 60–90 秒后继续。"
        )
    else:
        top_code, top_count = sorted_errors[0]
        top_exp = FORM_ERROR_EXPLANATIONS[top_code]
        if inflection_rep_index is not None:
            weakness_summary = (
                f"本组最高频代偿为「{top_exp.label}」（共 {top_count} 次），"
                f"且在第 {inflection_rep_index} 次出现明显力竭拐点，后端动作质量下降。"
            )
            next_set_advice = (
                f"{top_exp.correction_cue} 建议延长组间休息至 90–120 秒，"
                f"下一组适当控制目标次数在 {max(1, inflection_rep_index - 1)}–"
                f"{inflection_rep_index} 次以保证动作质量。"
            )
        else:
            weakness_summary = (
                f"本组最高频代偿为「{top_exp.label}」（共 {top_count} 次），"
                f"主要成因：{top_exp.biomechanics_cause}"
            )
            next_set_advice = (
                f"{top_exp.correction_cue} 下一组前 3 次放慢速度建立标准本体感觉后再提速。"
            )

    if (
        rpe_score is not None
        and rpe_score >= HIGH_RPE_RECOVERY_THRESHOLD
        and overall_score < HIGH_RPE_LOW_SCORE_THRESHOLD
    ):
        next_set_advice = (
            f"{next_set_advice} 当前主观疲劳度较高（RPE {rpe_score}）且动作质量分偏低"
            f"（{overall_score:.1f} 分），建议延长组间休息至 120–180 秒或降低下一组负荷。"
        )

    return SessionDiagnosisResult(
        exercise_name=spec.display_name,
        valid_reps=valid_reps,
        overall_score=overall_score,
        baseline_score=baseline_score,
        baseline_duration_ms=baseline_duration_ms,
        inflection_rep_index=inflection_rep_index,
        inflection_reason=inflection_reason,
        inflection_message=inflection_message,
        error_summary=error_summary,
        weakness_summary=weakness_summary,
        next_set_advice=next_set_advice,
    )


def compute_session_fatigue_stimuli(
    exercise_code: VisionExerciseCode,
    valid_reps: int,
    overall_score: float,
    rpe_score: int | None = None,
) -> SessionFatiguePlan:
    """Map completed vision set into per-muscle initial fatigue deltas per §2.1."""
    spec = VISION_EXERCISE_SPECS[exercise_code]
    raw_volume = round(valid_reps * spec.base_load, 4)
    strain_factor = round(
        min(1.4, max(1.0, 1.0 + max(0.0, (80.0 - overall_score) / 200.0))),
        4,
    )
    rpe_factor = compute_rpe_calibration_factor(rpe_score)
    session_load_score = round(raw_volume * strain_factor * rpe_factor, 2)
    stimulus_source = f"{spec.display_name} ({valid_reps}次)"

    stimuli = tuple(
        MuscleStimulusRecord(
            muscle_key=muscle.muscle_key,
            exercise_code=spec.code.value,
            stimulus_source=stimulus_source,
            role=muscle.role,
            raw_volume=raw_volume,
            muscle_weight=muscle.weight,
            initial_fatigue_delta=round(
                raw_volume * muscle.weight * strain_factor * rpe_factor, 4
            ),
        )
        for muscle in spec.muscles
    )

    return SessionFatiguePlan(
        raw_volume=raw_volume,
        strain_factor=strain_factor,
        rpe_factor=rpe_factor,
        session_load_score=session_load_score,
        stimuli=stimuli,
    )


def validate_snapshot_data_url(data_url: str) -> ValidatedSnapshot:
    """Validate Base64 Data URL format and enforce <= 150 KB decoded byte limit."""
    match = _DATA_URL_PATTERN.match(data_url.strip())
    if not match:
        raise ValueError(
            "抓拍图格式无效，仅支持 image/jpeg、image/webp 或 image/png 的 Base64 Data URL"
        )

    mime_type = match.group(1).lower()
    b64_payload = re.sub(r"\s+", "", match.group(2))
    if not b64_payload:
        raise ValueError("抓拍图 Base64 内容为空")

    try:
        decoded = base64.b64decode(b64_payload, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise ValueError("抓拍图 Base64 解码失败") from exc

    size_bytes = len(decoded)
    if size_bytes <= 0:
        raise ValueError("抓拍图解码后字节数必须大于 0")
    if size_bytes > MAX_SNAPSHOT_BYTES:
        raise ValueError(
            f"单张抓拍图解码后体积 {size_bytes} 字节超过上限 {MAX_SNAPSHOT_BYTES} 字节（150 KB）"
        )

    return ValidatedSnapshot(mime_type=mime_type, size_bytes=size_bytes)
