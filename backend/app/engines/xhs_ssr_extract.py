"""Pure Python deterministic Xiaohongshu public SSR HTML extraction helpers.

Zero FastAPI, SQLAlchemy, network or implicit-clock dependencies (AGENTS.md §3.2).
"""

from __future__ import annotations

import html as html_lib
import json
import re
from dataclasses import dataclass
from html.parser import HTMLParser
from typing import Any, Literal

MAX_SSR_CONTENT_CHARS = 1200
MIN_SSR_CONTENT_CHARS = 20
_INITIAL_STATE_ASSIGN_RE = re.compile(r"window\.__INITIAL_STATE__\s*=\s*")
_JS_TOKEN_OR_UNDEFINED_RE = re.compile(r'"(?:[^"\\]|\\.)*"|\bundefined\b')
_EMPTY_NOTE_DETAIL_MAP_RE = re.compile(r'"noteDetailMap"\s*:\s*\{\s*\}')
_CONTROL_CHARS_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]+")
_MULTI_WHITESPACE_RE = re.compile(r"[ \t\r\f\v]+")
_MULTI_NEWLINE_RE = re.compile(r"\n{3,}")
_ACCESS_RESTRICTED_MARKERS: tuple[str, ...] = (
    "captcha",
    "验证码",
    "滑块验证",
    "安全验证",
    "请先登录",
    "扫码登录",
    "登录后查看",
    "403 forbidden",
    "access denied",
    "security verification",
)

@dataclass(frozen=True)
class SSRNoteExtractResult:
    """Deterministic result of parsing a public Xiaohongshu SSR HTML page."""

    ok: bool
    status: Literal["ok", "access_restricted", "insufficient_content"]
    title: str
    content: str
    tags: tuple[str, ...]
    url: str = ""


# ---------------------------------------------------------------------------
# 5.2 Public SSR HTML extraction & login-wall / captcha detection
# ---------------------------------------------------------------------------


class _MetaTagParser(HTMLParser):
    """Standard-library HTML parser collecting <title> and OpenGraph / description <meta> tags."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.og_title: str = ""
        self.og_description: str = ""
        self.meta_description: str = ""
        self.meta_keywords: str = ""
        self._in_title: bool = False
        self._title_parts: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        tag_lower = tag.lower()
        if tag_lower == "title":
            self._in_title = True
            return
        if tag_lower != "meta":
            return

        attr_map = {k.lower(): (v or "") for k, v in attrs}
        prop = attr_map.get("property", "").strip().lower()
        name = attr_map.get("name", "").strip().lower()
        content = attr_map.get("content", "").strip()
        if not content:
            return

        if prop == "og:title" or name == "og:title":
            if not self.og_title:
                self.og_title = content
        elif prop == "og:description" or name == "og:description":
            if not self.og_description:
                self.og_description = content
        elif name == "description":
            if not self.meta_description:
                self.meta_description = content
        elif name == "keywords":
            if not self.meta_keywords:
                self.meta_keywords = content

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() == "title":
            self._in_title = False

    def handle_data(self, data: str) -> None:
        if self._in_title:
            self._title_parts.append(data)

    @property
    def page_title(self) -> str:
        return "".join(self._title_parts).strip()


def _clean_text(text: str, *, max_chars: int | None = None) -> str:
    unescaped = html_lib.unescape(text)
    cleaned = _CONTROL_CHARS_RE.sub("", unescaped)
    cleaned = _MULTI_WHITESPACE_RE.sub(" ", cleaned)
    cleaned = _MULTI_NEWLINE_RE.sub("\n\n", cleaned)
    cleaned = cleaned.strip()
    if max_chars is not None and len(cleaned) > max_chars:
        return cleaned[:max_chars].rstrip()
    return cleaned


def _extract_balanced_json_object(source: str, start_idx: int) -> str | None:
    """Scan a brace-balanced JS/JSON object starting at '{', respecting quoted strings."""
    if start_idx >= len(source) or source[start_idx] != "{":
        return None
    depth = 0
    in_string = False
    escaped = False
    for idx in range(start_idx, len(source)):
        ch = source[idx]
        if in_string:
            if escaped:
                escaped = False
            elif ch == "\\":
                escaped = True
            elif ch == '"':
                in_string = False
            continue
        if ch == '"':
            in_string = True
        elif ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                return source[start_idx : idx + 1]
    return None


def _replace_js_undefined_with_null(raw_obj: str) -> str:
    """Replace unquoted JS `undefined` tokens with JSON `null` without altering string literals."""

    def _replacer(match: re.Match[str]) -> str:
        token = match.group(0)
        return "null" if token == "undefined" else token

    return _JS_TOKEN_OR_UNDEFINED_RE.sub(_replacer, raw_obj)


def _extract_note_from_initial_state(
    html_text: str,
) -> tuple[str, str, tuple[str, ...], bool]:
    """Return (title, content, tags, has_empty_note_detail_map) from window.__INITIAL_STATE__."""
    match = _INITIAL_STATE_ASSIGN_RE.search(html_text)
    if match is None:
        return "", "", (), False

    brace_idx = match.end()
    while brace_idx < len(html_text) and html_text[brace_idx].isspace():
        brace_idx += 1

    raw_obj = _extract_balanced_json_object(html_text, brace_idx)
    if raw_obj is None:
        return "", "", (), False

    normalized_json = _replace_js_undefined_with_null(raw_obj)
    try:
        state = json.loads(normalized_json)
    except json.JSONDecodeError:
        return "", "", (), False

    if not isinstance(state, dict):
        return "", "", (), False

    note_section = state.get("note")
    note_payload: dict[str, Any] | None = None
    has_empty_detail_map = False

    if isinstance(note_section, dict):
        detail_map = note_section.get("noteDetailMap")
        if isinstance(detail_map, dict):
            if not detail_map:
                has_empty_detail_map = True
            else:
                for entry in detail_map.values():
                    if isinstance(entry, dict):
                        nested = entry.get("note")
                        if isinstance(nested, dict) and (
                            nested.get("title") or nested.get("desc")
                        ):
                            note_payload = nested
                            break
                        if entry.get("title") or entry.get("desc"):
                            note_payload = entry
                            break
        if note_payload is None and (note_section.get("title") or note_section.get("desc")):
            note_payload = note_section

    if note_payload is None and (state.get("title") or state.get("desc")):
        note_payload = state

    if note_payload is None:
        return "", "", (), has_empty_detail_map

    title = _clean_text(str(note_payload.get("title") or ""), max_chars=120)
    desc_raw = str(note_payload.get("desc") or note_payload.get("content") or "")
    content = _clean_text(desc_raw, max_chars=MAX_SSR_CONTENT_CHARS)

    tags_list: list[str] = []
    raw_tags = note_payload.get("tagList") or note_payload.get("tags") or []
    if isinstance(raw_tags, list):
        for tag_item in raw_tags:
            tag_name = ""
            if isinstance(tag_item, dict):
                tag_name = _clean_text(str(tag_item.get("name") or ""), max_chars=32)
            elif isinstance(tag_item, str):
                tag_name = _clean_text(tag_item, max_chars=32)
            if tag_name and tag_name not in tags_list:
                tags_list.append(tag_name)

    return title, content, tuple(tags_list), has_empty_detail_map


def extract_ssr_note_from_html(html: str, url: str = "") -> SSRNoteExtractResult:
    """Parse a public SSR note HTML document without network calls or fabricated content."""
    if not html or not html.strip():
        return SSRNoteExtractResult(
            ok=False,
            status="insufficient_content",
            title="",
            content="",
            tags=(),
            url=url,
        )

    lowered = html.lower()
    if any(marker in lowered for marker in _ACCESS_RESTRICTED_MARKERS):
        return SSRNoteExtractResult(
            ok=False,
            status="access_restricted",
            title="",
            content="",
            tags=(),
            url=url,
        )

    # Priority 1: window.__INITIAL_STATE__ JSON extraction
    title, content, tags, has_empty_detail_map = _extract_note_from_initial_state(html)

    # Check empty noteDetailMap pattern even if JSON wasn't parseable
    empty_detail_marker = has_empty_detail_map or bool(_EMPTY_NOTE_DETAIL_MAP_RE.search(html))

    # Priority 2: OpenGraph / <meta> / <title> fallback via html.parser
    if len(content) < MIN_SSR_CONTENT_CHARS:
        parser = _MetaTagParser()
        try:
            parser.feed(html)
            parser.close()
        except Exception:
            pass

        meta_title = _clean_text(parser.og_title or parser.page_title, max_chars=120)
        meta_desc = _clean_text(
            parser.og_description or parser.meta_description,
            max_chars=MAX_SSR_CONTENT_CHARS,
        )
        if not title and meta_title:
            title = meta_title
        if len(meta_desc) > len(content):
            content = meta_desc
        if not tags and parser.meta_keywords:
            parsed_tags: list[str] = []
            for piece in re.split(r"[,，、\s]+", parser.meta_keywords):
                cleaned_tag = _clean_text(piece, max_chars=32)
                if cleaned_tag and cleaned_tag not in parsed_tags:
                    parsed_tags.append(cleaned_tag)
            tags = tuple(parsed_tags)

    if len(content) < MIN_SSR_CONTENT_CHARS:
        if empty_detail_marker:
            return SSRNoteExtractResult(
                ok=False,
                status="access_restricted",
                title="",
                content="",
                tags=(),
                url=url,
            )
        return SSRNoteExtractResult(
            ok=False,
            status="insufficient_content",
            title=title,
            content="",
            tags=tags,
            url=url,
        )

    final_title = title or "小红书公开健身攻略"
    return SSRNoteExtractResult(
        ok=True,
        status="ok",
        title=final_title,
        content=content[:MAX_SSR_CONTENT_CHARS],
        tags=tags,
        url=url,
    )
