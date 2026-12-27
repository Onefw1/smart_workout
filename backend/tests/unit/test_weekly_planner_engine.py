"""Offline unit tests for backend/app/engines/weekly_planner.py (AC-13-1 & AC-14-1).

Runs with zero database, zero FastAPI context, zero network calls, and explicit `now`.
"""

from __future__ import annotations

import base64
import json
from dataclasses import asdict
from datetime import UTC, date, datetime, timedelta

import pytest

from app.engines.fatigue import evaluate_muscle_fatigue
from app.engines.plan_rules import EXERCISE_CATALOG, build_plan_snapshot, make_plan_exercise_item
from app.engines.weekly_planner import (
    ALLOWED_AVATAR_PRESETS,
    AVATAR_MAX_BYTES,
    CURATED_XHS_GUIDES,
    EXERCISE_ALIAS_MAP,
    ProposedDayExercise,
    ProposedWeekDay,
    UserProfileInput,
    WeeklyPlanDraft,
    WeeklyPlanOutcome,
    align_exercise_name,
    align_exercise_names,
    build_rule_weekly_plan,
    build_xhs_search_query,
    compute_bmi,
    curated_guide_to_source_item,
    derive_profile_constraints,
    enforce_weekly_guardrails,
    extract_exercises_from_text,
    extract_ssr_note_from_html,
    match_curated_guides,
    validate_avatar_data,
)
from app.schemas.dashboard import MuscleFatigueItem
from app.schemas.enums import (
    ChronicInjuryKey,
    EquipmentKey,
    FallbackReason,
    FatigueLevel,
    FitnessLevel,
    GuideSourceType,
    MuscleGroupKey,
    MuscleViewSide,
    OrchestrationSource,
    PlanDayStatus,
    PlanExerciseCode,
    PrimaryGoal,
    ProfileGender,
    StateConstraintKey,
    VisionExerciseCode,
    WeeklyDayAction,
)
from app.schemas.plans import WorkoutPlanDay

REF_NOW = datetime(2026, 12, 23, 10, 0, tzinfo=UTC)  # Wednesday


def _make_profile(
    *,
    height_cm: float = 175.0,
    weight_kg: float = 70.0,
    fitness_level: FitnessLevel = FitnessLevel.INTERMEDIATE,
    primary_goal: PrimaryGoal = PrimaryGoal.FAT_LOSS,
    custom_goal_note: str | None = None,
    weekly_training_days: int = 4,
    session_duration_min: int = 30,
    available_equipment: tuple[EquipmentKey, ...] = (EquipmentKey.BODYWEIGHT,),
    chronic_injuries: tuple[ChronicInjuryKey, ...] = (),
) -> UserProfileInput:
    return UserProfileInput(
        display_name="测试训练者",
        gender=ProfileGender.MALE,
        age=28,
        height_cm=height_cm,
        weight_kg=weight_kg,
        fitness_level=fitness_level,
        primary_goal=primary_goal,
        custom_goal_note=custom_goal_note,
        weekly_training_days=weekly_training_days,
        session_duration_min=session_duration_min,
        available_equipment=available_equipment,
        chronic_injuries=chronic_injuries,
    )


def _fresh_fatigue_map() -> dict[MuscleGroupKey, MuscleFatigueItem]:
    eval_res = evaluate_muscle_fatigue([], now=REF_NOW)
    return {item.muscle_key: item for item in eval_res.muscles}


def _make_red_quads_fatigue_map(
    quads_score: float = 82.0,
) -> dict[MuscleGroupKey, MuscleFatigueItem]:
    fatigue_map = _fresh_fatigue_map()
    fatigue_map[MuscleGroupKey.QUADS] = MuscleFatigueItem(
        muscle_key=MuscleGroupKey.QUADS,
        display_name="股四头肌",
        view_side=MuscleViewSide.FRONT,
        fatigue_score=quads_score,
        level=FatigueLevel.RED,
        level_label="高疲劳/禁止超载",
        hours_to_green=36.5,
        effective_load_72h=quads_score,
        last_stimulus_source="高容量自重深蹲",
        last_stimulus_at=REF_NOW - timedelta(hours=6),
    )
    return fatigue_map


def _build_sample_week_with_two_completed() -> list[WorkoutPlanDay]:
    """Build a 7-day week (Mon 2026-12-21 .. Sun 2026-12-27) with Mon & Tue completed."""
    monday = date(2026, 12, 21)
    day_labels = {1: "周一", 2: "周二", 3: "周三", 4: "周四", 5: "周五", 6: "周六", 7: "周日"}

    def _day(
        dow: int,
        title: str,
        status: PlanDayStatus,
        codes: list[PlanExerciseCode],
    ) -> WorkoutPlanDay:
        items = [make_plan_exercise_item(c) for c in codes]
        if status == PlanDayStatus.REST or not items:
            return WorkoutPlanDay(
                plan_id=100 + dow,
                plan_date=monday + timedelta(days=dow - 1),
                day_of_week=dow,
                day_label=day_labels[dow],
                title=title,
                status=PlanDayStatus.REST,
                estimated_duration_min=0,
                total_volume_score=0.0,
                target_muscles=[],
                exercises=[],
                can_launch_trainer=False,
                default_vision_exercise=None,
            )
        snap = build_plan_snapshot(title, items)
        first_vision = next(
            (VisionExerciseCode(ex.exercise_code.value) for ex in items if ex.vision_supported),
            None,
        )
        return WorkoutPlanDay(
            plan_id=100 + dow,
            plan_date=monday + timedelta(days=dow - 1),
            day_of_week=dow,
            day_label=day_labels[dow],
            title=snap.title,
            status=status,
            estimated_duration_min=snap.estimated_duration_min,
            total_volume_score=snap.total_volume_score,
            target_muscles=snap.target_muscles,
            exercises=snap.exercises,
            can_launch_trainer=first_vision is not None,
            default_vision_exercise=first_vision,
        )

    return [
        _day(
            1,
            "已完成：下肢力量日",
            PlanDayStatus.COMPLETED,
            [PlanExerciseCode.SQUAT, PlanExerciseCode.GLUTE_BRIDGE],
        ),
        _day(
            2,
            "已完成：上肢推力日",
            PlanDayStatus.COMPLETED,
            [PlanExerciseCode.PUSHUP, PlanExerciseCode.PLANK],
        ),
        _day(
            3,
            "今日原计划：全身综合",
            PlanDayStatus.SCHEDULED_TODAY,
            [PlanExerciseCode.SQUAT, PlanExerciseCode.SHOULDER_PRESS, PlanExerciseCode.BICEP_CURL],
        ),
        _day(4, "原计划休息日", PlanDayStatus.REST, []),
        _day(
            5,
            "原计划：上肢拉与核心",
            PlanDayStatus.UPCOMING,
            [PlanExerciseCode.BAND_ROW, PlanExerciseCode.PLANK],
        ),
        _day(6, "原计划休息日", PlanDayStatus.REST, []),
        _day(
            7,
            "原计划：下肢巩固",
            PlanDayStatus.UPCOMING,
            [PlanExerciseCode.LUNGE, PlanExerciseCode.CALF_RAISE],
        ),
    ]


def _serialize_outcome_bytes(outcome: WeeklyPlanOutcome) -> bytes:
    payload = {
        "orchestration_source": outcome.orchestration_source.value,
        "fallback_reason": (
            outcome.fallback_reason.value if outcome.fallback_reason is not None else None
        ),
        "guardrail_triggered": outcome.guardrail_triggered,
        "guardrail_notes": list(outcome.guardrail_notes),
        "extracted_insights": outcome.extracted_insights.model_dump(mode="json"),
        "before_week": [d.model_dump(mode="json") for d in outcome.before_week],
        "after_week": [d.model_dump(mode="json") for d in outcome.after_week],
        "day_diffs": [d.model_dump(mode="json") for d in outcome.day_diffs],
        "preserved_completed_days": outcome.preserved_completed_days,
    }
    return json.dumps(payload, ensure_ascii=False, sort_keys=True).encode("utf-8")


# ---------------------------------------------------------------------------
# AC-13-1 Pure Engine Tests: BMI, long-term constraint derivation & avatar validation
# ---------------------------------------------------------------------------


def test_ac_13_1_compute_bmi_and_categories() -> None:
    """AC-13-1: Verify exact BMI calculation and Chinese adult category thresholds."""
    bmi, category = compute_bmi(175.0, 70.0)
    assert bmi == 22.9
    assert category == "正常"

    assert compute_bmi(175.0, 55.0) == (18.0, "偏瘦")
    assert compute_bmi(170.0, 53.5) == (18.5, "正常")
    assert compute_bmi(170.0, 69.4) == (24.0, "超重")
    assert compute_bmi(170.0, 80.9) == (28.0, "肥胖")

    with pytest.raises(ValueError):
        compute_bmi(0.0, 70.0)
    with pytest.raises(ValueError):
        compute_bmi(175.0, -5.0)


def test_ac_13_1_derive_profile_constraints() -> None:
    """AC-13-1: Derive persistent StateConstraintKey list from chronic injuries & equipment."""
    profile_knee_back_bw = _make_profile(
        chronic_injuries=(ChronicInjuryKey.KNEE, ChronicInjuryKey.LOWER_BACK),
        available_equipment=(EquipmentKey.BODYWEIGHT,),
    )
    derived = derive_profile_constraints(profile_knee_back_bw)
    assert derived == [
        StateConstraintKey.KNEE_DISCOMFORT,
        StateConstraintKey.LOWER_BACK_TIGHT,
        StateConstraintKey.NO_EQUIPMENT,
    ]

    # yoga_mat alone still lacks dumbbells/resistance_band -> no_equipment derived
    profile_mat_only = _make_profile(
        chronic_injuries=(ChronicInjuryKey.SHOULDER,),
        available_equipment=(EquipmentKey.BODYWEIGHT, EquipmentKey.YOGA_MAT),
    )
    assert derive_profile_constraints(profile_mat_only) == [
        StateConstraintKey.SHOULDER_DISCOMFORT,
        StateConstraintKey.NO_EQUIPMENT,
    ]

    # With dumbbells or resistance_band -> no_equipment is NOT derived
    profile_equipped = _make_profile(
        chronic_injuries=(),
        available_equipment=(EquipmentKey.BODYWEIGHT, EquipmentKey.DUMBBELLS),
    )
    assert derive_profile_constraints(profile_equipped) == []


def test_ac_13_1_validate_avatar_data_presets_and_data_urls() -> None:
    """AC-13-1: Validate 6 preset:* tokens, allowed data URLs <= 153600 bytes, and rejections."""
    assert len(ALLOWED_AVATAR_PRESETS) == 6
    for preset in sorted(ALLOWED_AVATAR_PRESETS):
        assert validate_avatar_data(preset) == preset

    assert validate_avatar_data(None) is None

    # Valid JPEG, WebP, PNG payloads up to exact 153600-byte boundary
    exact_limit_b64 = base64.b64encode(b"A" * AVATAR_MAX_BYTES).decode("ascii")
    for mime in ("jpeg", "webp", "png"):
        data_url = f"data:image/{mime};base64,{exact_limit_b64}"
        assert validate_avatar_data(data_url) == data_url

    # Rejections: unknown preset, disallowed MIME, empty string, bad base64, > 153600 bytes
    over_limit_b64 = base64.b64encode(b"B" * (AVATAR_MAX_BYTES + 1)).decode("ascii")
    invalid_cases = [
        "",
        "   ",
        "preset:unknown_style",
        "https://example.com/avatar.png",
        "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
        "data:image/gif;base64,R0lGODlhAQABAAAAACw=",
        "data:image/png;base64,",
        "data:image/png;base64,!!!not-base64!!!",
        f"data:image/jpeg;base64,{over_limit_b64}",
    ]
    for bad in invalid_cases:
        with pytest.raises(ValueError):
            validate_avatar_data(bad)


# ---------------------------------------------------------------------------
# AC-14-1 Scenario 1: SSR HTML parsing & login-wall / captcha detection
# ---------------------------------------------------------------------------


def test_ac_14_1_extract_ssr_note_initial_state_meta_and_login_wall() -> None:
    """AC-14-1 (Scenario 1): Parse __INITIAL_STATE__, <meta> fallback, and login wall/captcha."""
    # 1a. Valid public SSR HTML with nested window.__INITIAL_STATE__ + JS undefined tokens
    ssr_desc = (
        "周一仰卧臀桥3组×15次，周二标准俯卧撑3组×12次，"
        "周四平板支撑与鸟狗式核心控制，全程无跑跳护膝减脂。"
    )
    ssr_html = (
        '<html><head><title>小红书笔记</title></head><body><script>'
        'window.__INITIAL_STATE__ = {"user": undefined, "note": {"noteDetailMap": {'
        '"66aabbcc1122": {"note": {"title": "居家不伤膝燃脂4分化周计划", '
        f'"desc": "{ssr_desc}", '
        '"extra": undefined, "tagList": [{"name": "居家健身"}, {"name": "不伤膝燃脂"}]'
        "}}}}};</script></body></html>"
    )
    res_ssr = extract_ssr_note_from_html(
        ssr_html,
        url="https://www.xiaohongshu.com/explore/66aabbcc1122",
    )
    assert res_ssr.ok is True
    assert res_ssr.status == "ok"
    assert res_ssr.title == "居家不伤膝燃脂4分化周计划"
    assert "仰卧臀桥" in res_ssr.content
    assert res_ssr.tags == ("居家健身", "不伤膝燃脂")

    # 1b. HTML with only <meta name="description"> & <meta property="og:title">
    meta_desc = (
        "每天20分钟弹力带划船+鸟狗式+全身动态拉伸，"
        "循序渐进唤醒中下斜方肌与核心稳定。"
    )
    meta_html = (
        '<html><head><meta property="og:title" content="打工族7天改善圆肩驼背计划" />'
        f'<meta name="description" content="{meta_desc}" />'
        '<meta name="keywords" content="体态改善,圆肩驼背,弹力带划船" />'
        "</head><body><div>公开简介页</div></body></html>"
    )
    res_meta = extract_ssr_note_from_html(meta_html, url="https://www.xiaohongshu.com/explore/m1")
    assert res_meta.ok is True
    assert res_meta.status == "ok"
    assert res_meta.title == "打工族7天改善圆肩驼背计划"
    assert "弹力带划船" in res_meta.content
    assert "体态改善" in res_meta.tags

    # 1c. Login wall / captcha / empty noteDetailMap pages -> strictly access_restricted, empty text
    restricted_pages = [
        (
            "<html><body><h1>请先登录小红书查看完整笔记</h1>"
            "<p>扫码登录解锁全部健身干货</p></body></html>"
        ),
        (
            "<html><head><title>安全验证</title></head>"
            "<body><div id='captcha'>请完成滑块验证</div></body></html>"
        ),
        (
            "<html><body><script>"
            'window.__INITIAL_STATE__={"note":{"noteDetailMap":{}}};'
            "</script></body></html>"
        ),
        "<html><body><h1>403 Forbidden</h1></body></html>",
    ]
    for blocked_html in restricted_pages:
        res_blocked = extract_ssr_note_from_html(blocked_html, url="https://www.xiaohongshu.com/x")
        assert res_blocked.ok is False
        assert res_blocked.status == "access_restricted"
        assert res_blocked.title == ""
        assert res_blocked.content == ""
        assert res_blocked.tags == ()

    # 1d. Insufficient content (< 20 chars) without login wall -> insufficient_content
    short_html = (
        "<html><head><title>简短标题</title>"
        "<meta name='description' content='太短了'/></head></html>"
    )
    res_short = extract_ssr_note_from_html(short_html, url="https://www.xiaohongshu.com/s")
    assert res_short.ok is False
    assert res_short.status == "insufficient_content"
    assert res_short.content == ""

    # 1e. Overlong content is deterministically truncated to <= 1200 chars
    long_desc = "居家核心与臀腿力量训练要点：" + ("标准动作控制离心节奏。" * 150)
    long_html = (
        f'<html><head><meta property="og:title" content="长篇干货" />'
        f'<meta name="description" content="{long_desc}" /></head></html>'
    )
    res_long = extract_ssr_note_from_html(long_html)
    assert res_long.ok is True
    assert len(res_long.content) <= 1200


# ---------------------------------------------------------------------------
# AC-14-1 Scenario 2: Colloquial exercise alignment -> EXERCISE_CATALOG
# ---------------------------------------------------------------------------


def test_ac_14_1_colloquial_exercise_alignment() -> None:
    """AC-14-1 (Scenario 2): Align colloquial Xiaohongshu exercises & handle unknown gracefully."""
    assert len(EXERCISE_ALIAS_MAP) >= 40
    raw_inputs = [
        "徒手深蹲",
        "标准俯卧撑",
        "哑铃二头弯举",
        "箭步蹲",
        "平板支撑",
        "扶墙俯卧撑",
        "未知网红器械动作",
    ]
    aligned = align_exercise_names(raw_inputs)
    assert len(aligned) == len(raw_inputs)

    by_raw = {item.raw_name: item for item in aligned}

    assert by_raw["徒手深蹲"].matched_code == PlanExerciseCode.SQUAT
    assert by_raw["徒手深蹲"].vision_supported is True
    assert MuscleGroupKey.QUADS in by_raw["徒手深蹲"].target_muscles

    assert by_raw["标准俯卧撑"].matched_code == PlanExerciseCode.PUSHUP
    assert by_raw["标准俯卧撑"].vision_supported is True
    assert MuscleGroupKey.CHEST in by_raw["标准俯卧撑"].target_muscles

    assert by_raw["哑铃二头弯举"].matched_code == PlanExerciseCode.BICEP_CURL
    assert by_raw["哑铃二头弯举"].vision_supported is True
    assert len(by_raw["哑铃二头弯举"].target_muscles) >= 1

    assert by_raw["箭步蹲"].matched_code == PlanExerciseCode.LUNGE
    assert by_raw["箭步蹲"].vision_supported is True
    assert MuscleGroupKey.QUADS in by_raw["箭步蹲"].target_muscles

    assert by_raw["平板支撑"].matched_code == PlanExerciseCode.PLANK
    assert by_raw["平板支撑"].vision_supported is False
    assert MuscleGroupKey.ABS in by_raw["平板支撑"].target_muscles

    # Longest-match priority: 扶墙俯卧撑 must map to wall_pushup, NOT pushup
    assert by_raw["扶墙俯卧撑"].matched_code == PlanExerciseCode.WALL_PUSHUP
    assert by_raw["扶墙俯卧撑"].vision_supported is False

    # Unknown exercise degrades gracefully without throwing
    unknown = by_raw["未知网红器械动作"]
    assert unknown.matched_code is None
    assert unknown.standard_name is None
    assert unknown.vision_supported is False
    assert unknown.target_muscles == []
    assert "未命中" in unknown.alignment_note

    # Free-form guide text extraction
    extracted = extract_exercises_from_text(
        "今天跟着小红书练：先做扶墙俯卧撑热身，接着仰卧臀桥3组和鸟狗式，最后动态拉伸。"
    )
    extracted_codes = [item.matched_code for item in extracted]
    assert extracted_codes == [
        PlanExerciseCode.WALL_PUSHUP,
        PlanExerciseCode.GLUTE_BRIDGE,
        PlanExerciseCode.BIRD_DOG,
        PlanExerciseCode.DYNAMIC_STRETCH,
    ]
    assert align_exercise_name("  单腿臀桥 ").matched_code == PlanExerciseCode.GLUTE_BRIDGE


# ---------------------------------------------------------------------------
# Curated XHS Guides & Deterministic Scoring Retriever (docs/04 §5.4)
# ---------------------------------------------------------------------------


def test_curated_xhs_guides_coverage_and_deterministic_ranking() -> None:
    """Verify >= 10 structured curated guides covering 5 goals, injuries, equipment & ranking."""
    assert len(CURATED_XHS_GUIDES) >= 10

    covered_goals = {g for guide in CURATED_XHS_GUIDES for g in guide.goal_tags}
    assert covered_goals == set(PrimaryGoal)

    covered_injuries = {inj for guide in CURATED_XHS_GUIDES for inj in guide.injury_safe_tags}
    assert {ChronicInjuryKey.KNEE, ChronicInjuryKey.SHOULDER, ChronicInjuryKey.LOWER_BACK}.issubset(
        covered_injuries
    )

    # Bodyweight + knee injury + fat_loss should prioritize knee-safe bodyweight fat-loss guide
    profile_knee = _make_profile(
        primary_goal=PrimaryGoal.FAT_LOSS,
        available_equipment=(EquipmentKey.BODYWEIGHT,),
        chronic_injuries=(ChronicInjuryKey.KNEE,),
    )
    top_guides_1 = match_curated_guides(profile_knee, "不伤膝无跑跳减脂", top_k=3)
    top_guides_2 = match_curated_guides(profile_knee, "不伤膝无跑跳减脂", top_k=3)
    assert len(top_guides_1) == 3
    assert [asdict(g) for g in top_guides_1] == [asdict(g) for g in top_guides_2]
    assert PrimaryGoal.FAT_LOSS in top_guides_1[0].goal_tags
    assert ChronicInjuryKey.KNEE in top_guides_1[0].injury_safe_tags

    # Posture correction + resistance band should rank posture band guide #1
    profile_posture = _make_profile(
        primary_goal=PrimaryGoal.POSTURE_CORRECTION,
        available_equipment=(EquipmentKey.BODYWEIGHT, EquipmentKey.RESISTANCE_BAND),
        chronic_injuries=(ChronicInjuryKey.LOWER_BACK,),
    )
    posture_guides = match_curated_guides(profile_posture, "改善圆肩驼背", top_k=3)
    assert PrimaryGoal.POSTURE_CORRECTION in posture_guides[0].goal_tags
    assert EquipmentKey.RESISTANCE_BAND in posture_guides[0].equipment_tags

    # Conversion to GuideSourceItem DTO
    source_item = curated_guide_to_source_item(top_guides_1[0])
    assert source_item.source_type == GuideSourceType.CURATED_FALLBACK
    assert source_item.url is None
    assert len(source_item.key_points) >= 1

    # Search query builder includes goal, equipment & injury keywords
    query = build_xhs_search_query(profile_knee, "马甲线")
    assert "减脂燃脂" in query
    assert "无器械徒手" in query
    assert "不伤膝" in query
    assert "马甲线" in query


# ---------------------------------------------------------------------------
# AC-14-1 Scenario 3: Deterministic 7-day Rule Plan & Post-LLM Guardrail + Byte Determinism
# ---------------------------------------------------------------------------


def test_ac_14_1_rule_weekly_plan_preserves_completed_and_enforces_guardrails() -> None:
    """AC-14-1 (Scenario 3 - Rule Engine): Preserve completed days, shoulder/bw/red-quads safety."""
    profile = _make_profile(
        primary_goal=PrimaryGoal.MUSCLE_GAIN,
        weekly_training_days=4,
        session_duration_min=25,
        available_equipment=(EquipmentKey.BODYWEIGHT,),
        chronic_injuries=(ChronicInjuryKey.SHOULDER,),
    )
    before_week = _build_sample_week_with_two_completed()
    fatigue_map = _make_red_quads_fatigue_map(82.0)

    outcome_1 = build_rule_weekly_plan(
        profile=profile,
        before_week=before_week,
        fatigue_map=fatigue_map,
        readiness_score=44.0,
        now=REF_NOW,
        custom_goal_input="居家徒手护肩增肌",
        fallback_reason=FallbackReason.API_KEY_MISSING,
    )
    outcome_2 = build_rule_weekly_plan(
        profile=profile,
        before_week=before_week,
        fatigue_map=fatigue_map,
        readiness_score=44.0,
        now=REF_NOW,
        custom_goal_input="居家徒手护肩增肌",
        fallback_reason=FallbackReason.API_KEY_MISSING,
    )

    # Byte-level determinism across repeated invocations
    assert _serialize_outcome_bytes(outcome_1) == _serialize_outcome_bytes(outcome_2)

    assert outcome_1.orchestration_source == OrchestrationSource.RULE_FALLBACK
    assert outcome_1.fallback_reason == FallbackReason.API_KEY_MISSING
    assert len(outcome_1.before_week) == 7
    assert len(outcome_1.after_week) == 7
    assert len(outcome_1.day_diffs) == 7
    assert outcome_1.preserved_completed_days == 2

    # Completed days (Mon=1, Tue=2) 100% preserved verbatim
    for dow in (1, 2):
        before_day = before_week[dow - 1]
        after_day = outcome_1.after_week[dow - 1]
        diff_day = outcome_1.day_diffs[dow - 1]
        assert after_day.model_dump(mode="json") == before_day.model_dump(mode="json")
        assert diff_day.day_action == WeeklyDayAction.PRESERVED_COMPLETED
        assert diff_day.before_title == diff_day.after_title == before_day.title
        assert diff_day.before_duration_min == diff_day.after_duration_min

    # Total training days across the week == 4 (2 completed + 2 newly planned editable days)
    total_training_days = sum(1 for d in outcome_1.after_week if d.status != PlanDayStatus.REST)
    assert total_training_days == 4

    # All editable training days obey shoulder_discomfort, no_equipment & duration cap
    for after_day in outcome_1.after_week:
        if after_day.status in (PlanDayStatus.COMPLETED, PlanDayStatus.REST):
            continue
        assert len(after_day.exercises) >= 1
        assert after_day.estimated_duration_min <= profile.session_duration_min
        for ex in after_day.exercises:
            spec = EXERCISE_CATALOG[ex.exercise_code]
            assert spec.shoulder_load != "high"
            assert spec.requires_equipment is False

        # Today (Wednesday, day_of_week=3) must additionally have 0 high-load red-zone quads
        if after_day.plan_date == REF_NOW.date():
            for ex in after_day.exercises:
                spec = EXERCISE_CATALOG[ex.exercise_code]
                if spec.intensity_tier != "recovery":
                    assert MuscleGroupKey.QUADS not in spec.primary_muscles


def test_ac_14_1_enforce_weekly_guardrails_blocks_violations_and_preserves_completed() -> None:
    """AC-14-1 (Scenario 3 - Post-LLM Guardrail): Intercept completed overwrite & unsafe drills."""
    profile = _make_profile(
        primary_goal=PrimaryGoal.FAT_LOSS,
        weekly_training_days=4,
        session_duration_min=20,
        available_equipment=(EquipmentKey.BODYWEIGHT,),
        chronic_injuries=(ChronicInjuryKey.SHOULDER,),
    )
    before_week = _build_sample_week_with_two_completed()
    fatigue_map = _make_red_quads_fatigue_map(82.0)

    # Deliberately adversarial LLM draft:
    # - Attempts to overwrite Mon & Tue completed days
    # - Schedules squat (red quads!), shoulder_press (high shoulder + equipment!),
    #   pushup (high shoulder!), bicep_curl (equipment!), and unknown exercise
    # - Schedules 5 editable training days instead of 2, and exceeds 20-min duration cap
    adversarial_draft = WeeklyPlanDraft(
        split_summary="违规测试大模型草案",
        key_takeaways=("强化全身负荷",),
        pitfalls=("注意热身",),
        raw_exercise_names=("徒手深蹲", "哑铃推举", "哑铃二头弯举", "未知网红器械动作"),
        days=(
            ProposedWeekDay(
                day_of_week=1,
                title="试图篡改周一已完成日",
                is_rest=True,
                exercises=(),
            ),
            ProposedWeekDay(
                day_of_week=2,
                title="试图篡改周二已完成日",
                is_rest=False,
                exercises=(ProposedDayExercise(exercise_code=PlanExerciseCode.DYNAMIC_STRETCH),),
            ),
            ProposedWeekDay(
                day_of_week=3,
                title="今日红区违规腿肩日",
                is_rest=False,
                exercises=(
                    ProposedDayExercise(
                        exercise_code=PlanExerciseCode.SQUAT,
                        sets=4,
                        reps=15,
                        estimated_min=12,
                    ),
                    ProposedDayExercise(
                        exercise_code=PlanExerciseCode.SHOULDER_PRESS,
                        sets=4,
                        reps=12,
                        estimated_min=10,
                    ),
                    ProposedDayExercise(
                        exercise_code=PlanExerciseCode.BICEP_CURL,
                        sets=3,
                        reps=12,
                        estimated_min=8,
                    ),
                ),
            ),
            ProposedWeekDay(
                day_of_week=4,
                title="周四违规俯卧撑与未知动作",
                is_rest=False,
                exercises=(
                    ProposedDayExercise(
                        exercise_code=PlanExerciseCode.PUSHUP,
                        sets=4,
                        reps=15,
                        estimated_min=12,
                    ),
                    ProposedDayExercise(
                        exercise_code="未知网红器械动作",
                        sets=3,
                        reps=12,
                        estimated_min=10,
                    ),
                ),
            ),
            ProposedWeekDay(
                day_of_week=5,
                title="周五违规器械划船",
                is_rest=False,
                exercises=(
                    ProposedDayExercise(
                        exercise_code=PlanExerciseCode.BAND_ROW,
                        sets=3,
                        reps=14,
                        estimated_min=10,
                    ),
                    ProposedDayExercise(
                        exercise_code=PlanExerciseCode.WALL_PUSHUP,
                        sets=3,
                        reps=12,
                        estimated_min=8,
                    ),
                ),
            ),
            ProposedWeekDay(
                day_of_week=6,
                title="周六多余训练日",
                is_rest=False,
                exercises=(
                    ProposedDayExercise(
                        exercise_code=PlanExerciseCode.PLANK,
                        sets=3,
                        reps=0,
                        duration_sec=45,
                        estimated_min=8,
                    ),
                ),
            ),
            ProposedWeekDay(
                day_of_week=7,
                title="周日多余训练日",
                is_rest=False,
                exercises=(
                    ProposedDayExercise(
                        exercise_code=PlanExerciseCode.GLUTE_BRIDGE,
                        sets=3,
                        reps=15,
                        estimated_min=8,
                    ),
                ),
            ),
        ),
    )

    guarded_1 = enforce_weekly_guardrails(
        draft=adversarial_draft,
        profile=profile,
        before_week=before_week,
        fatigue_map=fatigue_map,
        readiness_score=44.0,
        now=REF_NOW,
        custom_goal_input="居家减脂",
    )
    guarded_2 = enforce_weekly_guardrails(
        draft=adversarial_draft,
        profile=profile,
        before_week=before_week,
        fatigue_map=fatigue_map,
        readiness_score=44.0,
        now=REF_NOW,
        custom_goal_input="居家减脂",
    )

    # Byte-level determinism
    assert _serialize_outcome_bytes(guarded_1) == _serialize_outcome_bytes(guarded_2)

    assert guarded_1.orchestration_source == OrchestrationSource.LLM
    assert guarded_1.guardrail_triggered is True
    assert len(guarded_1.guardrail_notes) >= 3
    assert guarded_1.preserved_completed_days == 2
    assert len(guarded_1.after_week) == 7
    assert len(guarded_1.day_diffs) == 7

    # Completed days untouched despite LLM attempting overwrite
    for dow in (1, 2):
        assert guarded_1.after_week[dow - 1].model_dump(mode="json") == before_week[
            dow - 1
        ].model_dump(mode="json")
        assert guarded_1.day_diffs[dow - 1].day_action == WeeklyDayAction.PRESERVED_COMPLETED

    # Training day count calibrated strictly to target weekly_training_days == 4
    total_training_days = sum(1 for d in guarded_1.after_week if d.status != PlanDayStatus.REST)
    assert total_training_days == 4

    # Zero shoulder/equipment/duration violations across all editable days, zero red-quads today
    for after_day in guarded_1.after_week:
        if after_day.status in (PlanDayStatus.COMPLETED, PlanDayStatus.REST):
            continue
        assert len(after_day.exercises) >= 1
        assert after_day.estimated_duration_min <= profile.session_duration_min
        for ex in after_day.exercises:
            spec = EXERCISE_CATALOG[ex.exercise_code]
            assert spec.shoulder_load != "high"
            assert spec.requires_equipment is False
            if after_day.plan_date == REF_NOW.date() and spec.intensity_tier != "recovery":
                assert MuscleGroupKey.QUADS not in spec.primary_muscles


def test_weekly_planner_extreme_all_injuries_and_15min_cap_never_empty() -> None:
    """Extreme combo: knee + shoulder + lower_back + no_equipment + 15min + red glutes/quads."""
    profile = _make_profile(
        primary_goal=PrimaryGoal.RECOVERY_WELLNESS,
        weekly_training_days=3,
        session_duration_min=15,
        available_equipment=(EquipmentKey.BODYWEIGHT,),
        chronic_injuries=(
            ChronicInjuryKey.KNEE,
            ChronicInjuryKey.SHOULDER,
            ChronicInjuryKey.LOWER_BACK,
        ),
    )
    before_week = _build_sample_week_with_two_completed()
    fatigue_map = _make_red_quads_fatigue_map(90.0)
    fatigue_map[MuscleGroupKey.GLUTES] = MuscleFatigueItem(
        muscle_key=MuscleGroupKey.GLUTES,
        display_name="臀大肌",
        view_side=MuscleViewSide.BACK,
        fatigue_score=85.0,
        level=FatigueLevel.RED,
        level_label="高疲劳/禁止超载",
        hours_to_green=40.0,
        effective_load_72h=85.0,
        last_stimulus_source="高容量臀桥",
        last_stimulus_at=REF_NOW - timedelta(hours=4),
    )

    outcome = build_rule_weekly_plan(
        profile=profile,
        before_week=before_week,
        fatigue_map=fatigue_map,
        readiness_score=35.0,
        now=REF_NOW,
    )

    assert outcome.preserved_completed_days == 2
    assert sum(1 for d in outcome.after_week if d.status != PlanDayStatus.REST) == 3

    for day in outcome.after_week:
        if day.status in (PlanDayStatus.COMPLETED, PlanDayStatus.REST):
            continue
        assert len(day.exercises) >= 1
        assert day.estimated_duration_min <= 15
        for ex in day.exercises:
            spec = EXERCISE_CATALOG[ex.exercise_code]
            assert spec.knee_load.value != "high"
            assert spec.shoulder_load != "high"
            assert spec.lower_back_load != "high"
            assert spec.requires_equipment is False
            if day.plan_date == REF_NOW.date() and spec.intensity_tier != "recovery":
                assert MuscleGroupKey.QUADS not in spec.primary_muscles
                assert MuscleGroupKey.GLUTES not in spec.primary_muscles
