import asyncio
import json
from collections.abc import Awaitable, Callable
from time import perf_counter
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app
from app.services.dependencies import get_llm_client
from app.services.llm_client import OpenAICompatibleLLMClient


def _make_mock_client_override(
    handler: Callable[[httpx.Request], Awaitable[httpx.Response]],
    *,
    coach_timeout_seconds: float = 3.9,
) -> Callable[[], OpenAICompatibleLLMClient]:
    settings = Settings(
        llm_enabled=True,
        llm_api_key="test-mock-api-key",
        llm_base_url="https://mock-llm.local/v1",
        llm_model="mock-coach-v1",
        llm_timeout_seconds=3.0,
        coach_llm_timeout_seconds=coach_timeout_seconds,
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


def test_coach_chat_without_api_key_falls_back_to_rule_engine(api_client: TestClient) -> None:
    resp = api_client.post(
        "/api/v1/coach/chat",
        json={
            "persona_key": "normal_trainee",
            "message": "分析我最近一次训练的代偿原因",
            "current_route": "/review",
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["persona_key"] == "normal_trainee"
    assert body["intent"] == "qa_diagnosis"
    assert body["orchestration_source"] == "rule_fallback"
    assert body["fallback_reason"] == "api_key_missing"
    assert body["latency_ms"] >= 0
    assert body["suggested_adapt"] is None
    assert "综合评分" in body["reply"]
    assert "不构成医疗诊断" in body["reply"]
    assert 2 <= len(body["follow_up_prompts"]) <= 3

    kinds = {item["kind"] for item in body["citations"]}
    assert {"readiness", "muscle_fatigue", "session_review", "analytics_risk",
            "profile_constraint"}.issubset(kinds)
    session_citation = next(
        item for item in body["citations"] if item["kind"] == "session_review"
    )
    assert session_citation["target_route"] == "/review"
    assert isinstance(session_citation["target_session_id"], int)


def test_coach_chat_mock_llm_success_uses_strict_json_and_trims_history(
    isolated_db_url: str,
) -> None:
    _ = isolated_db_url
    captured: list[dict[str, Any]] = []

    async def _handler(request: httpx.Request) -> httpx.Response:
        captured.append(json.loads(request.content))
        return _openai_envelope(
            {
                "reply": (
                    "根据近 4 周数据，你的 ACWR 为 1.87，已高于 1.35 过劳阈值，"
                    "建议立即减载并优先恢复睡眠。"
                ),
                "follow_up_prompts": [
                    "帮我把今天课表调成低冲击恢复",
                    "帮我看下红区肌群多久恢复",
                ],
            }
        )

    app = create_app()
    app.dependency_overrides[get_llm_client] = _make_mock_client_override(_handler)
    history = [
        {"role": "user" if idx % 2 == 0 else "assistant", "content": f"第 {idx} 轮历史"}
        for idx in range(8)
    ]
    with TestClient(app) as client:
        resp = client.post(
            "/api/v1/coach/chat",
            json={
                "persona_key": "overtrained_alert",
                "message": "我为什么触发了过劳预警？",
                "history": history,
                "current_route": "/analytics",
            },
        )
        assert resp.status_code == 200
        body = resp.json()
        assert body["intent"] == "trend_risk"
        assert body["orchestration_source"] == "llm"
        assert body["fallback_reason"] is None
        assert "1.87" in body["reply"]
        assert body["follow_up_prompts"] == [
            "帮我把今天课表调成低冲击恢复",
            "帮我看下红区肌群多久恢复",
        ]
        assert len(body["citations"]) >= 4

    assert len(captured) == 1
    request_body = captured[0]
    assert request_body["response_format"] == {"type": "json_object"}
    assert request_body["messages"][0]["role"] == "system"
    user_payload = json.loads(request_body["messages"][1]["content"])
    assert user_payload["intent"] == "trend_risk"
    assert user_payload["current_route"] == "/analytics"
    assert len(user_payload["history"]) == 6
    assert user_payload["history"][0]["content"] == "第 2 轮历史"
    assert user_payload["context"]["persona_key"] == "overtrained_alert"


@pytest.mark.parametrize(
    ("scenario", "expected_reason"),
    [
        ("timeout", "timeout"),
        ("invalid_json", "invalid_json"),
        ("invalid_schema", "schema_validation_failed"),
    ],
)
def test_coach_chat_llm_faults_degrade_gracefully_within_sla(
    isolated_db_url: str,
    scenario: str,
    expected_reason: str,
) -> None:
    _ = isolated_db_url

    async def _fault_handler(_request: httpx.Request) -> httpx.Response:
        if scenario == "timeout":
            await asyncio.sleep(1.2)
            return _openai_envelope(
                {"reply": "超时后不应使用的回复", "follow_up_prompts": ["追问一", "追问二"]}
            )
        if scenario == "invalid_json":
            return _openai_envelope("{not valid json")
        return _openai_envelope({"reply": "缺少追问字段"})

    app = create_app()
    app.dependency_overrides[get_llm_client] = _make_mock_client_override(
        _fault_handler,
        coach_timeout_seconds=0.2,
    )
    with TestClient(app) as client:
        start = perf_counter()
        resp = client.post(
            "/api/v1/coach/chat",
            json={
                "persona_key": "overtrained_alert",
                "message": "我现在的疲劳恢复得怎么样？",
            },
        )
        elapsed = perf_counter() - start
        assert resp.status_code == 200
        assert elapsed <= 4.5
        body = resp.json()
        assert body["intent"] == "fatigue_recovery"
        assert body["orchestration_source"] == "rule_fallback"
        assert body["fallback_reason"] == expected_reason
        assert "综合准备度" in body["reply"]
        assert "红区" in body["reply"]
        assert 2 <= len(body["follow_up_prompts"]) <= 3


def test_coach_natural_language_plan_adapt_and_adopt_audit_flow(
    api_client: TestClient,
) -> None:
    audit_before = api_client.get(
        "/api/v1/analytics/audit-logs",
        params={"persona_key": "normal_trainee"},
    ).json()
    count_before = audit_before["total"]

    resp = api_client.post(
        "/api/v1/coach/chat",
        json={
            "persona_key": "normal_trainee",
            "message": "今天只有 15 分钟帮我压缩课表",
            "current_route": "/",
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["intent"] == "plan_adapt_request"
    assert body["suggested_adapt"] is not None
    suggestion = body["suggested_adapt"]
    assert suggestion["detected_constraints"] == ["time_15min"]
    assert "15 分钟" in suggestion["custom_note"]
    proposal = suggestion["proposal"]
    assert proposal is not None
    assert proposal["status"] == "proposed"
    assert proposal["after_plan"]["estimated_duration_min"] <= 15
    assert proposal["orchestration_source"] == "rule_fallback"
    assert "[15分钟压缩]" in proposal["reasoning_tags"]
    assert "15" in body["reply"]
    assert "对比卡片" in body["reply"]

    # Before adoption the audit log and today's plan stay unchanged.
    audit_mid = api_client.get(
        "/api/v1/analytics/audit-logs",
        params={"persona_key": "normal_trainee"},
    ).json()
    assert audit_mid["total"] == count_before

    revision_id = proposal["revision_id"]
    adopt_resp = api_client.post(
        f"/api/v1/plans/revisions/{revision_id}/adopt",
        json={"persona_key": "normal_trainee"},
    )
    assert adopt_resp.status_code == 200
    adopted = adopt_resp.json()
    assert adopted["status"] == "adopted"
    assert adopted["updated_plan"]["status"] == "adjusted"
    assert adopted["updated_plan"]["estimated_duration_min"] <= 15

    audit_after = api_client.get(
        "/api/v1/analytics/audit-logs",
        params={"persona_key": "normal_trainee"},
    ).json()
    assert audit_after["total"] == count_before + 1
    latest_log = audit_after["items"][0]
    assert latest_log["revision_id"] == revision_id
    assert "time_15min" in latest_log["constraints"]
    assert latest_log["status"] == "adopted"

    # Other persona remains completely isolated from the adopted revision and audit log.
    other_audit = api_client.get(
        "/api/v1/analytics/audit-logs",
        params={"persona_key": "overtrained_alert"},
    ).json()
    assert all(item["revision_id"] != revision_id for item in other_audit["items"])


def test_coach_persona_data_isolation(api_client: TestClient) -> None:
    normal_overview = api_client.get(
        "/api/v1/dashboard/overview",
        params={"persona_key": "normal_trainee"},
    ).json()
    overtrained_overview = api_client.get(
        "/api/v1/dashboard/overview",
        params={"persona_key": "overtrained_alert"},
    ).json()

    normal_resp = api_client.post(
        "/api/v1/coach/chat",
        json={"persona_key": "normal_trainee", "message": "我现在的疲劳恢复得怎么样？"},
    )
    overtrained_resp = api_client.post(
        "/api/v1/coach/chat",
        json={"persona_key": "overtrained_alert", "message": "我现在的疲劳恢复得怎么样？"},
    )
    assert normal_resp.status_code == 200
    assert overtrained_resp.status_code == 200
    normal_body = normal_resp.json()
    overtrained_body = overtrained_resp.json()

    assert normal_body["persona_key"] == "normal_trainee"
    assert overtrained_body["persona_key"] == "overtrained_alert"
    assert normal_body["reply"] != overtrained_body["reply"]
    normal_score = f"{normal_overview['readiness_score']:.1f}"
    overtrained_score = f"{overtrained_overview['readiness_score']:.1f}"
    assert normal_score in normal_body["reply"]
    assert overtrained_score in overtrained_body["reply"]
    assert overtrained_score not in normal_body["reply"]

    normal_readiness = next(
        item for item in normal_body["citations"] if item["kind"] == "readiness"
    )
    assert normal_score in normal_readiness["value"]
    overtrained_readiness = next(
        item for item in overtrained_body["citations"] if item["kind"] == "readiness"
    )
    assert overtrained_score in overtrained_readiness["value"]
    assert "红区 3 个" in overtrained_body["reply"]
    assert "红区 0 个" in normal_body["reply"]
    assert any(
        item["kind"] == "analytics_risk" and "过劳" in item["label"]
        for item in overtrained_body["citations"]
    )


def test_coach_request_validation(api_client: TestClient) -> None:
    for bad_message in ("", "   "):
        resp = api_client.post(
            "/api/v1/coach/chat",
            json={"persona_key": "normal_trainee", "message": bad_message},
        )
        assert resp.status_code == 422
        assert resp.json()["error"]["code"] == "VALIDATION_ERROR"

    too_long = api_client.post(
        "/api/v1/coach/chat",
        json={"persona_key": "normal_trainee", "message": "练" * 501},
    )
    assert too_long.status_code == 422
    assert too_long.json()["error"]["code"] == "VALIDATION_ERROR"

    missing = api_client.post(
        "/api/v1/coach/chat",
        json={"persona_key": "ghost_persona", "message": "你好"},
    )
    assert missing.status_code == 422

    not_found = api_client.post(
        "/api/v1/coach/chat",
        json={"persona_key": "normal_trainee", "message": "你好", "history": [
            {"role": "system", "content": "非法角色"}
        ]},
    )
    assert not_found.status_code == 422
