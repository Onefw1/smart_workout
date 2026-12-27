import asyncio
import json
from datetime import UTC, datetime
from time import perf_counter
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.core.config import Settings
from app.core.database import get_session_factory
from app.main import create_app
from app.models.user import User
from app.models.workout_plan import WorkoutPlan
from app.schemas.plans import WeeklyPlanGenerateResponse
from app.services.dependencies import get_llm_client, get_xhs_collector
from app.services.llm_client import OpenAICompatibleLLMClient
from app.services.xhs_collector import XhsCollector

BOCHA_ENDPOINT = "https://api.bochaai.com/v1/web-search"
TAVILY_ENDPOINT = "https://api.tavily.com/search"
PUBLIC_TEST_IP = "93.184.216.34"


def _public_resolver(_host: str) -> list[str]:
    return [PUBLIC_TEST_IP]


def _valid_ssr_html(title: str, desc: str) -> str:
    state = {
        "user": None,
        "note": {
            "noteDetailMap": {
                "note-1": {
                    "note": {
                        "title": title,
                        "desc": desc,
                        "tagList": [{"name": "居家健身"}, {"name": "周计划"}],
                    }
                }
            }
        },
    }
    return (
        "<html><head><title>小红书</title></head><body><script>"
        f"window.__INITIAL_STATE__ = {json.dumps(state, ensure_ascii=False)};"
        "</script></body></html>"
    )


def _valid_weekly_synthesis() -> dict[str, Any]:
    titles = [
        "下肢复合力量训练",
        "上肢推拉循环",
        "核心稳定强化",
        "臀腿代谢激活",
        "全身复合循环",
        "肩臂与核心巩固",
        "主动休息恢复日",
    ]
    days = []
    for dow, title in enumerate(titles, start=1):
        if dow == 7:
            days.append({"day_of_week": dow, "title": title, "is_rest": True, "exercises": []})
            continue
        days.append(
            {
                "day_of_week": dow,
                "title": title,
                "is_rest": False,
                "exercises": [
                    {
                        "raw_name": "徒手深蹲",
                        "sets": 3,
                        "reps": 12,
                        "duration_sec": 0,
                        "estimated_min": 8,
                    },
                    {
                        "raw_name": "标准俯卧撑",
                        "sets": 3,
                        "reps": 10,
                        "duration_sec": 0,
                        "estimated_min": 7,
                    },
                ],
            }
        )
    return {
        "split_summary": "基于小红书攻略采用上下肢分化与核心稳定交替的 7 天训练安排。",
        "key_takeaways": ["大肌群复合动作优先", "隔日交替给肌群留足恢复窗口"],
        "pitfalls": ["避免连续两天高容量练腿", "切忌动作变形仍盲目堆次数"],
        "exercise_alignments": [],
        "days": days,
    }


def _openai_envelope(payload: object | str) -> httpx.Response:
    content = payload if isinstance(payload, str) else json.dumps(payload, ensure_ascii=False)
    return httpx.Response(
        status_code=200,
        json={"choices": [{"message": {"role": "assistant", "content": content}}]},
    )


def _collector_settings(
    *,
    provider: str = "none",
    api_key: str = "",
) -> Settings:
    return Settings(
        _env_file=None,
        search_provider=provider,
        search_api_key=api_key,
        xhs_fetch_timeout_seconds=4.0,
    )


def _llm_settings(*, timeout: float = 8.0) -> Settings:
    return Settings(
        _env_file=None,
        llm_enabled=True,
        llm_api_key="mock-weekly-llm-key",
        llm_base_url="https://mock-llm.local/v1",
        llm_model="mock-weekly-model",
        weekly_llm_timeout_seconds=timeout,
        llm_timeout_seconds=3.0,
    )


def _make_mock_app(
    *,
    collector_settings: Settings,
    collector_handler: Any,
    llm_handler: Any | None = None,
    llm_settings: Settings | None = None,
):
    app = create_app()
    collector = XhsCollector(
        settings=collector_settings,
        transport=httpx.MockTransport(collector_handler),
        resolver=_public_resolver,
    )
    app.dependency_overrides[get_xhs_collector] = lambda: collector
    if llm_handler is not None:
        llm_client = OpenAICompatibleLLMClient(
            settings=llm_settings or _llm_settings(),
            transport=httpx.MockTransport(llm_handler),
        )
        app.dependency_overrides[get_llm_client] = lambda: llm_client
    return app


def _bocha_search_response(url: str, title: str, snippet: str) -> httpx.Response:
    return httpx.Response(
        status_code=200,
        json={
            "code": 200,
            "data": {
                "webPages": {
                    "value": [
                        {
                            "name": title,
                            "url": url,
                            "snippet": snippet,
                        }
                    ]
                }
            },
        },
    )


def _assert_complete_weekly_response(data: dict[str, Any]) -> None:
    WeeklyPlanGenerateResponse.model_validate(data)
    assert len(data["pipeline_stages"]) == 4
    assert [stage["stage_key"] for stage in data["pipeline_stages"]] == [
        "discover",
        "ssr_parse",
        "llm_synthesize",
        "align_guardrail",
    ]
    assert len(data["source_guides"]) >= 1
    assert len(data["before_week"]) == 7
    assert len(data["after_week"]) == 7
    assert len(data["day_diffs"]) == 7
    assert isinstance(data["extracted_insights"]["split_summary"], str)
    assert "search_query" in data["extracted_insights"]


def test_ac_14_2_scene1_mock_search_live_ssr_and_valid_llm(isolated_db_url: str) -> None:
    """AC-14-2 scene 1: live SSR note + valid LLM => xhs_ssr_live & orchestration_source=llm."""
    _ = isolated_db_url
    ssr_html = _valid_ssr_html(
        "居家不伤膝燃脂 4 分化周计划",
        "周一徒手深蹲与平板支撑，周三标准俯卧撑，周五仰卧臀桥与鸟狗式，全程护膝减脂。",
    )

    async def collector_handler(request: httpx.Request) -> httpx.Response:
        if request.method == "POST" and request.url.path == "/v1/web-search":
            return _bocha_search_response(
                "https://www.xiaohongshu.com/explore/live001",
                "居家不伤膝燃脂 4 分化周计划",
                "膝盖友好型居家燃脂攻略，包含徒手深蹲、俯卧撑与臀桥安排。",
            )
        if request.method == "GET":
            return httpx.Response(
                200,
                text=ssr_html,
                headers={"content-type": "text/html; charset=utf-8"},
            )
        return httpx.Response(404)

    async def llm_handler(_request: httpx.Request) -> httpx.Response:
        return _openai_envelope(_valid_weekly_synthesis())

    app = _make_mock_app(
        collector_settings=_collector_settings(provider="bocha", api_key="mock-key"),
        collector_handler=collector_handler,
        llm_handler=llm_handler,
    )
    with TestClient(app) as client:
        resp = client.post(
            "/api/v1/plans/generate-weekly",
            json={
                "persona_key": "normal_trainee",
                "custom_goal_input": "减肥塑形与膝盖友好",
                "enable_online_search": True,
            },
        )
    assert resp.status_code == 200
    data = resp.json()
    _assert_complete_weekly_response(data)
    assert data["orchestration_source"] == "llm"
    assert data["is_fallback"] is False
    assert data["fallback_reason"] is None
    source_types = {guide["source_type"] for guide in data["source_guides"]}
    assert "xhs_ssr_live" in source_types
    live_guides = [g for g in data["source_guides"] if g["source_type"] == "xhs_ssr_live"]
    assert live_guides[0]["url"] == "https://www.xiaohongshu.com/explore/live001"
    assert "徒手深蹲" in live_guides[0]["excerpt"]
    assert data["pipeline_stages"][0]["status"] == "ok"
    assert data["pipeline_stages"][1]["status"] == "ok"
    assert data["pipeline_stages"][2]["status"] == "ok"
    assert len(data["extracted_insights"]["exercise_alignments"]) >= 1


def test_ac_14_2_scene2_ssr_login_wall_falls_back_to_search_snippet(
    isolated_db_url: str,
) -> None:
    """AC-14-2 scene 2: SSR 403/login wall => search_snippet fallback with no retry bypass."""
    _ = isolated_db_url
    ssr_request_count = 0

    async def collector_handler(request: httpx.Request) -> httpx.Response:
        nonlocal ssr_request_count
        if request.method == "POST" and request.url.path == "/v1/web-search":
            return _bocha_search_response(
                "https://www.xiaohongshu.com/explore/blocked001",
                "膝盖友好居家燃脂笔记",
                "摘要片段：膝盖不适也可做的低冲击居家燃脂循环，含臀桥与核心支撑。",
            )
        if request.method == "GET":
            ssr_request_count += 1
            return httpx.Response(
                403,
                text=(
                    "<html><body><h1>403 Forbidden</h1>"
                    "<p>请先登录或完成安全验证</p></body></html>"
                ),
                headers={"content-type": "text/html; charset=utf-8"},
            )
        return httpx.Response(404)

    async def llm_handler(_request: httpx.Request) -> httpx.Response:
        return _openai_envelope(_valid_weekly_synthesis())

    app = _make_mock_app(
        collector_settings=_collector_settings(provider="bocha", api_key="mock-key"),
        collector_handler=collector_handler,
        llm_handler=llm_handler,
    )
    with TestClient(app) as client:
        resp = client.post(
            "/api/v1/plans/generate-weekly",
            json={
                "persona_key": "normal_trainee",
                "enable_online_search": True,
            },
        )
    assert resp.status_code == 200
    data = resp.json()
    _assert_complete_weekly_response(data)
    assert ssr_request_count == 1  # no retry or verification bypass attempts
    source_types = {guide["source_type"] for guide in data["source_guides"]}
    assert "search_snippet" in source_types
    assert "xhs_ssr_live" not in source_types
    snippet_guides = [g for g in data["source_guides"] if g["source_type"] == "search_snippet"]
    assert snippet_guides[0]["url"] == "https://www.xiaohongshu.com/explore/blocked001"
    assert "低冲击居家燃脂" in snippet_guides[0]["excerpt"]
    assert data["pipeline_stages"][1]["status"] == "degraded"


def test_ac_14_2_scene2b_ssr_200_login_wall_page_also_degrades(
    isolated_db_url: str,
) -> None:
    """AC-14-2 scene 2 variant: HTTP 200 login/captcha page is recognized and degraded."""
    _ = isolated_db_url

    async def collector_handler(request: httpx.Request) -> httpx.Response:
        if request.method == "POST" and request.url.path == "/v1/web-search":
            return _bocha_search_response(
                "https://www.xiaohongshu.com/explore/captcha001",
                "居家核心训练攻略",
                "摘要片段：居家核心训练可用平板支撑与臀桥替代高冲击动作。",
            )
        if request.method == "GET":
            return httpx.Response(
                200,
                text=(
                    "<html><body><div id='captcha'>"
                    "安全验证：请完成滑块验证后查看笔记</div></body></html>"
                ),
                headers={"content-type": "text/html; charset=utf-8"},
            )
        return httpx.Response(404)

    app = _make_mock_app(
        collector_settings=_collector_settings(provider="bocha", api_key="mock-key"),
        collector_handler=collector_handler,
        llm_handler=None,
    )
    with TestClient(app) as client:
        resp = client.post(
            "/api/v1/plans/generate-weekly",
            json={"persona_key": "normal_trainee", "enable_online_search": True},
        )
    assert resp.status_code == 200
    data = resp.json()
    _assert_complete_weekly_response(data)
    source_types = {guide["source_type"] for guide in data["source_guides"]}
    assert "search_snippet" in source_types
    assert "xhs_ssr_live" not in source_types
    assert data["pipeline_stages"][1]["status"] == "degraded"


def test_ac_14_2_scene3_no_search_key_uses_user_pasted_text(isolated_db_url: str) -> None:
    """AC-14-2 scene 3: SEARCH_PROVIDER none + pasted note text => user_pasted guide."""
    _ = isolated_db_url
    pasted_text = (
        "小红书爆款居家减脂攻略：\n"
        "每天 25 分钟徒手深蹲 4 组 × 12 次，配合标准俯卧撑与平板支撑；\n"
        "膝盖不适时改用仰卧臀桥与鸟狗式，每周练 4 天休息 3 天。"
    )

    async def collector_handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"data": {"webPages": {"value": []}}})

    app = _make_mock_app(
        collector_settings=_collector_settings(provider="none", api_key=""),
        collector_handler=collector_handler,
        llm_handler=None,
    )
    with TestClient(app) as client:
        resp = client.post(
            "/api/v1/plans/generate-weekly",
            json={
                "persona_key": "normal_trainee",
                "enable_online_search": True,
                "pasted_note_text": pasted_text,
            },
        )
    assert resp.status_code == 200
    data = resp.json()
    _assert_complete_weekly_response(data)
    source_guides = data["source_guides"]
    pasted = [g for g in source_guides if g["source_type"] == "user_pasted"]
    assert len(pasted) == 1
    assert pasted[0]["url"] is None
    assert "徒手深蹲" in pasted[0]["excerpt"]
    assert any("徒手深蹲" in point for point in pasted[0]["key_points"])
    assert data["orchestration_source"] == "rule_fallback"


@pytest.mark.parametrize(
    ("fault", "expected_reason"),
    [
        ("invalid_json", "invalid_json"),
        ("timeout", "timeout"),
        ("schema_validation_failed", "schema_validation_failed"),
    ],
)
def test_ac_14_2_scene4_llm_fault_degrades_to_curated_guides_and_rule_plan(
    isolated_db_url: str,
    fault: str,
    expected_reason: str,
) -> None:
    """AC-14-2 scene 4: no search key/paste + LLM fault => curated + rule fallback."""
    _ = isolated_db_url

    async def collector_handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"data": {"webPages": {"value": []}}})

    async def llm_handler(_request: httpx.Request) -> httpx.Response:
        if fault == "invalid_json":
            return httpx.Response(
                status_code=200,
                content=b'{"days": [invalid',
                headers={"content-type": "application/json"},
            )
        if fault == "timeout":
            await asyncio.sleep(10.0)
            return _openai_envelope(_valid_weekly_synthesis())
        return _openai_envelope({"title": "缺字段非法周计划"})

    app = _make_mock_app(
        collector_settings=_collector_settings(provider="none", api_key=""),
        collector_handler=collector_handler,
        llm_handler=llm_handler,
        llm_settings=_llm_settings(timeout=8.0),
    )
    with TestClient(app) as client:
        started = perf_counter()
        resp = client.post(
            "/api/v1/plans/generate-weekly",
            json={"persona_key": "normal_trainee", "enable_online_search": True},
        )
        elapsed = perf_counter() - started

    assert resp.status_code == 200
    data = resp.json()
    _assert_complete_weekly_response(data)
    assert data["orchestration_source"] == "rule_fallback"
    assert data["is_fallback"] is True
    assert data["fallback_reason"] == expected_reason
    assert all(
        guide["source_type"] == "curated_fallback" for guide in data["source_guides"]
    )
    assert len(data["source_guides"]) >= 2
    assert len(data["guardrail_notes"]) >= 0
    if fault == "timeout":
        assert elapsed <= 9.0, f"Weekly LLM timeout took {elapsed:.2f}s (> 9.0s)"


def test_tavily_provider_is_pluggable(isolated_db_url: str) -> None:
    """Pluggable Tavily search provider adapter parses Tavily results correctly."""
    _ = isolated_db_url
    ssr_html = _valid_ssr_html(
        "弹力带体态改善周计划",
        "弹力带划船配合鸟狗式与全身动态拉伸，改善圆肩驼背并保护下背。",
    )

    async def collector_handler(request: httpx.Request) -> httpx.Response:
        if request.method == "POST" and request.url.path == "/search":
            payload = json.loads(request.content.decode("utf-8"))
            assert payload["query"]
            return httpx.Response(
                status_code=200,
                json={
                    "results": [
                        {
                            "title": "弹力带体态改善周计划",
                            "url": "https://www.xiaohongshu.com/explore/tavily001",
                            "content": "弹力带划船配合鸟狗式与动态拉伸，改善圆肩驼背。",
                        }
                    ]
                },
            )
        return httpx.Response(
            200,
            text=ssr_html,
            headers={"content-type": "text/html; charset=utf-8"},
        )

    async def llm_handler(_request: httpx.Request) -> httpx.Response:
        return _openai_envelope(_valid_weekly_synthesis())

    app = _make_mock_app(
        collector_settings=_collector_settings(provider="tavily", api_key="mock-tavily-key"),
        collector_handler=collector_handler,
        llm_handler=llm_handler,
    )
    with TestClient(app) as client:
        resp = client.post(
            "/api/v1/plans/generate-weekly",
            json={
                "persona_key": "normal_trainee",
                "custom_goal_input": "改善圆肩驼背",
                "enable_online_search": True,
            },
        )
    assert resp.status_code == 200
    data = resp.json()
    _assert_complete_weekly_response(data)
    assert any(g["source_type"] == "xhs_ssr_live" for g in data["source_guides"])
    assert data["orchestration_source"] == "llm"


def test_ac_14_2_pasted_url_live_ssr_without_search_key(isolated_db_url: str) -> None:
    """FR-14: user-pasted public URL is fetched via standard GET even with no search key."""
    _ = isolated_db_url
    ssr_html = _valid_ssr_html(
        "用户粘贴链接的公开笔记",
        "周一标准俯卧撑与深蹲，周三臀桥与核心支撑，周五动态拉伸恢复。",
    )
    seen_cookies: list[str | None] = []

    async def collector_handler(request: httpx.Request) -> httpx.Response:
        seen_cookies.append(request.headers.get("cookie"))
        if request.method == "GET":
            return httpx.Response(
                200,
                text=ssr_html,
                headers={"content-type": "text/html; charset=utf-8"},
            )
        return httpx.Response(404)

    app = create_app()
    collector = XhsCollector(
        settings=Settings(
            _env_file=None,
            search_provider="none",
            search_api_key="",
            xhs_cookie="web_session=demo-cookie",
            xhs_fetch_timeout_seconds=4.0,
        ),
        transport=httpx.MockTransport(collector_handler),
        resolver=_public_resolver,
    )
    app.dependency_overrides[get_xhs_collector] = lambda: collector
    with TestClient(app) as client:
        resp = client.post(
            "/api/v1/plans/generate-weekly",
            json={
                "persona_key": "normal_trainee",
                "enable_online_search": False,
                "pasted_note_urls": [
                    "https://www.xiaohongshu.com/explore/pasted001"
                ],
            },
        )
    assert resp.status_code == 200
    data = resp.json()
    _assert_complete_weekly_response(data)
    live_guides = [
        guide for guide in data["source_guides"] if guide["source_type"] == "xhs_ssr_live"
    ]
    assert len(live_guides) == 1
    assert live_guides[0]["url"] == "https://www.xiaohongshu.com/explore/pasted001"
    assert seen_cookies == ["web_session=demo-cookie"]
    assert data["pipeline_stages"][0]["status"] == "ok"
    assert data["pipeline_stages"][1]["status"] == "ok"


def test_ac_14_5_blocked_pasted_url_degrades_to_http_200_without_network_request(
    isolated_db_url: str,
) -> None:
    """AC-14-5: non-whitelisted pasted URL is never fetched; API still returns HTTP 200."""
    _ = isolated_db_url
    requests_seen: list[str] = []

    async def collector_handler(request: httpx.Request) -> httpx.Response:
        requests_seen.append(str(request.url))
        return httpx.Response(500)

    app = create_app()
    collector = XhsCollector(
        settings=Settings(
            _env_file=None,
            search_provider="none",
            search_api_key="",
            xhs_cookie="web_session=demo-cookie",
            xhs_fetch_timeout_seconds=4.0,
        ),
        transport=httpx.MockTransport(collector_handler),
        resolver=_public_resolver,
    )
    app.dependency_overrides[get_xhs_collector] = lambda: collector
    with TestClient(app) as client:
        resp = client.post(
            "/api/v1/plans/generate-weekly",
            json={
                "persona_key": "normal_trainee",
                "enable_online_search": False,
                "pasted_note_urls": [
                    "https://evil.example.com/steal-cookie",
                ],
            },
        )
    assert resp.status_code == 200
    data = resp.json()
    _assert_complete_weekly_response(data)
    assert requests_seen == []
    assert all(guide["source_type"] != "xhs_ssr_live" for guide in data["source_guides"])
    assert any(guide["source_type"] == "curated_fallback" for guide in data["source_guides"])
    assert data["pipeline_stages"][1]["status"] == "degraded"
    assert "host_not_allowed" in data["pipeline_stages"][1]["detail"]


def _ensure_at_least_two_completed_days() -> None:
    today = datetime.now(UTC).date()
    with get_session_factory()() as db:
        user = db.scalar(select(User).where(User.persona_key == "normal_trainee"))
        assert user is not None
        plans = list(
            db.scalars(
                select(WorkoutPlan)
                .where(WorkoutPlan.user_id == user.id)
                .order_by(WorkoutPlan.plan_date.asc())
            ).all()
        )
        completed_count = sum(1 for plan in plans if plan.status == "completed")
        if completed_count >= 2:
            return
        candidates = sorted(
            (plan for plan in plans if plan.plan_date != today and plan.status != "completed"),
            key=lambda plan: (0 if plan.exercises else 1, plan.plan_date),
        )
        for plan in candidates:
            if completed_count >= 2:
                break
            plan.status = "completed"
            completed_count += 1
        db.commit()


def test_ac_14_3_weekly_proposal_discard_zero_side_effect_adopt_preserves_completed(
    api_client: TestClient,
) -> None:
    """AC-14-3: discard has zero side effects; adopt preserves completed days & writes audit."""
    _ensure_at_least_two_completed_days()

    audit_before = api_client.get(
        "/api/v1/analytics/audit-logs",
        params={"persona_key": "normal_trainee"},
    ).json()
    audit_count_before = audit_before["total"]

    weekly_before = api_client.get(
        "/api/v1/plans/weekly",
        params={"persona_key": "normal_trainee"},
    ).json()
    completed_dates = [
        day["plan_date"] for day in weekly_before["days"] if day["status"] == "completed"
    ]
    assert len(completed_dates) >= 2

    # Scenario 1: generate then discard => zero changes to workout plans and audit logs
    gen1 = api_client.post(
        "/api/v1/plans/generate-weekly",
        json={"persona_key": "normal_trainee", "custom_goal_input": "减脂塑形"},
    )
    assert gen1.status_code == 200
    proposal1 = gen1.json()
    assert proposal1["status"] == "proposed"

    discard_resp = api_client.post(
        f"/api/v1/plans/weekly-proposals/{proposal1['proposal_id']}/discard",
        json={"persona_key": "normal_trainee"},
    )
    assert discard_resp.status_code == 200
    discard_data = discard_resp.json()
    assert discard_data["proposal_id"] == proposal1["proposal_id"]
    assert discard_data["status"] == "discarded"
    assert discard_data["message"]

    weekly_after_discard = api_client.get(
        "/api/v1/plans/weekly",
        params={"persona_key": "normal_trainee"},
    ).json()
    assert weekly_after_discard == weekly_before
    audit_after_discard = api_client.get(
        "/api/v1/analytics/audit-logs",
        params={"persona_key": "normal_trainee"},
    ).json()
    assert audit_after_discard["total"] == audit_count_before

    # Scenario 2: generate a new proposal and adopt it
    gen2 = api_client.post(
        "/api/v1/plans/generate-weekly",
        json={"persona_key": "normal_trainee", "custom_goal_input": "增肌塑形"},
    )
    assert gen2.status_code == 200
    proposal2 = gen2.json()
    assert proposal2["proposal_id"] != proposal1["proposal_id"]
    assert proposal2["status"] == "proposed"

    adopt_resp = api_client.post(
        f"/api/v1/plans/weekly-proposals/{proposal2['proposal_id']}/adopt",
        json={"persona_key": "normal_trainee"},
    )
    assert adopt_resp.status_code == 200
    adopted = adopt_resp.json()
    assert adopted["proposal_id"] == proposal2["proposal_id"]
    assert adopted["persona_key"] == "normal_trainee"
    assert adopted["status"] == "adopted"
    assert adopted["adopted_at"]
    assert adopted["preserved_completed_days"] == len(completed_dates)
    assert adopted["updated_days_count"] == 7 - len(completed_dates)
    assert adopted["audit_revision_id"] >= 1
    assert len(adopted["weekly_plan"]["days"]) == 7

    weekly_after_adopt = api_client.get(
        "/api/v1/plans/weekly",
        params={"persona_key": "normal_trainee"},
    ).json()
    assert weekly_after_adopt == adopted["weekly_plan"]
    before_by_date = {day["plan_date"]: day for day in weekly_before["days"]}
    after_by_date = {day["plan_date"]: day for day in weekly_after_adopt["days"]}
    proposal_after_by_date = {
        day["plan_date"]: day for day in proposal2["after_week"]
    }
    for plan_date in completed_dates:
        # Completed historical days are 100% preserved with zero changes
        assert after_by_date[plan_date] == before_by_date[plan_date]
    for plan_date, before_day in before_by_date.items():
        if before_day["status"] == "completed":
            continue
        # All non-completed days are atomically updated to the adopted draft
        assert after_by_date[plan_date] == proposal_after_by_date[plan_date]

    audit_after_adopt = api_client.get(
        "/api/v1/analytics/audit-logs",
        params={"persona_key": "normal_trainee"},
    ).json()
    assert audit_after_adopt["total"] == audit_count_before + 1
    latest = audit_after_adopt["items"][0]
    assert latest["revision_id"] == adopted["audit_revision_id"]
    assert latest["status"] == "adopted"
    assert "[整周计划生成]" in latest["reasoning_tags"]
    assert latest["before_plan"]["title"]
    assert latest["after_plan"]["title"]
    assert latest["physiological_snapshot"]["readiness_score"] >= 0

    # Scenario 3: re-adopting the already adopted proposal returns 409 conflict
    re_adopt = api_client.post(
        f"/api/v1/plans/weekly-proposals/{proposal2['proposal_id']}/adopt",
        json={"persona_key": "normal_trainee"},
    )
    assert re_adopt.status_code == 409
    assert re_adopt.json()["error"]["code"] == "REVISION_STATE_CONFLICT"

    # Discarding an already adopted proposal is also rejected with 409
    re_discard = api_client.post(
        f"/api/v1/plans/weekly-proposals/{proposal2['proposal_id']}/discard",
        json={"persona_key": "normal_trainee"},
    )
    assert re_discard.status_code == 409
    assert re_discard.json()["error"]["code"] == "REVISION_STATE_CONFLICT"
