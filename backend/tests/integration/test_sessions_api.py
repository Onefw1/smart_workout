import base64
from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi.testclient import TestClient

from app.core.database import get_session_factory
from app.engines.session_diagnosis import MAX_SNAPSHOT_BYTES
from app.repositories.sandbox_repository import SandboxRepository


def _make_jpeg_data_url(byte_size: int = 1024) -> str:
    raw = b"\xff\xd8\xff\xe0" + b"A" * max(1, byte_size - 4)
    encoded = base64.b64encode(raw).decode("ascii")
    return f"data:image/jpeg;base64,{encoded}"


def _build_squat_rep(
    rep_index: int,
    *,
    score: float = 91.0,
    duration_ms: int = 2100,
    eccentric_ms: int = 1050,
    min_knee_deg: float = 89.0,
    max_lean_deg: float = 26.0,
    knee_ankle_ratio: float = 0.94,
    error_codes: list[str] | None = None,
    snapshot_data_url: str | None = None,
) -> dict[str, Any]:
    codes = error_codes or []
    return {
        "rep_index": rep_index,
        "quality_score": score,
        "duration_ms": duration_ms,
        "eccentric_ms": eccentric_ms,
        "min_primary_angle_deg": min_knee_deg,
        "max_trunk_lean_deg": max_lean_deg,
        "min_body_line_angle_deg": None,
        "min_knee_ankle_ratio": knee_ankle_ratio,
        "error_codes": codes,
        "angle_deviations": [
            {
                "metric_key": "min_knee_angle",
                "joint_name": "最小膝关节角",
                "measured_deg": min_knee_deg,
                "target_range": "<= 105°",
                "delta_deg": round(max(0.0, min_knee_deg - 105.0), 1),
                "unit": "deg",
                "is_error": "SQUAT_INSUFFICIENT_DEPTH" in codes,
            },
            {
                "metric_key": "max_trunk_lean",
                "joint_name": "最大躯干前倾角",
                "measured_deg": max_lean_deg,
                "target_range": "<= 45°",
                "delta_deg": round(max(0.0, max_lean_deg - 45.0), 1),
                "unit": "deg",
                "is_error": "SQUAT_EXCESSIVE_LEAN" in codes,
            },
        ],
        "snapshot_data_url": snapshot_data_url,
    }


def _sum_recent_muscle_fatigue(persona_key: str, muscle_key: str) -> float:
    now = datetime.now(UTC)
    with get_session_factory()() as db:
        repo = SandboxRepository(db)
        user = repo.get_user_by_persona_key(persona_key)
        assert user is not None
        logs = repo.list_recent_fatigue_logs(user_id=user.id, now=now, window_hours=72)
        return sum(
            float(log.initial_fatigue_delta)
            for log in logs
            if log.muscle_key == muscle_key
        )


def test_create_session_persists_snapshots_and_increases_fatigue(
    api_client: TestClient,
) -> None:
    """AC-08-1: Archiving 10 squat reps + 3 compressed snapshots persists review & adds fatigue."""
    quads_before = _sum_recent_muscle_fatigue("normal_trainee", "quads")
    glutes_before = _sum_recent_muscle_fatigue("normal_trainee", "glutes")

    ended_at = datetime.now(UTC) - timedelta(seconds=1)
    started_at = ended_at - timedelta(seconds=24)

    reps = []
    for i in range(1, 11):
        if i in (6, 7, 8):
            reps.append(
                _build_squat_rep(
                    i,
                    score=71.0 - (i - 6) * 3.0,
                    duration_ms=2450,
                    min_knee_deg=118.0,
                    max_lean_deg=49.0,
                    error_codes=["SQUAT_INSUFFICIENT_DEPTH", "SQUAT_EXCESSIVE_LEAN"],
                    snapshot_data_url=_make_jpeg_data_url(2048),
                )
            )
        else:
            reps.append(_build_squat_rep(i))

    create_resp = api_client.post(
        "/api/v1/sessions",
        json={
            "persona_key": "normal_trainee",
            "workout_plan_id": None,
            "exercise_code": "squat",
            "input_source": "sandbox_video",
            "started_at": started_at.isoformat(),
            "ended_at": ended_at.isoformat(),
            "total_duration_ms": 24000,
            "reps": reps,
        },
    )
    assert create_resp.status_code == 201
    created = create_resp.json()
    session_id = created["session_id"]

    assert created["persona_key"] == "normal_trainee"
    assert created["exercise_code"] == "squat"
    assert created["exercise_name"] == "自重深蹲"
    assert created["valid_reps"] == 10
    assert created["inflection_rep_index"] == 6
    assert created["inflection_reason"] == "consecutive_score_drop"
    assert created["inflection_message"] == "力竭拐点 Rep #6"
    assert created["overall_score"] > 0
    assert created["weakness_summary"]
    assert created["next_set_advice"]
    assert len(created["reps"]) == 10

    # Read back via GET /api/v1/sessions/{session_id}
    detail_resp = api_client.get(
        f"/api/v1/sessions/{session_id}",
        params={"persona_key": "normal_trainee"},
    )
    assert detail_resp.status_code == 200
    detail = detail_resp.json()
    assert detail["session_id"] == session_id
    assert len(detail["reps"]) == 10
    snapshots = [r for r in detail["reps"] if r["has_snapshot"]]
    assert len(snapshots) == 3
    for snap_rep in snapshots:
        assert snap_rep["snapshot_data_url"].startswith("data:image/jpeg;base64,")
        assert 0 < snap_rep["snapshot_size_bytes"] <= MAX_SNAPSHOT_BYTES
        assert len(snap_rep["error_explanations"]) == 2

    # Verify list endpoint returns the newest session first
    list_resp = api_client.get("/api/v1/sessions", params={"persona_key": "normal_trainee"})
    assert list_resp.status_code == 200
    list_data = list_resp.json()
    assert list_data["items"][0]["session_id"] == session_id
    assert list_data["items"][0]["snapshot_count"] == 3
    assert list_data["items"][0]["anomaly_count"] == 3

    # Verify quads & glutes 72h fatigue strictly increased
    quads_after = _sum_recent_muscle_fatigue("normal_trainee", "quads")
    glutes_after = _sum_recent_muscle_fatigue("normal_trainee", "glutes")
    assert quads_after > quads_before
    assert glutes_after > glutes_before


def test_reject_over_5_snapshots_or_over_150kb(api_client: TestClient) -> None:
    """AC-08-2: Enforce <= 5 snapshots/session, <= 150 KB/image, and vision-only exercise codes."""
    ended_at = datetime.now(UTC) - timedelta(seconds=1)
    started_at = ended_at - timedelta(seconds=18)

    # 1. 6 snapshots -> HTTP 422 SNAPSHOT_LIMIT_EXCEEDED
    six_snap_reps = [
        _build_squat_rep(
            i,
            score=70.0,
            min_knee_deg=118.0,
            error_codes=["SQUAT_INSUFFICIENT_DEPTH"],
            snapshot_data_url=_make_jpeg_data_url(1024),
        )
        for i in range(1, 7)
    ]
    resp_too_many = api_client.post(
        "/api/v1/sessions",
        json={
            "persona_key": "normal_trainee",
            "exercise_code": "squat",
            "input_source": "camera",
            "started_at": started_at.isoformat(),
            "ended_at": ended_at.isoformat(),
            "total_duration_ms": 18000,
            "reps": six_snap_reps,
        },
    )
    assert resp_too_many.status_code == 422
    assert resp_too_many.json()["error"]["code"] == "SNAPSHOT_LIMIT_EXCEEDED"

    # 2. Single snapshot > 150 KB -> HTTP 422 SNAPSHOT_LIMIT_EXCEEDED
    oversized_reps = [
        _build_squat_rep(
            1,
            score=72.0,
            min_knee_deg=120.0,
            error_codes=["SQUAT_INSUFFICIENT_DEPTH"],
            snapshot_data_url=_make_jpeg_data_url(MAX_SNAPSHOT_BYTES + 256),
        )
    ]
    resp_oversized = api_client.post(
        "/api/v1/sessions",
        json={
            "persona_key": "normal_trainee",
            "exercise_code": "squat",
            "input_source": "sandbox_video",
            "started_at": started_at.isoformat(),
            "ended_at": ended_at.isoformat(),
            "total_duration_ms": 3000,
            "reps": oversized_reps,
        },
    )
    assert resp_oversized.status_code == 422
    assert resp_oversized.json()["error"]["code"] == "SNAPSHOT_LIMIT_EXCEEDED"

    # 3. Non-vision exercise code (plank) -> HTTP 422 UNSUPPORTED_EXERCISE_FOR_VISION
    resp_unsupported = api_client.post(
        "/api/v1/sessions",
        json={
            "persona_key": "normal_trainee",
            "exercise_code": "plank",
            "input_source": "camera",
            "started_at": started_at.isoformat(),
            "ended_at": ended_at.isoformat(),
            "total_duration_ms": 3000,
            "reps": [_build_squat_rep(1)],
        },
    )
    assert resp_unsupported.status_code == 422
    assert resp_unsupported.json()["error"]["code"] == "UNSUPPORTED_EXERCISE_FOR_VISION"


def test_session_review_with_and_without_snapshot_reps(api_client: TestClient) -> None:
    """AC-10-2: Anomalous reps with and without snapshots both return full angle deviations."""
    ended_at = datetime.now(UTC) - timedelta(seconds=1)
    started_at = ended_at - timedelta(seconds=20)

    # 5 anomalous reps WITH snapshot + 6th anomalous rep WITHOUT snapshot (quota exceeded on client)
    reps = [
        _build_squat_rep(
            i,
            score=73.0,
            min_knee_deg=116.0,
            error_codes=["SQUAT_INSUFFICIENT_DEPTH"],
            snapshot_data_url=_make_jpeg_data_url(1536) if i <= 5 else None,
        )
        for i in range(1, 7)
    ]

    create_resp = api_client.post(
        "/api/v1/sessions",
        json={
            "persona_key": "normal_trainee",
            "exercise_code": "squat",
            "input_source": "sandbox_video",
            "started_at": started_at.isoformat(),
            "ended_at": ended_at.isoformat(),
            "total_duration_ms": 20000,
            "reps": reps,
        },
    )
    assert create_resp.status_code == 201
    session_id = create_resp.json()["session_id"]

    detail_resp = api_client.get(
        f"/api/v1/sessions/{session_id}",
        params={"persona_key": "normal_trainee"},
    )
    assert detail_resp.status_code == 200
    detail = detail_resp.json()

    rep_with_snap = detail["reps"][0]
    assert rep_with_snap["is_anomalous"] is True
    assert rep_with_snap["has_snapshot"] is True
    assert rep_with_snap["snapshot_data_url"] is not None
    assert len(rep_with_snap["angle_deviations"]) == 2
    assert rep_with_snap["angle_deviations"][0]["joint_name"] == "最小膝关节角"
    assert rep_with_snap["angle_deviations"][0]["delta_deg"] == 11.0

    rep_without_snap = detail["reps"][5]
    assert rep_without_snap["is_anomalous"] is True
    assert rep_without_snap["has_snapshot"] is False
    assert rep_without_snap["snapshot_data_url"] is None
    assert len(rep_without_snap["angle_deviations"]) == 2
    assert len(rep_without_snap["error_explanations"]) == 1

    # Persona isolation: overtrained_alert cannot access normal_trainee's session
    cross_resp = api_client.get(
        f"/api/v1/sessions/{session_id}",
        params={"persona_key": "overtrained_alert"},
    )
    assert cross_resp.status_code == 404
    assert cross_resp.json()["error"]["code"] == "RESOURCE_NOT_FOUND"


def test_create_sessions_for_4_new_exercises_and_update_heatmap_fatigue(
    api_client: TestClient,
) -> None:
    """Verify submit -> review -> 72h heatmap fatigue closure for all 4 new exercises."""
    cases = [
        (
            "bicep_curl",
            "哑铃弯举",
            ["shoulders", "upper_back"],
            "BICEP_CURL_INSUFFICIENT_RANGE",
            82.0,
            "min_elbow_angle",
            "弯举顶峰最小肘角",
            "<= 60°",
            22.0,
        ),
        (
            "shoulder_press",
            "过头推举",
            ["shoulders", "triceps"],
            "SHOULDER_PRESS_INCOMPLETE_LOCKOUT",
            142.0,
            "max_elbow_lockout_angle",
            "顶峰锁定肘关节角",
            ">= 160°",
            -18.0,
        ),
        (
            "lunge",
            "弓箭步蹲",
            ["quads", "glutes"],
            "LUNGE_INSUFFICIENT_DEPTH",
            122.0,
            "min_knee_angle",
            "前侧最小膝关节角",
            "<= 105°",
            17.0,
        ),
        (
            "glute_bridge",
            "仰卧臀桥",
            ["glutes", "hamstrings"],
            "GLUTE_BRIDGE_INCOMPLETE_EXTENSION",
            152.0,
            "max_hip_extension_angle",
            "顶峰伸髋最大角",
            ">= 165°",
            -13.0,
        ),
    ]

    for (
        exercise_code,
        expected_name,
        target_muscles,
        err_code,
        extremum_deg,
        metric_key,
        joint_name,
        target_range,
        delta_deg,
    ) in cases:
        heatmap_before = api_client.get(
            "/api/v1/dashboard/fatigue-heatmap",
            params={"persona_key": "normal_trainee"},
        )
        assert heatmap_before.status_code == 200
        before_scores = {
            m["muscle_key"]: m["fatigue_score"] for m in heatmap_before.json()["muscles"]
        }

        ended_at = datetime.now(UTC) - timedelta(seconds=1)
        started_at = ended_at - timedelta(seconds=18)
        reps = [
            {
                "rep_index": i,
                "quality_score": 92.0 if i < 6 else 72.0,
                "duration_ms": 2100,
                "eccentric_ms": 950,
                "min_primary_angle_deg": extremum_deg,
                "max_trunk_lean_deg": 14.0 if exercise_code != "glute_bridge" else None,
                "min_body_line_angle_deg": None,
                "min_knee_ankle_ratio": None,
                "error_codes": [] if i < 6 else [err_code],
                "angle_deviations": [
                    {
                        "metric_key": metric_key,
                        "joint_name": joint_name,
                        "measured_deg": extremum_deg,
                        "target_range": target_range,
                        "delta_deg": 0.0 if i < 6 else delta_deg,
                        "unit": "deg",
                        "is_error": i >= 6,
                    }
                ],
                "snapshot_data_url": _make_jpeg_data_url(1024) if i == 6 else None,
            }
            for i in range(1, 7)
        ]

        create_resp = api_client.post(
            "/api/v1/sessions",
            json={
                "persona_key": "normal_trainee",
                "workout_plan_id": None,
                "exercise_code": exercise_code,
                "input_source": "sandbox_video",
                "started_at": started_at.isoformat(),
                "ended_at": ended_at.isoformat(),
                "total_duration_ms": 18000,
                "reps": reps,
            },
        )
        assert create_resp.status_code == 201, create_resp.text
        created = create_resp.json()
        assert created["exercise_code"] == exercise_code
        assert created["exercise_name"] == expected_name
        assert created["error_summary"][err_code] == 1

        detail_resp = api_client.get(
            f"/api/v1/sessions/{created['session_id']}",
            params={"persona_key": "normal_trainee"},
        )
        assert detail_resp.status_code == 200
        detail = detail_resp.json()
        anomalous_rep = detail["reps"][5]
        assert anomalous_rep["is_anomalous"] is True
        assert anomalous_rep["has_snapshot"] is True
        assert anomalous_rep["error_explanations"][0]["error_code"] == err_code

        heatmap_after = api_client.get(
            "/api/v1/dashboard/fatigue-heatmap",
            params={"persona_key": "normal_trainee"},
        )
        assert heatmap_after.status_code == 200
        after_scores = {
            m["muscle_key"]: m["fatigue_score"] for m in heatmap_after.json()["muscles"]
        }
        for muscle in target_muscles:
            assert after_scores[muscle] > before_scores[muscle], (
                f"Expected {exercise_code} to increase {muscle} fatigue "
                f"({before_scores[muscle]} -> {after_scores[muscle]})"
            )


def test_rpe_calibration_heatmap_delta_and_out_of_range_422(api_client: TestClient) -> None:
    """AC-08-4: High RPE (10) produces strictly higher 72h heatmap fatigue delta than low RPE (2);
    out-of-range RPE (0 or 11) returns HTTP 422."""
    # 1. Verify out-of-range rpe_score (0 and 11) are rejected with 422
    ended_at = datetime.now(UTC) - timedelta(seconds=1)
    started_at = ended_at - timedelta(seconds=15)
    for bad_rpe in (0, 11):
        resp_bad = api_client.post(
            "/api/v1/sessions",
            json={
                "persona_key": "normal_trainee",
                "exercise_code": "squat",
                "input_source": "sandbox_video",
                "started_at": started_at.isoformat(),
                "ended_at": ended_at.isoformat(),
                "total_duration_ms": 15000,
                "rpe_score": bad_rpe,
                "reps": [_build_squat_rep(1)],
            },
        )
        assert resp_bad.status_code == 422

    def _run_identical_set_and_measure_delta(rpe_value: int | None) -> tuple[float, dict[str, Any]]:
        reset_resp = api_client.post(
            "/api/v1/sandbox/reset",
            json={"persona_key": "normal_trainee"},
        )
        assert reset_resp.status_code == 200

        before_hm = api_client.get(
            "/api/v1/dashboard/fatigue-heatmap",
            params={"persona_key": "normal_trainee"},
        ).json()
        quads_before = {m["muscle_key"]: m["fatigue_score"] for m in before_hm["muscles"]}["quads"]

        now_end = datetime.now(UTC) - timedelta(seconds=1)
        now_start = now_end - timedelta(seconds=20)
        payload: dict[str, Any] = {
            "persona_key": "normal_trainee",
            "workout_plan_id": None,
            "exercise_code": "squat",
            "input_source": "sandbox_video",
            "started_at": now_start.isoformat(),
            "ended_at": now_end.isoformat(),
            "total_duration_ms": 20000,
            "reps": [_build_squat_rep(i, score=90.0) for i in range(1, 9)],
        }
        if rpe_value is not None:
            payload["rpe_score"] = rpe_value

        create_resp = api_client.post("/api/v1/sessions", json=payload)
        assert create_resp.status_code == 201, create_resp.text
        created = create_resp.json()

        after_hm = api_client.get(
            "/api/v1/dashboard/fatigue-heatmap",
            params={"persona_key": "normal_trainee"},
        ).json()
        quads_after = {m["muscle_key"]: m["fatigue_score"] for m in after_hm["muscles"]}["quads"]
        return round(quads_after - quads_before, 4), created

    # 2. Backward-compatible call without rpe_score -> rpe_score=None, factor=1.0
    delta_none, created_none = _run_identical_set_and_measure_delta(None)
    assert created_none["rpe_score"] is None
    assert created_none["rpe_calibration_factor"] == 1.0

    # 3. Low RPE (2) -> factor 0.76
    delta_low, created_low = _run_identical_set_and_measure_delta(2)
    assert created_low["rpe_score"] == 2
    assert created_low["rpe_calibration_factor"] == 0.76

    # 4. High RPE (10) -> factor 1.24
    delta_high, created_high = _run_identical_set_and_measure_delta(10)
    assert created_high["rpe_score"] == 10
    assert created_high["rpe_calibration_factor"] == 1.24

    # High RPE fatigue increment strictly greater than neutral and low RPE
    assert delta_high > delta_none > delta_low > 0

    # 5. GET /api/v1/sessions and GET /api/v1/sessions/{id} expose rpe_score & calibration factor
    list_resp = api_client.get("/api/v1/sessions", params={"persona_key": "normal_trainee"})
    assert list_resp.status_code == 200
    newest_item = list_resp.json()["items"][0]
    assert newest_item["session_id"] == created_high["session_id"]
    assert newest_item["rpe_score"] == 10
    assert newest_item["rpe_calibration_factor"] == 1.24

    detail_resp = api_client.get(
        f"/api/v1/sessions/{created_high['session_id']}",
        params={"persona_key": "normal_trainee"},
    )
    assert detail_resp.status_code == 200
    detail = detail_resp.json()
    assert detail["rpe_score"] == 10
    assert detail["rpe_calibration_factor"] == 1.24
