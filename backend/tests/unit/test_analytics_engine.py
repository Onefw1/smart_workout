import json
from datetime import UTC, date, datetime, timedelta

import pytest

from app.engines.analytics import (
    SessionTrendInput,
    compute_forecast_and_alerts,
    evaluate_analytics_trends,
)
from app.engines.fatigue import FatigueLogInput
from app.schemas.analytics import WeeklyTrendPoint
from app.schemas.enums import MuscleGroupKey, RiskAlertSeverity, RiskAlertType


def _make_history_weeks(
    loads: tuple[float, float, float, float],
    qualities: tuple[float, float, float, float],
    readinesses: tuple[float, float, float, float],
    *,
    anchor_date: date = date(2026, 12, 26),
) -> list[WeeklyTrendPoint]:
    labels = ("W-3", "W-2", "W-1", "W0")
    points: list[WeeklyTrendPoint] = []
    for idx, label in enumerate(labels):
        days_back_start = 27 - idx * 7
        days_back_end = days_back_start - 6
        points.append(
            WeeklyTrendPoint(
                week_label=label,
                week_start_date=anchor_date - timedelta(days=days_back_start),
                week_end_date=anchor_date - timedelta(days=days_back_end),
                is_forecast=False,
                weekly_load=loads[idx],
                avg_quality_score=qualities[idx],
                avg_readiness_score=readinesses[idx],
                sessions_count=3,
            )
        )
    return points


def test_deterministic_forecast_and_plateau_overtraining_alerts() -> None:
    """AC-11-1: Verify 4+2 forecast determinism, 0 false positives, plateau, and overtraining."""
    ref_now = datetime(2026, 12, 26, 12, 0, tzinfo=UTC)

    # Dataset 1: Healthy progressive overload (+6%/week, quality 84 -> 87, readiness ~82)
    healthy_history = _make_history_weeks(
        loads=(180.0, 190.8, 202.2, 214.4),
        qualities=(84.0, 85.0, 86.0, 87.0),
        readinesses=(81.0, 82.0, 82.5, 83.0),
    )
    res1_a = compute_forecast_and_alerts(
        healthy_history,
        planned_weekly_load=225.0,
        consecutive_low_readiness_days=0,
        calculated_at=ref_now,
    )
    res1_b = compute_forecast_and_alerts(
        healthy_history,
        planned_weekly_load=225.0,
        consecutive_low_readiness_days=0,
        calculated_at=ref_now,
    )

    assert len(res1_a.history_weeks) == 4
    assert len(res1_a.forecast_weeks) == 2
    assert [w.week_label for w in res1_a.forecast_weeks] == ["W+1", "W+2"]
    assert all(w.is_forecast for w in res1_a.forecast_weeks)
    assert res1_a.risk_alerts == ()
    assert res1_a.acwr_7d_28d == pytest.approx(1.09, abs=0.02)
    assert res1_a.quality_score_2w_delta == pytest.approx(2.0)

    # Byte-level determinism across repeated executions
    dump_a = json.dumps(
        [w.model_dump(mode="json") for w in res1_a.forecast_weeks],
        sort_keys=True,
    )
    dump_b = json.dumps(
        [w.model_dump(mode="json") for w in res1_b.forecast_weeks],
        sort_keys=True,
    )
    assert dump_a == dump_b

    # Dataset 2: Plateau (consecutive 2 weeks load & quality delta within +-2.5% <= 3%)
    plateau_history = _make_history_weeks(
        loads=(198.0, 200.0, 203.0, 201.0),
        qualities=(83.0, 84.0, 84.8, 84.2),
        readinesses=(80.0, 80.5, 81.0, 80.8),
    )
    res2 = compute_forecast_and_alerts(
        plateau_history,
        planned_weekly_load=202.0,
        consecutive_low_readiness_days=0,
        calculated_at=ref_now,
    )
    alert_types_2 = {a.alert_type for a in res2.risk_alerts}
    assert alert_types_2 == {RiskAlertType.PLATEAU}
    assert res2.risk_alerts[0].severity == RiskAlertSeverity.WARNING

    # Dataset 3a: Overtraining via ACWR > 1.35 (ACWR = 1.48)
    overtrain_acwr_history = _make_history_weeks(
        loads=(200.0, 210.0, 220.0, 370.0),  # mean = 250.0, ACWR = 370/250 = 1.48
        qualities=(86.0, 85.0, 81.0, 77.0),
        readinesses=(78.0, 74.0, 66.0, 48.0),
    )
    res3a = compute_forecast_and_alerts(
        overtrain_acwr_history,
        planned_weekly_load=380.0,
        consecutive_low_readiness_days=1,
        calculated_at=ref_now,
    )
    assert res3a.acwr_7d_28d == pytest.approx(1.48)
    assert any(
        a.alert_type == RiskAlertType.OVERTRAINING and a.severity == RiskAlertSeverity.CRITICAL
        for a in res3a.risk_alerts
    )

    # Dataset 3b: Overtraining via consecutive_low_readiness_days >= 3 & 2w quality drop >= 8
    overtrain_readiness_history = _make_history_weeks(
        loads=(240.0, 250.0, 255.0, 270.0),  # ACWR = 1.06 <= 1.35
        qualities=(88.0, 86.0, 78.0, 76.0),  # 2w delta = 77 - 87 = -10.0 <= -8.0
        readinesses=(76.0, 68.0, 52.0, 44.0),
    )
    res3b = compute_forecast_and_alerts(
        overtrain_readiness_history,
        planned_weekly_load=250.0,
        consecutive_low_readiness_days=3,
        calculated_at=ref_now,
    )
    assert res3b.acwr_7d_28d <= 1.35
    assert res3b.quality_score_2w_delta == pytest.approx(-10.0)
    assert any(
        a.alert_type == RiskAlertType.OVERTRAINING and a.severity == RiskAlertSeverity.CRITICAL
        for a in res3b.risk_alerts
    )


def test_evaluate_analytics_trends_from_raw_logs_and_sessions() -> None:
    """Verify rolling 4-week aggregation, empty-week carry-forward, and daily readiness replay."""
    ref_now = datetime(2026, 12, 26, 12, 0, tzinfo=UTC)
    logs = [
        # W-3 (23 days ago)
        FatigueLogInput(
            muscle_key=MuscleGroupKey.QUADS,
            initial_fatigue_delta=100.0,
            recorded_at=ref_now - timedelta(days=23),
            stimulus_source="自重深蹲",
        ),
        # W-2 (16 days ago)
        FatigueLogInput(
            muscle_key=MuscleGroupKey.CHEST,
            initial_fatigue_delta=110.0,
            recorded_at=ref_now - timedelta(days=16),
            stimulus_source="标准俯卧撑",
        ),
        # W-1 (9 days ago)
        FatigueLogInput(
            muscle_key=MuscleGroupKey.QUADS,
            initial_fatigue_delta=120.0,
            recorded_at=ref_now - timedelta(days=9),
            stimulus_source="自重深蹲",
        ),
        # W0 (1 day ago)
        FatigueLogInput(
            muscle_key=MuscleGroupKey.QUADS,
            initial_fatigue_delta=130.0,
            recorded_at=ref_now - timedelta(days=1),
            stimulus_source="自重深蹲",
        ),
    ]
    # Deliberately omit W-2 session to verify deterministic carry-forward from W-3
    sessions = [
        SessionTrendInput(ended_at=ref_now - timedelta(days=23), overall_score=84.0),
        SessionTrendInput(ended_at=ref_now - timedelta(days=9), overall_score=86.0),
        SessionTrendInput(ended_at=ref_now - timedelta(days=1), overall_score=88.0),
    ]

    result = evaluate_analytics_trends(
        logs,
        sessions,
        planned_weekly_load=140.0,
        now=ref_now,
    )
    assert [w.weekly_load for w in result.history_weeks] == [100.0, 110.0, 120.0, 130.0]
    assert [w.avg_quality_score for w in result.history_weeks] == [84.0, 84.0, 86.0, 88.0]
    assert [w.sessions_count for w in result.history_weeks] == [1, 0, 1, 1]
    assert len(result.forecast_weeks) == 2
    assert result.forecast_weeks[0].week_start_date == (
        result.history_weeks[-1].week_end_date + timedelta(days=1)
    )
    assert result.forecast_weeks[1].week_start_date == (
        result.forecast_weeks[0].week_end_date + timedelta(days=1)
    )
