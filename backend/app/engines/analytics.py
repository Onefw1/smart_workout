"""Pure Python deterministic 4-week aggregation, 2-week trend forecasting, and risk alerts engine.

Strictly adheres to AGENTS.md §3.2:
- Zero FastAPI, SQLAlchemy, ORM model, network, or implicit clock/random dependencies.
- Implements docs/04-core-implementation.md §4.3 verbatim.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta

from app.engines.fatigue import FatigueLogInput, evaluate_muscle_fatigue
from app.schemas.analytics import RiskAlert, WeekLabel, WeeklyTrendPoint
from app.schemas.enums import RiskAlertSeverity, RiskAlertType

HISTORY_WEEK_LABELS: tuple[WeekLabel, ...] = ("W-3", "W-2", "W-1", "W0")
FORECAST_WEEK_LABELS: tuple[WeekLabel, ...] = ("W+1", "W+2")

DEFAULT_QUALITY_SCORE = 80.0
PLATEAU_CHANGE_THRESHOLD = 0.03
OVERTRAINING_ACWR_THRESHOLD = 1.35
OVERTRAINING_LOW_READINESS_THRESHOLD = 50.0
OVERTRAINING_CONSECUTIVE_DAYS_THRESHOLD = 3
OVERTRAINING_QUALITY_DROP_THRESHOLD = -8.0

LOAD_DAMPING = 0.75
METRIC_DAMPING = 0.70
LOAD_FORECAST_OLS_WEIGHT = 0.60
LOAD_FORECAST_PLAN_WEIGHT = 0.40
OVERLOAD_DRAG_PER_WEEK = 3.0


@dataclass(frozen=True)
class SessionTrendInput:
    """Framework-free value object representing a completed training session for trend analysis."""

    ended_at: datetime
    overall_score: float


@dataclass(frozen=True)
class AnalyticsEvaluationResult:
    """Complete 6-week dual-track analytics result (4 history + 2 forecast) and risk alerts."""

    calculated_at: datetime
    history_weeks: tuple[WeeklyTrendPoint, ...]
    forecast_weeks: tuple[WeeklyTrendPoint, ...]
    acwr_7d_28d: float
    consecutive_low_readiness_days: int
    quality_score_2w_delta: float
    risk_alerts: tuple[RiskAlert, ...]


def _ensure_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


def _clamp(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


def _ols_4_points(values: Sequence[float]) -> tuple[float, float]:
    """Deterministic OLS linear fit for x = [0, 1, 2, 3], mean(x) = 1.5, sum((x - 1.5)^2) = 5.0."""
    if len(values) != 4:
        raise ValueError("OLS trend extrapolation requires exactly 4 historical weekly points")
    y_mean = sum(values) / 4.0
    xs = (-1.5, -0.5, 0.5, 1.5)
    slope = sum(dx * (y - y_mean) for dx, y in zip(xs, values, strict=True)) / 5.0
    intercept = y_mean - 1.5 * slope
    return intercept, slope


def _resolve_week_bucket(elapsed_days: float) -> int | None:
    """Map elapsed days in [0, 28] to bucket index 0 (W-3) .. 3 (W0)."""
    if elapsed_days < 0.0 or elapsed_days > 28.0:
        return None
    if elapsed_days < 7.0:
        return 3  # W0
    if elapsed_days < 14.0:
        return 2  # W-1
    if elapsed_days < 21.0:
        return 1  # W-2
    return 0  # W-3 (includes exact 28.0d boundary)


def compute_forecast_and_alerts(
    history_weeks: Sequence[WeeklyTrendPoint],
    *,
    planned_weekly_load: float,
    consecutive_low_readiness_days: int,
    calculated_at: datetime,
) -> AnalyticsEvaluationResult:
    """Extrapolate W+1/W+2 deterministically and evaluate plateau/overtraining alerts per §4.3."""
    if len(history_weeks) != 4:
        raise ValueError("history_weeks must contain exactly 4 weekly points (W-3..W0)")

    ref_now = _ensure_utc(calculated_at)
    hist_tuple = tuple(history_weeks)
    loads = [float(w.weekly_load) for w in hist_tuple]
    qualities = [float(w.avg_quality_score) for w in hist_tuple]
    readinesses = [float(w.avg_readiness_score) for w in hist_tuple]

    # 1. Deterministic 2-week damped OLS extrapolation (W+1 at x=4, W+2 at x=5)
    b0_load, b1_load = _ols_4_points(loads)
    b0_qual, b1_qual = _ols_4_points(qualities)
    b0_read, b1_read = _ols_4_points(readinesses)

    mean_4w_load = sum(loads) / 4.0
    safe_planned_load = max(0.0, float(planned_weekly_load))
    w0_end = hist_tuple[-1].week_end_date

    forecast_points: list[WeeklyTrendPoint] = []
    for idx, label in enumerate(FORECAST_WEEK_LABELS):
        x = 4 + idx  # 4 for W+1, 5 for W+2
        ols_load = b0_load + LOAD_DAMPING * b1_load * x
        pred_load = round(
            max(
                0.0,
                LOAD_FORECAST_OLS_WEIGHT * ols_load
                + LOAD_FORECAST_PLAN_WEIGHT * safe_planned_load,
            ),
            1,
        )
        pred_qual = round(_clamp(b0_qual + METRIC_DAMPING * b1_qual * x, 0.0, 100.0), 1)
        overload_drag = (
            OVERLOAD_DRAG_PER_WEEK * (x - 3)
            if mean_4w_load > 0.0 and pred_load > OVERTRAINING_ACWR_THRESHOLD * mean_4w_load
            else 0.0
        )
        pred_read = round(
            _clamp(b0_read + METRIC_DAMPING * b1_read * x - overload_drag, 0.0, 100.0),
            1,
        )

        f_start = w0_end + timedelta(days=1 + idx * 7)
        f_end = f_start + timedelta(days=6)
        forecast_points.append(
            WeeklyTrendPoint(
                week_label=label,
                week_start_date=f_start,
                week_end_date=f_end,
                is_forecast=True,
                weekly_load=pred_load,
                avg_quality_score=pred_qual,
                avg_readiness_score=pred_read,
                sessions_count=0,
            )
        )

    # 2. Acute:Chronic Workload Ratio (ACWR) & 2-week quality delta
    acwr = round(loads[3] / max(mean_4w_load, 1.0), 2)
    recent_2w_quality = (qualities[2] + qualities[3]) / 2.0
    prev_2w_quality = (qualities[0] + qualities[1]) / 2.0
    quality_2w_delta = round(recent_2w_quality - prev_2w_quality, 2)
    low_days = max(0, int(consecutive_low_readiness_days))

    # 3. Quantitative risk alerts (overtraining first for highest priority, then plateau)
    alerts: list[RiskAlert] = []

    is_overtraining = acwr > OVERTRAINING_ACWR_THRESHOLD or (
        low_days >= OVERTRAINING_CONSECUTIVE_DAYS_THRESHOLD
        and quality_2w_delta <= OVERTRAINING_QUALITY_DROP_THRESHOLD
    )
    if is_overtraining:
        trigger_parts: list[str] = []
        if acwr > OVERTRAINING_ACWR_THRESHOLD:
            trigger_parts.append(f"急慢性负荷比 ACWR 达 {acwr:.2f}（安全阈值 ≤ 1.35）")
        if (
            low_days >= OVERTRAINING_CONSECUTIVE_DAYS_THRESHOLD
            and quality_2w_delta <= OVERTRAINING_QUALITY_DROP_THRESHOLD
        ):
            trigger_parts.append(
                f"准备度连续 {low_days} 天低于 50 分且近 2 周动作质量分下滑 "
                f"{abs(quality_2w_delta):.1f} 分"
            )
        alerts.append(
            RiskAlert(
                alert_type=RiskAlertType.OVERTRAINING,
                severity=RiskAlertSeverity.CRITICAL,
                title="连续过劳风险预警",
                message="；".join(trigger_parts) + "，存在急性超负荷与代偿损伤风险。",
                recommendation=(
                    "建议立即执行 48–72 小时主动减载周期：将本周训练容量下调 30%–40%，"
                    "优先替换为低冲击核心与动态拉伸，待综合准备度回升至 65 分以上再恢复进阶负荷。"
                ),
                trigger_metrics={
                    "acwr_7d_28d": acwr,
                    "consecutive_low_readiness_days": float(low_days),
                    "quality_score_2w_delta": quality_2w_delta,
                },
            )
        )

    # Plateau alert: both W-1 vs W-2 and W0 vs W-1 changes in load & quality within [-3%, +3%]
    load_chg_w2 = (loads[2] - loads[1]) / max(loads[1], 1.0)
    load_chg_w3 = (loads[3] - loads[2]) / max(loads[2], 1.0)
    qual_chg_w2 = (qualities[2] - qualities[1]) / max(qualities[1], 1.0)
    qual_chg_w3 = (qualities[3] - qualities[2]) / max(qualities[2], 1.0)

    is_plateau = (
        loads[3] > 0.0
        and abs(load_chg_w2) <= PLATEAU_CHANGE_THRESHOLD
        and abs(load_chg_w3) <= PLATEAU_CHANGE_THRESHOLD
        and abs(qual_chg_w2) <= PLATEAU_CHANGE_THRESHOLD
        and abs(qual_chg_w3) <= PLATEAU_CHANGE_THRESHOLD
    )
    if is_plateau:
        alerts.append(
            RiskAlert(
                alert_type=RiskAlertType.PLATEAU,
                severity=RiskAlertSeverity.WARNING,
                title="训练平台期预警",
                message=(
                    f"近连续 2 周训练负荷环比变化分别为 {load_chg_w2 * 100:+.1f}% / "
                    f"{load_chg_w3 * 100:+.1f}%，动作质量分环比变化均处于 ±3% 区间内，"
                    "缺乏渐进超负荷刺激。"
                ),
                recommendation=(
                    "建议在下周课表中引入 5%–10% 渐进容量增长（如每组增加 1–2 次、延长离心节奏至 "
                    "2 秒或调整动作组合），以打破适应性平台期。"
                ),
                trigger_metrics={
                    "load_change_w_minus_1_pct": round(load_chg_w2 * 100.0, 2),
                    "load_change_w0_pct": round(load_chg_w3 * 100.0, 2),
                    "quality_change_w_minus_1_pct": round(qual_chg_w2 * 100.0, 2),
                    "quality_change_w0_pct": round(qual_chg_w3 * 100.0, 2),
                },
            )
        )

    return AnalyticsEvaluationResult(
        calculated_at=ref_now,
        history_weeks=hist_tuple,
        forecast_weeks=tuple(forecast_points),
        acwr_7d_28d=acwr,
        consecutive_low_readiness_days=low_days,
        quality_score_2w_delta=quality_2w_delta,
        risk_alerts=tuple(alerts),
    )


def evaluate_analytics_trends(
    fatigue_logs: Sequence[FatigueLogInput],
    sessions: Sequence[SessionTrendInput],
    *,
    planned_weekly_load: float,
    now: datetime,
) -> AnalyticsEvaluationResult:
    """Aggregate 4 rolling weeks from raw logs/sessions, replay daily readiness, and forecast."""
    ref_now = _ensure_utc(now)
    today_date: date = ref_now.date()

    weekly_loads = [0.0, 0.0, 0.0, 0.0]
    for log in fatigue_logs:
        rec_utc = _ensure_utc(log.recorded_at)
        elapsed_days = (ref_now - rec_utc).total_seconds() / 86400.0
        bucket = _resolve_week_bucket(elapsed_days)
        if bucket is not None:
            weekly_loads[bucket] += max(0.0, float(log.initial_fatigue_delta))

    weekly_session_scores: list[list[float]] = [[], [], [], []]
    for sess in sessions:
        ended_utc = _ensure_utc(sess.ended_at)
        elapsed_days = (ref_now - ended_utc).total_seconds() / 86400.0
        bucket = _resolve_week_bucket(elapsed_days)
        if bucket is not None:
            weekly_session_scores[bucket].append(_clamp(float(sess.overall_score), 0.0, 100.0))

    # Deterministic carry-forward / back-fill for weeks without recorded sessions
    raw_week_quality: list[float | None] = [
        round(sum(scores) / len(scores), 1) if scores else None
        for scores in weekly_session_scores
    ]
    resolved_qualities: list[float] = []
    last_valid: float | None = None
    first_valid = next((q for q in raw_week_quality if q is not None), DEFAULT_QUALITY_SCORE)
    for q in raw_week_quality:
        if q is not None:
            last_valid = q
            resolved_qualities.append(q)
        else:
            resolved_qualities.append(last_valid if last_valid is not None else first_valid)

    # Replay daily readiness over the 28-day window [D0-27 .. D0] using engines.fatigue
    daily_readiness: list[float] = []
    for day_offset in range(27, -1, -1):
        target_day = today_date - timedelta(days=day_offset)
        day_end = datetime.combine(target_day, time(23, 59, 59), tzinfo=UTC)
        eval_ts = ref_now if day_offset == 0 else min(ref_now, day_end)
        evaluation = evaluate_muscle_fatigue(fatigue_logs, now=eval_ts)
        daily_readiness.append(evaluation.readiness_score)

    # Count consecutive days ending at D0 with readiness < 50.0
    consecutive_low_days = 0
    for score in reversed(daily_readiness):
        if score < OVERTRAINING_LOW_READINESS_THRESHOLD:
            consecutive_low_days += 1
        else:
            break

    history_points: list[WeeklyTrendPoint] = []
    for idx, label in enumerate(HISTORY_WEEK_LABELS):
        days_back_start = 27 - idx * 7
        days_back_end = days_back_start - 6
        w_start = today_date - timedelta(days=days_back_start)
        w_end = today_date - timedelta(days=days_back_end)

        week_daily_scores = daily_readiness[idx * 7 : (idx + 1) * 7]
        avg_readiness = round(sum(week_daily_scores) / len(week_daily_scores), 1)

        history_points.append(
            WeeklyTrendPoint(
                week_label=label,
                week_start_date=w_start,
                week_end_date=w_end,
                is_forecast=False,
                weekly_load=round(weekly_loads[idx], 1),
                avg_quality_score=resolved_qualities[idx],
                avg_readiness_score=avg_readiness,
                sessions_count=len(weekly_session_scores[idx]),
            )
        )

    return compute_forecast_and_alerts(
        history_points,
        planned_weekly_load=planned_weekly_load,
        consecutive_low_readiness_days=consecutive_low_days,
        calculated_at=ref_now,
    )
