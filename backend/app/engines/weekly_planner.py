"""Pure Python deterministic profile constraints, XHS guide extraction & 7-day weekly plan engine.

Strictly adheres to AGENTS.md §3.2:
- Zero FastAPI, SQLAlchemy, ORM model, network (httpx/requests/openai),
  implicit system clock (datetime.now), or non-deterministic random dependencies.
- Implements docs/04-core-implementation.md §5 verbatim.
"""

from __future__ import annotations

import base64
import binascii
import html as html_lib
import json
import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from html.parser import HTMLParser
from typing import Any, Literal, Protocol

from app.engines.fatigue import MUSCLE_METADATA_BY_KEY
from app.engines.plan_rules import (
    EXERCISE_CATALOG,
    SAFE_REPLACEMENT_MAP,
    SafetyContext,
    build_plan_snapshot,
    build_safety_context,
    compress_duration_to_cap,
    make_plan_exercise_item,
)
from app.schemas.dashboard import MuscleFatigueItem
from app.schemas.enums import (
    ChronicInjuryKey,
    EquipmentKey,
    FallbackReason,
    FitnessLevel,
    GuideSourceType,
    MuscleGroupKey,
    OrchestrationSource,
    PlanDayStatus,
    PlanExerciseCode,
    PrimaryGoal,
    ProfileGender,
    StateConstraintKey,
    VisionExerciseCode,
    WeeklyDayAction,
)
from app.schemas.plans import (
    ExerciseAlignmentItem,
    GuideSourceItem,
    PlanExerciseItem,
    WeeklyExtractedInsights,
    WeeklyPlanDayDiff,
    WorkoutPlanDay,
)
from app.schemas.profile import BmiCategory

AVATAR_MAX_BYTES = 153_600  # 150 KB hard cap
MAX_SSR_CONTENT_CHARS = 1200
MIN_SSR_CONTENT_CHARS = 20

ALLOWED_AVATAR_PRESETS: frozenset[str] = frozenset(
    {
        "preset:emerald_bolt",
        "preset:indigo_pulse",
        "preset:amber_flame",
        "preset:crimson_core",
        "preset:cyan_stride",
        "preset:violet_zen",
    }
)

_DATA_URL_AVATAR_RE = re.compile(r"^data:image/(jpeg|webp|png);base64,([A-Za-z0-9+/=]+)$")
_INITIAL_STATE_ASSIGN_RE = re.compile(r"window\.__INITIAL_STATE__\s*=\s*")
_JS_TOKEN_OR_UNDEFINED_RE = re.compile(r'"(?:[^"\\]|\\.)*"|\bundefined\b')
_EMPTY_NOTE_DETAIL_MAP_RE = re.compile(r'"noteDetailMap"\s*:\s*\{\s*\}')
_NORMALIZE_STRIP_RE = re.compile(r"[\s\-_·•/\\、，,。；;：:（）()\[\]【】「」『』!！?？~～+＋*×]+")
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

DAY_LABELS: dict[int, str] = {
    1: "周一",
    2: "周二",
    3: "周三",
    4: "周四",
    5: "周五",
    6: "周六",
    7: "周日",
}

GOAL_DISPLAY_NAMES: dict[PrimaryGoal, str] = {
    PrimaryGoal.FAT_LOSS: "减脂燃脂",
    PrimaryGoal.MUSCLE_GAIN: "增肌塑形",
    PrimaryGoal.POSTURE_CORRECTION: "体态改善",
    PrimaryGoal.CORE_STRENGTH: "核心强化",
    PrimaryGoal.RECOVERY_WELLNESS: "恢复减压",
}


class ProfileConstraintSource(Protocol):
    """Structural protocol accepted by derive_profile_constraints."""

    chronic_injuries: Sequence[ChronicInjuryKey | str]
    available_equipment: Sequence[EquipmentKey | str]


@dataclass(frozen=True)
class UserProfileInput:
    """Framework-free user profile value object consumed by pure weekly planning functions."""

    display_name: str
    gender: ProfileGender
    age: int
    height_cm: float
    weight_kg: float
    fitness_level: FitnessLevel
    primary_goal: PrimaryGoal
    custom_goal_note: str | None
    weekly_training_days: int
    session_duration_min: int
    available_equipment: tuple[EquipmentKey, ...]
    chronic_injuries: tuple[ChronicInjuryKey, ...]


@dataclass(frozen=True)
class SSRNoteExtractResult:
    """Deterministic result of parsing a public Xiaohongshu SSR HTML page."""

    ok: bool
    status: Literal["ok", "access_restricted", "insufficient_content"]
    title: str
    content: str
    tags: tuple[str, ...]
    url: str = ""


@dataclass(frozen=True)
class CuratedXhsGuide:
    """Structured built-in Xiaohongshu-style fitness guide knowledge entry."""

    guide_id: str
    title: str
    author_style: str
    goal_tags: tuple[PrimaryGoal, ...]
    equipment_tags: tuple[EquipmentKey, ...]
    injury_safe_tags: tuple[ChronicInjuryKey, ...]
    keywords: tuple[str, ...]
    split_pattern: str
    excerpt: str
    key_takeaways: tuple[str, ...]
    pitfalls: tuple[str, ...]
    recommended_exercises: tuple[PlanExerciseCode, ...]


@dataclass(frozen=True)
class ProposedDayExercise:
    """Single exercise entry inside an LLM or rule-generated daily workout draft."""

    exercise_code: PlanExerciseCode | str
    sets: int = 3
    reps: int = 12
    duration_sec: int = 0
    estimated_min: int = 8
    raw_name: str | None = None


@dataclass(frozen=True)
class ProposedWeekDay:
    """Single day entry inside an LLM or rule-generated 7-day workout draft."""

    day_of_week: int
    title: str
    is_rest: bool
    exercises: tuple[ProposedDayExercise, ...] = ()


@dataclass(frozen=True)
class WeeklyPlanDraft:
    """Structured 7-day proposal passed into enforce_weekly_guardrails."""

    split_summary: str
    key_takeaways: tuple[str, ...]
    pitfalls: tuple[str, ...]
    raw_exercise_names: tuple[str, ...]
    days: tuple[ProposedWeekDay, ...]


@dataclass(frozen=True)
class WeeklyPlanOutcome:
    """Complete deterministic output of rule generation or post-LLM guardrail enforcement."""

    orchestration_source: OrchestrationSource
    fallback_reason: FallbackReason | None
    guardrail_triggered: bool
    guardrail_notes: tuple[str, ...]
    extracted_insights: WeeklyExtractedInsights
    before_week: tuple[WorkoutPlanDay, ...]
    after_week: tuple[WorkoutPlanDay, ...]
    day_diffs: tuple[WeeklyPlanDayDiff, ...]
    preserved_completed_days: int


# ---------------------------------------------------------------------------
# 5.1 BMI calculation, long-term constraint derivation & avatar validation
# ---------------------------------------------------------------------------


def classify_bmi_category(bmi: float) -> BmiCategory:
    """Map BMI to Chinese adult body-mass category labels per docs/04 §5.1."""
    if bmi < 18.5:
        return "偏瘦"
    if bmi < 24.0:
        return "正常"
    if bmi < 28.0:
        return "超重"
    return "肥胖"


def compute_bmi(height_cm: float, weight_kg: float) -> tuple[float, BmiCategory]:
    """Compute BMI rounded to 1 decimal place along with its Chinese adult category label."""
    if height_cm <= 0.0:
        raise ValueError("height_cm must be positive")
    if weight_kg <= 0.0:
        raise ValueError("weight_kg must be positive")
    height_m = height_cm / 100.0
    bmi = round(weight_kg / (height_m * height_m), 1)
    return bmi, classify_bmi_category(bmi)


def derive_profile_constraints(profile: ProfileConstraintSource) -> list[StateConstraintKey]:
    """Derive persistent safety constraints from chronic injuries and available equipment."""
    injuries = {ChronicInjuryKey(item) for item in profile.chronic_injuries}
    equipment = {EquipmentKey(item) for item in profile.available_equipment}

    constraints: list[StateConstraintKey] = []
    if ChronicInjuryKey.KNEE in injuries:
        constraints.append(StateConstraintKey.KNEE_DISCOMFORT)
    if ChronicInjuryKey.SHOULDER in injuries:
        constraints.append(StateConstraintKey.SHOULDER_DISCOMFORT)
    if ChronicInjuryKey.LOWER_BACK in injuries:
        constraints.append(StateConstraintKey.LOWER_BACK_TIGHT)
    if (
        EquipmentKey.DUMBBELLS not in equipment
        and EquipmentKey.RESISTANCE_BAND not in equipment
    ):
        constraints.append(StateConstraintKey.NO_EQUIPMENT)
    return constraints


def validate_avatar_data(avatar_data: str | None) -> str | None:
    """Validate avatar against 6 preset:* tokens or <= 150 KB base64 jpeg/webp/png data URL."""
    if avatar_data is None:
        return None

    cleaned = avatar_data.strip()
    if not cleaned:
        raise ValueError("avatar_data must not be an empty string; pass null to clear")

    if cleaned in ALLOWED_AVATAR_PRESETS:
        return cleaned

    if cleaned.startswith("preset:"):
        raise ValueError(f"Unsupported avatar preset: {cleaned}")

    match = _DATA_URL_AVATAR_RE.match(cleaned)
    if match is None:
        raise ValueError(
            "avatar_data must be an allowed preset:* token or a base64 data URL "
            "with MIME type image/jpeg, image/webp, or image/png"
        )

    b64_payload = match.group(2)
    try:
        decoded = base64.b64decode(b64_payload, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise ValueError("avatar_data contains invalid base64 payload") from exc

    if len(decoded) == 0:
        raise ValueError("avatar_data decoded image payload must not be empty")
    if len(decoded) > AVATAR_MAX_BYTES:
        raise ValueError(
            f"avatar_data decoded size ({len(decoded)} bytes) exceeds "
            f"150 KB limit ({AVATAR_MAX_BYTES} bytes)"
        )
    return cleaned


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


# ---------------------------------------------------------------------------
# 5.3 Colloquial Xiaohongshu exercise alignment -> EXERCISE_CATALOG
# ---------------------------------------------------------------------------


def _normalize_alias_key(text: str) -> str:
    lowered = text.strip().lower()
    return _NORMALIZE_STRIP_RE.sub("", lowered)


EXERCISE_ALIAS_MAP: dict[str, PlanExerciseCode] = {
    # squat (vision)
    "深蹲": PlanExerciseCode.SQUAT,
    "自重深蹲": PlanExerciseCode.SQUAT,
    "空气深蹲": PlanExerciseCode.SQUAT,
    "徒手深蹲": PlanExerciseCode.SQUAT,
    "相扑深蹲": PlanExerciseCode.SQUAT,
    "高脚杯深蹲": PlanExerciseCode.SQUAT,
    "宽距深蹲": PlanExerciseCode.SQUAT,
    "窄距深蹲": PlanExerciseCode.SQUAT,
    "标准深蹲": PlanExerciseCode.SQUAT,
    "squat": PlanExerciseCode.SQUAT,
    # pushup (vision)
    "俯卧撑": PlanExerciseCode.PUSHUP,
    "标准俯卧撑": PlanExerciseCode.PUSHUP,
    "宽距俯卧撑": PlanExerciseCode.PUSHUP,
    "窄距俯卧撑": PlanExerciseCode.PUSHUP,
    "跪姿俯卧撑": PlanExerciseCode.PUSHUP,
    "钻石俯卧撑": PlanExerciseCode.PUSHUP,
    "徒手俯卧撑": PlanExerciseCode.PUSHUP,
    "pushup": PlanExerciseCode.PUSHUP,
    # bicep_curl (vision)
    "哑铃弯举": PlanExerciseCode.BICEP_CURL,
    "二头弯举": PlanExerciseCode.BICEP_CURL,
    "哑铃二头弯举": PlanExerciseCode.BICEP_CURL,
    "锤式弯举": PlanExerciseCode.BICEP_CURL,
    "肱二头肌弯举": PlanExerciseCode.BICEP_CURL,
    "交替弯举": PlanExerciseCode.BICEP_CURL,
    "站姿弯举": PlanExerciseCode.BICEP_CURL,
    "bicepcurl": PlanExerciseCode.BICEP_CURL,
    # shoulder_press (vision)
    "过头推举": PlanExerciseCode.SHOULDER_PRESS,
    "哑铃推举": PlanExerciseCode.SHOULDER_PRESS,
    "哑铃肩推": PlanExerciseCode.SHOULDER_PRESS,
    "肩推": PlanExerciseCode.SHOULDER_PRESS,
    "阿诺德推举": PlanExerciseCode.SHOULDER_PRESS,
    "站姿推举": PlanExerciseCode.SHOULDER_PRESS,
    "坐姿推举": PlanExerciseCode.SHOULDER_PRESS,
    "shoulderpress": PlanExerciseCode.SHOULDER_PRESS,
    # lunge (vision)
    "弓箭步蹲": PlanExerciseCode.LUNGE,
    "箭步蹲": PlanExerciseCode.LUNGE,
    "保加利亚分腿蹲": PlanExerciseCode.LUNGE,
    "后撤箭步蹲": PlanExerciseCode.LUNGE,
    "交替箭步蹲": PlanExerciseCode.LUNGE,
    "剪蹲": PlanExerciseCode.LUNGE,
    "弓步蹲": PlanExerciseCode.LUNGE,
    "分腿蹲": PlanExerciseCode.LUNGE,
    "lunge": PlanExerciseCode.LUNGE,
    # glute_bridge (vision)
    "仰卧臀桥": PlanExerciseCode.GLUTE_BRIDGE,
    "臀桥": PlanExerciseCode.GLUTE_BRIDGE,
    "单腿臀桥": PlanExerciseCode.GLUTE_BRIDGE,
    "负重臀桥": PlanExerciseCode.GLUTE_BRIDGE,
    "蛙式臀桥": PlanExerciseCode.GLUTE_BRIDGE,
    "glutebridge": PlanExerciseCode.GLUTE_BRIDGE,
    # plank (auxiliary)
    "平板支撑": PlanExerciseCode.PLANK,
    "侧平板": PlanExerciseCode.PLANK,
    "死虫": PlanExerciseCode.PLANK,
    "死虫式": PlanExerciseCode.PLANK,
    "卷腹": PlanExerciseCode.PLANK,
    "核心支撑": PlanExerciseCode.PLANK,
    "俄罗斯转体": PlanExerciseCode.PLANK,
    "plank": PlanExerciseCode.PLANK,
    # band_row (auxiliary)
    "弹力带划船": PlanExerciseCode.BAND_ROW,
    "哑铃划船": PlanExerciseCode.BAND_ROW,
    "俯身划船": PlanExerciseCode.BAND_ROW,
    "高位下拉": PlanExerciseCode.BAND_ROW,
    "w字背肌": PlanExerciseCode.BAND_ROW,
    "超人式": PlanExerciseCode.BAND_ROW,
    "弹力带下拉": PlanExerciseCode.BAND_ROW,
    "bandrow": PlanExerciseCode.BAND_ROW,
    # bird_dog (auxiliary)
    "鸟狗式": PlanExerciseCode.BIRD_DOG,
    "鸟狗式核心": PlanExerciseCode.BIRD_DOG,
    "鸟狗式核心控制": PlanExerciseCode.BIRD_DOG,
    "猫牛式": PlanExerciseCode.BIRD_DOG,
    "下背稳定": PlanExerciseCode.BIRD_DOG,
    "birddog": PlanExerciseCode.BIRD_DOG,
    # wall_pushup (auxiliary)
    "扶墙俯卧撑": PlanExerciseCode.WALL_PUSHUP,
    "上斜俯卧撑": PlanExerciseCode.WALL_PUSHUP,
    "推墙训练": PlanExerciseCode.WALL_PUSHUP,
    "推墙俯卧撑": PlanExerciseCode.WALL_PUSHUP,
    "wallpushup": PlanExerciseCode.WALL_PUSHUP,
    # calf_raise (auxiliary)
    "站姿提踵": PlanExerciseCode.CALF_RAISE,
    "提踵": PlanExerciseCode.CALF_RAISE,
    "小腿拉伸发力": PlanExerciseCode.CALF_RAISE,
    "坐姿提踵": PlanExerciseCode.CALF_RAISE,
    "calfraise": PlanExerciseCode.CALF_RAISE,
    # dynamic_stretch (auxiliary)
    "动态拉伸": PlanExerciseCode.DYNAMIC_STRETCH,
    "全身拉伸": PlanExerciseCode.DYNAMIC_STRETCH,
    "全身动态拉伸": PlanExerciseCode.DYNAMIC_STRETCH,
    "全身动态拉伸恢复": PlanExerciseCode.DYNAMIC_STRETCH,
    "开肩拉伸": PlanExerciseCode.DYNAMIC_STRETCH,
    "泡沫轴放松": PlanExerciseCode.DYNAMIC_STRETCH,
    "有氧热身": PlanExerciseCode.DYNAMIC_STRETCH,
    "燃脂操": PlanExerciseCode.DYNAMIC_STRETCH,
    "拉伸放松": PlanExerciseCode.DYNAMIC_STRETCH,
    "dynamicstretch": PlanExerciseCode.DYNAMIC_STRETCH,
}

# Precomputed normalized lookup sorted by alias length descending (longest-match first),
# tie-breaking lexicographically for 100% determinism.
_NORMALIZED_ALIAS_PAIRS: tuple[tuple[str, PlanExerciseCode], ...] = tuple(
    sorted(
        {_normalize_alias_key(alias): code for alias, code in EXERCISE_ALIAS_MAP.items()}.items(),
        key=lambda pair: (-len(pair[0]), pair[0]),
    )
)
_EXACT_NORMALIZED_ALIAS_MAP: dict[str, PlanExerciseCode] = dict(_NORMALIZED_ALIAS_PAIRS)


def match_exercise_alias(raw_name: str) -> PlanExerciseCode | None:
    """Resolve a colloquial Chinese/English exercise name via longest-match."""
    if not raw_name or not raw_name.strip():
        return None

    stripped = raw_name.strip()
    try:
        return PlanExerciseCode(stripped.lower())
    except ValueError:
        pass

    normalized = _normalize_alias_key(stripped)
    if not normalized:
        return None

    exact = _EXACT_NORMALIZED_ALIAS_MAP.get(normalized)
    if exact is not None:
        return exact

    for alias_key, code in _NORMALIZED_ALIAS_PAIRS:
        if alias_key in normalized:
            return code
    return None


def align_exercise_name(raw_name: str) -> ExerciseAlignmentItem:
    """Align a colloquial exercise label to EXERCISE_CATALOG and return ExerciseAlignmentItem."""
    cleaned = raw_name.strip()
    matched_code = match_exercise_alias(cleaned)
    if matched_code is None:
        return ExerciseAlignmentItem(
            raw_name=cleaned or raw_name,
            matched_code=None,
            standard_name=None,
            vision_supported=False,
            target_muscles=[],
            alignment_note=(
                "未命中系统 12 项标准动作目录，编排时将按画像与安全护栏替换为等效合规动作"
            ),
        )

    spec = EXERCISE_CATALOG[matched_code]
    if spec.vision_supported:
        note = f"已对齐标准动作「{spec.name}」，支持 AI 实时姿态纠偏与计次"
    else:
        note = f"已对齐标准动作「{spec.name}」（辅助训练动作）"

    return ExerciseAlignmentItem(
        raw_name=cleaned,
        matched_code=matched_code,
        standard_name=spec.name,
        vision_supported=spec.vision_supported,
        target_muscles=list(spec.primary_muscles),
        alignment_note=note,
    )


def align_exercise_names(raw_names: Sequence[str]) -> list[ExerciseAlignmentItem]:
    """Batch-align colloquial exercise labels while deduplicating by normalized text."""
    seen: set[str] = set()
    items: list[ExerciseAlignmentItem] = []
    for raw in raw_names:
        cleaned = raw.strip()
        if not cleaned:
            continue
        key = _normalize_alias_key(cleaned) or cleaned.lower()
        if key in seen:
            continue
        seen.add(key)
        items.append(align_exercise_name(cleaned))
    return items


def extract_exercises_from_text(text: str) -> list[ExerciseAlignmentItem]:
    """Scan free-form guide text for known colloquial aliases in deterministic order."""
    if not text or not text.strip():
        return []
    normalized = _normalize_alias_key(text)
    if not normalized:
        return []

    found_codes: list[tuple[int, str, PlanExerciseCode]] = []
    seen_codes: set[PlanExerciseCode] = set()
    # Find longest aliases first so e.g. '扶墙俯卧撑' claims its span before '俯卧撑'
    occupied_spans: list[tuple[int, int]] = []
    for alias_key, code in _NORMALIZED_ALIAS_PAIRS:
        idx = normalized.find(alias_key)
        if idx == -1:
            continue
        span_end = idx + len(alias_key)
        if any(not (span_end <= s or idx >= e) for s, e in occupied_spans):
            continue
        occupied_spans.append((idx, span_end))
        if code not in seen_codes:
            seen_codes.add(code)
            found_codes.append((idx, alias_key, code))

    found_codes.sort(key=lambda item: (item[0], item[2].value))
    return [align_exercise_name(alias) for _, alias, _ in found_codes]


# ---------------------------------------------------------------------------
# 5.4 Built-in curated Xiaohongshu fitness guides & deterministic retriever
# ---------------------------------------------------------------------------


CURATED_XHS_GUIDES: tuple[CuratedXhsGuide, ...] = (
    CuratedXhsGuide(
        guide_id="xhs_curated_01",
        title="无跑跳不伤膝！居家徒手全身燃脂循环周计划",
        author_style="小红书体能教练笔记 · 零器械护膝燃脂",
        goal_tags=(PrimaryGoal.FAT_LOSS,),
        equipment_tags=(EquipmentKey.BODYWEIGHT, EquipmentKey.YOGA_MAT),
        injury_safe_tags=(ChronicInjuryKey.KNEE,),
        keywords=("减脂", "燃脂", "膝盖", "不伤膝", "无跑跳", "无器械", "徒手", "15分钟", "新手"),
        split_pattern="上肢推举控制 + 臀核低冲击循环 + 动态恢复",
        excerpt=(
            "膝盖敏感也能居家高效掉秤：去掉开合跳与高冲击深蹲，用仰卧臀桥、标准俯卧撑、"
            "平板支撑与鸟狗式构建 20-30 分钟代谢循环，练一休一避免关节积劳。"
        ),
        key_takeaways=(
            "采用低膝压复合循环维持心率，避免跑跳冲击半月板",
            "组间休息控制在 45 秒以内，兼顾心肺消耗与动作标准度",
            "每周保留 2-3 天主动拉伸与恢复日，防止疲劳堆积",
        ),
        pitfalls=(
            "膝盖不适期切忌强行做深度箭步蹲或高速跳蹲",
            "不要盲目拉长单次时长，动作变形后应立即降组减量",
        ),
        recommended_exercises=(
            PlanExerciseCode.GLUTE_BRIDGE,
            PlanExerciseCode.PUSHUP,
            PlanExerciseCode.PLANK,
            PlanExerciseCode.BIRD_DOG,
            PlanExerciseCode.DYNAMIC_STRETCH,
        ),
    ),
    CuratedXhsGuide(
        guide_id="xhs_curated_02",
        title="居家高效燃脂塑形周课表：全身复合动作间歇分化",
        author_style="小红书燃脂打卡热帖 · 复合代谢流",
        goal_tags=(PrimaryGoal.FAT_LOSS,),
        equipment_tags=(EquipmentKey.BODYWEIGHT, EquipmentKey.DUMBBELLS),
        injury_safe_tags=(),
        keywords=("减脂", "燃脂", "塑形", "掉秤", "全身", "深蹲", "俯卧撑", "哑铃"),
        split_pattern="下肢代谢循环 / 上肢推拉循环 / 核心间歇分化",
        excerpt=(
            "优先把深蹲、俯卧撑、弓箭步蹲等大肌群多关节动作排在体力充沛的前半段，"
            "配合平板支撑与哑铃弯举拉高整体能量消耗，每周 4 练高效刷脂。"
        ),
        key_takeaways=(
            "大肌群多关节动作优先安排，提升单次训练能量消耗效率",
            "下肢与上肢隔日交替排布，给肌群至少 48 小时恢复窗口",
            "训练末尾保留 5-8 分钟全身动态拉伸，减轻次日酸痛",
        ),
        pitfalls=(
            "连续两天高容量练腿极易引发股四头肌过劳和代偿弓背",
            "追求速度而忽略离心控制会显著降低动作质量分",
        ),
        recommended_exercises=(
            PlanExerciseCode.SQUAT,
            PlanExerciseCode.PUSHUP,
            PlanExerciseCode.LUNGE,
            PlanExerciseCode.BICEP_CURL,
            PlanExerciseCode.PLANK,
        ),
    ),
    CuratedXhsGuide(
        guide_id="xhs_curated_03",
        title="居家哑铃+弹力带增肌4分化：推/拉/腿/核心精准渐进",
        author_style="小红书力量训练干货 · 家庭器械增肌",
        goal_tags=(PrimaryGoal.MUSCLE_GAIN,),
        equipment_tags=(
            EquipmentKey.BODYWEIGHT,
            EquipmentKey.DUMBBELLS,
            EquipmentKey.RESISTANCE_BAND,
        ),
        injury_safe_tags=(),
        keywords=("增肌", "力量", "哑铃", "弹力带", "推拉腿", "塑形", "增重", "线条"),
        split_pattern="推类上肢 / 拉类上肢 / 下肢力量 / 核心巩固 4 分化",
        excerpt=(
            "仅靠一对哑铃和弹力带也能完成标准推拉腿分化：推日专注俯卧撑与过头推举，"
            "拉日强化弹力带划船与哑铃弯举，腿日深蹲配箭步蹲与臀桥，循序渐进。"
        ),
        key_takeaways=(
            "推/拉/腿明确分化，让每块目标肌群获得充分刺激与 72h 恢复",
            "每个主动作保持 3-4 组标准全程幅度，拒绝借力晃动",
            "下放离心阶段控制 2 秒，放大肌肥大机械张力",
        ),
        pitfalls=(
            "哑铃弯举切忌甩腰抬肘借力，宁降重量保标准",
            "过头推举时核心不收紧会导致腰椎反弓代偿",
        ),
        recommended_exercises=(
            PlanExerciseCode.SQUAT,
            PlanExerciseCode.PUSHUP,
            PlanExerciseCode.SHOULDER_PRESS,
            PlanExerciseCode.BAND_ROW,
            PlanExerciseCode.BICEP_CURL,
            PlanExerciseCode.GLUTE_BRIDGE,
        ),
    ),
    CuratedXhsGuide(
        guide_id="xhs_curated_04",
        title="零器械徒手增肌指南：高张力离心控制周训练表",
        author_style="小红书自重力量博主 · 徒手渐进负荷",
        goal_tags=(PrimaryGoal.MUSCLE_GAIN,),
        equipment_tags=(EquipmentKey.BODYWEIGHT, EquipmentKey.YOGA_MAT),
        injury_safe_tags=(),
        keywords=("增肌", "徒手", "无器械", "自重", "深蹲", "俯卧撑", "臀桥", "新手"),
        split_pattern="下肢自重力量 / 上肢推力强化 / 臀核控制 交替分化",
        excerpt=(
            "没有哑铃也能通过放慢离心节奏和顶峰停顿实现肌肉维度增长："
            "深蹲、标准俯卧撑、弓箭步蹲、仰卧臀桥搭配平板支撑，稳定进阶。"
        ),
        key_takeaways=(
            "自重增肌的核心在于全程幅度达标与 2 秒慢速离心下放",
            "上下肢交替训练避免局部连续过载",
            "配合视觉纠偏监控每组最后几次动作不走形",
        ),
        pitfalls=(
            "俯卧撑塌腰或深蹲半程都会大幅削弱目标肌群有效刺激",
            "切忌每天练同一肌群，肌肉是在休息恢复期生长的",
        ),
        recommended_exercises=(
            PlanExerciseCode.SQUAT,
            PlanExerciseCode.PUSHUP,
            PlanExerciseCode.LUNGE,
            PlanExerciseCode.GLUTE_BRIDGE,
            PlanExerciseCode.PLANK,
        ),
    ),
    CuratedXhsGuide(
        guide_id="xhs_curated_05",
        title="打工族体态急救！7天改善圆肩驼背与骨盆前倾",
        author_style="小红书体态康复笔记 · 久坐办公救星",
        goal_tags=(PrimaryGoal.POSTURE_CORRECTION,),
        equipment_tags=(
            EquipmentKey.BODYWEIGHT,
            EquipmentKey.RESISTANCE_BAND,
            EquipmentKey.YOGA_MAT,
        ),
        injury_safe_tags=(ChronicInjuryKey.KNEE, ChronicInjuryKey.LOWER_BACK),
        keywords=("圆肩", "驼背", "体态", "开肩", "背薄", "久坐", "骨盆前倾", "弹力带", "上背"),
        split_pattern="上背拉链唤醒 + 臀核骨盆复位 + 胸肩动态开合",
        excerpt=(
            "久坐伏案容易胸肌紧张、上背与臀肌无力：以弹力带划船激活中下斜方肌，"
            "仰卧臀桥与鸟狗式稳定骨盆中立，搭配动态拉伸彻底打开紧绷前链。"
        ),
        key_takeaways=(
            "先放松紧张胸肩与髋屈肌，再强化薄弱上背与臀大肌",
            "弹力带划船顶峰收紧肩胛骨 1 秒，显著改善含胸圆肩",
            "鸟狗式与仰卧臀桥对膝盖和下背温和友好，适合长期坚持",
        ),
        pitfalls=(
            "体态改善期避免大负荷猛拉或耸肩代偿",
            "不要只做拉伸不练力量，弱肌群不激活体态很快反弹",
        ),
        recommended_exercises=(
            PlanExerciseCode.BAND_ROW,
            PlanExerciseCode.GLUTE_BRIDGE,
            PlanExerciseCode.BIRD_DOG,
            PlanExerciseCode.DYNAMIC_STRETCH,
        ),
    ),
    CuratedXhsGuide(
        guide_id="xhs_curated_06",
        title="纯徒手零伤痛体态唤醒：无肩压无膝压居家舒展周表",
        author_style="小红书温和体态博主 · 三关节友好方案",
        goal_tags=(PrimaryGoal.POSTURE_CORRECTION, PrimaryGoal.RECOVERY_WELLNESS),
        equipment_tags=(EquipmentKey.BODYWEIGHT, EquipmentKey.YOGA_MAT),
        injury_safe_tags=(
            ChronicInjuryKey.KNEE,
            ChronicInjuryKey.SHOULDER,
            ChronicInjuryKey.LOWER_BACK,
        ),
        keywords=("体态", "圆肩", "驼背", "无器械", "徒手", "膝盖", "肩膀", "腰疼", "护腰", "新手"),
        split_pattern="臀桥骨盆激活 + 鸟狗式脊柱控制 + 动态拉伸舒展",
        excerpt=(
            "同时存在膝盖、肩部或下背不适时的居家体态方案：全程在瑜伽垫完成，"
            "避开高膝压深蹲与过头推举，用仰卧臀桥、鸟狗式、站姿提踵与动态拉伸稳步改善体态。"
        ),
        key_takeaways=(
            "严格规避高膝压、高肩压与高腰椎剪切负荷动作",
            "每次动作注重呼吸协同与脊柱中立位控制",
            "适合零基础或久坐酸痛人群作为 15-30 分钟日常习惯",
        ),
        pitfalls=(
            "仰卧臀桥顶髋时切忌过度顶腰导致下背挤压",
            "肩部不适期禁止勉强撑起标准俯卧撑或过头推举",
        ),
        recommended_exercises=(
            PlanExerciseCode.GLUTE_BRIDGE,
            PlanExerciseCode.BIRD_DOG,
            PlanExerciseCode.CALF_RAISE,
            PlanExerciseCode.DYNAMIC_STRETCH,
        ),
    ),
    CuratedXhsGuide(
        guide_id="xhs_curated_07",
        title="居家马甲线与深层核心稳定计划：拒绝借力代偿",
        author_style="小红书马甲线打卡热帖 · 核心雕刻",
        goal_tags=(PrimaryGoal.CORE_STRENGTH,),
        equipment_tags=(EquipmentKey.BODYWEIGHT, EquipmentKey.YOGA_MAT),
        injury_safe_tags=(ChronicInjuryKey.KNEE, ChronicInjuryKey.SHOULDER),
        keywords=(
            "马甲线",
            "核心",
            "腹肌",
            "平板支撑",
            "臀桥",
            "鸟狗式",
            "无器械",
            "徒手",
            "15分钟",
        ),
        split_pattern="静态抗伸展核心 / 动态抗旋转稳定 / 臀核协同分化",
        excerpt=(
            "真正练出紧致马甲线不靠猛做仰卧起坐伤腰，而是用平板支撑、鸟狗式核心控制"
            "与仰卧臀桥全面激活腹横肌与骨盆底肌，单次 15-25 分钟精准高效。"
        ),
        key_takeaways=(
            "核心训练重质量不重盲目堆时长，保持骨盆微后倾不塌腰",
            "静态支撑与动态对侧伸展结合，全面提升躯干抗旋转能力",
            "无器械瑜伽垫即可完成，零膝压零高肩压负担",
        ),
        pitfalls=(
            "平板支撑塌腰会把压力全部转移到腰椎而非腹部",
            "憋气硬撑会导致头晕与代偿，全程保持均匀呼气收肋",
        ),
        recommended_exercises=(
            PlanExerciseCode.PLANK,
            PlanExerciseCode.BIRD_DOG,
            PlanExerciseCode.GLUTE_BRIDGE,
            PlanExerciseCode.DYNAMIC_STRETCH,
        ),
    ),
    CuratedXhsGuide(
        guide_id="xhs_curated_08",
        title="护腰核心强化攻略：下背僵硬人群专属脊柱稳定方案",
        author_style="小红书物理治疗师科普 · 护腰核心",
        goal_tags=(PrimaryGoal.CORE_STRENGTH,),
        equipment_tags=(EquipmentKey.BODYWEIGHT, EquipmentKey.YOGA_MAT),
        injury_safe_tags=(
            ChronicInjuryKey.LOWER_BACK,
            ChronicInjuryKey.KNEE,
            ChronicInjuryKey.SHOULDER,
        ),
        keywords=("核心", "护腰", "下背", "腰疼", "僵硬", "鸟狗式", "臀桥", "徒手", "无器械"),
        split_pattern="鸟狗式神经激活 + 仰卧臀桥臀部代偿解放 + 温和拉伸",
        excerpt=(
            "下背发紧时应暂停平板支撑与大角度前倾深蹲，改用鸟狗式核心控制与仰卧臀桥"
            "温和强化核心与臀部，把腰椎压力重新分摊给深层稳定肌群。"
        ),
        key_takeaways=(
            "下背僵硬阶段优先选择低腰椎剪切力的四点跪姿与仰卧动作",
            "强化臀大肌可显著减轻日常站立和弯腰时的下背代偿",
            "每组动作慢起慢落，出现刺痛立即停止并切换动态拉伸",
        ),
        pitfalls=(
            "腰背发紧时硬撑长时平板或做深蹲极易加重竖脊肌痉挛",
            "鸟狗式抬腿过高会导致腰椎塌陷，保持躯干平直即可",
        ),
        recommended_exercises=(
            PlanExerciseCode.BIRD_DOG,
            PlanExerciseCode.GLUTE_BRIDGE,
            PlanExerciseCode.CALF_RAISE,
            PlanExerciseCode.DYNAMIC_STRETCH,
        ),
    ),
    CuratedXhsGuide(
        guide_id="xhs_curated_09",
        title="高疲劳周期主动恢复指南：低负荷激活+全身动态拉伸",
        author_style="小红书科学减载笔记 · 过劳修复",
        goal_tags=(PrimaryGoal.RECOVERY_WELLNESS,),
        equipment_tags=(EquipmentKey.BODYWEIGHT, EquipmentKey.YOGA_MAT),
        injury_safe_tags=(
            ChronicInjuryKey.KNEE,
            ChronicInjuryKey.SHOULDER,
            ChronicInjuryKey.LOWER_BACK,
        ),
        keywords=("恢复", "拉伸", "过劳", "减载", "放松", "睡眠", "压力", "无器械", "15分钟"),
        split_pattern="低负荷臀核唤醒 + 关节灵活度流动 + 充分休息日",
        excerpt=(
            "连续高强度训练或熬夜状态低迷时，主动恢复比硬扛大重量更有价值："
            "15-20 分钟动态拉伸搭配轻负荷臀桥与鸟狗式，加速乳酸代谢与神经恢复。"
        ),
        key_takeaways=(
            "过劳与睡眠不足周期将训练量果断下调 30% 以上，优先恢复准备度",
            "利用动态拉伸与低冲击激活促进局部血流，缩短红区肌群恢复时长",
            "保证每周 3-4 天充分睡眠与休息日，为下一周期突破蓄力",
        ),
        pitfalls=(
            "肌群处于 70+ 红区高疲劳状态继续堆容量会显著放大受伤风险",
            "不要用报复性加练弥补睡眠不足导致的掉分",
        ),
        recommended_exercises=(
            PlanExerciseCode.DYNAMIC_STRETCH,
            PlanExerciseCode.BIRD_DOG,
            PlanExerciseCode.GLUTE_BRIDGE,
            PlanExerciseCode.CALF_RAISE,
        ),
    ),
    CuratedXhsGuide(
        guide_id="xhs_curated_10",
        title="居家翘臀不粗腿+马甲线双修：零膝压臀桥与核心分化",
        author_style="小红书塑形人气攻略 · 臀核专线",
        goal_tags=(PrimaryGoal.FAT_LOSS, PrimaryGoal.CORE_STRENGTH),
        equipment_tags=(EquipmentKey.BODYWEIGHT, EquipmentKey.YOGA_MAT),
        injury_safe_tags=(ChronicInjuryKey.KNEE, ChronicInjuryKey.SHOULDER),
        keywords=("翘臀", "马甲线", "减脂", "塑形", "臀桥", "不粗腿", "膝盖", "徒手", "无器械"),
        split_pattern="臀部孤立激活 / 核心收紧 / 低冲击循环 交替排布",
        excerpt=(
            "想要练臀不粗前侧大腿且保护膝盖？以仰卧臀桥为主轴，配合鸟狗式、平板支撑"
            "与站姿提踵精细雕刻下肢线条，全程无高膝压深蹲也能高效塑形。"
        ),
        key_takeaways=(
            "仰卧臀桥顶峰夹臀停顿 1 秒，精准募集臀大肌减少股四头肌代偿",
            "每次下放臀部充分接近地面再顶起，确保全程动作幅度",
            "臀部与核心隔日穿插，线条塑形与燃脂同步推进",
        ),
        pitfalls=(
            "臀桥半程高频弹震既练不到臀又容易引起下背发酸",
            "忽略小腿与髋部拉伸会让下肢视觉显得僵硬紧绷",
        ),
        recommended_exercises=(
            PlanExerciseCode.GLUTE_BRIDGE,
            PlanExerciseCode.BIRD_DOG,
            PlanExerciseCode.PLANK,
            PlanExerciseCode.CALF_RAISE,
            PlanExerciseCode.DYNAMIC_STRETCH,
        ),
    ),
    CuratedXhsGuide(
        guide_id="xhs_curated_11",
        title="肩部不适期也能练的力量维持周计划：护肩推拉替代方案",
        author_style="小红书护肩力量指南 · 伤病期不停练",
        goal_tags=(PrimaryGoal.MUSCLE_GAIN, PrimaryGoal.FAT_LOSS),
        equipment_tags=(
            EquipmentKey.BODYWEIGHT,
            EquipmentKey.DUMBBELLS,
            EquipmentKey.RESISTANCE_BAND,
        ),
        injury_safe_tags=(ChronicInjuryKey.SHOULDER,),
        keywords=("增肌", "肩膀", "肩部", "护肩", "哑铃", "弹力带", "臀腿", "力量", "手臂"),
        split_pattern="下肢力量主导 / 护肩拉类与二头 / 核心稳态 分化",
        excerpt=(
            "肩峰撞击或肩部不适期暂停所有过头推举与俯卧撑，改为深蹲、仰卧臀桥、"
            "弹力带划船与哑铃弯举维持全身肌肉量，安全渡过肩部敏感期。"
        ),
        key_takeaways=(
            "肩部不适期 100% 规避过头推举与胸肩推类动作，防止肌腱反复刺激",
            "通过下肢复合训练与温和水平拉类维持高水平力量输出",
            "哑铃弯举时大臂贴紧身体两侧，零肩关节前移代偿",
        ),
        pitfalls=(
            "肩痛期间做俯卧撑或扶墙俯卧撑仍会压迫肩袖前束",
            "弹力带划船切忌耸肩，保持沉肩向后夹背",
        ),
        recommended_exercises=(
            PlanExerciseCode.SQUAT,
            PlanExerciseCode.GLUTE_BRIDGE,
            PlanExerciseCode.BAND_ROW,
            PlanExerciseCode.BICEP_CURL,
            PlanExerciseCode.BIRD_DOG,
        ),
    ),
    CuratedXhsGuide(
        guide_id="xhs_curated_12",
        title="久坐肩颈僵硬放松+弹力带轻阻力唤醒周方案",
        author_style="小红书轻运动打卡 · 办公室舒展",
        goal_tags=(PrimaryGoal.RECOVERY_WELLNESS, PrimaryGoal.POSTURE_CORRECTION),
        equipment_tags=(
            EquipmentKey.BODYWEIGHT,
            EquipmentKey.RESISTANCE_BAND,
            EquipmentKey.YOGA_MAT,
        ),
        injury_safe_tags=(ChronicInjuryKey.KNEE, ChronicInjuryKey.LOWER_BACK),
        keywords=("拉伸", "放松", "肩颈", "久坐", "恢复", "体态", "弹力带", "15分钟", "新手"),
        split_pattern="弹力带背肌唤醒 + 臀核温和激活 + 全身动态拉伸",
        excerpt=(
            "下班疲惫不想大汗淋漓？15-20 分钟弹力带划船配鸟狗式和动态拉伸，"
            "松解肩颈斜方肌紧张同时重建背部发力感，轻松养成周更运动习惯。"
        ),
        key_takeaways=(
            "轻阻力高控制次数更适合缓解久坐后的肩颈僵硬",
            "搭配呼吸节律完成全身动态拉伸，显著提升晚间睡眠质量",
            "零膝压零高腰压设计，恢复日也能安心执行",
        ),
        pitfalls=(
            "拉伸动作切忌暴力弹振，保持柔和可控的活动范围",
            "弹力带阻力过大会引发斜方肌上束代偿发紧",
        ),
        recommended_exercises=(
            PlanExerciseCode.BAND_ROW,
            PlanExerciseCode.BIRD_DOG,
            PlanExerciseCode.GLUTE_BRIDGE,
            PlanExerciseCode.DYNAMIC_STRETCH,
        ),
    ),
)


def match_curated_guides(
    profile: UserProfileInput,
    custom_goal_input: str | None = None,
    *,
    top_k: int = 3,
) -> list[CuratedXhsGuide]:
    """Deterministically rank built-in Xiaohongshu guides per docs/04 §5.4 scoring rules."""
    if top_k <= 0:
        return []

    user_equipment = set(profile.available_equipment)
    user_injuries = set(profile.chronic_injuries)
    is_bodyweight_only = (
        EquipmentKey.DUMBBELLS not in user_equipment
        and EquipmentKey.RESISTANCE_BAND not in user_equipment
    )
    query_blob = f"{custom_goal_input or ''} {profile.custom_goal_note or ''}".lower()

    scored: list[tuple[int, str, CuratedXhsGuide]] = []
    for guide in CURATED_XHS_GUIDES:
        score = 0

        # 1. Primary goal match (+40)
        if profile.primary_goal in guide.goal_tags:
            score += 40

        # 2. Equipment compatibility match (+25)
        guide_req_eq = {
            eq
            for eq in guide.equipment_tags
            if eq in (EquipmentKey.DUMBBELLS, EquipmentKey.RESISTANCE_BAND)
        }
        if is_bodyweight_only:
            if not guide_req_eq:
                score += 25
        else:
            if guide_req_eq and guide_req_eq.issubset(user_equipment):
                score += 25
            elif not guide_req_eq:
                score += 10

        # 3. Chronic injury safety match (+25 full / +12 partial)
        if user_injuries:
            safe_set = set(guide.injury_safe_tags)
            if user_injuries.issubset(safe_set):
                score += 25
            elif user_injuries & safe_set:
                score += 12

        # 4. Custom goal keyword hits (+10 each, capped at +30)
        kw_bonus = 0
        for kw in guide.keywords:
            if kw.lower() in query_blob:
                kw_bonus += 10
                if kw_bonus >= 30:
                    kw_bonus = 30
                    break
        score += kw_bonus

        scored.append((score, guide.guide_id, guide))

    scored.sort(key=lambda item: (-item[0], item[1]))
    return [item[2] for item in scored[:top_k]]


def curated_guide_to_source_item(guide: CuratedXhsGuide) -> GuideSourceItem:
    """Convert a built-in CuratedXhsGuide into an OpenAPI GuideSourceItem DTO."""
    return GuideSourceItem(
        guide_id=guide.guide_id,
        title=guide.title,
        source_type=GuideSourceType.CURATED_FALLBACK,
        url=None,
        author_label=guide.author_style,
        excerpt=guide.excerpt,
        key_points=list(guide.key_takeaways),
    )


def build_xhs_search_query(
    profile: UserProfileInput,
    custom_goal_input: str | None = None,
) -> str:
    """Construct a deterministic Xiaohongshu search query from profile and optional custom goal."""
    parts: list[str] = ["小红书", "居家健身", GOAL_DISPLAY_NAMES[profile.primary_goal], "周计划"]

    equipment = set(profile.available_equipment)
    if (
        EquipmentKey.DUMBBELLS not in equipment
        and EquipmentKey.RESISTANCE_BAND not in equipment
    ):
        parts.append("无器械徒手")
    else:
        if EquipmentKey.DUMBBELLS in equipment:
            parts.append("哑铃")
        if EquipmentKey.RESISTANCE_BAND in equipment:
            parts.append("弹力带")

    injuries = set(profile.chronic_injuries)
    if ChronicInjuryKey.KNEE in injuries:
        parts.append("不伤膝")
    if ChronicInjuryKey.SHOULDER in injuries:
        parts.append("护肩")
    if ChronicInjuryKey.LOWER_BACK in injuries:
        parts.append("护腰")

    note = (custom_goal_input or profile.custom_goal_note or "").strip()
    if note:
        parts.append(note[:40])

    return " ".join(parts)


# ---------------------------------------------------------------------------
# 5.5 7-day deterministic weekly planner & post-LLM guardrail enforcement
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class _SplitDayTemplate:
    title: str
    exercises: tuple[PlanExerciseCode, ...]


_GOAL_SPLIT_TEMPLATES: dict[PrimaryGoal, tuple[_SplitDayTemplate, ...]] = {
    PrimaryGoal.FAT_LOSS: (
        _SplitDayTemplate(
            title="全身燃脂循环 A",
            exercises=(
                PlanExerciseCode.SQUAT,
                PlanExerciseCode.PUSHUP,
                PlanExerciseCode.PLANK,
                PlanExerciseCode.DYNAMIC_STRETCH,
            ),
        ),
        _SplitDayTemplate(
            title="核心与臀腿代谢激活",
            exercises=(
                PlanExerciseCode.GLUTE_BRIDGE,
                PlanExerciseCode.BIRD_DOG,
                PlanExerciseCode.CALF_RAISE,
                PlanExerciseCode.DYNAMIC_STRETCH,
            ),
        ),
        _SplitDayTemplate(
            title="上肢推拉与下肢间歇 B",
            exercises=(
                PlanExerciseCode.PUSHUP,
                PlanExerciseCode.BAND_ROW,
                PlanExerciseCode.LUNGE,
                PlanExerciseCode.PLANK,
            ),
        ),
        _SplitDayTemplate(
            title="低冲击臀核燃脂塑形",
            exercises=(
                PlanExerciseCode.GLUTE_BRIDGE,
                PlanExerciseCode.BICEP_CURL,
                PlanExerciseCode.BIRD_DOG,
                PlanExerciseCode.DYNAMIC_STRETCH,
            ),
        ),
        _SplitDayTemplate(
            title="全身代谢间歇巩固 C",
            exercises=(
                PlanExerciseCode.SQUAT,
                PlanExerciseCode.SHOULDER_PRESS,
                PlanExerciseCode.PLANK,
                PlanExerciseCode.CALF_RAISE,
            ),
        ),
        _SplitDayTemplate(
            title="主动恢复与核心拉伸",
            exercises=(
                PlanExerciseCode.BIRD_DOG,
                PlanExerciseCode.GLUTE_BRIDGE,
                PlanExerciseCode.DYNAMIC_STRETCH,
            ),
        ),
    ),
    PrimaryGoal.MUSCLE_GAIN: (
        _SplitDayTemplate(
            title="下肢复合力量强化",
            exercises=(
                PlanExerciseCode.SQUAT,
                PlanExerciseCode.LUNGE,
                PlanExerciseCode.GLUTE_BRIDGE,
                PlanExerciseCode.CALF_RAISE,
            ),
        ),
        _SplitDayTemplate(
            title="上肢推类肌群强化",
            exercises=(
                PlanExerciseCode.PUSHUP,
                PlanExerciseCode.SHOULDER_PRESS,
                PlanExerciseCode.PLANK,
            ),
        ),
        _SplitDayTemplate(
            title="上肢拉类与手臂强化",
            exercises=(
                PlanExerciseCode.BAND_ROW,
                PlanExerciseCode.BICEP_CURL,
                PlanExerciseCode.BIRD_DOG,
            ),
        ),
        _SplitDayTemplate(
            title="臀核稳定与后链巩固",
            exercises=(
                PlanExerciseCode.GLUTE_BRIDGE,
                PlanExerciseCode.PLANK,
                PlanExerciseCode.BIRD_DOG,
                PlanExerciseCode.CALF_RAISE,
            ),
        ),
        _SplitDayTemplate(
            title="全身复合力量进阶",
            exercises=(
                PlanExerciseCode.SQUAT,
                PlanExerciseCode.PUSHUP,
                PlanExerciseCode.BAND_ROW,
            ),
        ),
        _SplitDayTemplate(
            title="肩臂精细雕刻与拉伸",
            exercises=(
                PlanExerciseCode.BICEP_CURL,
                PlanExerciseCode.SHOULDER_PRESS,
                PlanExerciseCode.DYNAMIC_STRETCH,
            ),
        ),
    ),
    PrimaryGoal.POSTURE_CORRECTION: (
        _SplitDayTemplate(
            title="开肩上背体态激活",
            exercises=(
                PlanExerciseCode.BAND_ROW,
                PlanExerciseCode.BIRD_DOG,
                PlanExerciseCode.DYNAMIC_STRETCH,
            ),
        ),
        _SplitDayTemplate(
            title="臀髋稳定与骨盆中立",
            exercises=(
                PlanExerciseCode.GLUTE_BRIDGE,
                PlanExerciseCode.PLANK,
                PlanExerciseCode.DYNAMIC_STRETCH,
            ),
        ),
        _SplitDayTemplate(
            title="肩背平衡与核心控制",
            exercises=(
                PlanExerciseCode.BAND_ROW,
                PlanExerciseCode.WALL_PUSHUP,
                PlanExerciseCode.BIRD_DOG,
                PlanExerciseCode.DYNAMIC_STRETCH,
            ),
        ),
        _SplitDayTemplate(
            title="下肢力线与足踝稳定",
            exercises=(
                PlanExerciseCode.SQUAT,
                PlanExerciseCode.GLUTE_BRIDGE,
                PlanExerciseCode.CALF_RAISE,
                PlanExerciseCode.DYNAMIC_STRETCH,
            ),
        ),
        _SplitDayTemplate(
            title="深层核心与脊柱舒展",
            exercises=(
                PlanExerciseCode.BIRD_DOG,
                PlanExerciseCode.PLANK,
                PlanExerciseCode.DYNAMIC_STRETCH,
            ),
        ),
        _SplitDayTemplate(
            title="全身柔韧与体态放松",
            exercises=(
                PlanExerciseCode.GLUTE_BRIDGE,
                PlanExerciseCode.DYNAMIC_STRETCH,
            ),
        ),
    ),
    PrimaryGoal.CORE_STRENGTH: (
        _SplitDayTemplate(
            title="深层核心与腹横肌强化",
            exercises=(
                PlanExerciseCode.PLANK,
                PlanExerciseCode.BIRD_DOG,
                PlanExerciseCode.GLUTE_BRIDGE,
                PlanExerciseCode.DYNAMIC_STRETCH,
            ),
        ),
        _SplitDayTemplate(
            title="复合动作核心抗旋",
            exercises=(
                PlanExerciseCode.SQUAT,
                PlanExerciseCode.PUSHUP,
                PlanExerciseCode.PLANK,
            ),
        ),
        _SplitDayTemplate(
            title="后链核心与臀部协同",
            exercises=(
                PlanExerciseCode.GLUTE_BRIDGE,
                PlanExerciseCode.BIRD_DOG,
                PlanExerciseCode.BAND_ROW,
                PlanExerciseCode.CALF_RAISE,
            ),
        ),
        _SplitDayTemplate(
            title="核心耐力与上肢控制",
            exercises=(
                PlanExerciseCode.PLANK,
                PlanExerciseCode.WALL_PUSHUP,
                PlanExerciseCode.BIRD_DOG,
                PlanExerciseCode.DYNAMIC_STRETCH,
            ),
        ),
        _SplitDayTemplate(
            title="下肢稳定与核心整合",
            exercises=(
                PlanExerciseCode.LUNGE,
                PlanExerciseCode.GLUTE_BRIDGE,
                PlanExerciseCode.PLANK,
            ),
        ),
        _SplitDayTemplate(
            title="脊柱中立与动态恢复",
            exercises=(
                PlanExerciseCode.BIRD_DOG,
                PlanExerciseCode.DYNAMIC_STRETCH,
            ),
        ),
    ),
    PrimaryGoal.RECOVERY_WELLNESS: (
        _SplitDayTemplate(
            title="温和髋核激活与动态拉伸",
            exercises=(
                PlanExerciseCode.GLUTE_BRIDGE,
                PlanExerciseCode.BIRD_DOG,
                PlanExerciseCode.DYNAMIC_STRETCH,
            ),
        ),
        _SplitDayTemplate(
            title="上肢轻阻力唤醒与舒展",
            exercises=(
                PlanExerciseCode.WALL_PUSHUP,
                PlanExerciseCode.BAND_ROW,
                PlanExerciseCode.DYNAMIC_STRETCH,
            ),
        ),
        _SplitDayTemplate(
            title="下肢循环激活与舒缓",
            exercises=(
                PlanExerciseCode.CALF_RAISE,
                PlanExerciseCode.GLUTE_BRIDGE,
                PlanExerciseCode.DYNAMIC_STRETCH,
            ),
        ),
        _SplitDayTemplate(
            title="脊柱柔韧与动态恢复",
            exercises=(
                PlanExerciseCode.BIRD_DOG,
                PlanExerciseCode.DYNAMIC_STRETCH,
            ),
        ),
        _SplitDayTemplate(
            title="低冲击全身关节唤醒",
            exercises=(
                PlanExerciseCode.GLUTE_BRIDGE,
                PlanExerciseCode.WALL_PUSHUP,
                PlanExerciseCode.DYNAMIC_STRETCH,
            ),
        ),
        _SplitDayTemplate(
            title="深度动态拉伸放松",
            exercises=(PlanExerciseCode.DYNAMIC_STRETCH,),
        ),
    ),
}


def _validate_before_week(before_week: Sequence[WorkoutPlanDay]) -> list[WorkoutPlanDay]:
    if len(before_week) != 7:
        raise ValueError(f"before_week must contain exactly 7 days, got {len(before_week)}")
    return sorted(before_week, key=lambda d: d.day_of_week)


def _is_today_day(day: WorkoutPlanDay, now: datetime) -> bool:
    return day.plan_date == now.date() or day.status in (
        PlanDayStatus.SCHEDULED_TODAY,
        PlanDayStatus.ADJUSTED,
    )


def _select_training_day_slots(
    ordered_week: Sequence[WorkoutPlanDay],
    *,
    target_weekly_days: int,
    now: datetime,
) -> set[int]:
    """Deterministically choose which editable day_of_week slots should be training days."""
    completed_count = sum(1 for d in ordered_week if d.status == PlanDayStatus.COMPLETED)
    editable_days = [d for d in ordered_week if d.status != PlanDayStatus.COMPLETED]
    remaining_needed = max(0, min(target_weekly_days - completed_count, len(editable_days)))
    if remaining_needed == 0:
        return set()
    if remaining_needed == len(editable_days):
        return {d.day_of_week for d in editable_days}

    # Prefer today and upcoming days first; only backfill earlier editable days if required
    today_or_future = [
        d for d in editable_days if d.plan_date >= now.date() or _is_today_day(d, now)
    ]
    past_editable = [d for d in editable_days if d not in today_or_future]

    selected: list[WorkoutPlanDay] = []
    if len(today_or_future) >= remaining_needed:
        pool = today_or_future
        if remaining_needed == 1:
            selected.append(pool[0])
        else:
            # Evenly space across pool while anchoring index 0 (today)
            max_idx = len(pool) - 1
            chosen_indices: list[int] = []
            for i in range(remaining_needed):
                raw_idx = round(i * max_idx / (remaining_needed - 1))
                while raw_idx in chosen_indices and raw_idx < max_idx:
                    raw_idx += 1
                while raw_idx in chosen_indices and raw_idx > 0:
                    raw_idx -= 1
                chosen_indices.append(raw_idx)
            for idx in sorted(chosen_indices):
                selected.append(pool[idx])
    else:
        selected.extend(today_or_future)
        shortfall = remaining_needed - len(selected)
        selected.extend(past_editable[-shortfall:])

    return {d.day_of_week for d in selected}


def _make_profile_calibrated_item(
    code: PlanExerciseCode,
    profile: UserProfileInput,
    *,
    sets_override: int | None = None,
    reps_override: int | None = None,
    duration_override: int | None = None,
    est_min_override: int | None = None,
) -> PlanExerciseItem:
    spec = EXERCISE_CATALOG[code]
    if sets_override is not None:
        sets = max(1, min(6, sets_override))
    elif profile.fitness_level == FitnessLevel.BEGINNER:
        sets = max(2, spec.default_sets - 1) if spec.intensity_tier != "recovery" else 2
    elif profile.fitness_level == FitnessLevel.ADVANCED and profile.session_duration_min >= 40:
        sets = min(5, spec.default_sets + 1) if spec.intensity_tier != "recovery" else 2
    else:
        sets = spec.default_sets

    if spec.is_timed:
        reps = 0
        if duration_override is not None and duration_override > 0:
            duration_sec = max(20, min(300, duration_override))
        elif profile.fitness_level == FitnessLevel.BEGINNER and code == PlanExerciseCode.PLANK:
            duration_sec = 30
        elif profile.fitness_level == FitnessLevel.ADVANCED and code == PlanExerciseCode.PLANK:
            duration_sec = 60
        else:
            duration_sec = spec.default_duration_sec
    else:
        duration_sec = 0
        if reps_override is not None and reps_override > 0:
            reps = max(6, min(40, reps_override))
        elif profile.fitness_level == FitnessLevel.BEGINNER:
            reps = max(8, spec.default_reps - 2)
        elif profile.fitness_level == FitnessLevel.ADVANCED:
            reps = min(20, spec.default_reps + 2)
        else:
            reps = spec.default_reps

    est_min = (
        max(1, min(25, est_min_override))
        if est_min_override is not None
        else spec.default_estimated_min
    )
    return make_plan_exercise_item(
        code,
        sets=sets,
        reps=reps,
        duration_sec=duration_sec,
        estimated_min=est_min,
    )


def _pick_safe_replacement(
    original_code: PlanExerciseCode,
    *,
    safety_ctx: SafetyContext,
    used_codes: set[PlanExerciseCode],
) -> PlanExerciseCode | None:
    for candidate in SAFE_REPLACEMENT_MAP.get(
        original_code,
        (PlanExerciseCode.DYNAMIC_STRETCH,),
    ):
        if candidate not in safety_ctx.forbidden_exercises and candidate not in used_codes:
            return candidate
    for candidate in safety_ctx.allowed_exercises:
        if candidate not in used_codes:
            return candidate
    return None


def _build_day_safety_context(
    profile: UserProfileInput,
    long_term_constraints: Sequence[StateConstraintKey],
    fatigue_map: Mapping[MuscleGroupKey, MuscleFatigueItem],
    readiness_score: float,
    *,
    is_today: bool,
) -> SafetyContext:
    day_constraints = list(long_term_constraints)
    if (
        profile.session_duration_min <= 15
        and StateConstraintKey.TIME_15MIN not in day_constraints
    ):
        day_constraints.append(StateConstraintKey.TIME_15MIN)

    dummy_base = build_plan_snapshot("日课表基线", [])
    effective_fatigue: Mapping[MuscleGroupKey, MuscleFatigueItem] = fatigue_map if is_today else {}
    effective_readiness = readiness_score if is_today else 80.0
    return build_safety_context(
        base_plan=dummy_base,
        fatigue_map=effective_fatigue,
        readiness_score=effective_readiness,
        constraints=day_constraints,
    )


def _build_workout_plan_day(
    template_day: WorkoutPlanDay,
    *,
    title: str,
    status: PlanDayStatus,
    exercises: Sequence[PlanExerciseItem],
) -> WorkoutPlanDay:
    if status == PlanDayStatus.REST or not exercises:
        return WorkoutPlanDay(
            plan_id=template_day.plan_id,
            plan_date=template_day.plan_date,
            day_of_week=template_day.day_of_week,
            day_label=template_day.day_label or DAY_LABELS[template_day.day_of_week],
            title=title or "主动休息恢复日",
            status=PlanDayStatus.REST,
            estimated_duration_min=0,
            total_volume_score=0.0,
            target_muscles=[],
            exercises=[],
            can_launch_trainer=False,
            default_vision_exercise=None,
        )

    snapshot = build_plan_snapshot(title, exercises)
    default_vision: VisionExerciseCode | None = None
    for ex in snapshot.exercises:
        if ex.vision_supported:
            default_vision = VisionExerciseCode(ex.exercise_code.value)
            break

    return WorkoutPlanDay(
        plan_id=template_day.plan_id,
        plan_date=template_day.plan_date,
        day_of_week=template_day.day_of_week,
        day_label=template_day.day_label or DAY_LABELS[template_day.day_of_week],
        title=snapshot.title,
        status=status,
        estimated_duration_min=snapshot.estimated_duration_min,
        total_volume_score=snapshot.total_volume_score,
        target_muscles=snapshot.target_muscles,
        exercises=snapshot.exercises,
        can_launch_trainer=default_vision is not None,
        default_vision_exercise=default_vision,
    )


def _sanitize_day_exercises(
    raw_exercises: Sequence[ProposedDayExercise],
    *,
    profile: UserProfileInput,
    safety_ctx: SafetyContext,
    day_label: str,
    is_today: bool,
    guardrail_notes: list[str],
    record_guardrail_on_replace: bool,
) -> tuple[list[PlanExerciseItem], bool]:
    """Filter/replace unsafe exercises and clamp daily duration <= profile.session_duration_min."""
    triggered = False
    safe_items: list[PlanExerciseItem] = []
    used_codes: set[PlanExerciseCode] = set()

    for raw_ex in raw_exercises:
        code: PlanExerciseCode | None = None
        if isinstance(raw_ex.exercise_code, PlanExerciseCode):
            code = raw_ex.exercise_code
        else:
            code = match_exercise_alias(str(raw_ex.exercise_code))
            if code is None and raw_ex.raw_name:
                code = match_exercise_alias(raw_ex.raw_name)

        if code is None:
            triggered = True
            if record_guardrail_on_replace:
                guardrail_notes.append(
                    f"{day_label}含未收录动作「{raw_ex.exercise_code}」，已由护栏替换为合规动作"
                )
            fallback_code = _pick_safe_replacement(
                PlanExerciseCode.GLUTE_BRIDGE,
                safety_ctx=safety_ctx,
                used_codes=used_codes,
            )
            if fallback_code is not None:
                safe_items.append(_make_profile_calibrated_item(fallback_code, profile))
                used_codes.add(fallback_code)
            continue

        if code in used_codes:
            continue

        if code in safety_ctx.forbidden_exercises:
            if record_guardrail_on_replace:
                triggered = True
                reason_bits: list[str] = []
                spec = EXERCISE_CATALOG[code]
                if (
                    is_today
                    and spec.intensity_tier != "recovery"
                    and any(m in safety_ctx.red_muscles for m in spec.primary_muscles)
                ):
                    red_names = "、".join(
                        MUSCLE_METADATA_BY_KEY[m].display_name
                        for m in spec.primary_muscles
                        if m in safety_ctx.red_muscles
                    )
                    reason_bits.append(f"今日{red_names}处于 72h 红区高疲劳")
                if StateConstraintKey.KNEE_DISCOMFORT in safety_ctx.constraints and (
                    spec.knee_load.value == "high"
                ):
                    reason_bits.append("画像存在膝盖保护约束")
                if StateConstraintKey.SHOULDER_DISCOMFORT in safety_ctx.constraints and (
                    spec.shoulder_load == "high"
                ):
                    reason_bits.append("画像存在肩部保护约束")
                if StateConstraintKey.LOWER_BACK_TIGHT in safety_ctx.constraints and (
                    spec.lower_back_load == "high"
                ):
                    reason_bits.append("画像存在下背保护约束")
                if StateConstraintKey.NO_EQUIPMENT in safety_ctx.constraints and (
                    spec.requires_equipment
                ):
                    reason_bits.append("当前为纯徒手无器械环境")
                reason_text = "、".join(reason_bits) or "触发安全护栏限制"

            replacement = _pick_safe_replacement(
                code,
                safety_ctx=safety_ctx,
                used_codes=used_codes,
            )
            if replacement is not None:
                safe_items.append(_make_profile_calibrated_item(replacement, profile))
                used_codes.add(replacement)
                if record_guardrail_on_replace:
                    guardrail_notes.append(
                        f"{day_label}拦截「{EXERCISE_CATALOG[code].name}」（{reason_text}），"
                        f"安全替换为「{EXERCISE_CATALOG[replacement].name}」"
                    )
            elif record_guardrail_on_replace:
                guardrail_notes.append(
                    f"{day_label}移除高风险动作「{EXERCISE_CATALOG[code].name}」（{reason_text}）"
                )
            continue

        safe_items.append(
            _make_profile_calibrated_item(
                code,
                profile,
                sets_override=raw_ex.sets,
                reps_override=raw_ex.reps,
                duration_override=raw_ex.duration_sec,
                est_min_override=raw_ex.estimated_min,
            )
        )
        used_codes.add(code)

    if not safe_items:
        safe_items.append(
            make_plan_exercise_item(
                PlanExerciseCode.DYNAMIC_STRETCH,
                estimated_min=min(8, profile.session_duration_min),
            )
        )

    duration_cap = max(1, profile.session_duration_min)
    if sum(it.estimated_min for it in safe_items) > duration_cap:
        safe_items = compress_duration_to_cap(safe_items, cap_min=duration_cap)
        if record_guardrail_on_replace:
            triggered = True
            guardrail_notes.append(f"{day_label}单日时长已由护栏钳位至 ≤ {duration_cap} 分钟")

    return safe_items, triggered


def _days_materially_equal(before_day: WorkoutPlanDay, after_day: WorkoutPlanDay) -> bool:
    if (
        before_day.title != after_day.title
        or before_day.status != after_day.status
        or before_day.estimated_duration_min != after_day.estimated_duration_min
        or len(before_day.exercises) != len(after_day.exercises)
    ):
        return False
    for b_ex, a_ex in zip(before_day.exercises, after_day.exercises, strict=True):
        if (
            b_ex.exercise_code != a_ex.exercise_code
            or b_ex.sets != a_ex.sets
            or b_ex.reps != a_ex.reps
            or b_ex.duration_sec != a_ex.duration_sec
            or b_ex.estimated_min != a_ex.estimated_min
        ):
            return False
    return True


def _build_weekly_day_diffs(
    before_week: Sequence[WorkoutPlanDay],
    after_week: Sequence[WorkoutPlanDay],
) -> list[WeeklyPlanDayDiff]:
    diffs: list[WeeklyPlanDayDiff] = []
    for before_day, after_day in zip(before_week, after_week, strict=True):
        if before_day.status == PlanDayStatus.COMPLETED:
            action = WeeklyDayAction.PRESERVED_COMPLETED
            summary = "已完成历史训练，系统自动原样保留"
        elif _days_materially_equal(before_day, after_day):
            action = WeeklyDayAction.UNCHANGED
            summary = (
                "保持休息恢复日不变"
                if after_day.status == PlanDayStatus.REST
                else "保持原定训练安排不变"
            )
        else:
            action = WeeklyDayAction.UPDATED
            if after_day.status == PlanDayStatus.REST:
                summary = "调整为休息恢复日，平衡本周训练与恢复节奏"
            elif before_day.status == PlanDayStatus.REST:
                summary = (
                    f"新增训练日「{after_day.title}」（{len(after_day.exercises)} 项动作，"
                    f"约 {after_day.estimated_duration_min} 分钟）"
                )
            else:
                summary = (
                    f"更新为「{after_day.title}」（{len(after_day.exercises)} 项动作，"
                    f"时长 {before_day.estimated_duration_min}"
                    f"→{after_day.estimated_duration_min} 分钟）"
                )

        diffs.append(
            WeeklyPlanDayDiff(
                plan_date=before_day.plan_date,
                day_of_week=before_day.day_of_week,
                day_label=before_day.day_label or DAY_LABELS[before_day.day_of_week],
                day_action=action,
                before_title=before_day.title,
                after_title=after_day.title,
                before_duration_min=before_day.estimated_duration_min,
                after_duration_min=after_day.estimated_duration_min,
                summary=summary,
            )
        )
    return diffs


def _dedupe_strings(items: Sequence[str], *, limit: int = 8) -> list[str]:
    result: list[str] = []
    seen: set[str] = set()
    for item in items:
        cleaned = item.strip()
        if cleaned and cleaned not in seen:
            seen.add(cleaned)
            result.append(cleaned)
            if len(result) >= limit:
                break
    return result


def build_rule_weekly_plan(
    *,
    profile: UserProfileInput,
    before_week: Sequence[WorkoutPlanDay],
    fatigue_map: Mapping[MuscleGroupKey, MuscleFatigueItem],
    readiness_score: float,
    now: datetime,
    custom_goal_input: str | None = None,
    matched_guides: Sequence[CuratedXhsGuide] | None = None,
    pasted_note_text: str | None = None,
    search_query: str | None = None,
    fallback_reason: FallbackReason | None = FallbackReason.API_KEY_MISSING,
) -> WeeklyPlanOutcome:
    """Deterministically build a safe 7-day weekly plan while preserving completed days."""
    ordered_before = _validate_before_week(before_week)
    guides = (
        list(matched_guides)
        if matched_guides is not None
        else match_curated_guides(profile, custom_goal_input, top_k=3)
    )
    long_term_constraints = derive_profile_constraints(profile)
    training_slots = _select_training_day_slots(
        ordered_before,
        target_weekly_days=profile.weekly_training_days,
        now=now,
    )

    templates = _GOAL_SPLIT_TEMPLATES[profile.primary_goal]
    guardrail_notes: list[str] = []
    guardrail_triggered = False

    # Collect guide-recommended codes so alignment panel stays rich and truthful
    raw_names: list[str] = []
    if pasted_note_text:
        for aligned in extract_exercises_from_text(pasted_note_text):
            raw_names.append(aligned.raw_name)
    for guide in guides:
        for code in guide.recommended_exercises:
            raw_names.append(EXERCISE_CATALOG[code].name)

    after_days: list[WorkoutPlanDay] = []
    preserved_completed_days = 0
    template_cursor = 0

    for before_day in ordered_before:
        if before_day.status == PlanDayStatus.COMPLETED:
            preserved_completed_days += 1
            after_days.append(before_day.model_copy(deep=True))
            continue

        day_label = before_day.day_label or DAY_LABELS[before_day.day_of_week]
        is_today = _is_today_day(before_day, now)

        if before_day.day_of_week not in training_slots:
            after_days.append(
                _build_workout_plan_day(
                    before_day,
                    title="主动休息恢复日",
                    status=PlanDayStatus.REST,
                    exercises=[],
                )
            )
            continue

        day_safety_ctx = _build_day_safety_context(
            profile=profile,
            long_term_constraints=long_term_constraints,
            fatigue_map=fatigue_map,
            readiness_score=readiness_score,
            is_today=is_today,
        )
        template = templates[template_cursor % len(templates)]
        template_cursor += 1

        proposed_exercises = [
            ProposedDayExercise(
                exercise_code=code,
                sets=EXERCISE_CATALOG[code].default_sets,
                reps=EXERCISE_CATALOG[code].default_reps,
                duration_sec=EXERCISE_CATALOG[code].default_duration_sec,
                estimated_min=EXERCISE_CATALOG[code].default_estimated_min,
            )
            for code in template.exercises
        ]

        safe_items, day_guarded = _sanitize_day_exercises(
            proposed_exercises,
            profile=profile,
            safety_ctx=day_safety_ctx,
            day_label=day_label,
            is_today=is_today,
            guardrail_notes=guardrail_notes,
            record_guardrail_on_replace=True,
        )
        if day_guarded:
            guardrail_triggered = True

        day_title = template.title
        if is_today and day_safety_ctx.red_muscles:
            day_title = f"{template.title}（红区避载版）"

        day_status = PlanDayStatus.SCHEDULED_TODAY if is_today else PlanDayStatus.UPCOMING
        after_days.append(
            _build_workout_plan_day(
                before_day,
                title=day_title,
                status=day_status,
                exercises=safe_items,
            )
        )
        for ex in safe_items:
            raw_names.append(ex.name)

    day_diffs = _build_weekly_day_diffs(ordered_before, after_days)

    goal_label = GOAL_DISPLAY_NAMES[profile.primary_goal]
    total_train_days = sum(1 for d in after_days if d.status != PlanDayStatus.REST)
    split_pattern = guides[0].split_pattern if guides else f"{goal_label}均衡分化"
    split_summary = (
        f"基于「{goal_label}」目标编排每周 {total_train_days} 练（含保留已完成 "
        f"{preserved_completed_days} 天），采用「{split_pattern}」，"
        f"单次时长控制 ≤ {profile.session_duration_min} 分钟。"
    )

    takeaways: list[str] = []
    pitfalls: list[str] = []
    for guide in guides:
        takeaways.extend(guide.key_takeaways)
        pitfalls.extend(guide.pitfalls)

    if long_term_constraints:
        takeaways.append("已自动应用个人画像长期保护约束，全周零禁忌动作")
    red_today = sorted(
        (m for m, item in fatigue_map.items() if item.fatigue_score >= 70.0),
        key=lambda m: m.value,
    )
    if red_today:
        red_names = "、".join(MUSCLE_METADATA_BY_KEY[m].display_name for m in red_today)
        pitfalls.append(f"今日 {red_names} 处于 72h 红区高疲劳，系统已自动避开对应高负荷动作")

    insights = WeeklyExtractedInsights(
        split_summary=split_summary,
        search_query=search_query or build_xhs_search_query(profile, custom_goal_input),
        key_takeaways=_dedupe_strings(takeaways, limit=6),
        pitfalls=_dedupe_strings(pitfalls, limit=5),
        exercise_alignments=align_exercise_names(raw_names),
    )

    return WeeklyPlanOutcome(
        orchestration_source=OrchestrationSource.RULE_FALLBACK,
        fallback_reason=fallback_reason,
        guardrail_triggered=guardrail_triggered,
        guardrail_notes=tuple(_dedupe_strings(guardrail_notes, limit=12)),
        extracted_insights=insights,
        before_week=tuple(ordered_before),
        after_week=tuple(after_days),
        day_diffs=tuple(day_diffs),
        preserved_completed_days=preserved_completed_days,
    )


def enforce_weekly_guardrails(
    *,
    draft: WeeklyPlanDraft,
    profile: UserProfileInput,
    before_week: Sequence[WorkoutPlanDay],
    fatigue_map: Mapping[MuscleGroupKey, MuscleFatigueItem],
    readiness_score: float,
    now: datetime,
    custom_goal_input: str | None = None,
    search_query: str | None = None,
    orchestration_source: OrchestrationSource = OrchestrationSource.LLM,
    fallback_reason: FallbackReason | None = None,
) -> WeeklyPlanOutcome:
    """Post-validate and deterministically repair a 7-day LLM draft against all safety invariants.

    Guarantees:
    1. Every `completed` day in `before_week` is 100% preserved (`preserved_completed`).
    2. Editable training day count strictly matches `clamp(weekly_training_days - completed, 0, E)`.
    3. Every editable training day satisfies long-term profile injury/equipment constraints and
       duration <= profile.session_duration_min.
    4. Today's editable training day additionally enforces 72h red-zone muscle overload protection.
    """
    ordered_before = _validate_before_week(before_week)
    long_term_constraints = derive_profile_constraints(profile)
    draft_by_dow: dict[int, ProposedWeekDay] = {d.day_of_week: d for d in draft.days}

    completed_count = sum(1 for d in ordered_before if d.status == PlanDayStatus.COMPLETED)
    editable_days = [d for d in ordered_before if d.status != PlanDayStatus.COMPLETED]
    target_editable_train = max(
        0,
        min(profile.weekly_training_days - completed_count, len(editable_days)),
    )
    fallback_slots = _select_training_day_slots(
        ordered_before,
        target_weekly_days=profile.weekly_training_days,
        now=now,
    )

    guardrail_notes: list[str] = []
    guardrail_triggered = False

    # Determine which editable days will be training days, repairing LLM count drift if needed
    llm_train_dows: list[int] = []
    for day in editable_days:
        proposed = draft_by_dow.get(day.day_of_week)
        if proposed is not None and not proposed.is_rest and len(proposed.exercises) > 0:
            llm_train_dows.append(day.day_of_week)

    final_train_dows: set[int] = set(llm_train_dows)
    if len(final_train_dows) != target_editable_train:
        guardrail_triggered = True
        guardrail_notes.append(
            f"草案可编辑训练日数（{len(final_train_dows)} 天）与目标（{target_editable_train} 天）"
            "不符，已由护栏确定性校准"
        )
        if len(final_train_dows) > target_editable_train:
            # Prefer keeping today and days aligned with fallback_slots
            today_dows = {d.day_of_week for d in editable_days if _is_today_day(d, now)}
            ranked = sorted(
                final_train_dows,
                key=lambda dow: (
                    0 if dow in today_dows else 1,
                    0 if dow in fallback_slots else 1,
                    dow,
                ),
            )
            final_train_dows = set(ranked[:target_editable_train])
        else:
            # Fill missing training slots deterministically from fallback_slots then editable order
            candidates = sorted(
                (d.day_of_week for d in editable_days if d.day_of_week not in final_train_dows),
                key=lambda dow: (0 if dow in fallback_slots else 1, dow),
            )
            needed = target_editable_train - len(final_train_dows)
            final_train_dows.update(candidates[:needed])

    templates = _GOAL_SPLIT_TEMPLATES[profile.primary_goal]
    template_cursor = 0
    preserved_completed_days = 0
    after_days: list[WorkoutPlanDay] = []
    collected_raw_names: list[str] = list(draft.raw_exercise_names)

    for before_day in ordered_before:
        day_label = before_day.day_label or DAY_LABELS[before_day.day_of_week]

        if before_day.status == PlanDayStatus.COMPLETED:
            preserved_completed_days += 1
            proposed_completed = draft_by_dow.get(before_day.day_of_week)
            before_codes = [ex.exercise_code.value for ex in before_day.exercises]
            proposed_codes = (
                [
                    (
                        ex.exercise_code.value
                        if isinstance(ex.exercise_code, PlanExerciseCode)
                        else str(ex.exercise_code)
                    )
                    for ex in proposed_completed.exercises
                ]
                if proposed_completed is not None
                else before_codes
            )
            if proposed_completed is not None and (
                proposed_completed.is_rest
                or proposed_completed.title != before_day.title
                or proposed_codes != before_codes
            ):
                guardrail_triggered = True
                guardrail_notes.append(f"{day_label}为已完成历史训练，护栏已阻止改写并原样保留")
            after_days.append(before_day.model_copy(deep=True))
            continue

        is_today = _is_today_day(before_day, now)
        proposed_day = draft_by_dow.get(before_day.day_of_week)

        if before_day.day_of_week not in final_train_dows:
            rest_title = (
                proposed_day.title
                if proposed_day is not None and proposed_day.is_rest and proposed_day.title.strip()
                else "主动休息恢复日"
            )
            after_days.append(
                _build_workout_plan_day(
                    before_day,
                    title=rest_title,
                    status=PlanDayStatus.REST,
                    exercises=[],
                )
            )
            continue

        day_safety_ctx = _build_day_safety_context(
            profile=profile,
            long_term_constraints=long_term_constraints,
            fatigue_map=fatigue_map,
            readiness_score=readiness_score,
            is_today=is_today,
        )

        if proposed_day is not None and not proposed_day.is_rest and proposed_day.exercises:
            raw_day_exercises = list(proposed_day.exercises)
            default_title = templates[template_cursor % len(templates)].title
            day_title = proposed_day.title.strip() or default_title
            for raw_ex in raw_day_exercises:
                collected_raw_names.append(raw_ex.raw_name or str(raw_ex.exercise_code))
        else:
            template = templates[template_cursor % len(templates)]
            day_title = template.title
            raw_day_exercises = [
                ProposedDayExercise(
                    exercise_code=code,
                    sets=EXERCISE_CATALOG[code].default_sets,
                    reps=EXERCISE_CATALOG[code].default_reps,
                    duration_sec=EXERCISE_CATALOG[code].default_duration_sec,
                    estimated_min=EXERCISE_CATALOG[code].default_estimated_min,
                )
                for code in template.exercises
            ]
        template_cursor += 1

        safe_items, day_guarded = _sanitize_day_exercises(
            raw_day_exercises,
            profile=profile,
            safety_ctx=day_safety_ctx,
            day_label=day_label,
            is_today=is_today,
            guardrail_notes=guardrail_notes,
            record_guardrail_on_replace=True,
        )
        if day_guarded:
            guardrail_triggered = True

        day_status = PlanDayStatus.SCHEDULED_TODAY if is_today else PlanDayStatus.UPCOMING
        after_days.append(
            _build_workout_plan_day(
                before_day,
                title=day_title,
                status=day_status,
                exercises=safe_items,
            )
        )
        for ex in safe_items:
            collected_raw_names.append(ex.name)

    day_diffs = _build_weekly_day_diffs(ordered_before, after_days)

    insights = WeeklyExtractedInsights(
        split_summary=(
            draft.split_summary.strip()
            or f"基于「{GOAL_DISPLAY_NAMES[profile.primary_goal]}」目标生成的 7 天训练分化计划。"
        ),
        search_query=search_query or build_xhs_search_query(profile, custom_goal_input),
        key_takeaways=_dedupe_strings(
            list(draft.key_takeaways) or ["结合个人画像与攻略要点编排本周分化与负荷"],
            limit=6,
        ),
        pitfalls=_dedupe_strings(
            list(draft.pitfalls) or ["动作标准度优先于盲目加重，红区高疲劳肌群禁止超载"],
            limit=5,
        ),
        exercise_alignments=align_exercise_names(collected_raw_names),
    )

    return WeeklyPlanOutcome(
        orchestration_source=orchestration_source,
        fallback_reason=fallback_reason,
        guardrail_triggered=guardrail_triggered,
        guardrail_notes=tuple(_dedupe_strings(guardrail_notes, limit=12)),
        extracted_insights=insights,
        before_week=tuple(ordered_before),
        after_week=tuple(after_days),
        day_diffs=tuple(day_diffs),
        preserved_completed_days=preserved_completed_days,
    )
