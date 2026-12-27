"""Pure Python deterministic workout plan safety filter, guardrail, diff & fallback engine.

Strictly adheres to AGENTS.md §3.2:
- Zero FastAPI, SQLAlchemy, ORM model, network, or implicit system clock dependencies.
- Implements docs/04-core-implementation.md §3.1–§3.3 verbatim.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass

from app.engines.fatigue import MUSCLE_METADATA_BY_KEY
from app.schemas.dashboard import MuscleFatigueItem
from app.schemas.enums import (
    DiffChangeType,
    FallbackReason,
    KneeLoadLevel,
    MuscleGroupKey,
    OrchestrationSource,
    PlanExerciseCode,
    StateConstraintKey,
)
from app.schemas.plans import (
    LLMPlanProposal,
    PlanDiffItem,
    PlanExerciseItem,
    PlanSnapshot,
)

TIME_15MIN_CAP = 15
POOR_SLEEP_REDUCTION_MIN = 0.20
POOR_SLEEP_REDUCTION_MAX = 0.40
POOR_SLEEP_TARGET_REDUCTION = 0.30
OVERTRAINED_READINESS_THRESHOLD = 50.0


@dataclass(frozen=True)
class ExerciseCatalogSpec:
    exercise_code: PlanExerciseCode
    name: str
    base_load: float
    knee_load: KneeLoadLevel
    shoulder_load: str  # "low" | "moderate" | "high"
    lower_back_load: str  # "low" | "moderate" | "high"
    requires_equipment: bool
    vision_supported: bool
    intensity_tier: str  # "high" | "moderate" | "low" | "recovery"
    is_timed: bool
    default_sets: int
    default_reps: int
    default_duration_sec: int
    default_estimated_min: int
    primary_muscles: tuple[MuscleGroupKey, ...]
    secondary_muscles: tuple[MuscleGroupKey, ...]


EXERCISE_CATALOG: dict[PlanExerciseCode, ExerciseCatalogSpec] = {
    PlanExerciseCode.SQUAT: ExerciseCatalogSpec(
        exercise_code=PlanExerciseCode.SQUAT,
        name="自重深蹲",
        base_load=2.5,
        knee_load=KneeLoadLevel.HIGH,
        shoulder_load="low",
        lower_back_load="high",
        requires_equipment=False,
        vision_supported=True,
        intensity_tier="high",
        is_timed=False,
        default_sets=4,
        default_reps=12,
        default_duration_sec=0,
        default_estimated_min=10,
        primary_muscles=(MuscleGroupKey.QUADS, MuscleGroupKey.GLUTES),
        secondary_muscles=(
            MuscleGroupKey.HAMSTRINGS,
            MuscleGroupKey.ABS,
            MuscleGroupKey.LOWER_BACK,
        ),
    ),
    PlanExerciseCode.PUSHUP: ExerciseCatalogSpec(
        exercise_code=PlanExerciseCode.PUSHUP,
        name="标准俯卧撑",
        base_load=2.4,
        knee_load=KneeLoadLevel.LOW,
        shoulder_load="high",
        lower_back_load="low",
        requires_equipment=False,
        vision_supported=True,
        intensity_tier="high",
        is_timed=False,
        default_sets=4,
        default_reps=12,
        default_duration_sec=0,
        default_estimated_min=9,
        primary_muscles=(MuscleGroupKey.CHEST, MuscleGroupKey.TRICEPS),
        secondary_muscles=(MuscleGroupKey.SHOULDERS, MuscleGroupKey.ABS),
    ),
    PlanExerciseCode.BICEP_CURL: ExerciseCatalogSpec(
        exercise_code=PlanExerciseCode.BICEP_CURL,
        name="哑铃弯举",
        base_load=1.8,
        knee_load=KneeLoadLevel.LOW,
        shoulder_load="moderate",
        lower_back_load="low",
        requires_equipment=True,
        vision_supported=True,
        intensity_tier="moderate",
        is_timed=False,
        default_sets=3,
        default_reps=12,
        default_duration_sec=0,
        default_estimated_min=7,
        primary_muscles=(MuscleGroupKey.UPPER_BACK, MuscleGroupKey.SHOULDERS),
        secondary_muscles=(MuscleGroupKey.TRICEPS, MuscleGroupKey.ABS),
    ),
    PlanExerciseCode.SHOULDER_PRESS: ExerciseCatalogSpec(
        exercise_code=PlanExerciseCode.SHOULDER_PRESS,
        name="过头推举",
        base_load=2.2,
        knee_load=KneeLoadLevel.LOW,
        shoulder_load="high",
        lower_back_load="moderate",
        requires_equipment=True,
        vision_supported=True,
        intensity_tier="high",
        is_timed=False,
        default_sets=3,
        default_reps=10,
        default_duration_sec=0,
        default_estimated_min=8,
        primary_muscles=(MuscleGroupKey.SHOULDERS, MuscleGroupKey.TRICEPS),
        secondary_muscles=(MuscleGroupKey.UPPER_BACK, MuscleGroupKey.ABS),
    ),
    PlanExerciseCode.LUNGE: ExerciseCatalogSpec(
        exercise_code=PlanExerciseCode.LUNGE,
        name="弓箭步蹲",
        base_load=2.6,
        knee_load=KneeLoadLevel.HIGH,
        shoulder_load="low",
        lower_back_load="high",
        requires_equipment=False,
        vision_supported=True,
        intensity_tier="high",
        is_timed=False,
        default_sets=3,
        default_reps=10,
        default_duration_sec=0,
        default_estimated_min=9,
        primary_muscles=(MuscleGroupKey.QUADS, MuscleGroupKey.GLUTES),
        secondary_muscles=(MuscleGroupKey.HAMSTRINGS, MuscleGroupKey.CALVES),
    ),
    PlanExerciseCode.GLUTE_BRIDGE: ExerciseCatalogSpec(
        exercise_code=PlanExerciseCode.GLUTE_BRIDGE,
        name="仰卧臀桥",
        base_load=1.6,
        knee_load=KneeLoadLevel.LOW,
        shoulder_load="low",
        lower_back_load="low",
        requires_equipment=False,
        vision_supported=True,
        intensity_tier="moderate",
        is_timed=False,
        default_sets=3,
        default_reps=15,
        default_duration_sec=0,
        default_estimated_min=8,
        primary_muscles=(MuscleGroupKey.GLUTES,),
        secondary_muscles=(MuscleGroupKey.HAMSTRINGS, MuscleGroupKey.ABS),
    ),
    PlanExerciseCode.PLANK: ExerciseCatalogSpec(
        exercise_code=PlanExerciseCode.PLANK,
        name="平板支撑",
        base_load=2.5,
        knee_load=KneeLoadLevel.LOW,
        shoulder_load="moderate",
        lower_back_load="high",
        requires_equipment=False,
        vision_supported=False,
        intensity_tier="moderate",
        is_timed=True,
        default_sets=3,
        default_reps=0,
        default_duration_sec=45,
        default_estimated_min=7,
        primary_muscles=(MuscleGroupKey.ABS,),
        secondary_muscles=(MuscleGroupKey.SHOULDERS, MuscleGroupKey.LOWER_BACK),
    ),
    PlanExerciseCode.BAND_ROW: ExerciseCatalogSpec(
        exercise_code=PlanExerciseCode.BAND_ROW,
        name="弹力带划船",
        base_load=2.0,
        knee_load=KneeLoadLevel.LOW,
        shoulder_load="moderate",
        lower_back_load="low",
        requires_equipment=True,
        vision_supported=False,
        intensity_tier="moderate",
        is_timed=False,
        default_sets=3,
        default_reps=14,
        default_duration_sec=0,
        default_estimated_min=8,
        primary_muscles=(MuscleGroupKey.UPPER_BACK,),
        secondary_muscles=(MuscleGroupKey.SHOULDERS, MuscleGroupKey.TRICEPS),
    ),
    PlanExerciseCode.BIRD_DOG: ExerciseCatalogSpec(
        exercise_code=PlanExerciseCode.BIRD_DOG,
        name="鸟狗式核心控制",
        base_load=1.2,
        knee_load=KneeLoadLevel.LOW,
        shoulder_load="low",
        lower_back_load="low",
        requires_equipment=False,
        vision_supported=False,
        intensity_tier="low",
        is_timed=False,
        default_sets=3,
        default_reps=12,
        default_duration_sec=0,
        default_estimated_min=7,
        primary_muscles=(MuscleGroupKey.ABS, MuscleGroupKey.LOWER_BACK),
        secondary_muscles=(MuscleGroupKey.GLUTES,),
    ),
    PlanExerciseCode.WALL_PUSHUP: ExerciseCatalogSpec(
        exercise_code=PlanExerciseCode.WALL_PUSHUP,
        name="扶墙俯卧撑",
        base_load=1.2,
        knee_load=KneeLoadLevel.LOW,
        shoulder_load="high",
        lower_back_load="low",
        requires_equipment=False,
        vision_supported=False,
        intensity_tier="low",
        is_timed=False,
        default_sets=3,
        default_reps=12,
        default_duration_sec=0,
        default_estimated_min=6,
        primary_muscles=(MuscleGroupKey.CHEST, MuscleGroupKey.TRICEPS),
        secondary_muscles=(MuscleGroupKey.SHOULDERS,),
    ),
    PlanExerciseCode.CALF_RAISE: ExerciseCatalogSpec(
        exercise_code=PlanExerciseCode.CALF_RAISE,
        name="站姿提踵",
        base_load=1.5,
        knee_load=KneeLoadLevel.LOW,
        shoulder_load="low",
        lower_back_load="low",
        requires_equipment=False,
        vision_supported=False,
        intensity_tier="low",
        is_timed=False,
        default_sets=3,
        default_reps=15,
        default_duration_sec=0,
        default_estimated_min=6,
        primary_muscles=(MuscleGroupKey.CALVES,),
        secondary_muscles=(MuscleGroupKey.GLUTES,),
    ),
    PlanExerciseCode.DYNAMIC_STRETCH: ExerciseCatalogSpec(
        exercise_code=PlanExerciseCode.DYNAMIC_STRETCH,
        name="全身动态拉伸恢复",
        base_load=2.0,
        knee_load=KneeLoadLevel.LOW,
        shoulder_load="low",
        lower_back_load="low",
        requires_equipment=False,
        vision_supported=False,
        intensity_tier="recovery",
        is_timed=True,
        default_sets=2,
        default_reps=0,
        default_duration_sec=180,
        default_estimated_min=8,
        primary_muscles=(MuscleGroupKey.HAMSTRINGS, MuscleGroupKey.LOWER_BACK),
        secondary_muscles=(MuscleGroupKey.SHOULDERS, MuscleGroupKey.CALVES),
    ),
}

SAFE_REPLACEMENT_MAP: dict[PlanExerciseCode, tuple[PlanExerciseCode, ...]] = {
    PlanExerciseCode.SQUAT: (
        PlanExerciseCode.GLUTE_BRIDGE,
        PlanExerciseCode.BIRD_DOG,
        PlanExerciseCode.BICEP_CURL,
        PlanExerciseCode.BAND_ROW,
        PlanExerciseCode.SHOULDER_PRESS,
        PlanExerciseCode.PLANK,
        PlanExerciseCode.CALF_RAISE,
        PlanExerciseCode.WALL_PUSHUP,
        PlanExerciseCode.DYNAMIC_STRETCH,
    ),
    PlanExerciseCode.LUNGE: (
        PlanExerciseCode.GLUTE_BRIDGE,
        PlanExerciseCode.BIRD_DOG,
        PlanExerciseCode.BICEP_CURL,
        PlanExerciseCode.CALF_RAISE,
        PlanExerciseCode.BAND_ROW,
        PlanExerciseCode.PLANK,
        PlanExerciseCode.DYNAMIC_STRETCH,
    ),
    PlanExerciseCode.PUSHUP: (
        PlanExerciseCode.BICEP_CURL,
        PlanExerciseCode.BAND_ROW,
        PlanExerciseCode.GLUTE_BRIDGE,
        PlanExerciseCode.BIRD_DOG,
        PlanExerciseCode.PLANK,
        PlanExerciseCode.WALL_PUSHUP,
        PlanExerciseCode.CALF_RAISE,
        PlanExerciseCode.DYNAMIC_STRETCH,
    ),
    PlanExerciseCode.BICEP_CURL: (
        PlanExerciseCode.GLUTE_BRIDGE,
        PlanExerciseCode.BIRD_DOG,
        PlanExerciseCode.PLANK,
        PlanExerciseCode.WALL_PUSHUP,
        PlanExerciseCode.CALF_RAISE,
        PlanExerciseCode.DYNAMIC_STRETCH,
    ),
    PlanExerciseCode.SHOULDER_PRESS: (
        PlanExerciseCode.BICEP_CURL,
        PlanExerciseCode.BAND_ROW,
        PlanExerciseCode.GLUTE_BRIDGE,
        PlanExerciseCode.BIRD_DOG,
        PlanExerciseCode.PLANK,
        PlanExerciseCode.CALF_RAISE,
        PlanExerciseCode.DYNAMIC_STRETCH,
    ),
    PlanExerciseCode.GLUTE_BRIDGE: (
        PlanExerciseCode.BIRD_DOG,
        PlanExerciseCode.BICEP_CURL,
        PlanExerciseCode.SHOULDER_PRESS,
        PlanExerciseCode.BAND_ROW,
        PlanExerciseCode.PLANK,
        PlanExerciseCode.CALF_RAISE,
        PlanExerciseCode.WALL_PUSHUP,
        PlanExerciseCode.DYNAMIC_STRETCH,
    ),
    PlanExerciseCode.PLANK: (
        PlanExerciseCode.BIRD_DOG,
        PlanExerciseCode.GLUTE_BRIDGE,
        PlanExerciseCode.BICEP_CURL,
        PlanExerciseCode.BAND_ROW,
        PlanExerciseCode.CALF_RAISE,
        PlanExerciseCode.DYNAMIC_STRETCH,
    ),
    PlanExerciseCode.BAND_ROW: (
        PlanExerciseCode.BICEP_CURL,
        PlanExerciseCode.BIRD_DOG,
        PlanExerciseCode.GLUTE_BRIDGE,
        PlanExerciseCode.PLANK,
        PlanExerciseCode.WALL_PUSHUP,
        PlanExerciseCode.CALF_RAISE,
        PlanExerciseCode.DYNAMIC_STRETCH,
    ),
    PlanExerciseCode.BIRD_DOG: (
        PlanExerciseCode.GLUTE_BRIDGE,
        PlanExerciseCode.BICEP_CURL,
        PlanExerciseCode.BAND_ROW,
        PlanExerciseCode.PLANK,
        PlanExerciseCode.CALF_RAISE,
        PlanExerciseCode.DYNAMIC_STRETCH,
    ),
    PlanExerciseCode.WALL_PUSHUP: (
        PlanExerciseCode.BICEP_CURL,
        PlanExerciseCode.BAND_ROW,
        PlanExerciseCode.BIRD_DOG,
        PlanExerciseCode.GLUTE_BRIDGE,
        PlanExerciseCode.PLANK,
        PlanExerciseCode.CALF_RAISE,
        PlanExerciseCode.DYNAMIC_STRETCH,
    ),
    PlanExerciseCode.CALF_RAISE: (
        PlanExerciseCode.BIRD_DOG,
        PlanExerciseCode.GLUTE_BRIDGE,
        PlanExerciseCode.PLANK,
        PlanExerciseCode.DYNAMIC_STRETCH,
    ),
    PlanExerciseCode.DYNAMIC_STRETCH: (PlanExerciseCode.DYNAMIC_STRETCH,),
}


@dataclass(frozen=True)
class SafetyContext:
    forbidden_exercises: frozenset[PlanExerciseCode]
    allowed_exercises: tuple[PlanExerciseCode, ...]
    red_muscles: frozenset[MuscleGroupKey]
    red_muscle_scores: Mapping[MuscleGroupKey, float]
    max_duration_min: int
    volume_ratio: float
    constraints: frozenset[StateConstraintKey]
    readiness_score: float


@dataclass(frozen=True)
class AdaptationOutcome:
    after_plan: PlanSnapshot
    diff_items: tuple[PlanDiffItem, ...]
    reasoning_tags: tuple[str, ...]
    explanation: str
    orchestration_source: OrchestrationSource
    fallback_reason: FallbackReason | None
    guardrail_triggered: bool
    guardrail_notes: tuple[str, ...]
    duration_delta_min: int
    volume_delta_pct: float


def compute_exercise_volume(
    code: PlanExerciseCode,
    sets: int,
    reps: int,
    duration_sec: int,
) -> float:
    """Compute standardized volume score matching seed_data.py & docs/04 §2.1."""
    spec = EXERCISE_CATALOG[code]
    if code == PlanExerciseCode.PLANK:
        return round(sets * (max(duration_sec, 10) / 10.0) * spec.base_load, 1)
    if code == PlanExerciseCode.DYNAMIC_STRETCH:
        return round(sets * (max(duration_sec, 60) / 60.0) * spec.base_load, 1)
    return round(sets * max(reps, 0) * spec.base_load, 1)


def make_plan_exercise_item(
    code: PlanExerciseCode,
    *,
    sets: int | None = None,
    reps: int | None = None,
    duration_sec: int | None = None,
    estimated_min: int | None = None,
) -> PlanExerciseItem:
    """Instantiate a fully populated PlanExerciseItem from catalog defaults + overrides."""
    spec = EXERCISE_CATALOG[code]
    final_sets = sets if sets is not None else spec.default_sets
    final_reps = 0 if spec.is_timed else (reps if reps is not None else spec.default_reps)
    final_duration = (
        (duration_sec if duration_sec is not None else spec.default_duration_sec)
        if spec.is_timed
        else 0
    )
    if spec.is_timed and final_duration <= 0:
        final_duration = spec.default_duration_sec
    if not spec.is_timed and final_reps <= 0:
        final_reps = spec.default_reps
    final_est_min = max(
        1,
        estimated_min if estimated_min is not None else spec.default_estimated_min,
    )
    volume_score = compute_exercise_volume(code, final_sets, final_reps, final_duration)
    return PlanExerciseItem(
        exercise_code=code,
        name=spec.name,
        sets=final_sets,
        reps=final_reps,
        duration_sec=final_duration,
        estimated_min=final_est_min,
        volume_score=volume_score,
        knee_load=spec.knee_load,
        vision_supported=spec.vision_supported,
        primary_muscles=list(spec.primary_muscles),
        secondary_muscles=list(spec.secondary_muscles),
    )


def build_plan_snapshot(title: str, exercises: Sequence[PlanExerciseItem]) -> PlanSnapshot:
    total_min = sum(item.estimated_min for item in exercises)
    total_vol = round(sum(item.volume_score for item in exercises), 1)
    target_muscles = sorted(
        {m for item in exercises for m in item.primary_muscles},
        key=lambda m: m.value,
    )
    return PlanSnapshot(
        title=title,
        estimated_duration_min=total_min,
        total_volume_score=total_vol,
        target_muscles=target_muscles,
        exercises=list(exercises),
    )


def build_safety_context(
    base_plan: PlanSnapshot,
    fatigue_map: Mapping[MuscleGroupKey, MuscleFatigueItem],
    readiness_score: float,
    constraints: Sequence[StateConstraintKey],
) -> SafetyContext:
    """Stage 1 deterministic pre-filter: forbidden exercises, duration cap & volume ratio."""
    constraint_set = frozenset(constraints)
    red_muscle_scores: dict[MuscleGroupKey, float] = {
        key: item.fatigue_score
        for key, item in fatigue_map.items()
        if item.fatigue_score >= 70.0
    }
    red_muscles = frozenset(red_muscle_scores.keys())

    forbidden: set[PlanExerciseCode] = set()

    # 1. Injury, discomfort & equipment filters
    if StateConstraintKey.KNEE_DISCOMFORT in constraint_set:
        for code, spec in EXERCISE_CATALOG.items():
            if spec.knee_load == KneeLoadLevel.HIGH:
                forbidden.add(code)

    if StateConstraintKey.SHOULDER_DISCOMFORT in constraint_set:
        for code, spec in EXERCISE_CATALOG.items():
            if spec.shoulder_load == "high":
                forbidden.add(code)

    if StateConstraintKey.LOWER_BACK_TIGHT in constraint_set:
        for code, spec in EXERCISE_CATALOG.items():
            if spec.lower_back_load == "high":
                forbidden.add(code)

    if StateConstraintKey.NO_EQUIPMENT in constraint_set:
        for code, spec in EXERCISE_CATALOG.items():
            if spec.requires_equipment:
                forbidden.add(code)

    # 2. Red-zone high-fatigue muscle overload protection
    for code, spec in EXERCISE_CATALOG.items():
        if spec.intensity_tier != "recovery" and any(
            muscle in red_muscles for muscle in spec.primary_muscles
        ):
            forbidden.add(code)

    allowed = tuple(code for code in EXERCISE_CATALOG if code not in forbidden)
    base_min = base_plan.estimated_duration_min if base_plan.estimated_duration_min > 0 else 20
    max_duration_min = (
        TIME_15MIN_CAP if StateConstraintKey.TIME_15MIN in constraint_set else base_min
    )
    if StateConstraintKey.POOR_SLEEP in constraint_set:
        volume_ratio = 1.0 - POOR_SLEEP_TARGET_REDUCTION
    elif readiness_score < OVERTRAINED_READINESS_THRESHOLD:
        volume_ratio = 0.65
    else:
        volume_ratio = 1.0

    return SafetyContext(
        forbidden_exercises=frozenset(forbidden),
        allowed_exercises=allowed,
        red_muscles=red_muscles,
        red_muscle_scores=red_muscle_scores,
        max_duration_min=max_duration_min,
        volume_ratio=volume_ratio,
        constraints=constraint_set,
        readiness_score=readiness_score,
    )


def _pick_first_safe(
    candidates: Sequence[PlanExerciseCode],
    *,
    forbidden: frozenset[PlanExerciseCode],
    used: set[PlanExerciseCode],
) -> PlanExerciseCode | None:
    for code in candidates:
        if code not in forbidden and code not in used:
            return code
    return None


def _rebuild_with_updates(
    item: PlanExerciseItem,
    *,
    sets: int | None = None,
    reps: int | None = None,
    duration_sec: int | None = None,
    estimated_min: int | None = None,
) -> PlanExerciseItem:
    return make_plan_exercise_item(
        item.exercise_code,
        sets=sets if sets is not None else item.sets,
        reps=reps if reps is not None else item.reps,
        duration_sec=duration_sec if duration_sec is not None else item.duration_sec,
        estimated_min=estimated_min if estimated_min is not None else item.estimated_min,
    )


def scale_volume_within_band(
    items: Sequence[PlanExerciseItem],
    *,
    base_volume: float,
    target_reduction_min: float = POOR_SLEEP_REDUCTION_MIN,
    target_reduction_max: float = POOR_SLEEP_REDUCTION_MAX,
    target_reduction: float = POOR_SLEEP_TARGET_REDUCTION,
    enforce_upper_cap: bool = True,
) -> list[PlanExerciseItem]:
    """Scale exercise sets/reps/duration so total volume drop stays within [20%, 40%]."""
    if not items or base_volume <= 0.0:
        return list(items)

    scaled: list[PlanExerciseItem] = []
    target_ratio = 1.0 - target_reduction

    for item in items:
        spec = EXERCISE_CATALOG[item.exercise_code]
        if spec.intensity_tier == "recovery":
            scaled.append(item)
            continue

        new_sets = max(1, round(item.sets * 0.78)) if item.sets > 2 else item.sets
        if spec.is_timed:
            scaled_dur = item.duration_sec * (target_ratio * item.sets / new_sets)
            raw_sec = max(20, int(round(scaled_dur / 5.0) * 5))
            new_reps = 0
            new_dur = min(item.duration_sec, raw_sec)
        else:
            desired_reps = round(item.reps * (target_ratio * item.sets / new_sets))
            new_reps = max(6, min(item.reps, desired_reps))
            new_dur = 0

        new_est = max(1, round(item.estimated_min * (new_sets / item.sets)))
        scaled.append(
            _rebuild_with_updates(
                item,
                sets=new_sets,
                reps=new_reps,
                duration_sec=new_dur,
                estimated_min=new_est,
            )
        )

    def _current_reduction(curr: Sequence[PlanExerciseItem]) -> float:
        total = sum(x.volume_score for x in curr)
        return (base_volume - total) / base_volume

    # Iteratively nudge volume into [target_reduction_min, target_reduction_max]
    for _ in range(40):
        red = _current_reduction(scaled)
        if red < target_reduction_min:
            # Need more reduction: lower reps/duration or sets on highest-volume non-recovery item
            candidates = [
                (idx, it)
                for idx, it in enumerate(scaled)
                if EXERCISE_CATALOG[it.exercise_code].intensity_tier != "recovery"
            ]
            if not candidates:
                break
            candidates.sort(key=lambda pair: pair[1].volume_score, reverse=True)
            progressed = False
            for idx, it in candidates:
                spec = EXERCISE_CATALOG[it.exercise_code]
                if not spec.is_timed and it.reps > 6:
                    scaled[idx] = _rebuild_with_updates(it, reps=it.reps - 1)
                    progressed = True
                    break
                if spec.is_timed and it.duration_sec > 20:
                    scaled[idx] = _rebuild_with_updates(it, duration_sec=it.duration_sec - 5)
                    progressed = True
                    break
                if it.sets > 1:
                    new_sets = it.sets - 1
                    new_est = max(1, it.estimated_min - 2)
                    scaled[idx] = _rebuild_with_updates(it, sets=new_sets, estimated_min=new_est)
                    progressed = True
                    break
            if not progressed:
                break
        elif enforce_upper_cap and red > target_reduction_max:
            # Reduced too far: bump reps/duration/sets slightly on smallest-volume non-recovery item
            candidates = [
                (idx, it)
                for idx, it in enumerate(scaled)
                if EXERCISE_CATALOG[it.exercise_code].intensity_tier != "recovery"
            ]
            if not candidates:
                break
            candidates.sort(key=lambda pair: pair[1].volume_score)
            progressed = False
            for idx, it in candidates:
                spec = EXERCISE_CATALOG[it.exercise_code]
                if not spec.is_timed and it.reps < spec.default_reps + 4:
                    scaled[idx] = _rebuild_with_updates(it, reps=it.reps + 1)
                    progressed = True
                    break
                if spec.is_timed and it.duration_sec < spec.default_duration_sec + 15:
                    scaled[idx] = _rebuild_with_updates(it, duration_sec=it.duration_sec + 5)
                    progressed = True
                    break
                if it.sets < spec.default_sets:
                    scaled[idx] = _rebuild_with_updates(
                        it,
                        sets=it.sets + 1,
                        estimated_min=min(spec.default_estimated_min, it.estimated_min + 2),
                    )
                    progressed = True
                    break
            if not progressed:
                break
        else:
            break

    return scaled


def compress_duration_to_cap(
    items: Sequence[PlanExerciseItem],
    *,
    cap_min: int = TIME_15MIN_CAP,
) -> list[PlanExerciseItem]:
    """Compress plan exercises and durations so sum(estimated_min) <= cap_min."""
    working = list(items)
    if not working:
        return working

    # Prioritize keeping up to 3 high-value items (vision-supported first, then order)
    if sum(it.estimated_min for it in working) > cap_min and len(working) > 3:
        indexed = list(enumerate(working))
        indexed.sort(
            key=lambda pair: (
                0 if pair[1].vision_supported else 1,
                pair[0],
            )
        )
        kept_indices = sorted(pair[0] for pair in indexed[:3])
        working = [working[i] for i in kept_indices]

    # Step 1: Trim sets/estimated_min on each item before dropping further items
    while sum(it.estimated_min for it in working) > cap_min:
        # Try reducing estimated_min on the longest item (keep >= 4 min per item when possible)
        reducible = [
            (idx, it)
            for idx, it in enumerate(working)
            if it.estimated_min > 4
        ]
        if reducible:
            reducible.sort(key=lambda pair: pair[1].estimated_min, reverse=True)
            idx, it = reducible[0]
            new_est = it.estimated_min - 1
            new_sets = it.sets
            if new_est <= 5 and it.sets > 2:
                new_sets = max(2, it.sets - 1)
            working[idx] = _rebuild_with_updates(it, sets=new_sets, estimated_min=new_est)
            continue

        # If still over cap and > 2 items, drop lowest-priority non-vision item
        if len(working) > 2:
            drop_candidates = [
                (idx, it)
                for idx, it in enumerate(working)
                if not it.vision_supported
            ]
            drop_idx = drop_candidates[-1][0] if drop_candidates else len(working) - 1
            working.pop(drop_idx)
            continue

        # Final squeeze down to >= 1 min per item
        reducible_min = [(idx, it) for idx, it in enumerate(working) if it.estimated_min > 1]
        if reducible_min:
            reducible_min.sort(key=lambda pair: pair[1].estimated_min, reverse=True)
            idx, it = reducible_min[0]
            working[idx] = _rebuild_with_updates(
                it,
                sets=max(1, min(it.sets, 2)),
                estimated_min=it.estimated_min - 1,
            )
        else:
            break

    return working


def _build_base_reasoning_tags(safety_ctx: SafetyContext) -> list[str]:
    tags: list[str] = []
    if StateConstraintKey.KNEE_DISCOMFORT in safety_ctx.constraints:
        tags.append("[膝盖微痛保护]")
    if StateConstraintKey.SHOULDER_DISCOMFORT in safety_ctx.constraints:
        tags.append("[肩部不适保护]")
    if StateConstraintKey.LOWER_BACK_TIGHT in safety_ctx.constraints:
        tags.append("[下背僵硬保护]")
    if StateConstraintKey.NO_EQUIPMENT in safety_ctx.constraints:
        tags.append("[纯徒手无器械]")
    if StateConstraintKey.TIME_15MIN in safety_ctx.constraints:
        tags.append("[15分钟压缩]")
    if StateConstraintKey.POOR_SLEEP in safety_ctx.constraints:
        tags.append("[睡眠不足降载]")

    for muscle_key in sorted(
        safety_ctx.red_muscles,
        key=lambda m: -safety_ctx.red_muscle_scores.get(m, 0.0),
    )[:2]:
        meta = MUSCLE_METADATA_BY_KEY[muscle_key]
        score = round(safety_ctx.red_muscle_scores[muscle_key])
        tags.append(f"[{meta.display_name}红区-{score}%]")

    if safety_ctx.readiness_score < OVERTRAINED_READINESS_THRESHOLD:
        tags.append("[过劳风险减载]")
    return tags


def _dedupe_tags(tags: Sequence[str], *, min_tags: int = 2) -> tuple[str, ...]:
    seen: set[str] = set()
    result: list[str] = []
    for raw in tags:
        cleaned = raw.strip()
        if cleaned and cleaned not in seen:
            seen.add(cleaned)
            result.append(cleaned)
    fallback_extras = ("[安全负荷评估]", "[个性化状态调优]")
    for extra in fallback_extras:
        if len(result) >= min_tags:
            break
        if extra not in seen:
            seen.add(extra)
            result.append(extra)
    return tuple(result)


def _describe_reason_for_change(
    change_type: DiffChangeType,
    before_item: PlanExerciseItem | None,
    after_item: PlanExerciseItem | None,
    safety_ctx: SafetyContext,
    custom_reasons: Mapping[PlanExerciseCode, tuple[str, str]] | None = None,
) -> tuple[str, str]:
    if after_item is not None and custom_reasons and after_item.exercise_code in custom_reasons:
        return custom_reasons[after_item.exercise_code]

    if change_type == DiffChangeType.REPLACED and before_item and after_item:
        before_spec = EXERCISE_CATALOG[before_item.exercise_code]
        if (
            StateConstraintKey.KNEE_DISCOMFORT in safety_ctx.constraints
            and before_item.knee_load == KneeLoadLevel.HIGH
        ):
            return (
                "[膝盖微痛保护]",
                f"因膝盖微痛将高膝压动作「{before_item.name}」替换为低膝压动作「{after_item.name}」。",
            )
        if (
            StateConstraintKey.SHOULDER_DISCOMFORT in safety_ctx.constraints
            and before_spec.shoulder_load == "high"
        ):
            return (
                "[肩部不适保护]",
                f"因肩部不适将高肩压动作「{before_item.name}」替换为低肩压动作「{after_item.name}」。",
            )
        if (
            StateConstraintKey.LOWER_BACK_TIGHT in safety_ctx.constraints
            and before_spec.lower_back_load == "high"
        ):
            return (
                "[下背僵硬保护]",
                f"因下背僵硬将高下背负荷动作「{before_item.name}」替换为温和安全动作「{after_item.name}」。",
            )
        if (
            StateConstraintKey.NO_EQUIPMENT in safety_ctx.constraints
            and before_spec.requires_equipment
        ):
            return (
                "[纯徒手无器械]",
                f"因纯徒手无器械约束将需器械动作「{before_item.name}」替换为自重动作「{after_item.name}」。",
            )
        red_overlap = [m for m in before_item.primary_muscles if m in safety_ctx.red_muscles]
        if red_overlap:
            m_name = MUSCLE_METADATA_BY_KEY[red_overlap[0]].display_name
            return (
                f"[{m_name}红区保护]",
                f"{m_name}处于高疲劳红区，已将「{before_item.name}」替换为安全动作「{after_item.name}」。",
            )
        return (
            "[动作安全替换]",
            f"根据当前状态将「{before_item.name}」替换为「{after_item.name}」。",
        )

    if change_type == DiffChangeType.REMOVED and before_item:
        before_spec = EXERCISE_CATALOG[before_item.exercise_code]
        if (
            StateConstraintKey.KNEE_DISCOMFORT in safety_ctx.constraints
            and before_item.knee_load == KneeLoadLevel.HIGH
        ):
            return ("[膝盖微痛保护]", f"移除高膝压动作「{before_item.name}」以保护膝关节。")
        if (
            StateConstraintKey.SHOULDER_DISCOMFORT in safety_ctx.constraints
            and before_spec.shoulder_load == "high"
        ):
            return ("[肩部不适保护]", f"移除高肩压动作「{before_item.name}」以保护肩关节。")
        if (
            StateConstraintKey.LOWER_BACK_TIGHT in safety_ctx.constraints
            and before_spec.lower_back_load == "high"
        ):
            return ("[下背僵硬保护]", f"移除高下背负荷动作「{before_item.name}」以减轻腰背压力。")
        if (
            StateConstraintKey.NO_EQUIPMENT in safety_ctx.constraints
            and before_spec.requires_equipment
        ):
            return ("[纯徒手无器械]", f"移除需器械动作「{before_item.name}」以适配纯徒手训练。")
        if StateConstraintKey.TIME_15MIN in safety_ctx.constraints:
            return ("[15分钟压缩]", f"为满足 15 分钟时间上限，精简移除「{before_item.name}」。")
        return ("[负荷安全精简]", f"结合当前疲劳状态移除「{before_item.name}」避免过载。")

    if change_type == DiffChangeType.MODIFIED and before_item and after_item:
        if StateConstraintKey.TIME_15MIN in safety_ctx.constraints:
            return (
                "[15分钟压缩]",
                f"压缩「{after_item.name}」组次与时长以控制在 15 分钟内完成。",
            )
        if StateConstraintKey.POOR_SLEEP in safety_ctx.constraints:
            return (
                "[睡眠不足降载]",
                f"下调「{after_item.name}」训练容量以降低中枢神经疲劳负担。",
            )
        return ("[容量动态调整]", f"根据实时疲劳状态微调「{after_item.name}」组次与时长。")

    if change_type == DiffChangeType.ADDED and after_item:
        return ("[安全恢复补充]", f"新增低负荷安全动作「{after_item.name}」完善当日刺激。")

    return ("[计划保持]", "该动作负荷与当前状态匹配，按原计划保留执行。")


def compute_plan_diff(
    before_items: Sequence[PlanExerciseItem],
    after_items: Sequence[PlanExerciseItem],
    safety_ctx: SafetyContext,
    *,
    replacement_pairs: Mapping[PlanExerciseCode, PlanExerciseCode] | None = None,
    custom_reasons: Mapping[PlanExerciseCode, tuple[str, str]] | None = None,
) -> tuple[PlanDiffItem, ...]:
    """Build structured per-exercise Diff list comparing before_plan vs after_plan."""
    before_by_code = {item.exercise_code: item for item in before_items}
    after_by_code = {item.exercise_code: item for item in after_items}
    pair_map = dict(replacement_pairs or {})

    # Auto-pair removed forbidden exercises with newly added exercises (useful for LLM outputs)
    unmatched_removed = [
        item.exercise_code
        for item in before_items
        if item.exercise_code not in after_by_code and item.exercise_code not in pair_map
    ]
    paired_after_codes = set(pair_map.values())
    unmatched_added = [
        item.exercise_code
        for item in after_items
        if item.exercise_code not in before_by_code and item.exercise_code not in paired_after_codes
    ]
    for rem_code in list(unmatched_removed):
        if unmatched_added:
            add_code = unmatched_added.pop(0)
            pair_map[rem_code] = add_code
            paired_after_codes.add(add_code)

    diffs: list[PlanDiffItem] = []
    consumed_after: set[PlanExerciseCode] = set()

    for before_item in before_items:
        b_code = before_item.exercise_code
        if b_code in after_by_code:
            after_item = after_by_code[b_code]
            consumed_after.add(b_code)
            unchanged = (
                before_item.sets == after_item.sets
                and before_item.reps == after_item.reps
                and before_item.duration_sec == after_item.duration_sec
                and before_item.estimated_min == after_item.estimated_min
            )
            change_type = DiffChangeType.KEPT if unchanged else DiffChangeType.MODIFIED
            tag, detail = _describe_reason_for_change(
                change_type, before_item, after_item, safety_ctx, custom_reasons
            )
            diffs.append(
                PlanDiffItem(
                    change_type=change_type,
                    before_exercise=before_item,
                    after_exercise=after_item,
                    sets_delta=after_item.sets - before_item.sets,
                    reps_delta=after_item.reps - before_item.reps,
                    duration_delta_min=after_item.estimated_min - before_item.estimated_min,
                    reason_tag=tag,
                    reason_detail=detail,
                )
            )
        elif b_code in pair_map and pair_map[b_code] in after_by_code:
            a_code = pair_map[b_code]
            after_item = after_by_code[a_code]
            consumed_after.add(a_code)
            tag, detail = _describe_reason_for_change(
                DiffChangeType.REPLACED, before_item, after_item, safety_ctx, custom_reasons
            )
            diffs.append(
                PlanDiffItem(
                    change_type=DiffChangeType.REPLACED,
                    before_exercise=before_item,
                    after_exercise=after_item,
                    sets_delta=after_item.sets - before_item.sets,
                    reps_delta=after_item.reps - before_item.reps,
                    duration_delta_min=after_item.estimated_min - before_item.estimated_min,
                    reason_tag=tag,
                    reason_detail=detail,
                )
            )
        else:
            tag, detail = _describe_reason_for_change(
                DiffChangeType.REMOVED, before_item, None, safety_ctx, custom_reasons
            )
            diffs.append(
                PlanDiffItem(
                    change_type=DiffChangeType.REMOVED,
                    before_exercise=before_item,
                    after_exercise=None,
                    sets_delta=-before_item.sets,
                    reps_delta=-before_item.reps,
                    duration_delta_min=-before_item.estimated_min,
                    reason_tag=tag,
                    reason_detail=detail,
                )
            )

    for after_item in after_items:
        if after_item.exercise_code not in consumed_after:
            tag, detail = _describe_reason_for_change(
                DiffChangeType.ADDED, None, after_item, safety_ctx, custom_reasons
            )
            diffs.append(
                PlanDiffItem(
                    change_type=DiffChangeType.ADDED,
                    before_exercise=None,
                    after_exercise=after_item,
                    sets_delta=after_item.sets,
                    reps_delta=after_item.reps,
                    duration_delta_min=after_item.estimated_min,
                    reason_tag=tag,
                    reason_detail=detail,
                )
            )

    return tuple(diffs)


def _compute_volume_delta_pct(before_vol: float, after_vol: float) -> float:
    if before_vol <= 0.0:
        return 0.0
    return round(((after_vol - before_vol) / before_vol) * 100.0, 1)


def _build_fallback_title(safety_ctx: SafetyContext) -> str:
    parts: list[str] = []
    if StateConstraintKey.TIME_15MIN in safety_ctx.constraints:
        parts.append("15分钟高效")
    if StateConstraintKey.KNEE_DISCOMFORT in safety_ctx.constraints:
        parts.append("护膝安全")
    if StateConstraintKey.SHOULDER_DISCOMFORT in safety_ctx.constraints:
        parts.append("护肩安全")
    if StateConstraintKey.LOWER_BACK_TIGHT in safety_ctx.constraints:
        parts.append("护腰舒缓")
    if StateConstraintKey.NO_EQUIPMENT in safety_ctx.constraints:
        parts.append("纯徒手")
    if StateConstraintKey.POOR_SLEEP in safety_ctx.constraints:
        parts.append("睡眠减载")
    if safety_ctx.red_muscles:
        parts.append("红区保护")
    prefix = "·".join(parts[:3]) if parts else "智能调整"
    return f"{prefix}训练课表"


def _build_fallback_explanation(
    safety_ctx: SafetyContext,
    after_plan: PlanSnapshot,
    volume_delta_pct: float,
) -> str:
    clauses: list[str] = []
    if StateConstraintKey.KNEE_DISCOMFORT in safety_ctx.constraints:
        clauses.append("已屏蔽高膝压动作并替换为低膝压安全动作")
    if StateConstraintKey.SHOULDER_DISCOMFORT in safety_ctx.constraints:
        clauses.append("已屏蔽高肩压动作并优先切换低肩压安全动作")
    if StateConstraintKey.LOWER_BACK_TIGHT in safety_ctx.constraints:
        clauses.append("已屏蔽高下背负荷动作并切换温和稳定与上肢动作")
    if StateConstraintKey.NO_EQUIPMENT in safety_ctx.constraints:
        clauses.append("已过滤需器械动作并仅保留纯自重徒手训练")
    if safety_ctx.red_muscles:
        names = "、".join(
            MUSCLE_METADATA_BY_KEY[m].display_name
            for m in sorted(safety_ctx.red_muscles, key=lambda x: x.value)
        )
        clauses.append(f"针对高疲劳红区肌群（{names}）启用安全护栏禁止超载")
    if StateConstraintKey.POOR_SLEEP in safety_ctx.constraints:
        clauses.append(f"结合睡眠不足反馈将训练总容量调整 {volume_delta_pct:+.1f}%")
    if StateConstraintKey.TIME_15MIN in safety_ctx.constraints:
        clauses.append(f"将总时长压缩至 {after_plan.estimated_duration_min} 分钟以内")
    summary = "，".join(clauses) if clauses else "结合当前疲劳分布完成了确定性安全调优"
    return f"规则引擎已完成自适应重排：{summary}。"


def deterministic_fallback_adapt(
    base_plan: PlanSnapshot,
    safety_ctx: SafetyContext,
    fallback_reason: FallbackReason,
    *,
    guardrail_triggered: bool = False,
    guardrail_notes: Sequence[str] = (),
) -> AdaptationOutcome:
    """Stage 4 pure deterministic fallback plan orchestration (docs/04 §3.2)."""
    kept_safe_codes = {
        item.exercise_code
        for item in base_plan.exercises
        if item.exercise_code not in safety_ctx.forbidden_exercises
    }
    used_codes: set[PlanExerciseCode] = set(kept_safe_codes)
    adapted_items: list[PlanExerciseItem] = []
    replacement_pairs: dict[PlanExerciseCode, PlanExerciseCode] = {}
    notes = list(guardrail_notes)
    triggered = guardrail_triggered

    # Step 1: Replace or drop forbidden exercises (knee discomfort & red-zone muscles)
    for item in base_plan.exercises:
        if item.exercise_code in safety_ctx.forbidden_exercises:
            if safety_ctx.red_muscles:
                triggered = True
                notes.append(f"安全护栏已拦截禁忌动作 {item.exercise_code.value}")
            replacement_code = _pick_first_safe(
                SAFE_REPLACEMENT_MAP.get(item.exercise_code, (PlanExerciseCode.DYNAMIC_STRETCH,)),
                forbidden=safety_ctx.forbidden_exercises,
                used=used_codes,
            )
            if replacement_code is not None:
                replaced_item = make_plan_exercise_item(replacement_code)
                adapted_items.append(replaced_item)
                used_codes.add(replacement_code)
                replacement_pairs[item.exercise_code] = replacement_code
        else:
            adapted_items.append(item)

    if not adapted_items:
        adapted_items.append(
            make_plan_exercise_item(
                PlanExerciseCode.DYNAMIC_STRETCH,
                estimated_min=min(10, safety_ctx.max_duration_min),
            )
        )

    # Step 2: Poor sleep / overtrained deload within [20%, 40%]
    has_poor_sleep = StateConstraintKey.POOR_SLEEP in safety_ctx.constraints
    has_time_cap = StateConstraintKey.TIME_15MIN in safety_ctx.constraints
    had_forbidden_changes = bool(replacement_pairs) or len(adapted_items) < len(base_plan.exercises)
    if has_poor_sleep or safety_ctx.volume_ratio < 1.0:
        adapted_items = scale_volume_within_band(
            adapted_items,
            base_volume=base_plan.total_volume_score,
            target_reduction_min=POOR_SLEEP_REDUCTION_MIN,
            target_reduction_max=POOR_SLEEP_REDUCTION_MAX,
            target_reduction=POOR_SLEEP_TARGET_REDUCTION,
            enforce_upper_cap=not had_forbidden_changes and not has_time_cap,
        )

    # Step 3: Time 15-minute hard cap
    if has_time_cap:
        adapted_items = compress_duration_to_cap(adapted_items, cap_min=TIME_15MIN_CAP)

    # Ensure replacement_pairs only reference exercises that survived compression
    surviving_codes = {item.exercise_code for item in adapted_items}
    active_pairs = {k: v for k, v in replacement_pairs.items() if v in surviving_codes}

    after_plan = build_plan_snapshot(_build_fallback_title(safety_ctx), adapted_items)
    diff_items = compute_plan_diff(
        base_plan.exercises,
        after_plan.exercises,
        safety_ctx,
        replacement_pairs=active_pairs,
    )

    tags = _build_base_reasoning_tags(safety_ctx)
    if triggered:
        tags.append("[安全护栏修正]")
    tags.append("[规则引擎兜底]")

    duration_delta_min = after_plan.estimated_duration_min - base_plan.estimated_duration_min
    volume_delta_pct = _compute_volume_delta_pct(
        base_plan.total_volume_score,
        after_plan.total_volume_score,
    )
    explanation = _build_fallback_explanation(safety_ctx, after_plan, volume_delta_pct)

    return AdaptationOutcome(
        after_plan=after_plan,
        diff_items=diff_items,
        reasoning_tags=_dedupe_tags(tags),
        explanation=explanation,
        orchestration_source=OrchestrationSource.RULE_FALLBACK,
        fallback_reason=fallback_reason,
        guardrail_triggered=triggered,
        guardrail_notes=tuple(notes),
        duration_delta_min=duration_delta_min,
        volume_delta_pct=volume_delta_pct,
    )


def validate_and_guard_llm_proposal(
    proposal: LLMPlanProposal,
    base_plan: PlanSnapshot,
    safety_ctx: SafetyContext,
) -> AdaptationOutcome:
    """Stage 3b deterministic safety guardrail verification & repair for LLM proposals."""
    guardrail_triggered = False
    guardrail_notes: list[str] = []
    repaired_items: list[PlanExerciseItem] = []
    used_codes: set[PlanExerciseCode] = set()
    custom_reasons: dict[PlanExerciseCode, tuple[str, str]] = {}

    for ex in proposal.exercises:
        code = ex.exercise_code
        if code in safety_ctx.forbidden_exercises:
            guardrail_triggered = True
            spec = EXERCISE_CATALOG[code]
            violation_reasons: list[str] = []
            red_overlap = [
                MUSCLE_METADATA_BY_KEY[m].display_name
                for m in spec.primary_muscles
                if m in safety_ctx.red_muscles
            ]
            if red_overlap:
                violation_reasons.append(f"红区肌群（{'、'.join(red_overlap)}）高负荷")
            if (
                StateConstraintKey.KNEE_DISCOMFORT in safety_ctx.constraints
                and spec.knee_load == KneeLoadLevel.HIGH
            ):
                violation_reasons.append("膝盖微痛高膝压禁忌")
            if (
                StateConstraintKey.SHOULDER_DISCOMFORT in safety_ctx.constraints
                and spec.shoulder_load == "high"
            ):
                violation_reasons.append("肩部不适高肩压禁忌")
            if (
                StateConstraintKey.LOWER_BACK_TIGHT in safety_ctx.constraints
                and spec.lower_back_load == "high"
            ):
                violation_reasons.append("下背僵硬高下背负荷禁忌")
            if (
                StateConstraintKey.NO_EQUIPMENT in safety_ctx.constraints
                and spec.requires_equipment
            ):
                violation_reasons.append("纯徒手无器械约束违规")
            reason_summary = "、".join(violation_reasons) if violation_reasons else "安全禁忌"
            guardrail_notes.append(f"拦截{reason_summary}动作：{code.value}")

            replacement = _pick_first_safe(
                SAFE_REPLACEMENT_MAP.get(code, (PlanExerciseCode.DYNAMIC_STRETCH,)),
                forbidden=safety_ctx.forbidden_exercises,
                used=used_codes,
            )
            if replacement is not None:
                safe_item = make_plan_exercise_item(replacement)
                repaired_items.append(safe_item)
                used_codes.add(replacement)
                custom_reasons[replacement] = (
                    "[安全护栏修正]",
                    f"安全护栏已拦截原违规动作「{EXERCISE_CATALOG[code].name}」，自动替换为「{safe_item.name}」。",
                )
        else:
            if code in used_codes:
                continue
            item = make_plan_exercise_item(
                code,
                sets=ex.sets,
                reps=ex.reps,
                duration_sec=ex.duration_sec,
                estimated_min=ex.estimated_min,
            )
            repaired_items.append(item)
            used_codes.add(code)
            custom_reasons[code] = (ex.reason_tag, ex.reason_detail)

    if not repaired_items:
        guardrail_triggered = True
        guardrail_notes.append("大模型输出全部动作均触发安全禁忌，已回退确定性规则恢复方案")
        return deterministic_fallback_adapt(
            base_plan,
            safety_ctx,
            FallbackReason.GUARDRAIL_VIOLATION_FALLBACK,
            guardrail_triggered=True,
            guardrail_notes=guardrail_notes,
        )

    # Verify poor_sleep volume reduction band
    if (
        StateConstraintKey.POOR_SLEEP in safety_ctx.constraints
        and base_plan.total_volume_score > 0.0
    ):
        curr_vol = sum(it.volume_score for it in repaired_items)
        reduction = (base_plan.total_volume_score - curr_vol) / base_plan.total_volume_score
        if reduction < POOR_SLEEP_REDUCTION_MIN:
            guardrail_triggered = True
            guardrail_notes.append("大模型方案降载幅度不足 20%，护栏已强制缩放至安全容量区间")
            repaired_items = scale_volume_within_band(
                repaired_items,
                base_volume=base_plan.total_volume_score,
                enforce_upper_cap=StateConstraintKey.TIME_15MIN not in safety_ctx.constraints,
            )

    # Verify time_15min hard duration cap
    if (
        StateConstraintKey.TIME_15MIN in safety_ctx.constraints
        and sum(it.estimated_min for it in repaired_items) > TIME_15MIN_CAP
    ):
        guardrail_triggered = True
        guardrail_notes.append("大模型方案总时长超过 15 分钟上限，护栏已自动压缩时长")
        repaired_items = compress_duration_to_cap(repaired_items, cap_min=TIME_15MIN_CAP)

    # Final invariant verification
    still_violates_forbidden = any(
        it.exercise_code in safety_ctx.forbidden_exercises for it in repaired_items
    )
    still_violates_time = (
        StateConstraintKey.TIME_15MIN in safety_ctx.constraints
        and sum(it.estimated_min for it in repaired_items) > TIME_15MIN_CAP
    )
    if not repaired_items or still_violates_forbidden or still_violates_time:
        return deterministic_fallback_adapt(
            base_plan,
            safety_ctx,
            FallbackReason.GUARDRAIL_VIOLATION_FALLBACK,
            guardrail_triggered=True,
            guardrail_notes=[*guardrail_notes, "修正后仍不满足全部安全不变量，已回退规则引擎"],
        )

    after_plan = build_plan_snapshot(proposal.title, repaired_items)
    diff_items = compute_plan_diff(
        base_plan.exercises,
        after_plan.exercises,
        safety_ctx,
        custom_reasons=custom_reasons,
    )

    tags = list(proposal.reasoning_tags)
    if guardrail_triggered:
        tags.extend(_build_base_reasoning_tags(safety_ctx))
        tags.append("[安全护栏修正]")

    duration_delta_min = after_plan.estimated_duration_min - base_plan.estimated_duration_min
    volume_delta_pct = _compute_volume_delta_pct(
        base_plan.total_volume_score,
        after_plan.total_volume_score,
    )
    explanation = proposal.explanation
    if guardrail_triggered:
        explanation = f"{explanation}（确定性安全护栏已介入拦截并修正高风险条目）"

    return AdaptationOutcome(
        after_plan=after_plan,
        diff_items=diff_items,
        reasoning_tags=_dedupe_tags(tags),
        explanation=explanation,
        orchestration_source=OrchestrationSource.LLM,
        fallback_reason=None,
        guardrail_triggered=guardrail_triggered,
        guardrail_notes=tuple(guardrail_notes),
        duration_delta_min=duration_delta_min,
        volume_delta_pct=volume_delta_pct,
    )


def build_llm_prompt_messages(
    *,
    base_plan: PlanSnapshot,
    safety_ctx: SafetyContext,
    custom_note: str | None,
) -> tuple[str, dict[str, object]]:
    """Build deterministic System Prompt & structured JSON User Payload per docs/04 §3.3."""
    system_prompt = (
        "你是 smart-fitness-coach 的智能训练编排引擎。"
        "请严格根据用户的生理疲劳状态、红区禁载列表、伤病与器械约束以及基准课表输出当日调整方案。\n"
        "硬性安全约束：\n"
        "1. 只能从 allowed_exercises 列表中选择 exercise_code，"
        "严禁输出 forbidden_exercises 中的任何动作"
        "（涵盖红区肌群禁载以及 knee_discomfort 高膝压、shoulder_discomfort 高肩压、"
        "lower_back_tight 高下背负荷、no_equipment 需器械动作的强制过滤）。\n"
        "2. 若包含 time_15min，所有动作 estimated_min 之和必须 <= 15。\n"
        "3. 若包含 poor_sleep，总训练容量须较基准课表下调 20% 至 40%。\n"
        "4. 严禁给出医疗诊断或处方，仅输出运动强度与动作安全编排建议。\n"
        "5. 仅输出合法 JSON 对象，禁止 Markdown 代码块包裹或任何额外解释文本。"
    )
    user_payload: dict[str, object] = {
        "readiness_score": safety_ctx.readiness_score,
        "red_muscles": [
            {
                "muscle_key": key.value,
                "display_name": MUSCLE_METADATA_BY_KEY[key].display_name,
                "fatigue_score": score,
            }
            for key, score in sorted(
                safety_ctx.red_muscle_scores.items(),
                key=lambda item: -item[1],
            )
        ],
        "constraints": sorted(c.value for c in safety_ctx.constraints),
        "custom_note": custom_note,
        "forbidden_exercises": sorted(code.value for code in safety_ctx.forbidden_exercises),
        "allowed_exercises": [code.value for code in safety_ctx.allowed_exercises],
        "max_duration_min": safety_ctx.max_duration_min,
        "before_plan": base_plan.model_dump(mode="json"),
        "required_output_schema": {
            "title": "string (2..64)",
            "explanation": "string (10..300)",
            "reasoning_tags": ["string (2..24), 2..6 items"],
            "exercises": [
                {
                    "exercise_code": "PlanExerciseCode from allowed_exercises",
                    "sets": "int (1..6)",
                    "reps": "int (0..40)",
                    "duration_sec": "int (0..180)",
                    "estimated_min": "int (1..20)",
                    "reason_tag": "string (2..24)",
                    "reason_detail": "string (4..100)",
                }
            ],
        },
    }
    return system_prompt, user_payload
