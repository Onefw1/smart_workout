from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.core.database import get_session_factory
from app.models.muscle_fatigue_log import MuscleFatigueLog
from app.models.plan_revision import PlanRevision
from app.models.training_session import TrainingSession
from app.models.user import User
from app.models.workout_plan import WorkoutPlan


def _expected_level(score: float) -> str:
    if score < 40.0:
        return "green"
    if score < 70.0:
        return "amber"
    return "red"


def test_heatmap_returns_10_muscles_consistent_levels(api_client: TestClient) -> None:
    """AC-02-2 & AC-01-1: Verify 10-muscle 72h heatmap & overview across both sandbox personas."""
    # 1. normal_trainee
    normal_hm_resp = api_client.get(
        "/api/v1/dashboard/fatigue-heatmap",
        params={"persona_key": "normal_trainee"},
    )
    assert normal_hm_resp.status_code == 200
    normal_hm = normal_hm_resp.json()

    assert normal_hm["persona_key"] == "normal_trainee"
    assert normal_hm["window_hours"] == 72
    assert 80.0 <= normal_hm["readiness_score"] <= 90.0
    assert normal_hm["readiness_level"] == "optimal"
    assert len(normal_hm["muscles"]) == 10

    front_count = sum(1 for m in normal_hm["muscles"] if m["view_side"] == "front")
    back_count = sum(1 for m in normal_hm["muscles"] if m["view_side"] == "back")
    assert front_count == 4
    assert back_count == 6
    assert sum(1 for m in normal_hm["muscles"] if m["level"] == "red") == 0

    for muscle in normal_hm["muscles"]:
        assert 0.0 <= muscle["fatigue_score"] <= 100.0
        assert muscle["level"] == _expected_level(muscle["fatigue_score"])
        assert 0.0 <= muscle["hours_to_green"] <= 72.0
        if muscle["level"] == "green":
            assert muscle["hours_to_green"] == 0.0

    # Dashboard overview for normal_trainee
    normal_ov_resp = api_client.get(
        "/api/v1/dashboard/overview",
        params={"persona_key": "normal_trainee"},
    )
    assert normal_ov_resp.status_code == 200
    normal_ov = normal_ov_resp.json()
    assert normal_ov["persona"]["persona_key"] == "normal_trainee"
    assert 80.0 <= normal_ov["readiness_score"] <= 90.0
    assert normal_ov["readiness_level"] == "optimal"
    assert normal_ov["load_72h_summary"]["red_muscle_count"] == 0
    assert normal_ov["active_risk_alerts"] == []
    assert normal_ov["today_plan"]["can_launch_trainer"] is True
    assert normal_ov["today_plan"]["default_vision_exercise"] == "squat"
    assert len(normal_ov["today_plan"]["exercises"]) >= 1
    assert normal_ov["safety_disclaimer"]

    # 2. overtrained_alert
    over_hm_resp = api_client.get(
        "/api/v1/dashboard/fatigue-heatmap",
        params={"persona_key": "overtrained_alert"},
    )
    assert over_hm_resp.status_code == 200
    over_hm = over_hm_resp.json()

    assert over_hm["persona_key"] == "overtrained_alert"
    assert over_hm["readiness_score"] <= 45.0
    assert over_hm["readiness_level"] == "overtrained"
    assert len(over_hm["muscles"]) == 10

    red_muscles = {m["muscle_key"] for m in over_hm["muscles"] if m["level"] == "red"}
    assert len(red_muscles) >= 2
    assert "quads" in red_muscles
    assert "glutes" in red_muscles
    for muscle in over_hm["muscles"]:
        assert muscle["level"] == _expected_level(muscle["fatigue_score"])
        if muscle["level"] == "red":
            assert muscle["hours_to_green"] > 0.0
            assert muscle["last_stimulus_source"] is not None

    over_ov_resp = api_client.get(
        "/api/v1/dashboard/overview",
        params={"persona_key": "overtrained_alert"},
    )
    assert over_ov_resp.status_code == 200
    over_ov = over_ov_resp.json()
    assert over_ov["readiness_score"] <= 45.0
    assert over_ov["load_72h_summary"]["red_muscle_count"] >= 2
    assert any(a["alert_type"] == "overtraining" for a in over_ov["active_risk_alerts"])


def test_archived_session_immediately_updates_heatmap_fatigue(
    api_client: TestClient,
) -> None:
    """End-to-end linkage: POST /api/v1/sessions increases quads & glutes on fatigue-heatmap."""
    before_hm = api_client.get(
        "/api/v1/dashboard/fatigue-heatmap",
        params={"persona_key": "normal_trainee"},
    ).json()
    before_by_key = {m["muscle_key"]: m["fatigue_score"] for m in before_hm["muscles"]}

    ended_at = datetime.now(UTC) - timedelta(seconds=1)
    started_at = ended_at - timedelta(seconds=22)
    reps = [
        {
            "rep_index": i,
            "quality_score": 90.0,
            "duration_ms": 2100,
            "eccentric_ms": 950,
            "min_primary_angle_deg": 89.0,
            "max_trunk_lean_deg": 26.0,
            "min_body_line_angle_deg": None,
            "min_knee_ankle_ratio": 0.94,
            "error_codes": [],
            "angle_deviations": [],
            "snapshot_data_url": None,
        }
        for i in range(1, 11)
    ]

    create_resp = api_client.post(
        "/api/v1/sessions",
        json={
            "persona_key": "normal_trainee",
            "exercise_code": "squat",
            "input_source": "sandbox_video",
            "started_at": started_at.isoformat(),
            "ended_at": ended_at.isoformat(),
            "total_duration_ms": 22000,
            "reps": reps,
        },
    )
    assert create_resp.status_code == 201

    after_hm = api_client.get(
        "/api/v1/dashboard/fatigue-heatmap",
        params={"persona_key": "normal_trainee"},
    ).json()
    after_by_key = {m["muscle_key"]: m["fatigue_score"] for m in after_hm["muscles"]}

    assert after_by_key["quads"] > before_by_key["quads"]
    assert after_by_key["glutes"] > before_by_key["glutes"]
    assert after_by_key["quads"] <= 100.0
    assert after_by_key["glutes"] <= 100.0


def _snapshot_db_counts() -> dict[str, int]:
    with get_session_factory()() as db:
        return {
            "fatigue_logs": int(db.scalar(select(func.count(MuscleFatigueLog.id))) or 0),
            "workout_plans": int(db.scalar(select(func.count(WorkoutPlan.id))) or 0),
            "plan_revisions": int(db.scalar(select(func.count(PlanRevision.id))) or 0),
            "sessions": int(db.scalar(select(func.count(TrainingSession.id))) or 0),
        }


def test_fatigue_heatmap_simulation_params_validation_and_zero_db_side_effect(
    api_client: TestClient,
) -> None:
    """AC-02-6: Verify offset_hours/preview_today_plan contract, 422 bounds, rest-day & 0 writes."""
    counts_before = _snapshot_db_counts()

    # 1. Default baseline call keeps backward compatibility & populates new fields
    base_resp = api_client.get(
        "/api/v1/dashboard/fatigue-heatmap",
        params={"persona_key": "overtrained_alert"},
    )
    assert base_resp.status_code == 200
    base_data = base_resp.json()
    assert base_data["offset_hours"] == 0
    assert base_data["preview_today_plan"] is False
    assert base_data["preview_applied"] is False
    assert base_data["simulated_readiness_score"] == base_data["readiness_score"]
    assert base_data["simulated_readiness_level"] == base_data["readiness_level"]
    assert base_data["simulated_readiness_label"] == "过劳预警"
    assert base_data["readiness_delta"] == 0.0
    assert all(m["fatigue_delta"] == 0.0 for m in base_data["muscles"])

    # 2. Forward timeline simulation across 24h / 48h / 72h shows recovery
    sim_24 = api_client.get(
        "/api/v1/dashboard/fatigue-heatmap",
        params={"persona_key": "overtrained_alert", "offset_hours": 24},
    )
    sim_48 = api_client.get(
        "/api/v1/dashboard/fatigue-heatmap",
        params={"persona_key": "overtrained_alert", "offset_hours": 48},
    )
    sim_72 = api_client.get(
        "/api/v1/dashboard/fatigue-heatmap",
        params={"persona_key": "overtrained_alert", "offset_hours": 72},
    )
    assert sim_24.status_code == 200
    assert sim_48.status_code == 200
    assert sim_72.status_code == 200
    d24, d48, d72 = sim_24.json(), sim_48.json(), sim_72.json()

    assert d24["offset_hours"] == 24
    assert d48["offset_hours"] == 48
    assert d72["offset_hours"] == 72
    assert d24["readiness_score"] == base_data["readiness_score"]
    assert (
        base_data["simulated_readiness_score"]
        < d24["simulated_readiness_score"]
        < d48["simulated_readiness_score"]
        <= d72["simulated_readiness_score"]
    )
    assert d48["readiness_delta"] > 0.0
    quads_48 = next(m for m in d48["muscles"] if m["muscle_key"] == "quads")
    assert quads_48["fatigue_delta"] < 0.0

    # 3. Preview today's plan on normal_trainee (scheduled_today with squat/lunge/pushup/plank)
    preview_resp = api_client.get(
        "/api/v1/dashboard/fatigue-heatmap",
        params={
            "persona_key": "normal_trainee",
            "offset_hours": 0,
            "preview_today_plan": True,
        },
    )
    assert preview_resp.status_code == 200
    preview_data = preview_resp.json()
    assert preview_data["preview_today_plan"] is True
    assert preview_data["preview_applied"] is True
    assert preview_data["readiness_delta"] < 0.0
    chest_preview = next(m for m in preview_data["muscles"] if m["muscle_key"] == "chest")
    quads_preview = next(m for m in preview_data["muscles"] if m["muscle_key"] == "quads")
    assert chest_preview["fatigue_delta"] > 0.0
    assert quads_preview["fatigue_delta"] > 0.0

    # Combined preview + 48h recovery
    combo_resp = api_client.get(
        "/api/v1/dashboard/fatigue-heatmap",
        params={
            "persona_key": "normal_trainee",
            "offset_hours": 48,
            "preview_today_plan": True,
        },
    )
    assert combo_resp.status_code == 200
    combo_data = combo_resp.json()
    assert combo_data["offset_hours"] == 48
    assert combo_data["preview_applied"] is True
    chest_combo = next(m for m in combo_data["muscles"] if m["muscle_key"] == "chest")
    assert chest_combo["fatigue_score"] < chest_preview["fatigue_score"]

    # 4. Out-of-range offset_hours returns HTTP 422
    for invalid_offset in (-1, 73, 120):
        invalid_resp = api_client.get(
            "/api/v1/dashboard/fatigue-heatmap",
            params={"persona_key": "normal_trainee", "offset_hours": invalid_offset},
        )
        assert invalid_resp.status_code == 422

    # 5. Zero database writes across all simulation requests
    counts_after = _snapshot_db_counts()
    assert counts_after == counts_before

    # 6. Rest day & completed day return preview_applied=False with zero fatigue delta
    with get_session_factory()() as db:
        normal_user = db.scalar(select(User).where(User.persona_key == "normal_trainee"))
        assert normal_user is not None
        today_plan = db.scalar(
            select(WorkoutPlan).where(
                WorkoutPlan.user_id == normal_user.id,
                WorkoutPlan.plan_date == datetime.now(UTC).date(),
            )
        )
        assert today_plan is not None
        today_plan.status = "rest"
        today_plan.exercises = []
        db.commit()

    rest_resp = api_client.get(
        "/api/v1/dashboard/fatigue-heatmap",
        params={"persona_key": "normal_trainee", "offset_hours": 0, "preview_today_plan": True},
    )
    assert rest_resp.status_code == 200
    rest_data = rest_resp.json()
    assert rest_data["preview_today_plan"] is True
    assert rest_data["preview_applied"] is False
    assert rest_data["readiness_delta"] == 0.0
    assert all(m["fatigue_delta"] == 0.0 for m in rest_data["muscles"])
