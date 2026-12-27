"""Pure Python deterministic 7-day weekly plan orchestration and safety guardrails.

Strictly adheres to AGENTS.md §3.2:
- Zero FastAPI, SQLAlchemy, ORM model, network (httpx/requests/openai),
  implicit system clock (datetime.now), or non-deterministic random dependencies.
- Implements docs/04-core-implementation.md §5 verbatim.
- Profile constraints, SSR extraction, exercise alignment and curated guides live in
  sibling leaf modules and are re-exported here for backward-compatible imports.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime

from app.engines.curated_guides import CURATED_XHS_GUIDES as CURATED_XHS_GUIDES
from app.engines.curated_guides import CuratedXhsGuide as CuratedXhsGuide
from app.engines.curated_guides import build_xhs_search_query as build_xhs_search_query
from app.engines.curated_guides import curated_guide_to_source_item as curated_guide_to_source_item
from app.engines.curated_guides import match_curated_guides as match_curated_guides
from app.engines.exercise_alignment import EXERCISE_ALIAS_MAP as EXERCISE_ALIAS_MAP
from app.engines.exercise_alignment import align_exercise_name as align_exercise_name
from app.engines.exercise_alignment import align_exercise_names as align_exercise_names
from app.engines.exercise_alignment import (
    extract_exercises_from_text as extract_exercises_from_text,
)
from app.engines.exercise_alignment import match_exercise_alias as match_exercise_alias
from app.engines.fatigue import MUSCLE_METADATA_BY_KEY
from app.engines.plan_rules import (
    EXERCISE_CATALOG,
    SAFE_REPLACEMENT_MAP,
    SafetyContext,
    build_plan_snapshot,
    build_safety_context,
    compress_duration_to_cap,
    make_plan_exercise_item,
)
from app.engines.profile_constraints import ALLOWED_AVATAR_PRESETS as ALLOWED_AVATAR_PRESETS
from app.engines.profile_constraints import AVATAR_MAX_BYTES as AVATAR_MAX_BYTES
from app.engines.profile_constraints import (
    GOAL_DISPLAY_NAMES,
    derive_profile_constraints,
)
from app.engines.profile_constraints import ProfileConstraintSource as ProfileConstraintSource
from app.engines.profile_constraints import UserProfileInput as UserProfileInput
from app.engines.profile_constraints import classify_bmi_category as classify_bmi_category
from app.engines.profile_constraints import compute_bmi as compute_bmi
from app.engines.profile_constraints import validate_avatar_data as validate_avatar_data
from app.engines.xhs_ssr_extract import MAX_SSR_CONTENT_CHARS as MAX_SSR_CONTENT_CHARS
from app.engines.xhs_ssr_extract import MIN_SSR_CONTENT_CHARS as MIN_SSR_CONTENT_CHARS
from app.engines.xhs_ssr_extract import SSRNoteExtractResult as SSRNoteExtractResult
from app.engines.xhs_ssr_extract import extract_ssr_note_from_html as extract_ssr_note_from_html
from app.schemas.dashboard import MuscleFatigueItem
from app.schemas.enums import (
    FallbackReason,
    FitnessLevel,
    MuscleGroupKey,
    OrchestrationSource,
    PlanDayStatus,
    PlanExerciseCode,
    PrimaryGoal,
    StateConstraintKey,
    VisionExerciseCode,
    WeeklyDayAction,
)
from app.schemas.plans import (
    PlanExerciseItem,
    WeeklyExtractedInsights,
    WeeklyPlanDayDiff,
    WorkoutPlanDay,
)

DAY_LABELS: dict[int, str] = {
    1: "周一",
    2: "周二",
    3: "周三",
    4: "周四",
    5: "周五",
    6: "周六",
    7: "周日",
}

@dataclass(frozen=True)
class ProposedDayExercise:
    """Single exercise entry inside an LLM or rule-generated daily workout draft."""

    exercise_code: PlanExerciseCode | str
    sets: int = 3
    reps: int = 12
    duration_sec: int = 0
    estimated_min: int = 8
    raw_name: str | None = None


@dataclass(frozen=True)
class ProposedWeekDay:
    """Single day entry inside an LLM or rule-generated 7-day workout draft."""

    day_of_week: int
    title: str
    is_rest: bool
    exercises: tuple[ProposedDayExercise, ...] = ()


@dataclass(frozen=True)
class WeeklyPlanDraft:
    """Structured 7-day proposal passed into enforce_weekly_guardrails."""

    split_summary: str
    key_takeaways: tuple[str, ...]
    pitfalls: tuple[str, ...]
    raw_exercise_names: tuple[str, ...]
    days: tuple[ProposedWeekDay, ...]


@dataclass(frozen=True)
class WeeklyPlanOutcome:
    """Complete deterministic output of rule generation or post-LLM guardrail enforcement."""

    orchestration_source: OrchestrationSource
    fallback_reason: FallbackReason | None
    guardrail_triggered: bool
    guardrail_notes: tuple[str, ...]
    extracted_insights: WeeklyExtractedInsights
    before_week: tuple[WorkoutPlanDay, ...]
    after_week: tuple[WorkoutPlanDay, ...]
    day_diffs: tuple[WeeklyPlanDayDiff, ...]
    preserved_completed_days: int

# ---------------------------------------------------------------------------
# 5.5 7-day deterministic weekly planner & post-LLM guardrail enforcement
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class _SplitDayTemplate:
    title: str
    exercises: tuple[PlanExerciseCode, ...]


_GOAL_SPLIT_TEMPLATES: dict[PrimaryGoal, tuple[_SplitDayTemplate, ...]] = {
    PrimaryGoal.FAT_LOSS: (
        _SplitDayTemplate(
            title="全身燃脂循环 A",
            exercises=(
                PlanExerciseCode.SQUAT,
                PlanExerciseCode.PUSHUP,
                PlanExerciseCode.PLANK,
                PlanExerciseCode.DYNAMIC_STRETCH,
            ),
        ),
        _SplitDayTemplate(
            title="核心与臀腿代谢激活",
            exercises=(
                PlanExerciseCode.GLUTE_BRIDGE,
                PlanExerciseCode.BIRD_DOG,
                PlanExerciseCode.CALF_RAISE,
                PlanExerciseCode.DYNAMIC_STRETCH,
            ),
        ),
        _SplitDayTemplate(
            title="上肢推拉与下肢间歇 B",
            exercises=(
                PlanExerciseCode.PUSHUP,
                PlanExerciseCode.BAND_ROW,
                PlanExerciseCode.LUNGE,
                PlanExerciseCode.PLANK,
            ),
        ),
        _SplitDayTemplate(
            title="低冲击臀核燃脂塑形",
            exercises=(
                PlanExerciseCode.GLUTE_BRIDGE,
                PlanExerciseCode.BICEP_CURL,
                PlanExerciseCode.BIRD_DOG,
                PlanExerciseCode.DYNAMIC_STRETCH,
            ),
        ),
        _SplitDayTemplate(
            title="全身代谢间歇巩固 C",
            exercises=(
                PlanExerciseCode.SQUAT,
                PlanExerciseCode.SHOULDER_PRESS,
                PlanExerciseCode.PLANK,
                PlanExerciseCode.CALF_RAISE,
            ),
        ),
        _SplitDayTemplate(
            title="主动恢复与核心拉伸",
            exercises=(
                PlanExerciseCode.BIRD_DOG,
                PlanExerciseCode.GLUTE_BRIDGE,
                PlanExerciseCode.DYNAMIC_STRETCH,
            ),
        ),
    ),
    PrimaryGoal.MUSCLE_GAIN: (
        _SplitDayTemplate(
            title="下肢复合力量强化",
            exercises=(
                PlanExerciseCode.SQUAT,
                PlanExerciseCode.LUNGE,
                PlanExerciseCode.GLUTE_BRIDGE,
                PlanExerciseCode.CALF_RAISE,
            ),
        ),
        _SplitDayTemplate(
            title="上肢推类肌群强化",
            exercises=(
                PlanExerciseCode.PUSHUP,
                PlanExerciseCode.SHOULDER_PRESS,
                PlanExerciseCode.PLANK,
            ),
        ),
        _SplitDayTemplate(
            title="上肢拉类与手臂强化",
            exercises=(
                PlanExerciseCode.BAND_ROW,
                PlanExerciseCode.BICEP_CURL,
                PlanExerciseCode.BIRD_DOG,
            ),
        ),
        _SplitDayTemplate(
            title="臀核稳定与后链巩固",
            exercises=(
                PlanExerciseCode.GLUTE_BRIDGE,
                PlanExerciseCode.PLANK,
                PlanExerciseCode.BIRD_DOG,
                PlanExerciseCode.CALF_RAISE,
            ),
        ),
        _SplitDayTemplate(
            title="全身复合力量进阶",
            exercises=(
                PlanExerciseCode.SQUAT,
                PlanExerciseCode.PUSHUP,
                PlanExerciseCode.BAND_ROW,
            ),
        ),
        _SplitDayTemplate(
            title="肩臂精细雕刻与拉伸",
            exercises=(
                PlanExerciseCode.BICEP_CURL,
                PlanExerciseCode.SHOULDER_PRESS,
                PlanExerciseCode.DYNAMIC_STRETCH,
            ),
        ),
    ),
    PrimaryGoal.POSTURE_CORRECTION: (
        _SplitDayTemplate(
            title="开肩上背体态激活",
            exercises=(
                PlanExerciseCode.BAND_ROW,
                PlanExerciseCode.BIRD_DOG,
                PlanExerciseCode.DYNAMIC_STRETCH,
            ),
        ),
        _SplitDayTemplate(
            title="臀髋稳定与骨盆中立",
            exercises=(
                PlanExerciseCode.GLUTE_BRIDGE,
                PlanExerciseCode.PLANK,
                PlanExerciseCode.DYNAMIC_STRETCH,
            ),
        ),
        _SplitDayTemplate(
            title="肩背平衡与核心控制",
            exercises=(
                PlanExerciseCode.BAND_ROW,
                PlanExerciseCode.WALL_PUSHUP,
                PlanExerciseCode.BIRD_DOG,
                PlanExerciseCode.DYNAMIC_STRETCH,
            ),
        ),
        _SplitDayTemplate(
            title="下肢力线与足踝稳定",
            exercises=(
                PlanExerciseCode.SQUAT,
                PlanExerciseCode.GLUTE_BRIDGE,
                PlanExerciseCode.CALF_RAISE,
                PlanExerciseCode.DYNAMIC_STRETCH,
            ),
        ),
        _SplitDayTemplate(
            title="深层核心与脊柱舒展",
            exercises=(
                PlanExerciseCode.BIRD_DOG,
                PlanExerciseCode.PLANK,
                PlanExerciseCode.DYNAMIC_STRETCH,
            ),
        ),
        _SplitDayTemplate(
            title="全身柔韧与体态放松",
            exercises=(
                PlanExerciseCode.GLUTE_BRIDGE,
                PlanExerciseCode.DYNAMIC_STRETCH,
            ),
        ),
    ),
    PrimaryGoal.CORE_STRENGTH: (
        _SplitDayTemplate(
            title="深层核心与腹横肌强化",
            exercises=(
                PlanExerciseCode.PLANK,
                PlanExerciseCode.BIRD_DOG,
                PlanExerciseCode.GLUTE_BRIDGE,
                PlanExerciseCode.DYNAMIC_STRETCH,
            ),
        ),
        _SplitDayTemplate(
            title="复合动作核心抗旋",
            exercises=(
                PlanExerciseCode.SQUAT,
                PlanExerciseCode.PUSHUP,
                PlanExerciseCode.PLANK,
            ),
        ),
        _SplitDayTemplate(
            title="后链核心与臀部协同",
            exercises=(
                PlanExerciseCode.GLUTE_BRIDGE,
                PlanExerciseCode.BIRD_DOG,
                PlanExerciseCode.BAND_ROW,
                PlanExerciseCode.CALF_RAISE,
            ),
        ),
        _SplitDayTemplate(
            title="核心耐力与上肢控制",
            exercises=(
                PlanExerciseCode.PLANK,
                PlanExerciseCode.WALL_PUSHUP,
                PlanExerciseCode.BIRD_DOG,
                PlanExerciseCode.DYNAMIC_STRETCH,
            ),
        ),
        _SplitDayTemplate(
            title="下肢稳定与核心整合",
            exercises=(
                PlanExerciseCode.LUNGE,
                PlanExerciseCode.GLUTE_BRIDGE,
                PlanExerciseCode.PLANK,
            ),
        ),
        _SplitDayTemplate(
            title="脊柱中立与动态恢复",
            exercises=(
                PlanExerciseCode.BIRD_DOG,
                PlanExerciseCode.DYNAMIC_STRETCH,
            ),
        ),
    ),
    PrimaryGoal.RECOVERY_WELLNESS: (
        _SplitDayTemplate(
            title="温和髋核激活与动态拉伸",
            exercises=(
                PlanExerciseCode.GLUTE_BRIDGE,
                PlanExerciseCode.BIRD_DOG,
                PlanExerciseCode.DYNAMIC_STRETCH,
            ),
        ),
        _SplitDayTemplate(
            title="上肢轻阻力唤醒与舒展",
            exercises=(
                PlanExerciseCode.WALL_PUSHUP,
                PlanExerciseCode.BAND_ROW,
                PlanExerciseCode.DYNAMIC_STRETCH,
            ),
        ),
        _SplitDayTemplate(
            title="下肢循环激活与舒缓",
            exercises=(
                PlanExerciseCode.CALF_RAISE,
                PlanExerciseCode.GLUTE_BRIDGE,
                PlanExerciseCode.DYNAMIC_STRETCH,
            ),
        ),
        _SplitDayTemplate(
            title="脊柱柔韧与动态恢复",
            exercises=(
                PlanExerciseCode.BIRD_DOG,
                PlanExerciseCode.DYNAMIC_STRETCH,
            ),
        ),
        _SplitDayTemplate(
            title="低冲击全身关节唤醒",
            exercises=(
                PlanExerciseCode.GLUTE_BRIDGE,
                PlanExerciseCode.WALL_PUSHUP,
                PlanExerciseCode.DYNAMIC_STRETCH,
            ),
        ),
        _SplitDayTemplate(
            title="深度动态拉伸放松",
            exercises=(PlanExerciseCode.DYNAMIC_STRETCH,),
        ),
    ),
}


def _validate_before_week(before_week: Sequence[WorkoutPlanDay]) -> list[WorkoutPlanDay]:
    if len(before_week) != 7:
        raise ValueError(f"before_week must contain exactly 7 days, got {len(before_week)}")
    return sorted(before_week, key=lambda d: d.day_of_week)


def _is_today_day(day: WorkoutPlanDay, now: datetime) -> bool:
    return day.plan_date == now.date() or day.status in (
        PlanDayStatus.SCHEDULED_TODAY,
        PlanDayStatus.ADJUSTED,
    )


def _select_training_day_slots(
    ordered_week: Sequence[WorkoutPlanDay],
    *,
    target_weekly_days: int,
    now: datetime,
) -> set[int]:
    """Deterministically choose which editable day_of_week slots should be training days."""
    completed_count = sum(1 for d in ordered_week if d.status == PlanDayStatus.COMPLETED)
    editable_days = [d for d in ordered_week if d.status != PlanDayStatus.COMPLETED]
    remaining_needed = max(0, min(target_weekly_days - completed_count, len(editable_days)))
    if remaining_needed == 0:
        return set()
    if remaining_needed == len(editable_days):
        return {d.day_of_week for d in editable_days}

    # Prefer today and upcoming days first; only backfill earlier editable days if required
    today_or_future = [
        d for d in editable_days if d.plan_date >= now.date() or _is_today_day(d, now)
    ]
    past_editable = [d for d in editable_days if d not in today_or_future]

    selected: list[WorkoutPlanDay] = []
    if len(today_or_future) >= remaining_needed:
        pool = today_or_future
        if remaining_needed == 1:
            selected.append(pool[0])
        else:
            # Evenly space across pool while anchoring index 0 (today)
            max_idx = len(pool) - 1
            chosen_indices: list[int] = []
            for i in range(remaining_needed):
                raw_idx = round(i * max_idx / (remaining_needed - 1))
                while raw_idx in chosen_indices and raw_idx < max_idx:
                    raw_idx += 1
                while raw_idx in chosen_indices and raw_idx > 0:
                    raw_idx -= 1
                chosen_indices.append(raw_idx)
            for idx in sorted(chosen_indices):
                selected.append(pool[idx])
    else:
        selected.extend(today_or_future)
        shortfall = remaining_needed - len(selected)
        selected.extend(past_editable[-shortfall:])

    return {d.day_of_week for d in selected}


def _make_profile_calibrated_item(
    code: PlanExerciseCode,
    profile: UserProfileInput,
    *,
    sets_override: int | None = None,
    reps_override: int | None = None,
    duration_override: int | None = None,
    est_min_override: int | None = None,
) -> PlanExerciseItem:
    spec = EXERCISE_CATALOG[code]
    if sets_override is not None:
        sets = max(1, min(6, sets_override))
    elif profile.fitness_level == FitnessLevel.BEGINNER:
        sets = max(2, spec.default_sets - 1) if spec.intensity_tier != "recovery" else 2
    elif profile.fitness_level == FitnessLevel.ADVANCED and profile.session_duration_min >= 40:
        sets = min(5, spec.default_sets + 1) if spec.intensity_tier != "recovery" else 2
    else:
        sets = spec.default_sets

    if spec.is_timed:
        reps = 0
        if duration_override is not None and duration_override > 0:
            duration_sec = max(20, min(300, duration_override))
        elif profile.fitness_level == FitnessLevel.BEGINNER and code == PlanExerciseCode.PLANK:
            duration_sec = 30
        elif profile.fitness_level == FitnessLevel.ADVANCED and code == PlanExerciseCode.PLANK:
            duration_sec = 60
        else:
            duration_sec = spec.default_duration_sec
    else:
        duration_sec = 0
        if reps_override is not None and reps_override > 0:
            reps = max(6, min(40, reps_override))
        elif profile.fitness_level == FitnessLevel.BEGINNER:
            reps = max(8, spec.default_reps - 2)
        elif profile.fitness_level == FitnessLevel.ADVANCED:
            reps = min(20, spec.default_reps + 2)
        else:
            reps = spec.default_reps

    est_min = (
        max(1, min(25, est_min_override))
        if est_min_override is not None
        else spec.default_estimated_min
    )
    return make_plan_exercise_item(
        code,
        sets=sets,
        reps=reps,
        duration_sec=duration_sec,
        estimated_min=est_min,
    )


def _pick_safe_replacement(
    original_code: PlanExerciseCode,
    *,
    safety_ctx: SafetyContext,
    used_codes: set[PlanExerciseCode],
) -> PlanExerciseCode | None:
    for candidate in SAFE_REPLACEMENT_MAP.get(
        original_code,
        (PlanExerciseCode.DYNAMIC_STRETCH,),
    ):
        if candidate not in safety_ctx.forbidden_exercises and candidate not in used_codes:
            return candidate
    for candidate in safety_ctx.allowed_exercises:
        if candidate not in used_codes:
            return candidate
    return None


def _build_day_safety_context(
    profile: UserProfileInput,
    long_term_constraints: Sequence[StateConstraintKey],
    fatigue_map: Mapping[MuscleGroupKey, MuscleFatigueItem],
    readiness_score: float,
    *,
    is_today: bool,
) -> SafetyContext:
    day_constraints = list(long_term_constraints)
    if (
        profile.session_duration_min <= 15
        and StateConstraintKey.TIME_15MIN not in day_constraints
    ):
        day_constraints.append(StateConstraintKey.TIME_15MIN)

    dummy_base = build_plan_snapshot("日课表基线", [])
    effective_fatigue: Mapping[MuscleGroupKey, MuscleFatigueItem] = fatigue_map if is_today else {}
    effective_readiness = readiness_score if is_today else 80.0
    return build_safety_context(
        base_plan=dummy_base,
        fatigue_map=effective_fatigue,
        readiness_score=effective_readiness,
        constraints=day_constraints,
    )


def _build_workout_plan_day(
    template_day: WorkoutPlanDay,
    *,
    title: str,
    status: PlanDayStatus,
    exercises: Sequence[PlanExerciseItem],
) -> WorkoutPlanDay:
    if status == PlanDayStatus.REST or not exercises:
        return WorkoutPlanDay(
            plan_id=template_day.plan_id,
            plan_date=template_day.plan_date,
            day_of_week=template_day.day_of_week,
            day_label=template_day.day_label or DAY_LABELS[template_day.day_of_week],
            title=title or "主动休息恢复日",
            status=PlanDayStatus.REST,
            estimated_duration_min=0,
            total_volume_score=0.0,
            target_muscles=[],
            exercises=[],
            can_launch_trainer=False,
            default_vision_exercise=None,
        )

    snapshot = build_plan_snapshot(title, exercises)
    default_vision: VisionExerciseCode | None = None
    for ex in snapshot.exercises:
        if ex.vision_supported:
            default_vision = VisionExerciseCode(ex.exercise_code.value)
            break

    return WorkoutPlanDay(
        plan_id=template_day.plan_id,
        plan_date=template_day.plan_date,
        day_of_week=template_day.day_of_week,
        day_label=template_day.day_label or DAY_LABELS[template_day.day_of_week],
        title=snapshot.title,
        status=status,
        estimated_duration_min=snapshot.estimated_duration_min,
        total_volume_score=snapshot.total_volume_score,
        target_muscles=snapshot.target_muscles,
        exercises=snapshot.exercises,
        can_launch_trainer=default_vision is not None,
        default_vision_exercise=default_vision,
    )


def _sanitize_day_exercises(
    raw_exercises: Sequence[ProposedDayExercise],
    *,
    profile: UserProfileInput,
    safety_ctx: SafetyContext,
    day_label: str,
    is_today: bool,
    guardrail_notes: list[str],
    record_guardrail_on_replace: bool,
) -> tuple[list[PlanExerciseItem], bool]:
    """Filter/replace unsafe exercises and clamp daily duration <= profile.session_duration_min."""
    triggered = False
    safe_items: list[PlanExerciseItem] = []
    used_codes: set[PlanExerciseCode] = set()

    for raw_ex in raw_exercises:
        code: PlanExerciseCode | None = None
        if isinstance(raw_ex.exercise_code, PlanExerciseCode):
            code = raw_ex.exercise_code
        else:
            code = match_exercise_alias(str(raw_ex.exercise_code))
            if code is None and raw_ex.raw_name:
                code = match_exercise_alias(raw_ex.raw_name)

        if code is None:
            triggered = True
            if record_guardrail_on_replace:
                guardrail_notes.append(
                    f"{day_label}含未收录动作「{raw_ex.exercise_code}」，已由护栏替换为合规动作"
                )
            fallback_code = _pick_safe_replacement(
                PlanExerciseCode.GLUTE_BRIDGE,
                safety_ctx=safety_ctx,
                used_codes=used_codes,
            )
            if fallback_code is not None:
                safe_items.append(_make_profile_calibrated_item(fallback_code, profile))
                used_codes.add(fallback_code)
            continue

        if code in used_codes:
            continue

        if code in safety_ctx.forbidden_exercises:
            if record_guardrail_on_replace:
                triggered = True
                reason_bits: list[str] = []
                spec = EXERCISE_CATALOG[code]
                if (
                    is_today
                    and spec.intensity_tier != "recovery"
                    and any(m in safety_ctx.red_muscles for m in spec.primary_muscles)
                ):
                    red_names = "、".join(
                        MUSCLE_METADATA_BY_KEY[m].display_name
                        for m in spec.primary_muscles
                        if m in safety_ctx.red_muscles
                    )
                    reason_bits.append(f"今日{red_names}处于 72h 红区高疲劳")
                if StateConstraintKey.KNEE_DISCOMFORT in safety_ctx.constraints and (
                    spec.knee_load.value == "high"
                ):
                    reason_bits.append("画像存在膝盖保护约束")
                if StateConstraintKey.SHOULDER_DISCOMFORT in safety_ctx.constraints and (
                    spec.shoulder_load == "high"
                ):
                    reason_bits.append("画像存在肩部保护约束")
                if StateConstraintKey.LOWER_BACK_TIGHT in safety_ctx.constraints and (
                    spec.lower_back_load == "high"
                ):
                    reason_bits.append("画像存在下背保护约束")
                if StateConstraintKey.NO_EQUIPMENT in safety_ctx.constraints and (
                    spec.requires_equipment
                ):
                    reason_bits.append("当前为纯徒手无器械环境")
                reason_text = "、".join(reason_bits) or "触发安全护栏限制"

            replacement = _pick_safe_replacement(
                code,
                safety_ctx=safety_ctx,
                used_codes=used_codes,
            )
            if replacement is not None:
                safe_items.append(_make_profile_calibrated_item(replacement, profile))
                used_codes.add(replacement)
                if record_guardrail_on_replace:
                    guardrail_notes.append(
                        f"{day_label}拦截「{EXERCISE_CATALOG[code].name}」（{reason_text}），"
                        f"安全替换为「{EXERCISE_CATALOG[replacement].name}」"
                    )
            elif record_guardrail_on_replace:
                guardrail_notes.append(
                    f"{day_label}移除高风险动作「{EXERCISE_CATALOG[code].name}」（{reason_text}）"
                )
            continue

        safe_items.append(
            _make_profile_calibrated_item(
                code,
                profile,
                sets_override=raw_ex.sets,
                reps_override=raw_ex.reps,
                duration_override=raw_ex.duration_sec,
                est_min_override=raw_ex.estimated_min,
            )
        )
        used_codes.add(code)

    if not safe_items:
        safe_items.append(
            make_plan_exercise_item(
                PlanExerciseCode.DYNAMIC_STRETCH,
                estimated_min=min(8, profile.session_duration_min),
            )
        )

    duration_cap = max(1, profile.session_duration_min)
    if sum(it.estimated_min for it in safe_items) > duration_cap:
        safe_items = compress_duration_to_cap(safe_items, cap_min=duration_cap)
        if record_guardrail_on_replace:
            triggered = True
            guardrail_notes.append(f"{day_label}单日时长已由护栏钳位至 ≤ {duration_cap} 分钟")

    return safe_items, triggered


def _days_materially_equal(before_day: WorkoutPlanDay, after_day: WorkoutPlanDay) -> bool:
    if (
        before_day.title != after_day.title
        or before_day.status != after_day.status
        or before_day.estimated_duration_min != after_day.estimated_duration_min
        or len(before_day.exercises) != len(after_day.exercises)
    ):
        return False
    for b_ex, a_ex in zip(before_day.exercises, after_day.exercises, strict=True):
        if (
            b_ex.exercise_code != a_ex.exercise_code
            or b_ex.sets != a_ex.sets
            or b_ex.reps != a_ex.reps
            or b_ex.duration_sec != a_ex.duration_sec
            or b_ex.estimated_min != a_ex.estimated_min
        ):
            return False
    return True


def _build_weekly_day_diffs(
    before_week: Sequence[WorkoutPlanDay],
    after_week: Sequence[WorkoutPlanDay],
) -> list[WeeklyPlanDayDiff]:
    diffs: list[WeeklyPlanDayDiff] = []
    for before_day, after_day in zip(before_week, after_week, strict=True):
        if before_day.status == PlanDayStatus.COMPLETED:
            action = WeeklyDayAction.PRESERVED_COMPLETED
            summary = "已完成历史训练，系统自动原样保留"
        elif _days_materially_equal(before_day, after_day):
            action = WeeklyDayAction.UNCHANGED
            summary = (
                "保持休息恢复日不变"
                if after_day.status == PlanDayStatus.REST
                else "保持原定训练安排不变"
            )
        else:
            action = WeeklyDayAction.UPDATED
            if after_day.status == PlanDayStatus.REST:
                summary = "调整为休息恢复日，平衡本周训练与恢复节奏"
            elif before_day.status == PlanDayStatus.REST:
                summary = (
                    f"新增训练日「{after_day.title}」（{len(after_day.exercises)} 项动作，"
                    f"约 {after_day.estimated_duration_min} 分钟）"
                )
            else:
                summary = (
                    f"更新为「{after_day.title}」（{len(after_day.exercises)} 项动作，"
                    f"时长 {before_day.estimated_duration_min}"
                    f"→{after_day.estimated_duration_min} 分钟）"
                )

        diffs.append(
            WeeklyPlanDayDiff(
                plan_date=before_day.plan_date,
                day_of_week=before_day.day_of_week,
                day_label=before_day.day_label or DAY_LABELS[before_day.day_of_week],
                day_action=action,
                before_title=before_day.title,
                after_title=after_day.title,
                before_duration_min=before_day.estimated_duration_min,
                after_duration_min=after_day.estimated_duration_min,
                summary=summary,
            )
        )
    return diffs


def _dedupe_strings(items: Sequence[str], *, limit: int = 8) -> list[str]:
    result: list[str] = []
    seen: set[str] = set()
    for item in items:
        cleaned = item.strip()
        if cleaned and cleaned not in seen:
            seen.add(cleaned)
            result.append(cleaned)
            if len(result) >= limit:
                break
    return result


def build_rule_weekly_plan(
    *,
    profile: UserProfileInput,
    before_week: Sequence[WorkoutPlanDay],
    fatigue_map: Mapping[MuscleGroupKey, MuscleFatigueItem],
    readiness_score: float,
    now: datetime,
    custom_goal_input: str | None = None,
    matched_guides: Sequence[CuratedXhsGuide] | None = None,
    pasted_note_text: str | None = None,
    search_query: str | None = None,
    fallback_reason: FallbackReason | None = FallbackReason.API_KEY_MISSING,
) -> WeeklyPlanOutcome:
    """Deterministically build a safe 7-day weekly plan while preserving completed days."""
    ordered_before = _validate_before_week(before_week)
    guides = (
        list(matched_guides)
        if matched_guides is not None
        else match_curated_guides(profile, custom_goal_input, top_k=3)
    )
    long_term_constraints = derive_profile_constraints(profile)
    training_slots = _select_training_day_slots(
        ordered_before,
        target_weekly_days=profile.weekly_training_days,
        now=now,
    )

    templates = _GOAL_SPLIT_TEMPLATES[profile.primary_goal]
    guardrail_notes: list[str] = []
    guardrail_triggered = False

    # Collect guide-recommended codes so alignment panel stays rich and truthful
    raw_names: list[str] = []
    if pasted_note_text:
        for aligned in extract_exercises_from_text(pasted_note_text):
            raw_names.append(aligned.raw_name)
    for guide in guides:
        for code in guide.recommended_exercises:
            raw_names.append(EXERCISE_CATALOG[code].name)

    after_days: list[WorkoutPlanDay] = []
    preserved_completed_days = 0
    template_cursor = 0

    for before_day in ordered_before:
        if before_day.status == PlanDayStatus.COMPLETED:
            preserved_completed_days += 1
            after_days.append(before_day.model_copy(deep=True))
            continue

        day_label = before_day.day_label or DAY_LABELS[before_day.day_of_week]
        is_today = _is_today_day(before_day, now)

        if before_day.day_of_week not in training_slots:
            after_days.append(
                _build_workout_plan_day(
                    before_day,
                    title="主动休息恢复日",
                    status=PlanDayStatus.REST,
                    exercises=[],
                )
            )
            continue

        day_safety_ctx = _build_day_safety_context(
            profile=profile,
            long_term_constraints=long_term_constraints,
            fatigue_map=fatigue_map,
            readiness_score=readiness_score,
            is_today=is_today,
        )
        template = templates[template_cursor % len(templates)]
        template_cursor += 1

        proposed_exercises = [
            ProposedDayExercise(
                exercise_code=code,
                sets=EXERCISE_CATALOG[code].default_sets,
                reps=EXERCISE_CATALOG[code].default_reps,
                duration_sec=EXERCISE_CATALOG[code].default_duration_sec,
                estimated_min=EXERCISE_CATALOG[code].default_estimated_min,
            )
            for code in template.exercises
        ]

        safe_items, day_guarded = _sanitize_day_exercises(
            proposed_exercises,
            profile=profile,
            safety_ctx=day_safety_ctx,
            day_label=day_label,
            is_today=is_today,
            guardrail_notes=guardrail_notes,
            record_guardrail_on_replace=True,
        )
        if day_guarded:
            guardrail_triggered = True

        day_title = template.title
        if is_today and day_safety_ctx.red_muscles:
            day_title = f"{template.title}（红区避载版）"

        day_status = PlanDayStatus.SCHEDULED_TODAY if is_today else PlanDayStatus.UPCOMING
        after_days.append(
            _build_workout_plan_day(
                before_day,
                title=day_title,
                status=day_status,
                exercises=safe_items,
            )
        )
        for ex in safe_items:
            raw_names.append(ex.name)

    day_diffs = _build_weekly_day_diffs(ordered_before, after_days)

    goal_label = GOAL_DISPLAY_NAMES[profile.primary_goal]
    total_train_days = sum(1 for d in after_days if d.status != PlanDayStatus.REST)
    split_pattern = guides[0].split_pattern if guides else f"{goal_label}均衡分化"
    split_summary = (
        f"基于「{goal_label}」目标编排每周 {total_train_days} 练（含保留已完成 "
        f"{preserved_completed_days} 天），采用「{split_pattern}」，"
        f"单次时长控制 ≤ {profile.session_duration_min} 分钟。"
    )

    takeaways: list[str] = []
    pitfalls: list[str] = []
    for guide in guides:
        takeaways.extend(guide.key_takeaways)
        pitfalls.extend(guide.pitfalls)

    if long_term_constraints:
        takeaways.append("已自动应用个人画像长期保护约束，全周零禁忌动作")
    red_today = sorted(
        (m for m, item in fatigue_map.items() if item.fatigue_score >= 70.0),
        key=lambda m: m.value,
    )
    if red_today:
        red_names = "、".join(MUSCLE_METADATA_BY_KEY[m].display_name for m in red_today)
        pitfalls.append(f"今日 {red_names} 处于 72h 红区高疲劳，系统已自动避开对应高负荷动作")

    insights = WeeklyExtractedInsights(
        split_summary=split_summary,
        search_query=search_query or build_xhs_search_query(profile, custom_goal_input),
        key_takeaways=_dedupe_strings(takeaways, limit=6),
        pitfalls=_dedupe_strings(pitfalls, limit=5),
        exercise_alignments=align_exercise_names(raw_names),
    )

    return WeeklyPlanOutcome(
        orchestration_source=OrchestrationSource.RULE_FALLBACK,
        fallback_reason=fallback_reason,
        guardrail_triggered=guardrail_triggered,
        guardrail_notes=tuple(_dedupe_strings(guardrail_notes, limit=12)),
        extracted_insights=insights,
        before_week=tuple(ordered_before),
        after_week=tuple(after_days),
        day_diffs=tuple(day_diffs),
        preserved_completed_days=preserved_completed_days,
    )


def enforce_weekly_guardrails(
    *,
    draft: WeeklyPlanDraft,
    profile: UserProfileInput,
    before_week: Sequence[WorkoutPlanDay],
    fatigue_map: Mapping[MuscleGroupKey, MuscleFatigueItem],
    readiness_score: float,
    now: datetime,
    custom_goal_input: str | None = None,
    search_query: str | None = None,
    orchestration_source: OrchestrationSource = OrchestrationSource.LLM,
    fallback_reason: FallbackReason | None = None,
) -> WeeklyPlanOutcome:
    """Post-validate and deterministically repair a 7-day LLM draft against all safety invariants.

    Guarantees:
    1. Every `completed` day in `before_week` is 100% preserved (`preserved_completed`).
    2. Editable training day count strictly matches `clamp(weekly_training_days - completed, 0, E)`.
    3. Every editable training day satisfies long-term profile injury/equipment constraints and
       duration <= profile.session_duration_min.
    4. Today's editable training day additionally enforces 72h red-zone muscle overload protection.
    """
    ordered_before = _validate_before_week(before_week)
    long_term_constraints = derive_profile_constraints(profile)
    draft_by_dow: dict[int, ProposedWeekDay] = {d.day_of_week: d for d in draft.days}

    completed_count = sum(1 for d in ordered_before if d.status == PlanDayStatus.COMPLETED)
    editable_days = [d for d in ordered_before if d.status != PlanDayStatus.COMPLETED]
    target_editable_train = max(
        0,
        min(profile.weekly_training_days - completed_count, len(editable_days)),
    )
    fallback_slots = _select_training_day_slots(
        ordered_before,
        target_weekly_days=profile.weekly_training_days,
        now=now,
    )

    guardrail_notes: list[str] = []
    guardrail_triggered = False

    # Determine which editable days will be training days, repairing LLM count drift if needed
    llm_train_dows: list[int] = []
    for day in editable_days:
        proposed = draft_by_dow.get(day.day_of_week)
        if proposed is not None and not proposed.is_rest and len(proposed.exercises) > 0:
            llm_train_dows.append(day.day_of_week)

    final_train_dows: set[int] = set(llm_train_dows)
    if len(final_train_dows) != target_editable_train:
        guardrail_triggered = True
        guardrail_notes.append(
            f"草案可编辑训练日数（{len(final_train_dows)} 天）与目标（{target_editable_train} 天）"
            "不符，已由护栏确定性校准"
        )
        if len(final_train_dows) > target_editable_train:
            # Prefer keeping today and days aligned with fallback_slots
            today_dows = {d.day_of_week for d in editable_days if _is_today_day(d, now)}
            ranked = sorted(
                final_train_dows,
                key=lambda dow: (
                    0 if dow in today_dows else 1,
                    0 if dow in fallback_slots else 1,
                    dow,
                ),
            )
            final_train_dows = set(ranked[:target_editable_train])
        else:
            # Fill missing training slots deterministically from fallback_slots then editable order
            candidates = sorted(
                (d.day_of_week for d in editable_days if d.day_of_week not in final_train_dows),
                key=lambda dow: (0 if dow in fallback_slots else 1, dow),
            )
            needed = target_editable_train - len(final_train_dows)
            final_train_dows.update(candidates[:needed])

    templates = _GOAL_SPLIT_TEMPLATES[profile.primary_goal]
    template_cursor = 0
    preserved_completed_days = 0
    after_days: list[WorkoutPlanDay] = []
    collected_raw_names: list[str] = list(draft.raw_exercise_names)

    for before_day in ordered_before:
        day_label = before_day.day_label or DAY_LABELS[before_day.day_of_week]

        if before_day.status == PlanDayStatus.COMPLETED:
            preserved_completed_days += 1
            proposed_completed = draft_by_dow.get(before_day.day_of_week)
            before_codes = [ex.exercise_code.value for ex in before_day.exercises]
            proposed_codes = (
                [
                    (
                        ex.exercise_code.value
                        if isinstance(ex.exercise_code, PlanExerciseCode)
                        else str(ex.exercise_code)
                    )
                    for ex in proposed_completed.exercises
                ]
                if proposed_completed is not None
                else before_codes
            )
            if proposed_completed is not None and (
                proposed_completed.is_rest
                or proposed_completed.title != before_day.title
                or proposed_codes != before_codes
            ):
                guardrail_triggered = True
                guardrail_notes.append(f"{day_label}为已完成历史训练，护栏已阻止改写并原样保留")
            after_days.append(before_day.model_copy(deep=True))
            continue

        is_today = _is_today_day(before_day, now)
        proposed_day = draft_by_dow.get(before_day.day_of_week)

        if before_day.day_of_week not in final_train_dows:
            rest_title = (
                proposed_day.title
                if proposed_day is not None and proposed_day.is_rest and proposed_day.title.strip()
                else "主动休息恢复日"
            )
            after_days.append(
                _build_workout_plan_day(
                    before_day,
                    title=rest_title,
                    status=PlanDayStatus.REST,
                    exercises=[],
                )
            )
            continue

        day_safety_ctx = _build_day_safety_context(
            profile=profile,
            long_term_constraints=long_term_constraints,
            fatigue_map=fatigue_map,
            readiness_score=readiness_score,
            is_today=is_today,
        )

        if proposed_day is not None and not proposed_day.is_rest and proposed_day.exercises:
            raw_day_exercises = list(proposed_day.exercises)
            default_title = templates[template_cursor % len(templates)].title
            day_title = proposed_day.title.strip() or default_title
            for raw_ex in raw_day_exercises:
                collected_raw_names.append(raw_ex.raw_name or str(raw_ex.exercise_code))
        else:
            template = templates[template_cursor % len(templates)]
            day_title = template.title
            raw_day_exercises = [
                ProposedDayExercise(
                    exercise_code=code,
                    sets=EXERCISE_CATALOG[code].default_sets,
                    reps=EXERCISE_CATALOG[code].default_reps,
                    duration_sec=EXERCISE_CATALOG[code].default_duration_sec,
                    estimated_min=EXERCISE_CATALOG[code].default_estimated_min,
                )
                for code in template.exercises
            ]
        template_cursor += 1

        safe_items, day_guarded = _sanitize_day_exercises(
            raw_day_exercises,
            profile=profile,
            safety_ctx=day_safety_ctx,
            day_label=day_label,
            is_today=is_today,
            guardrail_notes=guardrail_notes,
            record_guardrail_on_replace=True,
        )
        if day_guarded:
            guardrail_triggered = True

        day_status = PlanDayStatus.SCHEDULED_TODAY if is_today else PlanDayStatus.UPCOMING
        after_days.append(
            _build_workout_plan_day(
                before_day,
                title=day_title,
                status=day_status,
                exercises=safe_items,
            )
        )
        for ex in safe_items:
            collected_raw_names.append(ex.name)

    day_diffs = _build_weekly_day_diffs(ordered_before, after_days)

    insights = WeeklyExtractedInsights(
        split_summary=(
            draft.split_summary.strip()
            or f"基于「{GOAL_DISPLAY_NAMES[profile.primary_goal]}」目标生成的 7 天训练分化计划。"
        ),
        search_query=search_query or build_xhs_search_query(profile, custom_goal_input),
        key_takeaways=_dedupe_strings(
            list(draft.key_takeaways) or ["结合个人画像与攻略要点编排本周分化与负荷"],
            limit=6,
        ),
        pitfalls=_dedupe_strings(
            list(draft.pitfalls) or ["动作标准度优先于盲目加重，红区高疲劳肌群禁止超载"],
            limit=5,
        ),
        exercise_alignments=align_exercise_names(collected_raw_names),
    )

    return WeeklyPlanOutcome(
        orchestration_source=orchestration_source,
        fallback_reason=fallback_reason,
        guardrail_triggered=guardrail_triggered,
        guardrail_notes=tuple(_dedupe_strings(guardrail_notes, limit=12)),
        extracted_insights=insights,
        before_week=tuple(ordered_before),
        after_week=tuple(after_days),
        day_diffs=tuple(day_diffs),
        preserved_completed_days=preserved_completed_days,
    )
