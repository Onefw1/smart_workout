from fastapi.testclient import TestClient


def test_trends_alerts_differ_across_personas(api_client: TestClient) -> None:
    """AC-11-2 & AC-01-1: Dual-track 4+2 trends and persona-isolated overtraining alerts."""
    over_resp = api_client.get(
        "/api/v1/analytics/trends",
        params={"persona_key": "overtrained_alert"},
    )
    assert over_resp.status_code == 200
    over_data = over_resp.json()

    assert over_data["persona_key"] == "overtrained_alert"
    assert len(over_data["history_weeks"]) == 4
    assert len(over_data["forecast_weeks"]) == 2
    assert [w["week_label"] for w in over_data["history_weeks"]] == ["W-3", "W-2", "W-1", "W0"]
    assert [w["week_label"] for w in over_data["forecast_weeks"]] == ["W+1", "W+2"]
    assert all(w["is_forecast"] is False for w in over_data["history_weeks"])
    assert all(w["is_forecast"] is True for w in over_data["forecast_weeks"])
    assert over_data["acwr_7d_28d"] > 1.35
    assert over_data["quality_score_2w_delta"] <= -8.0
    assert any(
        alert["alert_type"] == "overtraining" and alert["severity"] == "critical"
        for alert in over_data["risk_alerts"]
    )

    norm_resp = api_client.get(
        "/api/v1/analytics/trends",
        params={"persona_key": "normal_trainee"},
    )
    assert norm_resp.status_code == 200
    norm_data = norm_resp.json()

    assert norm_data["persona_key"] == "normal_trainee"
    assert len(norm_data["history_weeks"]) == 4
    assert len(norm_data["forecast_weeks"]) == 2
    assert norm_data["acwr_7d_28d"] <= 1.35
    assert norm_data["risk_alerts"] == []

    # Determinism check on repeated API requests
    norm_resp_repeat = api_client.get(
        "/api/v1/analytics/trends",
        params={"persona_key": "normal_trainee"},
    )
    assert norm_resp_repeat.status_code == 200
    assert norm_resp_repeat.json()["forecast_weeks"] == norm_data["forecast_weeks"]

    # Invalid persona_key rejected with 422
    bad_resp = api_client.get(
        "/api/v1/analytics/trends",
        params={"persona_key": "unknown_persona"},
    )
    assert bad_resp.status_code == 422
    assert bad_resp.json()["error"]["code"] == "VALIDATION_ERROR"


def test_weekly_plan_sync_and_audit_logs_descending(api_client: TestClient) -> None:
    """AC-12-1: Adopting an adapted plan syncs 7-day weekly plan and prepends audit log."""
    before_logs_resp = api_client.get(
        "/api/v1/analytics/audit-logs",
        params={"persona_key": "normal_trainee"},
    )
    assert before_logs_resp.status_code == 200
    before_total = before_logs_resp.json()["total"]
    assert before_total >= 2

    adapt_resp = api_client.post(
        "/api/v1/plans/adapt",
        json={
            "persona_key": "normal_trainee",
            "constraints": ["time_15min", "knee_discomfort"],
            "custom_note": "AC-12-1 同步测试",
        },
    )
    assert adapt_resp.status_code == 200
    revision_id = adapt_resp.json()["revision_id"]

    adopt_resp = api_client.post(
        f"/api/v1/plans/revisions/{revision_id}/adopt",
        json={"persona_key": "normal_trainee"},
    )
    assert adopt_resp.status_code == 200
    updated_plan = adopt_resp.json()["updated_plan"]
    assert updated_plan["status"] == "adjusted"

    # Weekly plan reflects 7 days and the adjusted day entry
    weekly_resp = api_client.get(
        "/api/v1/plans/weekly",
        params={"persona_key": "normal_trainee"},
    )
    assert weekly_resp.status_code == 200
    weekly_data = weekly_resp.json()
    assert len(weekly_data["days"]) == 7
    matched = [d for d in weekly_data["days"] if d["plan_date"] == updated_plan["plan_date"]]
    assert len(matched) == 1
    assert matched[0]["status"] == "adjusted"
    assert matched[0]["estimated_duration_min"] <= 15

    # Audit logs strictly descending by adopted_at, with newest revision first
    after_logs_resp = api_client.get(
        "/api/v1/analytics/audit-logs",
        params={"persona_key": "normal_trainee"},
    )
    assert after_logs_resp.status_code == 200
    after_logs = after_logs_resp.json()
    assert after_logs["total"] == before_total + 1

    items = after_logs["items"]
    assert items[0]["revision_id"] == revision_id
    assert items[0]["status"] == "adopted"
    assert items[0]["orchestration_source"] in ("llm", "rule_fallback")
    assert items[0]["before_plan"]["exercises"]
    assert items[0]["after_plan"]["exercises"]
    assert items[0]["reasoning_tags"]
    assert "readiness_score" in items[0]["physiological_snapshot"]

    adopted_timestamps = [item["adopted_at"] for item in items]
    assert adopted_timestamps == sorted(adopted_timestamps, reverse=True)
