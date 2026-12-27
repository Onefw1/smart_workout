"""Pluggable, compliance-first Xiaohongshu guide collector (FR-14 stages 1 & 2).

Design boundaries (AGENTS.md §3.3 & §4):
- All network I/O (Bocha / Tavily compliant search REST APIs and public SSR HTML
  fetching via standard HTTP GET) is isolated in this service module.
- Pure HTML parsing, alias alignment, curated guides, and weekly planning stay in
  ``app.engines.weekly_planner`` with zero network dependencies.
- No anti-bot signature solving, captcha bypassing, or identity spoofing is ever
  performed. On login walls / risk control / timeout we transparently fall back
  to search snippets, user-pasted text, or the built-in curated guide library.
"""

from __future__ import annotations

import asyncio
import json
import re
from dataclasses import dataclass
from time import perf_counter

import httpx

from app.core.config import Settings
from app.engines.weekly_planner import (
    UserProfileInput,
    build_xhs_search_query,
    curated_guide_to_source_item,
    extract_ssr_note_from_html,
    match_curated_guides,
)
from app.schemas.enums import GuideSourceType, PipelineStageStatus
from app.schemas.plans import GuideSourceItem, PipelineStageTrace

BOCHA_SEARCH_ENDPOINT = "https://api.bochaai.com/v1/web-search"
TAVILY_SEARCH_ENDPOINT = "https://api.tavily.com/search"
DEFAULT_SEARCH_RESULT_LIMIT = 5
MAX_GUIDE_EXCERPT_CHARS = 600
MIN_EXTERNAL_GUIDES_BEFORE_CURATED = 2
TARGET_GUIDE_COUNT = 3

_SENTENCE_SPLIT_RE = re.compile(r"[\n\r。！？!?；;]+")


@dataclass(frozen=True)
class RawSearchHit:
    title: str
    url: str
    snippet: str


@dataclass(frozen=True)
class CollectedGuides:
    source_guides: list[GuideSourceItem]
    discover_stage: PipelineStageTrace
    ssr_stage: PipelineStageTrace
    search_query: str
    discover_degraded_reason: str | None = None
    ssr_degraded_reason: str | None = None


def _clean_snippet(text: str, *, max_chars: int = MAX_GUIDE_EXCERPT_CHARS) -> str:
    cleaned = re.sub(r"\s+", " ", text or "").strip()
    if len(cleaned) > max_chars:
        return cleaned[:max_chars].rstrip()
    return cleaned


def extract_key_points(text: str, *, tags: tuple[str, ...] = (), limit: int = 4) -> list[str]:
    """Deterministically extract concise key points from raw note text or tags."""
    points: list[str] = []
    seen: set[str] = set()
    for piece in _SENTENCE_SPLIT_RE.split(text or ""):
        cleaned = piece.strip(" \t-•·、，,：:")
        if len(cleaned) < 4:
            continue
        if len(cleaned) > 80:
            cleaned = cleaned[:80].rstrip()
        if cleaned not in seen:
            seen.add(cleaned)
            points.append(cleaned)
            if len(points) >= limit:
                break
    if not points:
        for tag in tags:
            cleaned_tag = tag.strip()
            if cleaned_tag and cleaned_tag not in seen:
                seen.add(cleaned_tag)
                points.append(f"#{cleaned_tag}")
                if len(points) >= limit:
                    break
    if not points:
        points.append("公开攻略要点已纳入计划提纯参考")
    return points


class XhsCollector:
    """Collects public Xiaohongshu guides with pluggable search & SSR fallback."""

    def __init__(
        self,
        settings: Settings,
        *,
        transport: httpx.AsyncBaseTransport | None = None,
        search_endpoint: str | None = None,
    ) -> None:
        self._settings = settings
        self._transport = transport
        self._search_endpoint_override = search_endpoint

    @property
    def _budget_seconds(self) -> float:
        return float(self._settings.xhs_fetch_timeout_seconds)

    def _resolve_search_endpoint(self) -> str:
        if self._search_endpoint_override:
            return self._search_endpoint_override
        if self._settings.search_provider == "tavily":
            return TAVILY_SEARCH_ENDPOINT
        return BOCHA_SEARCH_ENDPOINT

    def _search_is_configured(self) -> bool:
        return (
            self._settings.search_provider in ("bocha", "tavily")
            and bool(self._settings.search_api_key.strip())
        )

    def _parse_search_hits(self, payload: object) -> list[RawSearchHit]:
        hits: list[RawSearchHit] = []
        seen_urls: set[str] = set()

        raw_items: list[object] = []
        if isinstance(payload, dict):
            # Bocha: {"data": {"webPages": {"value": [...]}}}
            data = payload.get("data")
            if isinstance(data, dict):
                web_pages = data.get("webPages") or data.get("web_pages")
                if isinstance(web_pages, dict):
                    values = web_pages.get("value") or web_pages.get("values")
                    if isinstance(values, list):
                        raw_items = values
                elif isinstance(web_pages, list):
                    raw_items = web_pages
            # Tavily: {"results": [...]} / generic fallback
            if not raw_items:
                results = payload.get("results")
                if isinstance(results, list):
                    raw_items = results
            if not raw_items:
                web_pages_top = payload.get("webPages") or payload.get("web_pages")
                if isinstance(web_pages_top, dict):
                    values = web_pages_top.get("value") or web_pages_top.get("values")
                    if isinstance(values, list):
                        raw_items = values
                elif isinstance(web_pages_top, list):
                    raw_items = web_pages_top
        elif isinstance(payload, list):
            raw_items = payload

        for item in raw_items:
            if not isinstance(item, dict):
                continue
            url = str(item.get("url") or item.get("link") or "").strip()
            if not url.startswith(("http://", "https://")) or url in seen_urls:
                continue
            title = _clean_snippet(
                str(item.get("name") or item.get("title") or "小红书公开健身攻略"),
                max_chars=120,
            )
            snippet = _clean_snippet(
                str(
                    item.get("snippet")
                    or item.get("summary")
                    or item.get("content")
                    or item.get("description")
                    or ""
                )
            )
            seen_urls.add(url)
            hits.append(RawSearchHit(title=title, url=url, snippet=snippet))
            if len(hits) >= DEFAULT_SEARCH_RESULT_LIMIT:
                break
        return hits

    async def _search_public_guides(
        self,
        query: str,
        *,
        budget_seconds: float,
    ) -> tuple[list[RawSearchHit], str | None]:
        if not self._search_is_configured():
            return [], "search_unconfigured"
        if budget_seconds <= 0.05:
            return [], "timeout"

        provider = self._settings.search_provider
        endpoint = self._resolve_search_endpoint()
        api_key = self._settings.search_api_key.strip()
        headers = {
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        }
        if provider == "tavily":
            body: dict[str, object] = {
                "api_key": api_key,
                "query": query,
                "search_depth": "basic",
                "max_results": DEFAULT_SEARCH_RESULT_LIMIT,
                "include_answer": False,
                "include_raw_content": False,
            }
        else:
            body = {
                "query": query,
                "summary": True,
                "count": DEFAULT_SEARCH_RESULT_LIMIT,
                "freshness": "noLimit",
            }

        timeout_cfg = httpx.Timeout(
            timeout=max(0.05, budget_seconds),
            connect=min(1.0, max(0.05, budget_seconds)),
        )
        try:
            async with httpx.AsyncClient(
                timeout=timeout_cfg,
                transport=self._transport,
                follow_redirects=False,
            ) as client:
                response = await asyncio.wait_for(
                    client.post(endpoint, headers=headers, json=body),
                    timeout=max(0.05, budget_seconds),
                )
        except (TimeoutError, httpx.TimeoutException):
            return [], "timeout"
        except httpx.RequestError:
            return [], "network_error"

        if response.status_code < 200 or response.status_code >= 300:
            return [], f"http_{response.status_code}"

        try:
            payload = json.loads(response.text)
        except json.JSONDecodeError:
            return [], "invalid_json"

        return self._parse_search_hits(payload), None

    async def _fetch_public_html(
        self,
        url: str,
        *,
        client: httpx.AsyncClient,
        timeout_seconds: float,
    ) -> tuple[int | None, str | None, str | None]:
        """Standard HTTP GET only; return (status_code, html, error_reason)."""
        if timeout_seconds <= 0.05:
            return None, None, "timeout"
        headers = {
            "User-Agent": (
                "Mozilla/5.0 (compatible; SmartFitnessCoachPublicReader/1.0; "
                "+https://example.local/public-ssr)"
            ),
            "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "zh-CN,zh;q=0.9",
        }
        cookie = self._settings.xhs_cookie.strip()
        if cookie:
            headers["Cookie"] = cookie
        try:
            response = await asyncio.wait_for(
                client.get(url, headers=headers),
                timeout=max(0.05, timeout_seconds),
            )
        except (TimeoutError, httpx.TimeoutException):
            return None, None, "timeout"
        except httpx.RequestError:
            return None, None, "network_error"
        if response.status_code < 200 or response.status_code >= 300:
            return response.status_code, None, f"http_{response.status_code}"
        return response.status_code, response.text, None

    def _build_stage_trace(
        self,
        *,
        stage_key: str,
        label: str,
        status: PipelineStageStatus,
        started_at: float,
        detail: str,
    ) -> PipelineStageTrace:
        duration_ms = max(0, int((perf_counter() - started_at) * 1000))
        return PipelineStageTrace(
            stage_key=stage_key,  # type: ignore[arg-type]
            label=label,
            status=status,
            duration_ms=duration_ms,
            detail=detail,
        )

    async def collect_guides(
        self,
        profile: UserProfileInput,
        *,
        custom_goal_input: str | None = None,
        enable_online_search: bool = True,
        pasted_note_urls: list[str] | None = None,
        pasted_note_text: str | None = None,
    ) -> CollectedGuides:
        query = build_xhs_search_query(profile, custom_goal_input)
        urls = [u.strip() for u in (pasted_note_urls or []) if u.strip()]
        pasted_text = (pasted_note_text or "").strip()

        total_budget = self._budget_seconds
        deadline = perf_counter() + max(0.1, total_budget)

        # -------- Stage 1: Discover --------
        discover_started = perf_counter()
        search_hits: list[RawSearchHit] = []
        discover_degraded_reason: str | None = None
        if enable_online_search:
            remaining = max(0.0, deadline - perf_counter())
            search_hits, discover_degraded_reason = await self._search_public_guides(
                query,
                budget_seconds=remaining,
            )
        discover_elapsed = perf_counter() - discover_started

        if not enable_online_search:
            if urls or pasted_text:
                discover_status = PipelineStageStatus.OK
                discover_detail = (
                    f"已按请求关闭在线检索，直接采用用户粘贴的 {len(urls)} 条链接/正文与内置攻略库"
                )
            else:
                discover_status = PipelineStageStatus.SKIPPED
                discover_detail = "已按请求关闭在线检索，且无粘贴内容，改用内置精选攻略库"
        elif not self._search_is_configured():
            discover_status = PipelineStageStatus.DEGRADED
            discover_detail = (
                "未配置合规搜索服务（SEARCH_PROVIDER/SEARCH_API_KEY），已跳过在线检索，"
                "自动降级至用户粘贴内容与内置精选攻略库"
            )
        elif discover_degraded_reason is not None:
            discover_status = PipelineStageStatus.DEGRADED
            discover_detail = (
                f"在线检索降级（{discover_degraded_reason}），已回退用户粘贴内容与内置精选攻略库"
            )
        elif search_hits:
            discover_status = PipelineStageStatus.OK
            discover_detail = (
                f"已通过 {self._settings.search_provider} 检索到 {len(search_hits)} 条公开攻略链接"
            )
        else:
            discover_status = PipelineStageStatus.DEGRADED
            discover_detail = "在线检索未返回公开小红书结果，已回退用户粘贴内容与内置精选攻略库"

        # -------- Stage 2: Public SSR HTML parse (standard GET only) --------
        ssr_started = perf_counter()
        candidates: dict[str, dict[str, str | None]] = {}
        for url in urls:
            if url.startswith(("http://", "https://")):
                candidates[url] = {"origin": "pasted", "title": None, "snippet": None}
        for hit in search_hits:
            if hit.url not in candidates:
                candidates[hit.url] = {
                    "origin": "search",
                    "title": hit.title,
                    "snippet": hit.snippet,
                }
            else:
                if not candidates[hit.url].get("title"):
                    candidates[hit.url]["title"] = hit.title
                if not candidates[hit.url].get("snippet"):
                    candidates[hit.url]["snippet"] = hit.snippet

        guide_items: list[GuideSourceItem] = []
        live_count = 0
        attempted_urls = list(candidates.keys())
        failure_reasons: list[str] = []

        if attempted_urls:
            remaining = max(0.0, deadline - perf_counter())
            timeout_cfg = httpx.Timeout(
                timeout=max(0.05, remaining),
                connect=min(1.0, max(0.05, remaining)),
            )
            async with httpx.AsyncClient(
                timeout=timeout_cfg,
                transport=self._transport,
                follow_redirects=True,
            ) as client:
                results = await asyncio.gather(
                    *(
                        self._fetch_public_html(
                            url,
                            client=client,
                            timeout_seconds=max(0.0, deadline - perf_counter()),
                        )
                        for url in attempted_urls
                    )
                )

            live_seq = 0
            snippet_seq = 0
            for url, (_status_code, html, fetch_error) in zip(
                attempted_urls, results, strict=True
            ):
                meta = candidates[url]
                snippet = (meta.get("snippet") or "").strip()
                title_hint = (meta.get("title") or "").strip()
                extraction = (
                    extract_ssr_note_from_html(html, url=url)
                    if html is not None and fetch_error is None
                    else None
                )
                if extraction is not None and extraction.ok:
                    live_count += 1
                    live_seq += 1
                    guide_items.append(
                        GuideSourceItem(
                            guide_id=f"xhs_live_{live_seq:02d}",
                            title=extraction.title,
                            source_type=GuideSourceType.XHS_SSR_LIVE,
                            url=url,
                            author_label="小红书公开笔记 SSR 解析",
                            excerpt=_clean_snippet(extraction.content),
                            key_points=extract_key_points(
                                extraction.content, tags=extraction.tags
                            ),
                        )
                    )
                    continue

                if extraction is not None:
                    reason = extraction.status
                elif fetch_error is not None:
                    reason = fetch_error
                else:
                    reason = "empty_response"
                failure_reasons.append(f"{url}={reason}")

                if snippet:
                    snippet_seq += 1
                    guide_items.append(
                        GuideSourceItem(
                            guide_id=f"search_snippet_{snippet_seq:02d}",
                            title=title_hint or "小红书搜索摘要",
                            source_type=GuideSourceType.SEARCH_SNIPPET,
                            url=url,
                            author_label="合规搜索 API 摘要片段",
                            excerpt=_clean_snippet(snippet),
                            key_points=extract_key_points(snippet),
                        )
                    )

        if not attempted_urls:
            ssr_status = PipelineStageStatus.SKIPPED
            ssr_detail = "无可抓取的公开笔记链接，直接使用搜索摘要/用户粘贴正文或内置精选攻略库"
            ssr_degraded_reason = "no_urls"
        elif live_count > 0:
            ssr_status = PipelineStageStatus.OK
            ssr_detail = (
                f"标准 HTTP GET 成功解析 {live_count}/{len(attempted_urls)} 篇公开 SSR 笔记"
            )
            ssr_degraded_reason = None
            if failure_reasons:
                ssr_detail += f"；其余受限链接已降级（{'; '.join(failure_reasons[:3])}）"
                ssr_degraded_reason = failure_reasons[0]
        else:
            ssr_status = PipelineStageStatus.DEGRADED
            ssr_detail = (
                "公开 SSR 链接均遇到登录墙/风控或抓取失败（"
                f"{'; '.join(failure_reasons[:3]) or 'access_restricted'}），"
                "已降级为搜索摘要/用户粘贴正文/内置精选攻略库，且不执行任何签名破解或验证码绕过"
            )
            ssr_degraded_reason = failure_reasons[0] if failure_reasons else "access_restricted"

        # User-pasted free-form note text is always honored as a high-priority source.
        if pasted_text:
            first_line = next(
                (line.strip() for line in pasted_text.splitlines() if line.strip()),
                "",
            )
            pasted_title = (
                first_line[:40] if first_line else "用户粘贴的小红书健身攻略笔记"
            )
            guide_items.append(
                GuideSourceItem(
                    guide_id="user_pasted_01",
                    title=pasted_title,
                    source_type=GuideSourceType.USER_PASTED,
                    url=None,
                    author_label="用户手动粘贴正文",
                    excerpt=_clean_snippet(pasted_text),
                    key_points=extract_key_points(pasted_text),
                )
            )

        # Supplement with deterministic curated guides when external notes are scarce.
        external_count = len(guide_items)
        if external_count < MIN_EXTERNAL_GUIDES_BEFORE_CURATED:
            curated = match_curated_guides(profile, custom_goal_input, top_k=3)
            for guide in curated:
                if len(guide_items) >= TARGET_GUIDE_COUNT:
                    break
                item = curated_guide_to_source_item(guide)
                if all(existing.guide_id != item.guide_id for existing in guide_items):
                    guide_items.append(item)

        if not guide_items:
            # Defensive guarantee for schema minItems=1 (should already be covered by curated)
            curated = match_curated_guides(profile, custom_goal_input, top_k=1)
            guide_items.append(curated_guide_to_source_item(curated[0]))

        discover_stage = PipelineStageTrace(
            stage_key="discover",
            label="阶段 1 · 小红书攻略发现",
            status=discover_status,
            duration_ms=max(0, int(discover_elapsed * 1000)),
            detail=discover_detail,
        )
        ssr_stage = self._build_stage_trace(
            stage_key="ssr_parse",
            label="阶段 2 · 公开 SSR 页面正文解析",
            status=ssr_status,
            started_at=ssr_started,
            detail=ssr_detail,
        )

        return CollectedGuides(
            source_guides=guide_items,
            discover_stage=discover_stage,
            ssr_stage=ssr_stage,
            search_query=query,
            discover_degraded_reason=discover_degraded_reason,
            ssr_degraded_reason=ssr_degraded_reason,
        )
