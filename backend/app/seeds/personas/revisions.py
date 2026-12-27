"""Deterministic plan revision audit seed payloads for both personas."""
# 纯数据构造，无网络/框架/时钟依赖（时间由调用方显式传入）。
from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

from app.schemas.enums import PersonaKey
from app.seeds.personas.common import _standard_exercises


def _build_seed_revisions(
    persona_key: PersonaKey,
    plans: list[dict[str, Any]],
    now: datetime,
) -> list[dict[str, Any]]:
    ex = _standard_exercises()
    first_plan = plans[0]
    second_plan = plans[1]

    if persona_key == PersonaKey.NORMAL_TRAINEE:
        before_1 = {
            "title": "下肢与核心力量",
            "estimated_duration_min": 26,
            "total_volume_score": 231.8,
            "target_muscles": ["abs", "glutes", "quads"],
            "exercises": [ex["squat"], ex["lunge"], ex["plank"]],
        }
        after_1 = {
            "title": "15分钟高效精简课表",
            "estimated_duration_min": 15,
            "total_volume_score": 153.8,
            "target_muscles": ["abs", "glutes", "quads"],
            "exercises": [
                {**ex["squat"], "sets": 3, "estimated_min": 8, "volume_score": 90.0},
                {**ex["plank"], "estimated_min": 7},
            ],
        }
        before_2 = {
            "title": "上肢推拉均衡",
            "estimated_duration_min": 24,
            "total_volume_score": 242.4,
            "target_muscles": ["abs", "chest", "lower_back", "triceps", "upper_back"],
            "exercises": [ex["pushup"], ex["band_row"], ex["bird_dog"]],
        }
        after_2 = {
            "title": "睡眠恢复降载上肢课表",
            "estimated_duration_min": 18,
            "total_volume_score": 170.0,
            "target_muscles": ["abs", "chest", "triceps", "upper_back"],
            "exercises": [
                {**ex["pushup"], "sets": 3, "reps": 10, "estimated_min": 7, "volume_score": 72.0},
                {**ex["band_row"], "sets": 2, "reps": 12, "estimated_min": 6, "volume_score": 48.0},
                {**ex["bird_dog"], "sets": 2, "estimated_min": 5, "volume_score": 28.8},
            ],
        }
        return [
            {
                "plan_date": second_plan["plan_date"],
                "status": "adopted",
                "constraints": ["poor_sleep"],
                "custom_note": "昨晚入睡较晚，适当降低容量",
                "orchestration_source": "rule_fallback",
                "fallback_reason": "api_key_missing",
                "guardrail_triggered": False,
                "guardrail_notes": [],
                "reasoning_tags": ["[睡眠不足降载]", "[规则引擎兜底]"],
                "explanation": (
                    "基于昨晚睡眠不足反馈，将上肢训练总容量下调约 30%，保留核心动作模式。"
                ),
                "physiological_snapshot": {
                    "calculated_at": (now - timedelta(days=2)).isoformat(),
                    "readiness_score": 84.5,
                    "readiness_level": "optimal",
                    "red_muscles": [],
                    "amber_muscles": [],
                },
                "before_plan": before_2,
                "after_plan": after_2,
                "diff_items": [
                    {
                        "change_type": "modified",
                        "before_exercise": ex["pushup"],
                        "after_exercise": after_2["exercises"][0],
                        "sets_delta": -1,
                        "reps_delta": -2,
                        "duration_delta_min": -2,
                        "reason_tag": "[睡眠不足降载]",
                        "reason_detail": "减少 1 组并小幅下调每组次数以降低神经疲劳。",
                    }
                ],
                "duration_delta_min": -6,
                "volume_delta_pct": -29.9,
                "latency_ms": 18,
                "created_at": now - timedelta(days=2, minutes=1),
                "adopted_at": now - timedelta(days=2),
            },
            {
                "plan_date": first_plan["plan_date"],
                "status": "adopted",
                "constraints": ["time_15min"],
                "custom_note": "午休间隙快速训练",
                "orchestration_source": "rule_fallback",
                "fallback_reason": "api_key_missing",
                "guardrail_triggered": False,
                "guardrail_notes": [],
                "reasoning_tags": ["[15分钟压缩]", "[规则引擎兜底]"],
                "explanation": "按 15 分钟时间预算移除箭步蹲并压缩深蹲组数，保留核心复合动作。",
                "physiological_snapshot": {
                    "calculated_at": (now - timedelta(days=4)).isoformat(),
                    "readiness_score": 86.2,
                    "readiness_level": "optimal",
                    "red_muscles": [],
                    "amber_muscles": [],
                },
                "before_plan": before_1,
                "after_plan": after_1,
                "diff_items": [
                    {
                        "change_type": "removed",
                        "before_exercise": ex["lunge"],
                        "after_exercise": None,
                        "sets_delta": -3,
                        "reps_delta": -10,
                        "duration_delta_min": -9,
                        "reason_tag": "[15分钟压缩]",
                        "reason_detail": "优先移除辅助下肢动作以确保总时长不超过 15 分钟。",
                    }
                ],
                "duration_delta_min": -11,
                "volume_delta_pct": -33.6,
                "latency_ms": 14,
                "created_at": now - timedelta(days=4, minutes=1),
                "adopted_at": now - timedelta(days=4),
            },
        ]

    # Overtrained alert seeded audit logs (guardrail + deload examples)
    before_o1 = {
        "title": "高容量下肢冲击",
        "estimated_duration_min": 27,
        "total_volume_score": 270.0,
        "target_muscles": ["glutes", "quads"],
        "exercises": [ex["squat"], ex["lunge"], ex["glute_bridge"]],
    }
    after_o1 = {
        "title": "红区安全护栏恢复课表",
        "estimated_duration_min": 15,
        "total_volume_score": 45.8,
        "target_muscles": ["abs", "hamstrings", "lower_back"],
        "exercises": [ex["plank"], ex["dynamic_stretch"]],
    }
    before_o2 = {
        "title": "下肢连续加量",
        "estimated_duration_min": 26,
        "total_volume_score": 231.8,
        "target_muscles": ["abs", "glutes", "quads"],
        "exercises": [ex["squat"], ex["lunge"], ex["plank"]],
    }
    after_o2 = {
        "title": "膝部保护与主动减载课表",
        "estimated_duration_min": 15,
        "total_volume_score": 96.0,
        "target_muscles": ["abs", "upper_back"],
        "exercises": [ex["band_row"], ex["plank"]],
    }
    return [
        {
            "plan_date": second_plan["plan_date"],
            "status": "adopted",
            "constraints": ["knee_discomfort", "poor_sleep"],
            "custom_note": "连续深蹲后膝盖酸胀且休息不足",
            "orchestration_source": "rule_fallback",
            "fallback_reason": "guardrail_violation_fallback",
            "guardrail_triggered": True,
            "guardrail_notes": ["拦截高疲劳红区股四头肌关联动作：squat、lunge"],
            "reasoning_tags": ["[股四头肌红区保护]", "[膝盖微痛保护]", "[安全护栏修正]"],
            "explanation": (
                "股四头肌与臀大肌处于高疲劳红区，确定性安全护栏强制移除深蹲与箭步蹲"
                "并替换为上肢与核心减载动作。"
            ),
            "physiological_snapshot": {
                "calculated_at": (now - timedelta(days=1)).isoformat(),
                "readiness_score": 34.0,
                "readiness_level": "overtrained",
                "red_muscles": [
                    {"muscle_key": "quads", "display_name": "股四头肌", "fatigue_score": 82.0},
                    {"muscle_key": "glutes", "display_name": "臀大肌", "fatigue_score": 76.0},
                ],
                "amber_muscles": [
                    {"muscle_key": "hamstrings", "display_name": "腘绳肌", "fatigue_score": 49.0},
                ],
            },
            "before_plan": before_o2,
            "after_plan": after_o2,
            "diff_items": [
                {
                    "change_type": "replaced",
                    "before_exercise": ex["squat"],
                    "after_exercise": ex["band_row"],
                    "sets_delta": -1,
                    "reps_delta": 2,
                    "duration_delta_min": -2,
                    "reason_tag": "[股四头肌红区保护]",
                    "reason_detail": "股四头肌疲劳已进入红区，替换为低膝压上肢拉类动作。",
                }
            ],
            "duration_delta_min": -11,
            "volume_delta_pct": -58.6,
            "latency_ms": 22,
            "created_at": now - timedelta(days=1, minutes=2),
            "adopted_at": now - timedelta(days=1),
        },
        {
            "plan_date": first_plan["plan_date"],
            "status": "adopted",
            "constraints": ["poor_sleep"],
            "custom_note": "过劳预警自动减载建议",
            "orchestration_source": "rule_fallback",
            "fallback_reason": "api_key_missing",
            "guardrail_triggered": True,
            "guardrail_notes": ["准备度低于 50 分，禁止高负荷下肢刺激"],
            "reasoning_tags": ["[过劳风险减载]", "[安全护栏修正]", "[规则引擎兜底]"],
            "explanation": (
                "检测到连续高负荷过劳风险，将原高容量下肢计划降载为低强度核心与拉伸恢复。"
            ),
            "physiological_snapshot": {
                "calculated_at": (now - timedelta(days=3)).isoformat(),
                "readiness_score": 38.5,
                "readiness_level": "overtrained",
                "red_muscles": [
                    {"muscle_key": "quads", "display_name": "股四头肌", "fatigue_score": 78.0},
                    {
                        "muscle_key": "lower_back",
                        "display_name": "下背竖脊肌",
                        "fatigue_score": 72.0,
                    },
                ],
                "amber_muscles": [],
            },
            "before_plan": before_o1,
            "after_plan": after_o1,
            "diff_items": [
                {
                    "change_type": "replaced",
                    "before_exercise": ex["squat"],
                    "after_exercise": ex["dynamic_stretch"],
                    "sets_delta": -2,
                    "reps_delta": -12,
                    "duration_delta_min": -2,
                    "reason_tag": "[过劳风险减载]",
                    "reason_detail": "以全身动态拉伸替代高负荷深蹲促进恢复。",
                }
            ],
            "duration_delta_min": -12,
            "volume_delta_pct": -83.0,
            "latency_ms": 19,
            "created_at": now - timedelta(days=3, minutes=2),
            "adopted_at": now - timedelta(days=3),
        },
    ]
