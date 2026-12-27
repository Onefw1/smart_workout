"""Pure Python deterministic colloquial exercise alignment to EXERCISE_CATALOG.

Zero FastAPI, SQLAlchemy, network or implicit-clock dependencies (AGENTS.md §3.2).
"""

from __future__ import annotations

import re
from collections.abc import Sequence

from app.engines.plan_rules import EXERCISE_CATALOG
from app.schemas.enums import PlanExerciseCode
from app.schemas.plans import ExerciseAlignmentItem

_NORMALIZE_STRIP_RE = re.compile(r"[\s\-_·•/\\、，,。；;：:（）()\[\]【】「」『』!！?？~～+＋*×]+")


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

