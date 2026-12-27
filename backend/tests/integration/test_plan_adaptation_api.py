import asyncio
import json
from collections.abc import Awaitable, Callable
from time import perf_counter
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.engines.plan_rules import EXERCISE_CATALOG
from app.main import create_app
from app.schemas.enums import MuscleGroupKey, PlanExerciseCode
from app.services.dependencies import get_llm_client
from app.services.llm_client import OpenAICompatibleLLMClient


def _make_mock_client_override(
    handler: Callable[[httpx.Request], Awaitable[httpx.Response]],
    *,
    api_key: str = "test-mock-api-key",
    timeout_seconds: float = 3.0,
) -> Callable[[], OpenAICompatibleLLMClient]:
    settings = Settings(
        llm_enabled=True,
        llm_api_key=api_key,
        llm_base_url="https://mock-llm.local/v1",
        llm_model="mock-coach-v1",
        llm_timeout_seconds=timeout_seconds,
    )
    transport = httpx.MockTransport(handler)

    def _factory() -> OpenAICompatibleLLMClient:
        return OpenAICompatibleLLMClient(settings=settings, transport=transport)

    return _factory


def _openai_envelope(content_obj: dict[str, Any] | str) -> httpx.Response:
    content = content_obj if isinstance(content_obj, str) else json.dumps(content_obj)
    return httpx.Response(
        status_code=200,
        json={"choices": [{"message": {"role": "assistant", "content": content}}]},
    )


def test_llm_normal_response_orchestrates_plan_and_diff(isolated_db_url: str) -> None:
    """Mock LLM normal HTTP 200 returns orchestration_source=llm, is_fallback=False, valid Diff."""
    _ = isolated_db_url
    valid_proposal = {
        "title": "护膝安全智能编排课表",
        "explanation": (
            "检测到膝盖微痛约束，已将高膝压下肢动作替换为仰卧臀桥并保留上肢推力与核心训练。"
        ),
        "reasoning_tags": ["[膝盖微痛保护]", "[低膝压替换]", "[大模型编排]"],
        "exercises": [
            {
                "exercise_code": "glute_bridge",
                "sets": 3,
                "reps": 15,
                "duration_sec": 0,
                "estimated_min": 8,
                "reason_tag": "[膝盖微痛保护]",
                "reason_detail": "以仰卧臀桥替代深蹲，维持臀部募集同时显著降低膝关节压力。",
            },
            {
                "exercise_code": "pushup",
                "sets": 4,
                "reps": 12,
                "duration_sec": 0,
                "estimated_min": 9,
                "reason_tag": "[计划保持]",
                "reason_detail": "上肢肌群状态良好，按原计划执行标准俯卧撑。",
            },
            {
                "exercise_code": "plank",
                "sets": 3,
                "reps": 0,
                "duration_sec": 45,
                "estimated_min": 7,
                "reason_tag": "[核心稳定]",
                "reason_detail": "平板支撑无膝压负担，保持核心抗伸展刺激。",
            },
        ],
    }

    async def _handler(_request: httpx.Request) -> httpx.Response:
        return _openai_envelope(valid_proposal)

    app = create_app()
    app.dependency_overrides[get_llm_client] = _make_mock_client_override(_handler)

    with TestClient(app) as client:
        resp = client.post(
            "/api/v1/plans/adapt",
            json={
                "persona_key": "normal_trainee",
                "constraints": ["knee_discomfort"],
                "custom_note": "右膝前侧微酸",
            },
        )
        assert resp.status_code == 200
        data = resp.json()

        assert data["status"] == "proposed"
        assert data["orchestration_source"] == "llm"
        assert data["is_fallback"] is False
        assert data["fallback_reason"] is None
        assert data["guardrail_triggered"] is False
        assert data["guardrail_notes"] == []
        assert data["after_plan"]["title"] == "护膝安全智能编排课表"
        assert all(ex["knee_load"] != "high" for ex in data["after_plan"]["exercises"])
        assert len(data["diff_items"]) >= 3
        assert len(data["reasoning_tags"]) >= 2
        assert data["physiological_snapshot"]["readiness_level"] == "optimal"


@pytest.mark.parametrize(
    ("scenario", "expected_reason"),
    [
        ("http_500", "http_error"),
        ("timeout_5s", "timeout"),
        ("invalid_json", "invalid_json"),
        ("invalid_schema", "schema_validation_failed"),
    ],
)
def test_llm_fault_injection_4_scenarios_fallback_under_3_2s(
    isolated_db_url: str,
    scenario: str,
    expected_reason: str,
) -> None:
    """AC-03-2 & NFR-02: 4 LLM fault modes fall back seamlessly to rule engine in <= 3.2s."""
    _ = isolated_db_url

    async def _fault_handler(_request: httpx.Request) -> httpx.Response:
        if scenario == "http_500":
            return httpx.Response(status_code=500, json={"error": "upstream failure"})
        if scenario == "timeout_5s":
            await asyncio.sleep(5.0)
            return httpx.Response(status_code=200, json={})
        if scenario == "invalid_json":
            return httpx.Response(
                status_code=200,
                content=b'{"plan": [invalid',
                headers={"content-type": "application/json"},
            )
        # invalid_schema: syntactically valid JSON missing required fields
        return _openai_envelope({"title": "test"})

    app = create_app()
    app.dependency_overrides[get_llm_client] = _make_mock_client_override(
        _fault_handler,
        timeout_seconds=3.0,
    )

    with TestClient(app) as client:
        start = perf_counter()
        resp = client.post(
            "/api/v1/plans/adapt",
            json={
                "persona_key": "normal_trainee",
                "constraints": ["knee_discomfort"],
            },
        )
        elapsed = perf_counter() - start

        assert resp.status_code == 200
        assert elapsed <= 3.2, f"Scenario {scenario} took {elapsed:.2f}s (> 3.2s SLA)"

        body = resp.json()
        assert body["orchestration_source"] == "rule_fallback"
        assert body["is_fallback"] is True
        assert body["fallback_reason"] == expected_reason
        assert body["status"] == "proposed"
        assert body["revision_id"] >= 1
        assert len(body["diff_items"]) >= 1
        assert len(body["reasoning_tags"]) >= 2
        assert "[规则引擎兜底]" in body["reasoning_tags"]
        assert "[膝盖微痛保护]" in body["reasoning_tags"]
        assert all(ex["knee_load"] != "high" for ex in body["after_plan"]["exercises"])


def test_missing_api_key_falls_back_cleanly(api_client: TestClient) -> None:
    """Missing LLM_API_KEY seamlessly uses rule_fallback with api_key_missing."""
    resp = api_client.post(
        "/api/v1/plans/adapt",
        json={
            "persona_key": "normal_trainee",
            "constraints": ["time_15min"],
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["orchestration_source"] == "rule_fallback"
    assert body["is_fallback"] is True
    assert body["fallback_reason"] == "api_key_missing"
    assert body["after_plan"]["estimated_duration_min"] <= 15
    assert "[15分钟压缩]" in body["reasoning_tags"]


def test_guardrail_blocks_red_zone_llm_hallucination(isolated_db_url: str) -> None:
    """AC-03-3: Guardrail intercepts red-zone high-load squat hallucinated by LLM."""
    _ = isolated_db_url

    hallucinated_payload = {
        "title": "强化下肢深蹲计划",
        "explanation": "继续执行高容量自重深蹲与核心支撑以维持腿部力量水平。",
        "reasoning_tags": ["[下肢力量]", "[大模型编排]"],
        "exercises": [
            {
                "exercise_code": "squat",
                "sets": 5,
                "reps": 15,
                "duration_sec": 0,
                "estimated_min": 12,
                "reason_tag": "[下肢强化]",
                "reason_detail": "高容量深蹲继续刺激下肢股四头肌。",
            },
            {
                "exercise_code": "plank",
                "sets": 3,
                "reps": 0,
                "duration_sec": 45,
                "estimated_min": 7,
                "reason_tag": "[核心稳定]",
                "reason_detail": "维持核心张力。",
            },
        ],
    }

    async def _fast_hallucination(_request: httpx.Request) -> httpx.Response:
        await asyncio.sleep(0.05)
        return _openai_envelope(hallucinated_payload)

    app = create_app()
    app.dependency_overrides[get_llm_client] = _make_mock_client_override(_fast_hallucination)

    with TestClient(app) as client:
        resp = client.post(
            "/api/v1/plans/adapt",
            json={
                "persona_key": "overtrained_alert",
                "constraints": ["poor_sleep"],
            },
        )
        assert resp.status_code == 200
        data = resp.json()

        assert data["guardrail_triggered"] is True
        assert len(data["guardrail_notes"]) >= 1
        assert "[安全护栏修正]" in data["reasoning_tags"]
        assert any("红区" in tag for tag in data["reasoning_tags"])

        red_keys = {
            MuscleGroupKey(m["muscle_key"])
            for m in data["physiological_snapshot"]["red_muscles"]
        }
        assert MuscleGroupKey.QUADS in red_keys

        # Zero high-load exercises targeting red-zone muscles survive
        for ex in data["after_plan"]["exercises"]:
            code = PlanExerciseCode(ex["exercise_code"])
            spec = EXERCISE_CATALOG[code]
            if spec.intensity_tier != "recovery":
                assert not any(m in red_keys for m in spec.primary_muscles)


def test_adopt_revision_updates_plan_and_writes_audit_log(api_client: TestClient) -> None:
    """AC-04-1 & AC-12-1: Adopting revision persists updated plan, syncs weekly, & logs audit."""
    audit_before = api_client.get(
        "/api/v1/analytics/audit-logs",
        params={"persona_key": "normal_trainee"},
    ).json()
    count_before = audit_before["total"]

    adapt_resp = api_client.post(
        "/api/v1/plans/adapt",
        json={
            "persona_key": "normal_trainee",
            "constraints": ["time_15min"],
            "custom_note": "晚间仅剩 15 分钟",
        },
    )
    assert adapt_resp.status_code == 200
    draft = adapt_resp.json()
    revision_id = draft["revision_id"]
    assert draft["status"] == "proposed"
    assert draft["after_plan"]["estimated_duration_min"] <= 15

    # Before adoption, audit log count is unchanged
    audit_mid = api_client.get(
        "/api/v1/analytics/audit-logs",
        params={"persona_key": "normal_trainee"},
    ).json()
    assert audit_mid["total"] == count_before

    # Adopt the revision
    adopt_resp = api_client.post(
        f"/api/v1/plans/revisions/{revision_id}/adopt",
        json={"persona_key": "normal_trainee"},
    )
    assert adopt_resp.status_code == 200
    adopted = adopt_resp.json()
    assert adopted["revision_id"] == revision_id
    assert adopted["status"] == "adopted"
    assert adopted["updated_plan"]["status"] == "adjusted"
    assert adopted["updated_plan"]["estimated_duration_min"] <= 15

    # Dashboard overview today_plan reflects adopted plan
    overview = api_client.get(
        "/api/v1/dashboard/overview",
        params={"persona_key": "normal_trainee"},
    ).json()
    assert overview["today_plan"]["status"] == "adjusted"
    assert overview["today_plan"]["title"] == draft["after_plan"]["title"]
    assert overview["today_plan"]["estimated_duration_min"] == (
        draft["after_plan"]["estimated_duration_min"]
    )

    # Weekly plan returns 7 days with today synchronized as adjusted
    weekly_resp = api_client.get(
        "/api/v1/plans/weekly",
        params={"persona_key": "normal_trainee"},
    )
    assert weekly_resp.status_code == 200
    weekly = weekly_resp.json()
    assert len(weekly["days"]) == 7
    matching_days = [d for d in weekly["days"] if d["plan_date"] == draft["plan_date"]]
    assert len(matching_days) == 1
    assert matching_days[0]["status"] == "adjusted"
    assert matching_days[0]["estimated_duration_min"] <= 15

    # Audit logs increased by exactly 1 and ordered strictly descending by adopted_at
    audit_after = api_client.get(
        "/api/v1/analytics/audit-logs",
        params={"persona_key": "normal_trainee"},
    ).json()
    assert audit_after["total"] == count_before + 1
    latest_log = audit_after["items"][0]
    assert latest_log["revision_id"] == revision_id
    assert latest_log["status"] == "adopted"
    assert latest_log["orchestration_source"] == draft["orchestration_source"]
    assert latest_log["is_fallback"] == draft["is_fallback"]
    assert latest_log["before_plan"] == draft["before_plan"]
    assert latest_log["after_plan"] == draft["after_plan"]
    assert latest_log["reasoning_tags"] == draft["reasoning_tags"]
    assert latest_log["physiological_snapshot"]["readiness_score"] > 0

    timestamps = [item["adopted_at"] for item in audit_after["items"]]
    assert timestamps == sorted(timestamps, reverse=True)

    # Immutability check: re-adopting or discarding an adopted revision returns 409
    re_adopt = api_client.post(
        f"/api/v1/plans/revisions/{revision_id}/adopt",
        json={"persona_key": "normal_trainee"},
    )
    assert re_adopt.status_code == 409
    assert re_adopt.json()["error"]["code"] == "REVISION_STATE_CONFLICT"


def test_discard_revision_has_zero_side_effect(api_client: TestClient) -> None:
    """AC-04-2: Discarding a proposed revision leaves today's plan & audit logs untouched."""
    before_overview = api_client.get(
        "/api/v1/dashboard/overview",
        params={"persona_key": "normal_trainee"},
    ).json()
    before_audit = api_client.get(
        "/api/v1/analytics/audit-logs",
        params={"persona_key": "normal_trainee"},
    ).json()

    adapt_resp = api_client.post(
        "/api/v1/plans/adapt",
        json={
            "persona_key": "normal_trainee",
            "constraints": ["knee_discomfort"],
        },
    )
    assert adapt_resp.status_code == 200
    revision_id = adapt_resp.json()["revision_id"]

    discard_resp = api_client.post(
        f"/api/v1/plans/revisions/{revision_id}/discard",
        json={"persona_key": "normal_trainee"},
    )
    assert discard_resp.status_code == 200
    assert discard_resp.json() == {"revision_id": revision_id, "status": "discarded"}

    after_overview = api_client.get(
        "/api/v1/dashboard/overview",
        params={"persona_key": "normal_trainee"},
    ).json()
    after_audit = api_client.get(
        "/api/v1/analytics/audit-logs",
        params={"persona_key": "normal_trainee"},
    ).json()

    assert after_overview["today_plan"] == before_overview["today_plan"]
    assert after_audit["total"] == before_audit["total"]

    # Adopting a discarded revision must fail with 409
    conflict_resp = api_client.post(
        f"/api/v1/plans/revisions/{revision_id}/adopt",
        json={"persona_key": "normal_trainee"},
    )
    assert conflict_resp.status_code == 409
    assert conflict_resp.json()["error"]["code"] == "REVISION_STATE_CONFLICT"
