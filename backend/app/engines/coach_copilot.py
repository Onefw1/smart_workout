"""Pure Python deterministic Coach Copilot intent, context & fallback reply engine.

Strictly adheres to AGENTS.md §3.2 & FR-16:
- Zero FastAPI, SQLAlchemy, ORM model, network/LLM client or implicit clock dependencies.
- Deterministic intent classification, state-constraint extraction, evidence citations,
  strict-JSON LLM prompt construction and high-quality rule-engine fallback replies.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime

from app.engines.profile_constraints import GOAL_DISPLAY_NAMES
from app.engines.session_diagnosis import get_error_explanation
from app.schemas.analytics import RiskAlert
from app.schemas.coach import CoachEvidenceCitation
from app.schemas.dashboard import Load72hSummary, MuscleFatigueItem
from app.schemas.enums import (
    ChronicInjuryKey,
    CoachCitationKind,
    CoachIntent,
    EquipmentKey,
    FatigueLevel,
    FitnessLevel,
    FormErrorCode,
    PrimaryGoal,
    ReadinessLevel,
    StateConstraintKey,
    VisionExerciseCode,
)
from app.schemas.plans import PlanAdaptResponse

SAFETY_BOUNDARY_NOTE = (
    "以上仅作训练负荷与动作质量参考，不构成医疗诊断或康复处方；"
    "若关节出现剧痛、肿胀或持续不适，请立即停止训练并咨询专业医师。"
)

MAX_HISTORY_TURNS = 6
CUSTOM_NOTE_MAX_LENGTH = 200

INTENT_LABELS: dict[CoachIntent, str] = {
    CoachIntent.QA_DIAGNOSIS: "训练复盘诊断",
    CoachIntent.PLAN_ADAPT_REQUEST: "课表安全重排",
    CoachIntent.FATIGUE_RECOVERY: "疲劳恢复评估",
    CoachIntent.TREND_RISK: "周期风险解读",
    CoachIntent.GENERAL_GUIDANCE: "综合训练指导",
}

CONSTRAINT_LABELS: dict[StateConstraintKey, str] = {
    StateConstraintKey.TIME_15MIN: "仅有 15 分钟",
    StateConstraintKey.KNEE_DISCOMFORT: "膝盖微痛",
    StateConstraintKey.POOR_SLEEP: "睡眠不足降载",
    StateConstraintKey.SHOULDER_DISCOMFORT: "肩部不适",
    StateConstraintKey.LOWER_BACK_TIGHT: "下背僵硬",
    StateConstraintKey.NO_EQUIPMENT: "纯徒手无器械",
}

FITNESS_LEVEL_LABELS: dict[FitnessLevel, str] = {
    FitnessLevel.BEGINNER: "新手",
    FitnessLevel.INTERMEDIATE: "进阶",
    FitnessLevel.ADVANCED: "高阶",
}

INJURY_LABELS: dict[ChronicInjuryKey, str] = {
    ChronicInjuryKey.KNEE: "膝部",
    ChronicInjuryKey.SHOULDER: "肩部",
    ChronicInjuryKey.LOWER_BACK: "下背",
}

_CONSTRAINT_KEYWORD_RULES: tuple[tuple[StateConstraintKey, tuple[str, ...]], ...] = (
    (
        StateConstraintKey.TIME_15MIN,
        (
            "只有15分钟",
            "只有 15 分钟",
            "只有十五分钟",
            "15分钟",
            "15 分钟",
            "十五分钟",
            "十分钟",
            "10分钟",
            "赶时间",
            "来不及",
            "没时间",
            "时间紧",
            "时间不够",
            "抽不出时间",
            "压缩",
        ),
    ),
    (
        StateConstraintKey.KNEE_DISCOMFORT,
        (
            "膝盖疼",
            "膝盖痛",
            "膝盖不舒",
            "膝盖微痛",
            "膝盖有伤",
            "膝痛",
            "膝关节",
            "膝盖",
            "爬山",
            "换掉练腿",
            "练腿",
            "下蹲疼",
        ),
    ),
    (
        StateConstraintKey.POOR_SLEEP,
        (
            "没睡好",
            "没睡好觉",
            "没睡够",
            "睡眠不足",
            "失眠",
            "熬夜",
            "太累",
            "很累",
            "好累",
            "太疲惫",
            "没精神",
            "减量",
            "降载",
            "低冲击",
            "轻松一点",
            "轻一点",
        ),
    ),
    (
        StateConstraintKey.SHOULDER_DISCOMFORT,
        (
            "肩痛",
            "肩部不适",
            "肩膀不适",
            "肩膀不舒服",
            "肩膀疼",
            "肩膀痛",
            "肩部疼",
            "肩关节",
            "肩不舒服",
            "肩酸",
        ),
    ),
    (
        StateConstraintKey.LOWER_BACK_TIGHT,
        (
            "腰酸",
            "腰疼",
            "腰痛",
            "下背紧",
            "下背僵硬",
            "下背不适",
            "下背",
            "腰部不适",
            "腰紧",
            "闪腰",
        ),
    ),
    (
        StateConstraintKey.NO_EQUIPMENT,
        (
            "没哑铃",
            "没有哑铃",
            "没带哑铃",
            "没器械",
            "没有器械",
            "无器械",
            "没弹力带",
            "纯徒手",
            "徒手",
        ),
    ),
)

_ADAPT_CUES = (
    "换掉",
    "换成",
    "换个",
    "替换",
    "调整",
    "调成",
    "调一下",
    "改一下",
    "改成",
    "重排",
    "重新排",
    "重新安排",
    "压缩",
    "减量",
    "降载",
    "少练",
    "别练",
    "不要练",
    "不练了",
    "取消",
    "低冲击",
    "帮我排",
    "帮我调",
    "帮我改",
    "改课表",
    "调课",
    "安排一下",
)

_QUESTION_MARKERS = ("为什么", "为何", "多久", "怎么", "如何", "是什么", "是否", "吗", "？", "?")

_QA_KEYWORDS = (
    "深蹲",
    "俯卧撑",
    "弯举",
    "推举",
    "弓箭步",
    "臀桥",
    "代偿",
    "力竭",
    "拐点",
    "动作错误",
    "错误码",
    "错误频次",
    "姿势",
    "角度",
    "质量分",
    "复盘",
    "最近一次训练",
    "最近训练",
    "动作质量",
    "哪里做错",
    "怎么纠正",
    "如何纠正",
    "标准动作",
    "动作分析",
)

_TREND_KEYWORDS = (
    "acwr",
    "过劳",
    "平台期",
    "趋势",
    "预警",
    "周期",
    "预测",
    "风险",
    "周负荷",
    "训练量",
    "负荷变化",
)

_FATIGUE_KEYWORDS = (
    "疲劳",
    "恢复",
    "休息",
    "准备度",
    "热力图",
    "红区",
    "绿区",
    "肌群",
    "酸痛",
    "状态怎么样",
    "状态如何",
    "累不累",
    "多久能恢复",
)


@dataclass(frozen=True)
class CoachIntentDetection:
    """Deterministic intent classification + extracted state constraints."""

    intent: CoachIntent
    constraints: tuple[StateConstraintKey, ...]


@dataclass(frozen=True)
class CoachSessionSnapshot:
    """Framework-free value object describing one archived training session."""

    session_id: int
    exercise_code: VisionExerciseCode
    exercise_name: str
    ended_at: datetime
    overall_score: float
    valid_reps: int
    inflection_rep_index: int | None
    anomaly_count: int
    rpe_score: int | None
    error_summary: Mapping[str, int]
    weakness_summary: str
    next_set_advice: str


@dataclass(frozen=True)
class CoachProfileSnapshot:
    """Framework-free value object describing the active persona profile."""

    display_name: str
    bmi: float
    bmi_category: str
    primary_goal: PrimaryGoal
    fitness_level: FitnessLevel
    chronic_injuries: tuple[ChronicInjuryKey, ...]
    derived_constraints: tuple[StateConstraintKey, ...]
    available_equipment: tuple[EquipmentKey, ...]
    weekly_training_days: int
    session_duration_min: int


@dataclass(frozen=True)
class CoachContext:
    """Complete real-time context supplied to intent-aware coaching replies."""

    persona_key: str
    display_name: str
    readiness_score: float
    readiness_level: ReadinessLevel
    readiness_label: str
    recommended_focus: str
    load_summary: Load72hSummary
    muscles: tuple[MuscleFatigueItem, ...]
    latest_session: CoachSessionSnapshot | None
    recent_sessions: tuple[CoachSessionSnapshot, ...]
    acwr_7d_28d: float
    consecutive_low_readiness_days: int
    quality_score_2w_delta: float
    risk_alerts: tuple[RiskAlert, ...]
    profile: CoachProfileSnapshot
    today_plan_title: str
    today_plan_duration_min: int


@dataclass(frozen=True)
class CoachReplyDraft:
    """Rule-engine deterministic reply plus context-aware follow-up prompts."""

    reply: str
    follow_up_prompts: tuple[str, ...]


def _contains_any(text: str, keywords: Sequence[str]) -> bool:
    return any(keyword in text for keyword in keywords)


def _extract_constraints(text: str) -> tuple[StateConstraintKey, ...]:
    detected: list[StateConstraintKey] = []
    for constraint, keywords in _CONSTRAINT_KEYWORD_RULES:
        if _contains_any(text, keywords):
            detected.append(constraint)
    return tuple(detected)


def _looks_like_question(text: str) -> bool:
    return _contains_any(text, _QUESTION_MARKERS)


def detect_coach_intent_and_constraints(message: str) -> CoachIntentDetection:
    """Classify Chinese coach message intent and extract deterministic state constraints."""
    raw = (message or "").strip()
    lowered = raw.lower()
    constraints = _extract_constraints(lowered)
    has_adapt_cue = _contains_any(raw, _ADAPT_CUES) or (
        "课表" in raw and any(verb in raw for verb in ("调", "换", "改", "排"))
    )

    if constraints:
        if has_adapt_cue or not _looks_like_question(raw):
            return CoachIntentDetection(
                intent=CoachIntent.PLAN_ADAPT_REQUEST,
                constraints=constraints,
            )
        if _contains_any(lowered, _QA_KEYWORDS):
            return CoachIntentDetection(CoachIntent.QA_DIAGNOSIS, constraints)
        if _contains_any(lowered, _TREND_KEYWORDS):
            return CoachIntentDetection(CoachIntent.TREND_RISK, constraints)
        if _contains_any(lowered, _FATIGUE_KEYWORDS):
            return CoachIntentDetection(CoachIntent.FATIGUE_RECOVERY, constraints)
        return CoachIntentDetection(CoachIntent.PLAN_ADAPT_REQUEST, constraints)

    if has_adapt_cue:
        # Generic adaptation request without explicit constraint defaults to a safe deload.
        return CoachIntentDetection(
            intent=CoachIntent.PLAN_ADAPT_REQUEST,
            constraints=(StateConstraintKey.POOR_SLEEP,),
        )

    if _contains_any(lowered, _QA_KEYWORDS):
        return CoachIntentDetection(CoachIntent.QA_DIAGNOSIS, ())
    if _contains_any(lowered, _TREND_KEYWORDS):
        return CoachIntentDetection(CoachIntent.TREND_RISK, ())
    if _contains_any(lowered, _FATIGUE_KEYWORDS):
        return CoachIntentDetection(CoachIntent.FATIGUE_RECOVERY, ())
    return CoachIntentDetection(CoachIntent.GENERAL_GUIDANCE, ())


def _sorted_muscles(context: CoachContext) -> list[MuscleFatigueItem]:
    return sorted(context.muscles, key=lambda item: (-item.fatigue_score, item.muscle_key.value))


def _red_muscles(context: CoachContext) -> list[MuscleFatigueItem]:
    return [item for item in _sorted_muscles(context) if item.level == FatigueLevel.RED]


def _amber_muscles(context: CoachContext) -> list[MuscleFatigueItem]:
    return [item for item in _sorted_muscles(context) if item.level == FatigueLevel.AMBER]


def _green_muscles(context: CoachContext) -> list[MuscleFatigueItem]:
    return [item for item in _sorted_muscles(context) if item.level == FatigueLevel.GREEN]


def _top_error_summary(
    session: CoachSessionSnapshot,
) -> tuple[str, int] | None:
    if not session.error_summary:
        return None
    ordered = sorted(
        session.error_summary.items(),
        key=lambda item: (-int(item[1]), item[0]),
    )
    code, count = ordered[0]
    if int(count) <= 0:
        return None
    return code, int(count)


def _error_display_label(code: str) -> tuple[str, str, str]:
    try:
        spec = get_error_explanation(FormErrorCode(code))
    except ValueError:
        return code, "动作标准度偏离", "保持核心稳定并放慢离心阶段"
    return spec.label, spec.biomechanics_cause, spec.correction_cue


def _join_constraint_labels(constraints: Sequence[StateConstraintKey]) -> str:
    if not constraints:
        return "无额外状态约束"
    return "、".join(CONSTRAINT_LABELS[item] for item in constraints)


def _profile_constraint_text(profile: CoachProfileSnapshot) -> str:
    constraints = list(profile.derived_constraints)
    if not constraints:
        return "无长期伤病保护或器械限制"
    return "、".join(CONSTRAINT_LABELS[item] for item in constraints)


def _session_to_dict(session: CoachSessionSnapshot) -> dict[str, object]:
    top_error = _top_error_summary(session)
    label = _error_display_label(top_error[0])[0] if top_error is not None else None
    return {
        "session_id": session.session_id,
        "exercise_code": session.exercise_code.value,
        "exercise_name": session.exercise_name,
        "ended_at": session.ended_at.isoformat(),
        "overall_score": session.overall_score,
        "valid_reps": session.valid_reps,
        "inflection_rep_index": session.inflection_rep_index,
        "anomaly_count": session.anomaly_count,
        "rpe_score": session.rpe_score,
        "top_error_code": top_error[0] if top_error is not None else None,
        "top_error_label": label,
        "top_error_count": top_error[1] if top_error is not None else 0,
        "weakness_summary": session.weakness_summary,
        "next_set_advice": session.next_set_advice,
    }


def build_coach_context_and_citations(
    context: CoachContext,
) -> tuple[dict[str, object], tuple[CoachEvidenceCitation, ...]]:
    """Build compact JSON-safe LLM context and clickable structured citations."""
    red_muscles = _red_muscles(context)
    amber_muscles = _amber_muscles(context)
    citations: list[CoachEvidenceCitation] = [
        CoachEvidenceCitation(
            kind=CoachCitationKind.READINESS,
            label="综合准备度",
            value=f"{context.readiness_score:.1f} 分 · {context.readiness_label}",
            target_route="/",
            target_session_id=None,
        )
    ]

    highlighted_muscles = red_muscles[:2] if red_muscles else _sorted_muscles(context)[:1]
    for muscle in highlighted_muscles:
        if muscle.level == FatigueLevel.RED:
            value = (
                f"{muscle.fatigue_score:.1f}%（红区）· 约 {muscle.hours_to_green:.1f} 小时"
                "回到绿区"
            )
        else:
            value = (
                f"{muscle.fatigue_score:.1f}%（{muscle.level_label}）· "
                f"约 {muscle.hours_to_green:.1f} 小时回到绿区"
            )
        citations.append(
            CoachEvidenceCitation(
                kind=CoachCitationKind.MUSCLE_FATIGUE,
                label=f"{muscle.display_name}残余疲劳",
                value=value[:200],
                target_route="/",
                target_session_id=None,
            )
        )

    if context.latest_session is not None:
        latest = context.latest_session
        inflection_text = (
            f"力竭拐点第 {latest.inflection_rep_index} 次"
            if latest.inflection_rep_index is not None
            else "未见明显力竭拐点"
        )
        citations.append(
            CoachEvidenceCitation(
                kind=CoachCitationKind.SESSION_REVIEW,
                label=f"最近复盘 · {latest.exercise_name}",
                value=(
                    f"综合 {latest.overall_score:.1f} 分 · 有效 {latest.valid_reps} 次 · "
                    f"{inflection_text}"
                )[:200],
                target_route="/review",
                target_session_id=latest.session_id,
            )
        )

    citations.append(
        CoachEvidenceCitation(
            kind=CoachCitationKind.ANALYTICS_RISK,
            label="周期负荷状态",
            value=(
                f"ACWR {context.acwr_7d_28d:.2f} · 连续低准备度 "
                f"{context.consecutive_low_readiness_days} 天 · 近 2 周质量分 "
                f"{context.quality_score_2w_delta:+.1f} 分"
            )[:200],
            target_route="/analytics",
            target_session_id=None,
        )
    )
    for alert in context.risk_alerts[:2]:
        citations.append(
            CoachEvidenceCitation(
                kind=CoachCitationKind.ANALYTICS_RISK,
                label=alert.title[:64],
                value=alert.message[:200],
                target_route="/analytics",
                target_session_id=None,
            )
        )

    profile = context.profile
    citations.append(
        CoachEvidenceCitation(
            kind=CoachCitationKind.PROFILE_CONSTRAINT,
            label="个人画像约束",
            value=(
                f"目标：{GOAL_DISPLAY_NAMES[profile.primary_goal]} · "
                f"长期约束：{_profile_constraint_text(profile)}"
            )[:200],
            target_route="/plan",
            target_session_id=None,
        )
    )

    context_payload: dict[str, object] = {
        "persona_key": context.persona_key,
        "display_name": context.display_name,
        "readiness": {
            "score": context.readiness_score,
            "level": context.readiness_level.value,
            "label": context.readiness_label,
            "recommended_focus": context.recommended_focus,
        },
        "load_72h": {
            "total_effective_load": context.load_summary.total_effective_load,
            "sessions_count_72h": context.load_summary.sessions_count_72h,
            "green_muscle_count": context.load_summary.green_muscle_count,
            "amber_muscle_count": context.load_summary.amber_muscle_count,
            "red_muscle_count": context.load_summary.red_muscle_count,
        },
        "muscles": [
            {
                "muscle_key": item.muscle_key.value,
                "display_name": item.display_name,
                "fatigue_score": item.fatigue_score,
                "level": item.level.value,
                "level_label": item.level_label,
                "hours_to_green": item.hours_to_green,
                "last_stimulus_source": item.last_stimulus_source,
            }
            for item in _sorted_muscles(context)
        ],
        "red_muscles": [
            {
                "muscle_key": item.muscle_key.value,
                "display_name": item.display_name,
                "fatigue_score": item.fatigue_score,
                "hours_to_green": item.hours_to_green,
            }
            for item in red_muscles
        ],
        "amber_muscles": [
            {
                "muscle_key": item.muscle_key.value,
                "display_name": item.display_name,
                "fatigue_score": item.fatigue_score,
                "hours_to_green": item.hours_to_green,
            }
            for item in amber_muscles
        ],
        "latest_session": (
            _session_to_dict(context.latest_session)
            if context.latest_session is not None
            else None
        ),
        "recent_sessions": [_session_to_dict(item) for item in context.recent_sessions],
        "trends": {
            "acwr_7d_28d": context.acwr_7d_28d,
            "consecutive_low_readiness_days": context.consecutive_low_readiness_days,
            "quality_score_2w_delta": context.quality_score_2w_delta,
            "risk_alerts": [
                {
                    "alert_type": alert.alert_type.value,
                    "severity": alert.severity.value,
                    "title": alert.title,
                    "message": alert.message,
                    "recommendation": alert.recommendation,
                    "trigger_metrics": dict(alert.trigger_metrics),
                }
                for alert in context.risk_alerts
            ],
        },
        "profile": {
            "display_name": profile.display_name,
            "bmi": profile.bmi,
            "bmi_category": profile.bmi_category,
            "primary_goal": profile.primary_goal.value,
            "primary_goal_label": GOAL_DISPLAY_NAMES[profile.primary_goal],
            "fitness_level": profile.fitness_level.value,
            "fitness_level_label": FITNESS_LEVEL_LABELS[profile.fitness_level],
            "chronic_injuries": [item.value for item in profile.chronic_injuries],
            "derived_constraints": [item.value for item in profile.derived_constraints],
            "available_equipment": [item.value for item in profile.available_equipment],
            "weekly_training_days": profile.weekly_training_days,
            "session_duration_min": profile.session_duration_min,
        },
        "today_plan": {
            "title": context.today_plan_title,
            "estimated_duration_min": context.today_plan_duration_min,
        },
    }
    return context_payload, tuple(citations)


def build_coach_llm_messages(
    *,
    message: str,
    history: Sequence[Mapping[str, str]],
    intent: CoachIntent,
    context_dict: Mapping[str, object],
    constraints: Sequence[StateConstraintKey] = (),
    adapt_proposal: PlanAdaptResponse | None = None,
    current_route: str | None = None,
) -> tuple[str, dict[str, object]]:
    """Build strict-JSON System/User prompt messages for the Coach Copilot LLM."""
    trimmed_history = [
        {"role": str(turn.get("role", "user")), "content": str(turn.get("content", ""))}
        for turn in list(history)[-MAX_HISTORY_TURNS:]
    ]
    system_prompt = (
        "你是 smart-fitness-coach 的中文 AI 运动教练，"
        "负责基于系统提供的真实训练数据做解释与安全建议。\n"
        "必须遵守：\n"
        "1. 只能引用 user_payload.context 中提供的真实指标与数值，严禁编造未提供的肌群疲劳、"
        "评分、ACWR、伤病或器械信息；凡涉及结论必须写出具体数值。\n"
        "2. 严禁给出医学诊断或康复处方；遇到疼痛、伤病描述时只给训练调整建议与"
        "「停止训练并咨询专业医师」的安全边界提示。\n"
        "3. 语气克制、专业、简洁，全部使用简体中文，不使用 Markdown 代码块或列表符号堆砌。\n"
        "4. 若 intent 为 plan_adapt_request，需说明调课草案的关键变化与安全护栏状态，"
        "并提醒由用户在界面对比卡片中确认采纳；采纳前不得声称课表已修改。\n"
        "5. 仅输出一个合法 JSON 对象，不得包裹代码块或添加额外说明，字段必须严格如下："
        '{"reply": "80-400 字中文答复", '
        '"follow_up_prompts": ["2-3 条中文后续快捷追问，每条不超过 30 字"]}。'
    )
    proposal_summary: dict[str, object] | None = None
    if adapt_proposal is not None:
        proposal_summary = {
            "revision_id": adapt_proposal.revision_id,
            "plan_date": adapt_proposal.plan_date.isoformat(),
            "before_title": adapt_proposal.before_plan.title,
            "after_title": adapt_proposal.after_plan.title,
            "before_duration_min": adapt_proposal.before_plan.estimated_duration_min,
            "after_duration_min": adapt_proposal.after_plan.estimated_duration_min,
            "volume_delta_pct": adapt_proposal.volume_delta_pct,
            "orchestration_source": adapt_proposal.orchestration_source.value,
            "guardrail_triggered": adapt_proposal.guardrail_triggered,
            "guardrail_notes": list(adapt_proposal.guardrail_notes[:4]),
            "reasoning_tags": list(adapt_proposal.reasoning_tags),
            "explanation": adapt_proposal.explanation,
            "diff_count": len(adapt_proposal.diff_items),
        }
    user_payload: dict[str, object] = {
        "message": message,
        "intent": intent.value,
        "intent_label": INTENT_LABELS[intent],
        "detected_constraints": [item.value for item in constraints],
        "current_route": current_route,
        "history": trimmed_history,
        "context": dict(context_dict),
        "adapt_proposal": proposal_summary,
        "required_output_schema": {
            "reply": "string (80-400 Chinese characters)",
            "follow_up_prompts": ["string (2-3 Chinese prompts, each <= 30 characters)"],
        },
    }
    return system_prompt, user_payload


def _finalize_prompts(prompts: Sequence[str]) -> tuple[str, ...]:
    cleaned: list[str] = []
    for prompt in prompts:
        text = prompt.strip()
        if text and text not in cleaned:
            cleaned.append(text[:60])
        if len(cleaned) == 3:
            break
    fallback_pool = (
        "分析我最近一次训练的代偿原因",
        "我现在的准备度和肌群疲劳如何？",
        "帮我解读近 4 周周期趋势",
    )
    for fallback in fallback_pool:
        if len(cleaned) >= 2:
            break
        if fallback not in cleaned:
            cleaned.append(fallback)
    return tuple(cleaned[:3])


def _red_muscle_phrase(context: CoachContext) -> str:
    red_muscles = _red_muscles(context)
    if not red_muscles:
        return "当前无红区肌群"
    return "、".join(
        f"{item.display_name} {item.fatigue_score:.1f}%"
        f"（约 {item.hours_to_green:.1f} 小时回到绿区）"
        for item in red_muscles[:3]
    )


def _build_plan_adapt_reply(
    *,
    context: CoachContext,
    detected_constraints: Sequence[StateConstraintKey],
    adapt_proposal: PlanAdaptResponse | None,
) -> tuple[str, tuple[str, ...]]:
    constraint_text = _join_constraint_labels(detected_constraints)
    red_phrase = _red_muscle_phrase(context)
    clauses: list[str] = [
        f"已识别到你的调课诉求（{constraint_text}）。",
        f"你当前综合准备度为 {context.readiness_score:.1f} 分（{context.readiness_label}），"
        f"红区情况：{red_phrase}。",
    ]
    if adapt_proposal is not None:
        source_label = (
            "大模型编排" if adapt_proposal.orchestration_source.value == "llm" else "规则引擎兜底"
        )
        clauses.append(
            f"已生成待确认方案「{adapt_proposal.after_plan.title}」（{source_label}）："
            f"预计时长 {adapt_proposal.before_plan.estimated_duration_min} → "
            f"{adapt_proposal.after_plan.estimated_duration_min} 分钟"
            f"（{adapt_proposal.duration_delta_min:+d} 分钟），训练容量 "
            f"{adapt_proposal.volume_delta_pct:+.1f}%，共 "
            f"{len(adapt_proposal.diff_items)} 项动作调整。"
        )
        if adapt_proposal.guardrail_triggered:
            notes = "；".join(adapt_proposal.guardrail_notes[:2])
            clauses.append(f"确定性安全护栏已介入修正高风险条目：{notes}。")
        clauses.append("请在下方的课表对比卡片中核对后再点击采纳，采纳前今日课表与审计日志不会被改动。")
    else:
        clauses.append("当前未能生成可用的调课草案，可前往状态总览使用状态胶囊重新触发安全重排。")
    clauses.append(SAFETY_BOUNDARY_NOTE)
    follow_ups = [
        "采纳后今天的课表会有什么变化？",
        "帮我看看红区肌群多久能恢复到绿区",
        "再看看我近 4 周的周期风险",
    ]
    return "".join(clauses), _finalize_prompts(follow_ups)


def _build_qa_reply(context: CoachContext) -> tuple[str, tuple[str, ...]]:
    session = context.latest_session
    if session is None:
        reply = (
            "当前角色还没有已归档的复盘记录，暂时无法分析具体代偿与力竭拐点。"
            "建议先在实时纠偏工作台完成一组标准动作并归档，系统会给出逐次评分、"
            "力竭拐点与错误角度对照。"
            f"参考当前状态：综合准备度 {context.readiness_score:.1f} 分"
            f"（{context.readiness_label}），{_red_muscle_phrase(context)}。"
            f"{SAFETY_BOUNDARY_NOTE}"
        )
        return reply, _finalize_prompts(
            ("我现在的准备度和肌群疲劳如何？", "帮我解读近 4 周周期趋势", "今天适合练什么？")
        )

    clauses: list[str] = [
        f"你最近一次复盘是「{session.exercise_name}」（会话 #{session.session_id}），"
        f"综合评分 {session.overall_score:.1f} 分，有效完成 {session.valid_reps} 次，"
        f"共记录 {session.anomaly_count} 次异常动作。"
    ]
    if session.inflection_rep_index is None:
        clauses.append("本组未检测到明显力竭拐点，动作质量全程相对稳定。")
    else:
        clauses.append(
            f"本组在 Rep #{session.inflection_rep_index} 出现力竭拐点："
            "连续质量下滑或单次耗时骤增且评分偏低，提示后段神经肌肉控制开始衰减，"
            "下一组应在该次数前降低负荷或延长组间休息。"
        )
    top_error = _top_error_summary(session)
    if top_error is not None:
        label, cause, cue = _error_display_label(top_error[0])
        clauses.append(
            f"最高频代偿为「{label}」（出现 {top_error[1]} 次），主要成因：{cause}；"
            f"纠正提示：{cue}。"
        )
    else:
        clauses.append("本组未记录到代偿错误码，可继续保持当前动作节奏与幅度。")
    if session.weakness_summary:
        clauses.append(f"系统短板诊断：{session.weakness_summary}")
    if session.next_set_advice:
        clauses.append(f"下一组建议：{session.next_set_advice}")
    if session.rpe_score is not None:
        clauses.append(f"本次主观疲劳 RPE 为 {session.rpe_score}/10，恢复安排需结合该强度评估。")
    clauses.append(SAFETY_BOUNDARY_NOTE)
    follow_ups = [
        "最近一次训练的最高频代偿怎么纠正？",
        "我现在的准备度和肌群疲劳如何？",
        "帮我解读近 4 周周期趋势",
    ]
    return "".join(clauses), _finalize_prompts(follow_ups)


def _build_fatigue_recovery_reply(context: CoachContext) -> tuple[str, tuple[str, ...]]:
    red_muscles = _red_muscles(context)
    amber_muscles = _amber_muscles(context)
    summary = context.load_summary
    clauses: list[str] = [
        f"你当前综合准备度为 {context.readiness_score:.1f} 分（{context.readiness_label}）。"
        f"近 72 小时共 {summary.sessions_count_72h} 次训练，累计有效负荷 "
        f"{summary.total_effective_load:.1f}；肌群分布为绿区 {summary.green_muscle_count} 个、"
        f"琥珀区 {summary.amber_muscle_count} 个、红区 {summary.red_muscle_count} 个。"
    ]
    if red_muscles:
        clauses.append(f"红区肌群：{_red_muscle_phrase(context)}。")
    else:
        clauses.append("当前 10 个肌群均未进入红区。")
    if amber_muscles:
        amber_text = "、".join(
            f"{item.display_name} {item.fatigue_score:.1f}%" for item in amber_muscles[:3]
        )
        clauses.append(f"琥珀区肌群：{amber_text}，可正常训练但需控制动作质量与组间休息。")
    clauses.append(f"今日训练焦点建议：{context.recommended_focus}")
    if red_muscles:
        peak = red_muscles[0]
        clauses.append(
            f"恢复安排上，24–48 小时内避免对{peak.display_name}等红区肌群追加高负荷刺激，"
            "优先低强度上肢或核心活动、充足睡眠与补水；"
            f"预计{peak.display_name}约 {peak.hours_to_green:.1f} 小时后回到绿区。"
        )
    else:
        clauses.append("整体恢复状态良好，可按计划推进力量训练，并保持标准动作幅度与充分组间休息。")
    if context.consecutive_low_readiness_days > 0:
        clauses.append(
            f"你已连续 {context.consecutive_low_readiness_days} 天处于低准备度区间，"
            "建议主动减载并优先恢复睡眠。"
        )
    clauses.append(SAFETY_BOUNDARY_NOTE)
    follow_ups = [
        "帮我把今天课表调成低冲击恢复",
        "帮我看看红区肌群多久能恢复到绿区",
        "我为什么触发了过劳预警？",
    ]
    return "".join(clauses), _finalize_prompts(follow_ups)


def _build_trend_risk_reply(context: CoachContext) -> tuple[str, tuple[str, ...]]:
    clauses: list[str] = [
        f"近 4 周周期评估显示：ACWR 为 {context.acwr_7d_28d:.2f}，"
        f"连续低准备度天数 {context.consecutive_low_readiness_days} 天，"
        f"近 2 周平均动作质量分变化 {context.quality_score_2w_delta:+.1f} 分。"
    ]
    if context.acwr_7d_28d > 1.35:
        clauses.append(
            "ACWR 已高于 1.35 的过劳风险阈值，说明近 7 天急性负荷相对近 28 天慢性负荷偏高，"
            "需主动降低训练量与强度。"
        )
    elif context.acwr_7d_28d < 0.8:
        clauses.append("ACWR 低于 0.8，近期负荷偏低，可在恢复良好的前提下逐步回升训练量。")
    else:
        clauses.append("ACWR 位于 0.8–1.35 的常规区间，急性与慢性负荷比例相对可控。")

    if context.risk_alerts:
        for alert in context.risk_alerts[:2]:
            clauses.append(
                f"当前触发「{alert.title}」：{alert.message} 应对建议：{alert.recommendation}"
            )
    else:
        clauses.append("当前未触发平台期或过劳风险预警，周期负荷与质量变化处于健康区间。")
    if context.quality_score_2w_delta <= -8.0:
        clauses.append(
            "近 2 周动作质量分下滑超过 8 分，建议减少高负荷动作并优先恢复动作标准度。"
        )
    clauses.append(SAFETY_BOUNDARY_NOTE)
    follow_ups = [
        "帮我把今天课表调成低冲击恢复",
        "分析我最近一次训练的代偿原因",
        "我现在的准备度和肌群疲劳如何？",
    ]
    return "".join(clauses), _finalize_prompts(follow_ups)


def _build_general_guidance_reply(context: CoachContext) -> tuple[str, tuple[str, ...]]:
    profile = context.profile
    goal_label = GOAL_DISPLAY_NAMES[profile.primary_goal]
    injury_text = (
        "、".join(INJURY_LABELS[item] for item in profile.chronic_injuries)
        if profile.chronic_injuries
        else "无慢性伤病记录"
    )
    clauses: list[str] = [
        f"你当前综合准备度为 {context.readiness_score:.1f} 分（{context.readiness_label}），"
        f"长期目标为「{goal_label}」，训练经验 {FITNESS_LEVEL_LABELS[profile.fitness_level]}，"
        f"每周可练 {profile.weekly_training_days} 天、单次约 {profile.session_duration_min} 分钟。",
        f"今日课表为「{context.today_plan_title or '暂无课表'}」，预计 "
        f"{context.today_plan_duration_min} 分钟；红区情况：{_red_muscle_phrase(context)}。",
        f"个人画像长期保护约束：{_profile_constraint_text(profile)}（慢性伤病：{injury_text}）。",
        f"今日训练焦点建议：{context.recommended_focus}",
        SAFETY_BOUNDARY_NOTE,
    ]
    follow_ups = [
        "今天只有 15 分钟帮我压缩课表",
        "我现在的准备度和肌群疲劳如何？",
        "分析我最近一次训练的代偿原因",
    ]
    return "".join(clauses), _finalize_prompts(follow_ups)


def build_deterministic_coach_reply(
    *,
    intent: CoachIntent,
    context: CoachContext,
    detected_constraints: Sequence[StateConstraintKey] = (),
    adapt_proposal: PlanAdaptResponse | None = None,
) -> CoachReplyDraft:
    """Deterministic high-quality fallback reply engine using real metrics only."""
    if intent == CoachIntent.PLAN_ADAPT_REQUEST:
        reply, prompts = _build_plan_adapt_reply(
            context=context,
            detected_constraints=detected_constraints,
            adapt_proposal=adapt_proposal,
        )
    elif intent == CoachIntent.QA_DIAGNOSIS:
        reply, prompts = _build_qa_reply(context)
    elif intent == CoachIntent.FATIGUE_RECOVERY:
        reply, prompts = _build_fatigue_recovery_reply(context)
    elif intent == CoachIntent.TREND_RISK:
        reply, prompts = _build_trend_risk_reply(context)
    else:
        reply, prompts = _build_general_guidance_reply(context)
    return CoachReplyDraft(reply=reply, follow_up_prompts=prompts)


def summarize_fallback_reason_label(reason: str) -> str:
    """Human-readable Chinese label for fallback reasons shown in UI tooltips."""
    mapping = {
        "api_key_missing": "未配置大模型密钥",
        "timeout": "大模型响应超时",
        "http_error": "大模型返回异常状态码",
        "network_error": "大模型网络不可达",
        "invalid_json": "大模型返回非法 JSON",
        "schema_validation_failed": "大模型输出未通过契约校验",
        "guardrail_violation_fallback": "安全护栏触发回退",
    }
    return mapping.get(reason, "规则引擎兜底")
