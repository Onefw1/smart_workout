from datetime import UTC, datetime

from fastapi.testclient import TestClient
from sqlalchemy import select

from app.core.database import get_session_factory
from app.models import MuscleFatigueLog, TrainingSession, User


def test_health_endpoint_reports_ok_and_rule_only_without_api_key(
    api_client: TestClient,
) -> None:
    """NFR-06: /health reports service health, DB connectivity, and rule_only when key is empty."""
    resp = api_client.get("/health")
    assert resp.status_code == 200
    body = resp.json()
    assert set(body.keys()) == {"status", "app_version", "database", "llm_mode", "timestamp"}
    assert body["status"] == "ok"
    assert body["app_version"] == "1.0.0"
    assert body["database"] == "ok"
    assert body["llm_mode"] == "rule_only"


def test_persona_switch_and_isolation(api_client: TestClient) -> None:
    """AC-01-1 (Slice 1 foundation): list personas, verify seeded profiles, and switch active."""
    list_resp = api_client.get("/api/v1/sandbox/personas")
    assert list_resp.status_code == 200
    data = list_resp.json()

    assert data["active_persona_key"] == "normal_trainee"
    assert len(data["personas"]) == 2
    by_key = {item["persona_key"]: item for item in data["personas"]}

    normal = by_key["normal_trainee"]
    assert normal["is_active"] is True
    assert 80.0 <= normal["readiness_score"] <= 90.0
    assert normal["readiness_level"] == "optimal"
    assert normal["red_muscle_count"] == 0

    overtrained = by_key["overtrained_alert"]
    assert overtrained["is_active"] is False
    assert overtrained["readiness_score"] <= 45.0
    assert overtrained["readiness_level"] == "overtrained"
    assert overtrained["red_muscle_count"] >= 2

    # Switch to overtrained_alert
    switch_resp = api_client.post(
        "/api/v1/sandbox/switch",
        json={"persona_key": "overtrained_alert"},
    )
    assert switch_resp.status_code == 200
    switched = switch_resp.json()
    assert switched["active_persona"]["persona_key"] == "overtrained_alert"
    assert switched["active_persona"]["is_active"] is True

    # Confirm active persona persisted
    after_list = api_client.get("/api/v1/sandbox/personas").json()
    assert after_list["active_persona_key"] == "overtrained_alert"
    after_by_key = {item["persona_key"]: item for item in after_list["personas"]}
    assert after_by_key["overtrained_alert"]["is_active"] is True
    assert after_by_key["normal_trainee"]["is_active"] is False

    # Invalid persona yields unified ErrorResponse envelope
    invalid_resp = api_client.post(
        "/api/v1/sandbox/switch",
        json={"persona_key": "unknown_user"},
    )
    assert invalid_resp.status_code == 422
    err = invalid_resp.json()["error"]
    assert err["code"] == "VALIDATION_ERROR"
    assert err["request_id"].startswith("req_")


def test_sandbox_reset_restores_seed_snapshot(api_client: TestClient) -> None:
    """AC-01-2: Resetting a persona restores its seed snapshot within 1000ms safely."""
    initial_personas = {
        p["persona_key"]: p for p in api_client.get("/api/v1/sandbox/personas").json()["personas"]
    }
    initial_readiness = initial_personas["normal_trainee"]["readiness_score"]

    # Mutate normal_trainee with an extra session and heavy fatigue spike
    now = datetime.now(UTC)
    with get_session_factory()() as db:
        normal_user = db.scalar(select(User).where(User.persona_key == "normal_trainee"))
        overtrained_user = db.scalar(select(User).where(User.persona_key == "overtrained_alert"))
        assert normal_user is not None and overtrained_user is not None

        initial_sessions = len(
            list(
                db.scalars(
                    select(TrainingSession).where(TrainingSession.user_id == normal_user.id)
                ).all()
            )
        )
        overtrained_sessions_before = len(
            list(
                db.scalars(
                    select(TrainingSession).where(TrainingSession.user_id == overtrained_user.id)
                ).all()
            )
        )

        db.add(
            TrainingSession(
                user_id=normal_user.id,
                workout_plan_id=None,
                exercise_code="squat",
                exercise_name="自重深蹲",
                input_source="sandbox_video",
                started_at=now,
                ended_at=now,
                total_duration_ms=15000,
                valid_reps=10,
                overall_score=85.0,
                baseline_score=86.0,
                baseline_duration_ms=1500.0,
                inflection_rep_index=None,
                inflection_reason=None,
                session_load_score=25.0,
                error_summary={},
                weakness_summary="demo",
                next_set_advice="demo",
                created_at=now,
            )
        )
        db.add(
            MuscleFatigueLog(
                user_id=normal_user.id,
                session_id=None,
                muscle_key="quads",
                exercise_code="squat",
                stimulus_source="测试过载",
                role="primary",
                raw_volume=100.0,
                muscle_weight=0.75,
                initial_fatigue_delta=75.0,
                recorded_at=now,
            )
        )
        db.commit()

    mutated = {
        p["persona_key"]: p for p in api_client.get("/api/v1/sandbox/personas").json()["personas"]
    }
    assert mutated["normal_trainee"]["red_muscle_count"] >= 1
    assert mutated["normal_trainee"]["readiness_score"] < initial_readiness

    reset_resp = api_client.post(
        "/api/v1/sandbox/reset",
        json={"persona_key": "normal_trainee"},
    )
    assert reset_resp.status_code == 200
    reset_body = reset_resp.json()
    assert reset_body["persona_key"] == "normal_trainee"
    assert reset_body["elapsed_ms"] <= 1000
    assert reset_body["restored_session_count"] == initial_sessions
    assert reset_body["restored_audit_log_count"] == 2
    assert 80.0 <= reset_body["restored_readiness_score"] <= 90.0

    # Verify other persona was untouched
    with get_session_factory()() as db:
        overtrained_user = db.scalar(select(User).where(User.persona_key == "overtrained_alert"))
        assert overtrained_user is not None
        overtrained_sessions_after = len(
            list(
                db.scalars(
                    select(TrainingSession).where(TrainingSession.user_id == overtrained_user.id)
                ).all()
            )
        )
        assert overtrained_sessions_after == overtrained_sessions_before
