"""Pure Python deterministic 72-hour muscle fatigue exponential decay and readiness engine.

Strictly adheres to AGENTS.md §3.2:
- Zero FastAPI, SQLAlchemy, ORM model, network, or implicit system clock dependencies.
- Implements docs/04-core-implementation.md §2.2 & §2.3 verbatim.
"""

from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, datetime

from app.schemas.analytics import RiskAlert
from app.schemas.dashboard import Load72hSummary, MuscleFatigueItem
from app.schemas.enums import (
    FatigueLevel,
    MuscleGroupKey,
    MuscleViewSide,
    ReadinessLevel,
    RiskAlertSeverity,
    RiskAlertType,
)
from app.schemas.plans import (
    AmberMuscleSnapshot,
    PhysiologicalSnapshot,
    RedMuscleSnapshot,
)

WINDOW_HOURS = 72.0
GREEN_UPPER_EXCLUSIVE = 40.0
AMBER_UPPER_EXCLUSIVE = 70.0


@dataclass(frozen=True)
class MuscleMetadata:
    muscle_key: MuscleGroupKey
    display_name: str
    view_side: MuscleViewSide
    half_life_hours: float


STANDARD_MUSCLES: tuple[MuscleMetadata, ...] = (
    MuscleMetadata(MuscleGroupKey.CHEST, "胸大肌", MuscleViewSide.FRONT, 36.0),
    MuscleMetadata(MuscleGroupKey.SHOULDERS, "三角肌", MuscleViewSide.FRONT, 28.0),
    MuscleMetadata(MuscleGroupKey.ABS, "核心腹肌", MuscleViewSide.FRONT, 28.0),
    MuscleMetadata(MuscleGroupKey.QUADS, "股四头肌", MuscleViewSide.FRONT, 36.0),
    MuscleMetadata(MuscleGroupKey.UPPER_BACK, "背阔肌/上背", MuscleViewSide.BACK, 36.0),
    MuscleMetadata(MuscleGroupKey.TRICEPS, "肱三头肌", MuscleViewSide.BACK, 28.0),
    MuscleMetadata(MuscleGroupKey.LOWER_BACK, "下背竖脊肌", MuscleViewSide.BACK, 36.0),
    MuscleMetadata(MuscleGroupKey.GLUTES, "臀大肌", MuscleViewSide.BACK, 36.0),
    MuscleMetadata(MuscleGroupKey.HAMSTRINGS, "腘绳肌", MuscleViewSide.BACK, 36.0),
    MuscleMetadata(MuscleGroupKey.CALVES, "小腿肌群", MuscleViewSide.BACK, 28.0),
)

MUSCLE_METADATA_BY_KEY: dict[MuscleGroupKey, MuscleMetadata] = {
    item.muscle_key: item for item in STANDARD_MUSCLES
}


@dataclass(frozen=True)
class FatigueLogInput:
    """Framework-free value object representing a single muscle stimulus record."""

    muscle_key: MuscleGroupKey
    initial_fatigue_delta: float
    recorded_at: datetime
    stimulus_source: str
    session_id: int | None = None


@dataclass(frozen=True)
class FatigueEvaluationResult:
    """Complete 72h fatigue heatmap and readiness summary at explicit reference time."""

    calculated_at: datetime
    muscles: tuple[MuscleFatigueItem, ...]
    readiness_score: float
    readiness_level: ReadinessLevel
    readiness_label: str
    recommended_focus: str
    load_72h_summary: Load72hSummary


def _ensure_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


def clamp_fatigue_score(raw_value: float) -> float:
    """Clamp raw decayed fatigue to [0.0, 100.0] rounded to 2 decimal places."""
    clamped = max(0.0, min(100.0, float(raw_value)))
    return round(clamped, 2)


def classify_fatigue_level(fatigue_score: float) -> tuple[FatigueLevel, str]:
    """Map clamped fatigue score into green / amber / red level and Chinese semantic label."""
    score = clamp_fatigue_score(fatigue_score)
    if score < GREEN_UPPER_EXCLUSIVE:
        return FatigueLevel.GREEN, "低疲劳/已恢复"
    if score < AMBER_UPPER_EXCLUSIVE:
        return FatigueLevel.AMBER, "中疲劳/谨慎加载"
    return FatigueLevel.RED, "高疲劳/禁止超载"


def classify_readiness_level(readiness_score: float) -> tuple[ReadinessLevel, str]:
    """Map readiness score [0, 100] into optimal / moderate / overtrained."""
    if readiness_score >= 75.0:
        return ReadinessLevel.OPTIMAL, "状态极佳"
    if readiness_score >= 50.0:
        return ReadinessLevel.MODERATE, "适度疲劳"
    return ReadinessLevel.OVERTRAINED, "过劳预警"


def compute_decayed_contribution(
    initial_fatigue_delta: float,
    elapsed_hours: float,
    half_life_hours: float,
) -> float:
    """Compute single-log residual fatigue under strict 72h window & exponential decay."""
    if initial_fatigue_delta <= 0.0:
        return 0.0
    if elapsed_hours < 0.0 or elapsed_hours > WINDOW_HOURS:
        return 0.0
    return initial_fatigue_delta * math.pow(2.0, -elapsed_hours / half_life_hours)


def _raw_muscle_fatigue_with_offset(
    records: Sequence[tuple[float, float]],
    half_life_hours: float,
    extra_hours: float,
) -> float:
    total = 0.0
    for delta_f, elapsed_h in records:
        total += compute_decayed_contribution(delta_f, elapsed_h + extra_hours, half_life_hours)
    return total


def estimate_hours_to_green(
    records: Sequence[tuple[float, float]],
    half_life_hours: float,
) -> float:
    """Find minimum hours h in [0.0, 72.0] until muscle residual fatigue drops below 40.0."""
    current = clamp_fatigue_score(_raw_muscle_fatigue_with_offset(records, half_life_hours, 0.0))
    if current < GREEN_UPPER_EXCLUSIVE:
        return 0.0

    # F(t_now + h) is monotonically non-increasing in h (decay + window dropout)
    lo = 0.0
    hi = WINDOW_HOURS
    for _ in range(24):
        mid = (lo + hi) / 2.0
        val = clamp_fatigue_score(_raw_muscle_fatigue_with_offset(records, half_life_hours, mid))
        if val < GREEN_UPPER_EXCLUSIVE:
            hi = mid
        else:
            lo = mid

    return round(min(WINDOW_HOURS, max(0.0, hi)), 1)


def compute_readiness_score(muscle_scores: Sequence[float]) -> float:
    """Compute composite readiness score per docs/04-core-implementation.md §2.3."""
    if not muscle_scores:
        return 100.0
    scores = [clamp_fatigue_score(s) for s in muscle_scores]
    mean_fatigue = sum(scores) / len(scores)
    top3 = sorted(scores, reverse=True)[:3]
    top3_mean = sum(top3) / len(top3)
    red_count = sum(1 for value in scores if value >= AMBER_UPPER_EXCLUSIVE)
    penalty = 0.45 * mean_fatigue + 0.55 * top3_mean + 4.0 * red_count
    return round(max(0.0, min(100.0, 100.0 - penalty)), 1)


def _build_recommended_focus(
    readiness_level: ReadinessLevel,
    red_names: Sequence[str],
    amber_names: Sequence[str],
) -> str:
    if readiness_level == ReadinessLevel.OVERTRAINED or len(red_names) >= 2:
        joined = "、".join(red_names[:3]) if red_names else "核心与下肢"
        return (
            f"强制减载恢复：{joined}处于高疲劳红区，禁止高负荷刺激，"
            "建议拉伸与轻度上肢/核心恢复。"
        )
    if red_names:
        joined = "、".join(red_names)
        return f"局部保护训练：规避{joined}高负荷动作，优先训练已恢复的绿区肌群。"
    if amber_names:
        joined = "、".join(amber_names[:2])
        return f"均衡进阶训练：{joined}略带残余疲劳，可正常执行今日计划并注意控制动作质量。"
    return "全身状态充沛：适合按计划推进复合力量训练，保持标准动作深度与稳定节奏。"


def evaluate_muscle_fatigue(
    logs: Sequence[FatigueLogInput],
    now: datetime,
    *,
    sessions_count_72h: int | None = None,
) -> FatigueEvaluationResult:
    """Evaluate 10-muscle 72h exponential-decay fatigue, color levels, and readiness score."""
    ref_now = _ensure_utc(now)

    by_muscle_entries: dict[MuscleGroupKey, list[tuple[float, float, datetime, str]]] = {
        meta.muscle_key: [] for meta in STANDARD_MUSCLES
    }
    in_window_session_ids: set[int] = set()

    for log in logs:
        if log.muscle_key not in by_muscle_entries:
            continue
        rec_utc = _ensure_utc(log.recorded_at)
        elapsed_h = (ref_now - rec_utc).total_seconds() / 3600.0
        if 0.0 <= elapsed_h <= WINDOW_HOURS:
            by_muscle_entries[log.muscle_key].append(
                (float(log.initial_fatigue_delta), elapsed_h, rec_utc, log.stimulus_source)
            )
            if log.session_id is not None:
                in_window_session_ids.add(log.session_id)

    muscle_items: list[MuscleFatigueItem] = []
    green_count = 0
    amber_count = 0
    red_count = 0
    red_names: list[str] = []
    amber_names: list[str] = []
    total_effective_load = 0.0

    for meta in STANDARD_MUSCLES:
        entries = by_muscle_entries[meta.muscle_key]
        decay_pairs = [(delta_f, elapsed_h) for delta_f, elapsed_h, _, _ in entries]
        raw_decayed = _raw_muscle_fatigue_with_offset(decay_pairs, meta.half_life_hours, 0.0)
        fatigue_score = clamp_fatigue_score(raw_decayed)
        effective_load = round(max(0.0, raw_decayed), 2)
        total_effective_load += effective_load

        level, level_label = classify_fatigue_level(fatigue_score)
        if level == FatigueLevel.GREEN:
            green_count += 1
        elif level == FatigueLevel.AMBER:
            amber_count += 1
            amber_names.append(meta.display_name)
        else:
            red_count += 1
            red_names.append(meta.display_name)

        hours_to_green = estimate_hours_to_green(decay_pairs, meta.half_life_hours)

        last_source: str | None = None
        last_at: datetime | None = None
        if entries:
            latest = max(entries, key=lambda item: item[2])
            last_source = latest[3]
            last_at = latest[2]

        muscle_items.append(
            MuscleFatigueItem(
                muscle_key=meta.muscle_key,
                display_name=meta.display_name,
                view_side=meta.view_side,
                fatigue_score=fatigue_score,
                level=level,
                level_label=level_label,
                hours_to_green=hours_to_green,
                effective_load_72h=effective_load,
                last_stimulus_source=last_source,
                last_stimulus_at=last_at,
            )
        )

    readiness_score = compute_readiness_score([item.fatigue_score for item in muscle_items])
    readiness_level, readiness_label = classify_readiness_level(readiness_score)
    recommended_focus = _build_recommended_focus(readiness_level, red_names, amber_names)

    resolved_sessions_72h = (
        sessions_count_72h if sessions_count_72h is not None else len(in_window_session_ids)
    )
    load_summary = Load72hSummary(
        total_effective_load=round(total_effective_load, 1),
        sessions_count_72h=max(0, resolved_sessions_72h),
        green_muscle_count=green_count,
        amber_muscle_count=amber_count,
        red_muscle_count=red_count,
    )

    return FatigueEvaluationResult(
        calculated_at=ref_now,
        muscles=tuple(muscle_items),
        readiness_score=readiness_score,
        readiness_level=readiness_level,
        readiness_label=readiness_label,
        recommended_focus=recommended_focus,
        load_72h_summary=load_summary,
    )


def build_physiological_snapshot(evaluation: FatigueEvaluationResult) -> PhysiologicalSnapshot:
    """Build immutable physiological snapshot attached to plan revisions & audit logs."""
    red_muscles = [
        RedMuscleSnapshot(
            muscle_key=item.muscle_key,
            display_name=item.display_name,
            fatigue_score=item.fatigue_score,
        )
        for item in evaluation.muscles
        if item.level == FatigueLevel.RED
    ]
    amber_muscles = [
        AmberMuscleSnapshot(
            muscle_key=item.muscle_key,
            display_name=item.display_name,
            fatigue_score=min(69.99, item.fatigue_score),
        )
        for item in evaluation.muscles
        if item.level == FatigueLevel.AMBER
    ]
    return PhysiologicalSnapshot(
        calculated_at=evaluation.calculated_at,
        readiness_score=evaluation.readiness_score,
        readiness_level=evaluation.readiness_level,
        red_muscles=red_muscles,
        amber_muscles=amber_muscles,
    )


def build_dashboard_risk_alerts(evaluation: FatigueEvaluationResult) -> list[RiskAlert]:
    """Derive active fatigue-based risk alerts for Dashboard overview."""
    alerts: list[RiskAlert] = []
    red_items = [m for m in evaluation.muscles if m.level == FatigueLevel.RED]
    if evaluation.readiness_score < 50.0 or len(red_items) >= 2:
        red_names = "、".join(item.display_name for item in red_items[:3]) or "多个肌群"
        max_fatigue = max((item.fatigue_score for item in evaluation.muscles), default=0.0)
        alerts.append(
            RiskAlert(
                alert_type=RiskAlertType.OVERTRAINING,
                severity=RiskAlertSeverity.CRITICAL,
                title="高疲劳过劳风险预警",
                message=(
                    f"当前综合准备度仅 {evaluation.readiness_score:.1f} 分，"
                    f"{red_names}已进入高疲劳红区（峰值 {max_fatigue:.1f}）。"
                ),
                recommendation=(
                    "请触发自适应课表重排，系统安全护栏将自动屏蔽红区肌群高负荷动作并安排减载恢复。"
                ),
                trigger_metrics={
                    "readiness_score": evaluation.readiness_score,
                    "red_muscle_count": float(len(red_items)),
                    "peak_muscle_fatigue": max_fatigue,
                },
            )
        )
    return alerts
