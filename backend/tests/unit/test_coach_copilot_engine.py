import inspect
from datetime import UTC, datetime

import pytest

from app.engines import coach_copilot
from app.engines.coach_copilot import (
    CoachContext,
    CoachProfileSnapshot,
    CoachSessionSnapshot,
    build_coach_context_and_citations,
    build_coach_llm_messages,
    build_deterministic_coach_reply,
    detect_coach_intent_and_constraints,
)
from app.schemas.analytics import RiskAlert
from app.schemas.dashboard import Load72hSummary, MuscleFatigueItem
from app.schemas.enums import (
    ChronicInjuryKey,
    CoachCitationKind,
    CoachIntent,
    EquipmentKey,
    FatigueLevel,
    FitnessLevel,
    MuscleGroupKey,
    MuscleViewSide,
    PrimaryGoal,
    ReadinessLevel,
    RiskAlertSeverity,
    RiskAlertType,
    StateConstraintKey,
    VisionExerciseCode,
)


def _muscle(
    key: MuscleGroupKey,
    name: str,
    score: float,
    hours_to_green: float,
    side: MuscleViewSide = MuscleViewSide.FRONT,
) -> MuscleFatigueItem:
    if score >= 70.0:
        level, label = FatigueLevel.RED, "高疲劳/禁止超载"
    elif score >= 40.0:
        level, label = FatigueLevel.AMBER, "中疲劳/谨慎加载"
    else:
        level, label = FatigueLevel.GREEN, "低疲劳/已恢复"
    return MuscleFatigueItem(
        muscle_key=key,
        display_name=name,
        view_side=side,
        fatigue_score=score,
        level=level,
        level_label=label,
        hours_to_green=hours_to_green,
        effective_load_72h=score,
        last_stimulus_source="自重深蹲",
        last_stimulus_at=datetime(2026, 12, 31, 8, 0, tzinfo=UTC),
    )


def _make_context(overtrained: bool = True) -> CoachContext:
    if overtrained:
        muscles = (
            _muscle(MuscleGroupKey.QUADS, "股四头肌", 86.5, 22.4),
            _muscle(MuscleGroupKey.GLUTES, "臀大肌", 78.2, 18.5, MuscleViewSide.BACK),
            _muscle(MuscleGroupKey.LOWER_BACK, "下背竖脊肌", 72.4, 16.0, MuscleViewSide.BACK),
            _muscle(MuscleGroupKey.CHEST, "胸大肌", 52.3, 9.1),
            _muscle(MuscleGroupKey.CALVES, "小腿肌群", 31.2, 0.0, MuscleViewSide.BACK),
        )
        latest = CoachSessionSnapshot(
            session_id=42,
            exercise_code=VisionExerciseCode.SQUAT,
            exercise_name="自重深蹲",
            ended_at=datetime(2026, 12, 30, 10, 0, tzinfo=UTC),
            overall_score=68.5,
            valid_reps=10,
            inflection_rep_index=7,
            anomaly_count=4,
            rpe_score=9,
            error_summary={"SQUAT_KNEE_VALGUS": 3, "SQUAT_INSUFFICIENT_DEPTH": 1},
            weakness_summary="膝盖内扣代偿出现 3 次，建议强化臀中肌激活。",
            next_set_advice="下一组降低负荷并在下降阶段主动外展膝盖。",
        )
        alerts = (
            RiskAlert(
                alert_type=RiskAlertType.OVERTRAINING,
                severity=RiskAlertSeverity.CRITICAL,
                title="过劳风险预警",
                message="ACWR 高达 1.87，且近 2 周动作质量分下滑 11.9 分。",
                recommendation="立即减载并优先安排低冲击恢复。",
                trigger_metrics={"acwr": 1.87},
            ),
        )
        readiness = 41.2
        readiness_level = ReadinessLevel.OVERTRAINED
        readiness_label = "过劳预警"
        focus = "强制减载恢复：股四头肌、臀大肌处于高疲劳红区。"
        summary = Load72hSummary(
            total_effective_load=512.4,
            sessions_count_72h=4,
            green_muscle_count=1,
            amber_muscle_count=1,
            red_muscle_count=3,
        )
        acwr = 1.87
        low_days = 3
        quality_delta = -11.9
    else:
        muscles = (
            _muscle(MuscleGroupKey.CHEST, "胸大肌", 38.2, 0.0),
            _muscle(MuscleGroupKey.QUADS, "股四头肌", 32.5, 0.0),
            _muscle(MuscleGroupKey.SHOULDERS, "三角肌", 25.0, 0.0),
        )
        latest = CoachSessionSnapshot(
            session_id=7,
            exercise_code=VisionExerciseCode.PUSHUP,
            exercise_name="标准俯卧撑",
            ended_at=datetime(2026, 12, 30, 9, 0, tzinfo=UTC),
            overall_score=88.0,
            valid_reps=12,
            inflection_rep_index=None,
            anomaly_count=1,
            rpe_score=7,
            error_summary={"PUSHUP_HIP_SAG_OR_PIKE": 1},
            weakness_summary="核心略显松弛，末段髋部轻微下沉。",
            next_set_advice="保持腹部收紧，维持肩髋踝一线。",
        )
        alerts = ()
        readiness = 86.4
        readiness_level = ReadinessLevel.OPTIMAL
        readiness_label = "状态极佳"
        focus = "全身状态充沛：适合按计划推进复合力量训练。"
        summary = Load72hSummary(
            total_effective_load=218.0,
            sessions_count_72h=2,
            green_muscle_count=3,
            amber_muscle_count=0,
            red_muscle_count=0,
        )
        acwr = 1.09
        low_days = 0
        quality_delta = 3.0

    profile = CoachProfileSnapshot(
        display_name="连续过劳预警者" if overtrained else "正常训练者",
        bmi=21.4,
        bmi_category="正常",
        primary_goal=PrimaryGoal.MUSCLE_GAIN if overtrained else PrimaryGoal.FAT_LOSS,
        fitness_level=FitnessLevel.ADVANCED if overtrained else FitnessLevel.INTERMEDIATE,
        chronic_injuries=(ChronicInjuryKey.KNEE,) if overtrained else (),
        derived_constraints=(
            (StateConstraintKey.KNEE_DISCOMFORT,) if overtrained else ()
        ),
        available_equipment=(
            EquipmentKey.BODYWEIGHT,
            EquipmentKey.DUMBBELLS,
            EquipmentKey.RESISTANCE_BAND,
        ),
        weekly_training_days=5 if overtrained else 4,
        session_duration_min=45 if overtrained else 35,
    )
    return CoachContext(
        persona_key="overtrained_alert" if overtrained else "normal_trainee",
        display_name=profile.display_name,
        readiness_score=readiness,
        readiness_level=readiness_level,
        readiness_label=readiness_label,
        recommended_focus=focus,
        load_summary=summary,
        muscles=muscles,
        latest_session=latest,
        recent_sessions=(latest,),
        acwr_7d_28d=acwr,
        consecutive_low_readiness_days=low_days,
        quality_score_2w_delta=quality_delta,
        risk_alerts=alerts,
        profile=profile,
        today_plan_title="下肢力量基础课" if overtrained else "上肢核心塑形课",
        today_plan_duration_min=42 if overtrained else 35,
    )


@pytest.mark.parametrize(
    ("message", "expected_intent", "expected_constraints"),
    [
        ("今天只有 15 分钟帮我压缩课表", CoachIntent.PLAN_ADAPT_REQUEST,
         (StateConstraintKey.TIME_15MIN,)),
        ("爬山后膝盖疼，帮我换掉练腿", CoachIntent.PLAN_ADAPT_REQUEST,
         (StateConstraintKey.KNEE_DISCOMFORT,)),
        ("昨晚没睡好，今天太累减量", CoachIntent.PLAN_ADAPT_REQUEST,
         (StateConstraintKey.POOR_SLEEP,)),
        ("肩膀不舒服想调课", CoachIntent.PLAN_ADAPT_REQUEST,
         (StateConstraintKey.SHOULDER_DISCOMFORT,)),
        ("腰酸下背紧，换一下课表", CoachIntent.PLAN_ADAPT_REQUEST,
         (StateConstraintKey.LOWER_BACK_TIGHT,)),
        ("没哑铃，纯徒手重排", CoachIntent.PLAN_ADAPT_REQUEST,
         (StateConstraintKey.NO_EQUIPMENT,)),
        ("分析我最近一次训练的代偿原因", CoachIntent.QA_DIAGNOSIS, ()),
        ("最近一次训练为什么出现力竭拐点？", CoachIntent.QA_DIAGNOSIS, ()),
        ("我现在的疲劳恢复得怎么样？", CoachIntent.FATIGUE_RECOVERY, ()),
        ("帮我看看红区肌群多久能恢复到绿区", CoachIntent.FATIGUE_RECOVERY, ()),
        ("我为什么触发了过劳预警？", CoachIntent.TREND_RISK, ()),
        ("帮我解读近 4 周周期趋势与平台期风险", CoachIntent.TREND_RISK, ()),
        ("你好，请介绍一下你自己", CoachIntent.GENERAL_GUIDANCE, ()),
    ],
)
def test_detect_intent_and_constraints(
    message: str,
    expected_intent: CoachIntent,
    expected_constraints: tuple[StateConstraintKey, ...],
) -> None:
    detection = detect_coach_intent_and_constraints(message)
    assert detection.intent == expected_intent
    assert detection.constraints == expected_constraints


def test_detect_multi_constraints_without_duplicates() -> None:
    first = detect_coach_intent_and_constraints("只有 15 分钟而且膝盖疼，帮我调课")
    assert first.intent == CoachIntent.PLAN_ADAPT_REQUEST
    assert first.constraints == (
        StateConstraintKey.TIME_15MIN,
        StateConstraintKey.KNEE_DISCOMFORT,
    )

    second = detect_coach_intent_and_constraints("没睡好又没哑铃，今天减量重排")
    assert second.intent == CoachIntent.PLAN_ADAPT_REQUEST
    assert second.constraints == (
        StateConstraintKey.POOR_SLEEP,
        StateConstraintKey.NO_EQUIPMENT,
    )


def test_build_context_and_citations_exposes_clickable_evidence() -> None:
    context = _make_context(overtrained=True)
    payload, citations = build_coach_context_and_citations(context)

    kinds = {item.kind for item in citations}
    assert {
        CoachCitationKind.READINESS,
        CoachCitationKind.MUSCLE_FATIGUE,
        CoachCitationKind.SESSION_REVIEW,
        CoachCitationKind.ANALYTICS_RISK,
        CoachCitationKind.PROFILE_CONSTRAINT,
    }.issubset(kinds)

    readiness_citation = next(
        item for item in citations if item.kind == CoachCitationKind.READINESS
    )
    assert "41.2" in readiness_citation.value
    assert readiness_citation.target_route == "/"

    muscle_citations = [
        item for item in citations if item.kind == CoachCitationKind.MUSCLE_FATIGUE
    ]
    assert len(muscle_citations) == 2
    assert "股四头肌" in muscle_citations[0].label
    assert "86.5" in muscle_citations[0].value

    session_citation = next(
        item for item in citations if item.kind == CoachCitationKind.SESSION_REVIEW
    )
    assert session_citation.target_session_id == 42
    assert session_citation.target_route == "/review"

    analytics_citations = [
        item for item in citations if item.kind == CoachCitationKind.ANALYTICS_RISK
    ]
    assert analytics_citations[0].target_route == "/analytics"
    assert any("1.87" in item.value for item in analytics_citations)

    profile_citation = next(
        item for item in citations if item.kind == CoachCitationKind.PROFILE_CONSTRAINT
    )
    assert profile_citation.target_route == "/plan"
    assert "膝盖微痛" in profile_citation.value

    assert payload["readiness"]["score"] == 41.2  # type: ignore[index]
    assert payload["red_muscles"][0]["muscle_key"] == "quads"  # type: ignore[index]
    assert payload["latest_session"]["inflection_rep_index"] == 7  # type: ignore[index]
    assert payload["trends"]["acwr_7d_28d"] == 1.87  # type: ignore[index]


def test_deterministic_replies_for_all_intents_cite_real_metrics() -> None:
    overtrained = _make_context(overtrained=True)
    normal = _make_context(overtrained=False)

    qa = build_deterministic_coach_reply(intent=CoachIntent.QA_DIAGNOSIS, context=overtrained)
    assert "68.5" in qa.reply
    assert "Rep #7" in qa.reply
    assert "膝盖内扣" in qa.reply
    assert 2 <= len(qa.follow_up_prompts) <= 3

    fatigue = build_deterministic_coach_reply(
        intent=CoachIntent.FATIGUE_RECOVERY, context=overtrained
    )
    assert "41.2" in fatigue.reply
    assert "86.5%" in fatigue.reply
    assert "股四头肌" in fatigue.reply
    assert 2 <= len(fatigue.follow_up_prompts) <= 3

    trend = build_deterministic_coach_reply(intent=CoachIntent.TREND_RISK, context=overtrained)
    assert "1.87" in trend.reply
    assert "过劳风险预警" in trend.reply
    assert "-11.9" in trend.reply
    assert 2 <= len(trend.follow_up_prompts) <= 3

    plan = build_deterministic_coach_reply(
        intent=CoachIntent.PLAN_ADAPT_REQUEST,
        context=overtrained,
        detected_constraints=(StateConstraintKey.KNEE_DISCOMFORT, StateConstraintKey.TIME_15MIN),
    )
    assert "膝盖微痛" in plan.reply
    assert "仅有 15 分钟" in plan.reply
    assert "41.2" in plan.reply
    assert "不构成医疗诊断" in plan.reply

    general = build_deterministic_coach_reply(
        intent=CoachIntent.GENERAL_GUIDANCE, context=normal
    )
    assert "86.4" in general.reply
    assert "减脂燃脂" in general.reply
    assert "上肢核心塑形课" in general.reply
    assert 2 <= len(general.follow_up_prompts) <= 3

    for draft in (qa, fatigue, trend, plan, general):
        assert 2 <= len(draft.follow_up_prompts) <= 3
        assert all(prompt.strip() for prompt in draft.follow_up_prompts)
        assert len(set(draft.follow_up_prompts)) == len(draft.follow_up_prompts)


def test_qa_reply_without_session_degrades_gracefully() -> None:
    context = _make_context(overtrained=False)
    empty_context = CoachContext(
        **{**context.__dict__, "latest_session": None, "recent_sessions": ()}
    )
    draft = build_deterministic_coach_reply(
        intent=CoachIntent.QA_DIAGNOSIS,
        context=empty_context,
    )
    assert "还没有已归档的复盘记录" in draft.reply
    assert "86.4" in draft.reply
    assert 2 <= len(draft.follow_up_prompts) <= 3


def test_llm_prompt_requires_strict_json_and_real_metrics_only() -> None:
    context = _make_context(overtrained=True)
    context_dict, _ = build_coach_context_and_citations(context)
    history = [{"role": "user", "content": f"历史 {idx}"} for idx in range(8)]
    system_prompt, user_payload = build_coach_llm_messages(
        message="我为什么触发了过劳预警？",
        history=history,
        intent=CoachIntent.TREND_RISK,
        context_dict=context_dict,
        current_route="/analytics",
    )
    assert "JSON" in system_prompt
    assert "不得编造" in system_prompt or "严禁编造" in system_prompt
    assert "医学诊断" in system_prompt
    assert "follow_up_prompts" in system_prompt
    assert len(user_payload["history"]) == 6  # type: ignore[arg-type]
    assert user_payload["intent"] == "trend_risk"
    assert user_payload["current_route"] == "/analytics"
    assert "required_output_schema" in user_payload


def test_engine_stays_pure_without_implicit_clock_or_framework() -> None:
    source = inspect.getsource(coach_copilot)
    assert "datetime.now" not in source
    assert "datetime.utcnow" not in source
    assert "import fastapi" not in source
    assert "import sqlalchemy" not in source
    assert "import httpx" not in source
