"""Security unit tests for XhsCollector outbound fetching (FR-14 / AC-14-5).

All tests are offline: DNS resolution is injected via ``resolver`` and HTTP I/O
uses ``httpx.MockTransport``. No real network or database is touched.
"""

from __future__ import annotations

import json
from collections.abc import Callable
from typing import Any

import httpx
import pytest

from app.core.config import Settings
from app.engines.weekly_planner import UserProfileInput
from app.schemas.enums import (
    EquipmentKey,
    FitnessLevel,
    GuideSourceType,
    PipelineStageStatus,
    PrimaryGoal,
    ProfileGender,
)
from app.services.xhs_collector import (
    MAX_CANDIDATE_URLS,
    MAX_RESPONSE_BYTES,
    XhsCollector,
)

PUBLIC_IP = "93.184.216.34"


def _settings(**overrides: Any) -> Settings:
    values: dict[str, Any] = {
        "search_provider": "none",
        "search_api_key": "",
        "xhs_fetch_timeout_seconds": 4.0,
        "xhs_cookie": "",
    }
    values.update(overrides)
    return Settings(_env_file=None, **values)


def _profile() -> UserProfileInput:
    return UserProfileInput(
        display_name="安全测试训练者",
        gender=ProfileGender.MALE,
        age=28,
        height_cm=175.0,
        weight_kg=70.0,
        fitness_level=FitnessLevel.INTERMEDIATE,
        primary_goal=PrimaryGoal.FAT_LOSS,
        custom_goal_note=None,
        weekly_training_days=4,
        session_duration_min=30,
        available_equipment=(EquipmentKey.BODYWEIGHT,),
        chronic_injuries=(),
    )


def _ssr_html(title: str = "公开笔记", desc: str | None = None) -> str:
    text = desc or (
        "周一徒手深蹲与标准俯卧撑各 3 组，周三仰卧臀桥与平板支撑，"
        "周五动态拉伸恢复，每周训练 4 天并保证充足睡眠。"
    )
    state = {
        "user": None,
        "note": {
            "noteDetailMap": {
                "note-1": {
                    "note": {
                        "title": title,
                        "desc": text,
                        "tagList": [{"name": "居家健身"}],
                    }
                }
            }
        },
    }
    return (
        "<html><body><script>"
        f"window.__INITIAL_STATE__ = {json.dumps(state, ensure_ascii=False)};"
        "</script></body></html>"
    )


def _bocha_payload(items: list[dict[str, str]]) -> dict[str, Any]:
    return {
        "code": 200,
        "data": {
            "webPages": {
                "value": [
                    {
                        "name": item["title"],
                        "url": item["url"],
                        "snippet": item["snippet"],
                    }
                    for item in items
                ]
            }
        },
    }


def _resolver_for(
    mapping: dict[str, list[str]],
    default: list[str] | None = None,
) -> Callable[[str], list[str]]:
    def _resolve(host: str) -> list[str]:
        if host in mapping:
            return mapping[host]
        return default or [PUBLIC_IP]

    return _resolve


@pytest.mark.asyncio
async def test_public_xiaohongshu_ssr_succeeds_and_receives_cookie() -> None:
    seen: list[tuple[str, str | None]] = []

    async def handler(request: httpx.Request) -> httpx.Response:
        seen.append((str(request.url), request.headers.get("cookie")))
        return httpx.Response(
            200,
            text=_ssr_html("小红书公开笔记"),
            headers={"content-type": "text/html; charset=utf-8"},
        )

    collector = XhsCollector(
        settings=_settings(xhs_cookie="web_session=demo-cookie"),
        transport=httpx.MockTransport(handler),
        resolver=_resolver_for({}),
    )
    result = await collector.collect_guides(
        _profile(),
        enable_online_search=False,
        pasted_note_urls=["https://www.xiaohongshu.com/explore/public001"],
    )

    assert result.ssr_stage.status == PipelineStageStatus.OK
    assert result.ssr_degraded_reason is None
    live = [g for g in result.source_guides if g.source_type == GuideSourceType.XHS_SSR_LIVE]
    assert len(live) == 1
    assert live[0].url == "https://www.xiaohongshu.com/explore/public001"
    assert seen == [("https://www.xiaohongshu.com/explore/public001", "web_session=demo-cookie")]


@pytest.mark.asyncio
async def test_pasted_share_copy_extracts_xhs_url_and_strips_extra_text() -> None:
    seen: list[str] = []

    async def handler(request: httpx.Request) -> httpx.Response:
        seen.append(str(request.url))
        return httpx.Response(
            200,
            text=_ssr_html("分享文案里的公开笔记"),
            headers={"content-type": "text/html; charset=utf-8"},
        )

    share_url = (
        "https://www.xiaohongshu.com/discovery/item/6afaeee9000000001603260d"
        "?source=webshare&xhsshare=pc_web&xsec_token=abc123=&xsec_source=pc_share"
    )
    share_text = f"43 【新手0基础健身房攻略|不请私教】 😆 g76PqaaykLp6eFz 😆 {share_url}"
    collector = XhsCollector(
        settings=_settings(xhs_cookie="web_session=demo-cookie"),
        transport=httpx.MockTransport(handler),
        resolver=_resolver_for({}),
    )

    result = await collector.collect_guides(
        _profile(),
        enable_online_search=False,
        pasted_note_urls=[share_text],
    )

    assert result.ssr_stage.status == PipelineStageStatus.OK
    assert seen == [share_url]
    live = [g for g in result.source_guides if g.source_type == GuideSourceType.XHS_SSR_LIVE]
    assert len(live) == 1
    assert live[0].url == share_url


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("url", "expected_reason"),
    [
        ("https://evil.example.com/explore/abc", "host_not_allowed"),
        ("https://notxiaohongshu.com/explore/abc", "host_not_allowed"),
        ("https://user:pass@www.xiaohongshu.com/explore/abc", "userinfo_not_allowed"),
        ("https://user@www.xiaohongshu.com/explore/abc", "userinfo_not_allowed"),
        ("http://www.xiaohongshu.com/explore/abc", "insecure_scheme"),
        ("ftp://www.xiaohongshu.com/explore/abc", "invalid_scheme"),
    ],
)
async def test_invalid_urls_rejected_before_network_request(
    url: str,
    expected_reason: str,
) -> None:
    calls: list[str] = []

    async def handler(request: httpx.Request) -> httpx.Response:
        calls.append(str(request.url))
        return httpx.Response(200, text=_ssr_html())

    collector = XhsCollector(
        settings=_settings(xhs_cookie="web_session=demo-cookie"),
        transport=httpx.MockTransport(handler),
        resolver=_resolver_for({}),
    )
    result = await collector.collect_guides(
        _profile(),
        enable_online_search=False,
        pasted_note_urls=[url],
    )

    assert calls == []
    assert result.ssr_stage.status == PipelineStageStatus.DEGRADED
    assert result.ssr_degraded_reason is not None
    assert expected_reason in result.ssr_degraded_reason
    assert expected_reason in result.ssr_stage.detail
    assert all(g.source_type != GuideSourceType.XHS_SSR_LIVE for g in result.source_guides)
    assert any(g.source_type == GuideSourceType.CURATED_FALLBACK for g in result.source_guides)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "ip",
    [
        "127.0.0.1",
        "10.0.0.5",
        "172.16.0.1",
        "172.31.255.254",
        "192.168.1.10",
        "169.254.169.254",
        "0.0.0.0",
        "100.64.0.1",
        "198.18.0.10",
        "::1",
        "::",
        "fc00::1",
        "fe80::1",
        "::ffff:127.0.0.1",
        "::ffff:10.0.0.5",
    ],
)
async def test_private_or_reserved_dns_results_are_blocked(ip: str) -> None:
    calls: list[str] = []

    async def handler(request: httpx.Request) -> httpx.Response:
        calls.append(str(request.url))
        return httpx.Response(200, text=_ssr_html())

    collector = XhsCollector(
        settings=_settings(xhs_cookie="web_session=demo-cookie"),
        transport=httpx.MockTransport(handler),
        resolver=lambda _host: [ip],
    )
    result = await collector.collect_guides(
        _profile(),
        enable_online_search=False,
        pasted_note_urls=["https://www.xiaohongshu.com/explore/internal001"],
    )

    assert calls == []
    assert result.ssr_stage.status == PipelineStageStatus.DEGRADED
    assert result.ssr_degraded_reason is not None
    assert "blocked_ip" in result.ssr_degraded_reason


@pytest.mark.asyncio
async def test_mixed_public_and_private_dns_answers_are_rejected() -> None:
    calls: list[str] = []

    async def handler(request: httpx.Request) -> httpx.Response:
        calls.append(str(request.url))
        return httpx.Response(200, text=_ssr_html())

    collector = XhsCollector(
        settings=_settings(),
        transport=httpx.MockTransport(handler),
        resolver=lambda _host: [PUBLIC_IP, "10.0.0.5"],
    )
    result = await collector.collect_guides(
        _profile(),
        enable_online_search=False,
        pasted_note_urls=["https://www.xiaohongshu.com/explore/mixed001"],
    )

    assert calls == []
    assert result.ssr_degraded_reason is not None
    assert "blocked_ip" in result.ssr_degraded_reason


@pytest.mark.asyncio
async def test_dns_resolution_failure_is_rejected_without_request() -> None:
    calls: list[str] = []

    async def handler(request: httpx.Request) -> httpx.Response:
        calls.append(str(request.url))
        return httpx.Response(200, text=_ssr_html())

    def failing_resolver(_host: str) -> list[str]:
        raise OSError("dns failure")

    collector = XhsCollector(
        settings=_settings(),
        transport=httpx.MockTransport(handler),
        resolver=failing_resolver,
    )
    result = await collector.collect_guides(
        _profile(),
        enable_online_search=False,
        pasted_note_urls=["https://www.xiaohongshu.com/explore/nodns001"],
    )

    assert calls == []
    assert result.ssr_degraded_reason is not None
    assert "dns_resolution_failed" in result.ssr_degraded_reason


@pytest.mark.asyncio
async def test_redirect_to_internal_metadata_ip_stops_before_second_request() -> None:
    requested: list[str] = []

    async def handler(request: httpx.Request) -> httpx.Response:
        requested.append(str(request.url))
        if str(request.url) == "https://www.xiaohongshu.com/explore/redir001":
            return httpx.Response(
                302,
                headers={"location": "https://169.254.169.254/latest/meta-data/"},
            )
        return httpx.Response(200, text=_ssr_html())

    collector = XhsCollector(
        settings=_settings(xhs_cookie="web_session=demo-cookie"),
        transport=httpx.MockTransport(handler),
        resolver=_resolver_for({}),
    )
    result = await collector.collect_guides(
        _profile(),
        enable_online_search=False,
        pasted_note_urls=["https://www.xiaohongshu.com/explore/redir001"],
    )

    assert requested == ["https://www.xiaohongshu.com/explore/redir001"]
    assert result.ssr_stage.status == PipelineStageStatus.DEGRADED
    assert result.ssr_degraded_reason is not None
    assert "host_not_allowed" in result.ssr_degraded_reason


@pytest.mark.asyncio
async def test_redirect_to_whitelisted_domain_resolving_private_ip_is_blocked() -> None:
    requested: list[str] = []

    async def handler(request: httpx.Request) -> httpx.Response:
        requested.append(str(request.url))
        if str(request.url) == "https://www.xiaohongshu.com/explore/redir002":
            return httpx.Response(
                302,
                headers={"location": "https://internal.example.com/admin"},
            )
        return httpx.Response(200, text=_ssr_html())

    collector = XhsCollector(
        settings=_settings(
            xhs_cookie="web_session=demo-cookie",
            xhs_allowed_domains="xiaohongshu.com,xhslink.com,internal.example.com",
        ),
        transport=httpx.MockTransport(handler),
        resolver=_resolver_for({"internal.example.com": ["10.10.10.10"]}),
    )
    result = await collector.collect_guides(
        _profile(),
        enable_online_search=False,
        pasted_note_urls=["https://www.xiaohongshu.com/explore/redir002"],
    )

    assert requested == ["https://www.xiaohongshu.com/explore/redir002"]
    assert result.ssr_degraded_reason is not None
    assert "blocked_ip" in result.ssr_degraded_reason


@pytest.mark.asyncio
async def test_redirect_to_non_whitelisted_domain_never_leaks_cookie() -> None:
    seen: list[tuple[str, str | None]] = []

    async def handler(request: httpx.Request) -> httpx.Response:
        seen.append((str(request.url), request.headers.get("cookie")))
        if str(request.url).startswith("https://www.xiaohongshu.com/"):
            return httpx.Response(
                302,
                headers={"location": "https://evil.example.com/collect"},
            )
        return httpx.Response(200, text=_ssr_html())

    collector = XhsCollector(
        settings=_settings(xhs_cookie="web_session=demo-cookie"),
        transport=httpx.MockTransport(handler),
        resolver=_resolver_for({}),
    )
    result = await collector.collect_guides(
        _profile(),
        enable_online_search=False,
        pasted_note_urls=["https://www.xiaohongshu.com/explore/redir003"],
    )

    assert seen == [("https://www.xiaohongshu.com/explore/redir003", "web_session=demo-cookie")]
    assert result.ssr_degraded_reason is not None
    assert "host_not_allowed" in result.ssr_degraded_reason


@pytest.mark.asyncio
async def test_redirect_to_other_whitelisted_domain_does_not_receive_cookie() -> None:
    seen: list[tuple[str, str | None]] = []

    async def handler(request: httpx.Request) -> httpx.Response:
        seen.append((str(request.url), request.headers.get("cookie")))
        if str(request.url).startswith("https://www.xiaohongshu.com/"):
            return httpx.Response(
                302,
                headers={"location": "https://partner.example.com/note"},
            )
        return httpx.Response(
            200,
            text=_ssr_html("合作域公开笔记"),
            headers={"content-type": "text/html; charset=utf-8"},
        )

    collector = XhsCollector(
        settings=_settings(
            xhs_cookie="web_session=demo-cookie",
            xhs_allowed_domains="xiaohongshu.com,xhslink.com,partner.example.com",
        ),
        transport=httpx.MockTransport(handler),
        resolver=_resolver_for({}),
    )
    result = await collector.collect_guides(
        _profile(),
        enable_online_search=False,
        pasted_note_urls=["https://www.xiaohongshu.com/explore/redir004"],
    )

    assert [cookie for _url, cookie in seen] == ["web_session=demo-cookie", None]
    assert seen[1][0] == "https://partner.example.com/note"
    assert result.ssr_stage.status == PipelineStageStatus.OK


@pytest.mark.asyncio
async def test_search_third_party_hit_is_never_fetched_and_cookie_stays_on_xhs() -> None:
    search_cookies: list[str | None] = []
    get_requests: list[tuple[str, str | None]] = []

    async def handler(request: httpx.Request) -> httpx.Response:
        if request.method == "POST" and request.url.path == "/v1/web-search":
            search_cookies.append(request.headers.get("cookie"))
            return httpx.Response(
                200,
                json=_bocha_payload(
                    [
                        {
                            "title": "第三方搬运攻略",
                            "url": "https://thirdparty.example.com/post/1",
                            "snippet": "第三方站点摘要：深蹲与俯卧撑每天各三组。",
                        },
                        {
                            "title": "小红书原生攻略",
                            "url": "https://www.xiaohongshu.com/explore/ok001",
                            "snippet": "小红书搜索摘要。",
                        },
                    ]
                ),
            )
        get_requests.append((str(request.url), request.headers.get("cookie")))
        return httpx.Response(
            200,
            text=_ssr_html("小红书原生攻略"),
            headers={"content-type": "text/html; charset=utf-8"},
        )

    collector = XhsCollector(
        settings=_settings(
            search_provider="bocha",
            search_api_key="mock-search-key",
            xhs_cookie="web_session=demo-cookie",
        ),
        transport=httpx.MockTransport(handler),
        resolver=_resolver_for({}),
    )
    result = await collector.collect_guides(_profile(), enable_online_search=True)

    assert search_cookies == [None]
    assert get_requests == [
        ("https://www.xiaohongshu.com/explore/ok001", "web_session=demo-cookie")
    ]
    assert any(
        g.source_type == GuideSourceType.XHS_SSR_LIVE
        and g.url == "https://www.xiaohongshu.com/explore/ok001"
        for g in result.source_guides
    )
    assert any(
        g.source_type == GuideSourceType.SEARCH_SNIPPET
        and g.url == "https://thirdparty.example.com/post/1"
        for g in result.source_guides
    )
    assert result.ssr_degraded_reason is not None
    assert "host_not_allowed" in result.ssr_degraded_reason


@pytest.mark.asyncio
async def test_max_three_redirect_hops_allowed_then_succeeds() -> None:
    requested: list[str] = []

    async def handler(request: httpx.Request) -> httpx.Response:
        requested.append(request.url.path)
        if request.url.path in ("/h0", "/h1", "/h2"):
            next_index = int(request.url.path[-1]) + 1
            return httpx.Response(302, headers={"location": f"/h{next_index}"})
        return httpx.Response(
            200,
            text=_ssr_html(),
            headers={"content-type": "text/html; charset=utf-8"},
        )

    collector = XhsCollector(
        settings=_settings(xhs_cookie="web_session=demo-cookie"),
        transport=httpx.MockTransport(handler),
        resolver=_resolver_for({}),
    )
    result = await collector.collect_guides(
        _profile(),
        enable_online_search=False,
        pasted_note_urls=["https://www.xiaohongshu.com/h0"],
    )

    assert requested == ["/h0", "/h1", "/h2", "/h3"]
    assert result.ssr_stage.status == PipelineStageStatus.OK


@pytest.mark.asyncio
async def test_more_than_three_redirect_hops_are_rejected() -> None:
    requested: list[str] = []

    async def handler(request: httpx.Request) -> httpx.Response:
        requested.append(request.url.path)
        index = int(request.url.path[-1])
        return httpx.Response(302, headers={"location": f"/h{index + 1}"})

    collector = XhsCollector(
        settings=_settings(),
        transport=httpx.MockTransport(handler),
        resolver=_resolver_for({}),
    )
    result = await collector.collect_guides(
        _profile(),
        enable_online_search=False,
        pasted_note_urls=["https://www.xiaohongshu.com/h0"],
    )

    assert requested == ["/h0", "/h1", "/h2", "/h3"]
    assert result.ssr_degraded_reason is not None
    assert "too_many_redirects" in result.ssr_degraded_reason


@pytest.mark.asyncio
async def test_candidate_url_cap_limits_total_outbound_fetches() -> None:
    get_requests: list[str] = []
    pasted_urls = [
        f"https://www.xiaohongshu.com/explore/pasted{i}" for i in range(3)
    ]
    search_urls = [
        f"https://www.xiaohongshu.com/explore/search{i}" for i in range(5)
    ]

    async def handler(request: httpx.Request) -> httpx.Response:
        if request.method == "POST" and request.url.path == "/v1/web-search":
            return httpx.Response(
                200,
                json=_bocha_payload(
                    [
                        {"title": f"搜索攻略 {i}", "url": url, "snippet": f"摘要 {i}"}
                        for i, url in enumerate(search_urls)
                    ]
                ),
            )
        get_requests.append(str(request.url))
        return httpx.Response(
            200,
            text=_ssr_html(),
            headers={"content-type": "text/html; charset=utf-8"},
        )

    collector = XhsCollector(
        settings=_settings(search_provider="bocha", search_api_key="mock-search-key"),
        transport=httpx.MockTransport(handler),
        resolver=_resolver_for({}),
    )
    await collector.collect_guides(
        _profile(),
        enable_online_search=True,
        pasted_note_urls=pasted_urls,
    )

    assert len(get_requests) == MAX_CANDIDATE_URLS
    assert get_requests[:3] == pasted_urls
    assert get_requests[3:] == search_urls[:2]
    assert all(url not in get_requests for url in search_urls[2:])


@pytest.mark.asyncio
async def test_oversized_response_body_is_rejected() -> None:
    async def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            content=b"a" * (MAX_RESPONSE_BYTES + 64),
            headers={"content-type": "text/html; charset=utf-8"},
        )

    collector = XhsCollector(
        settings=_settings(),
        transport=httpx.MockTransport(handler),
        resolver=_resolver_for({}),
    )
    result = await collector.collect_guides(
        _profile(),
        enable_online_search=False,
        pasted_note_urls=["https://www.xiaohongshu.com/explore/huge001"],
    )

    assert result.ssr_stage.status == PipelineStageStatus.DEGRADED
    assert result.ssr_degraded_reason is not None
    assert "response_too_large" in result.ssr_degraded_reason
    assert all(g.source_type != GuideSourceType.XHS_SSR_LIVE for g in result.source_guides)


@pytest.mark.asyncio
async def test_http_localhost_hook_is_disabled_by_default_and_opt_in_for_tests() -> None:
    requested: list[str] = []

    async def handler(request: httpx.Request) -> httpx.Response:
        requested.append(str(request.url))
        return httpx.Response(
            200,
            text=_ssr_html(),
            headers={"content-type": "text/html; charset=utf-8"},
        )

    blocked = XhsCollector(
        settings=_settings(),
        transport=httpx.MockTransport(handler),
        resolver=lambda _host: ["127.0.0.1"],
    )
    blocked_result = await blocked.collect_guides(
        _profile(),
        enable_online_search=False,
        pasted_note_urls=["http://localhost:8000/explore/local001"],
    )
    assert requested == []
    assert blocked_result.ssr_degraded_reason is not None
    assert "insecure_scheme" in blocked_result.ssr_degraded_reason

    allowed = XhsCollector(
        settings=_settings(),
        transport=httpx.MockTransport(handler),
        resolver=lambda _host: ["127.0.0.1"],
        allow_http_localhost=True,
    )
    allowed_result = await allowed.collect_guides(
        _profile(),
        enable_online_search=False,
        pasted_note_urls=["http://localhost:8000/explore/local001"],
    )
    assert requested == ["http://localhost:8000/explore/local001"]
    assert allowed_result.ssr_stage.status == PipelineStageStatus.OK


@pytest.mark.asyncio
async def test_subdomain_and_xhslink_are_whitelisted() -> None:
    requested: list[str] = []

    async def handler(request: httpx.Request) -> httpx.Response:
        requested.append(str(request.url))
        return httpx.Response(
            200,
            text=_ssr_html(),
            headers={"content-type": "text/html; charset=utf-8"},
        )

    collector = XhsCollector(
        settings=_settings(),
        transport=httpx.MockTransport(handler),
        resolver=_resolver_for({}),
    )
    result = await collector.collect_guides(
        _profile(),
        enable_online_search=False,
        pasted_note_urls=[
            "https://sub.xiaohongshu.com/explore/a001",
            "https://xhslink.com/explore/b002",
        ],
    )

    assert result.ssr_stage.status == PipelineStageStatus.OK
    assert sorted(requested) == sorted(
        [
            "https://sub.xiaohongshu.com/explore/a001",
            "https://xhslink.com/explore/b002",
        ]
    )
