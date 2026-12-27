"""Deterministic demo sandbox seed data facade for both preset personas.

Persona-specific builders live in ``app.seeds.personas``; this module keeps the
public entry point and re-exports legacy helper names for backward compatibility.
"""

from __future__ import annotations

from datetime import datetime, timedelta

from app.schemas.enums import PersonaKey
from app.seeds.personas.common import _SEED_ANOMALY_SVG_TEMPLATE as _SEED_ANOMALY_SVG_TEMPLATE
from app.seeds.personas.common import SeedPersonaBundle as SeedPersonaBundle
from app.seeds.personas.common import _build_weekly_plans as _build_weekly_plans
from app.seeds.personas.common import _exercise_item as _exercise_item
from app.seeds.personas.common import _make_svg_data_url as _make_svg_data_url
from app.seeds.personas.common import _standard_exercises as _standard_exercises
from app.seeds.personas.fatigue_logs import _build_fatigue_logs as _build_fatigue_logs
from app.seeds.personas.normal_persona import _build_normal_sessions as _build_normal_sessions
from app.seeds.personas.overtrained_persona import (
    _build_overtrained_sessions as _build_overtrained_sessions,
)
from app.seeds.personas.revisions import _build_seed_revisions as _build_seed_revisions


def build_persona_seed_bundle(persona_key: PersonaKey, now: datetime) -> SeedPersonaBundle:
    today = now.date()
    plans = _build_weekly_plans(persona_key, today, now)

    if persona_key == PersonaKey.NORMAL_TRAINEE:
        user_payload = {
            "persona_key": PersonaKey.NORMAL_TRAINEE.value,
            "display_name": "正常训练者",
            "description": (
                "规律居家力量训练者（每周 3-4 次），近 72 小时肌群整体处于低至中度疲劳，"
                "综合准备度充沛且无急性伤病或过劳预警。"
            ),
            "fitness_level": "intermediate",
            "is_active": True,
            "baseline_weekly_load": 200.0,
            "avatar_data": "preset:emerald_bolt",
            "gender": "male",
            "age": 26,
            "height_cm": 175.0,
            "weight_kg": 70.0,
            "primary_goal": "fat_loss",
            "custom_goal_note": "工作日 35 分钟高效居家力量与核心塑形，保持稳步减脂节奏",
            "weekly_training_days": 4,
            "session_duration_min": 35,
            "available_equipment": ["bodyweight", "dumbbells", "resistance_band", "yoga_mat"],
            "chronic_injuries": [],
            "created_at": now - timedelta(days=28),
            "updated_at": now,
        }
        sessions = _build_normal_sessions(now)
    else:
        user_payload = {
            "persona_key": PersonaKey.OVERTRAINED_ALERT.value,
            "display_name": "连续过劳预警者",
            "description": (
                "近 72 小时连续高负荷下肢与核心训练累积，股四头肌、臀大肌与下背均进入"
                "高疲劳红区，近两周动作质量明显下滑并触发过劳风险预警。"
            ),
            "fitness_level": "advanced",
            "is_active": False,
            "baseline_weekly_load": 320.0,
            "avatar_data": "preset:crimson_core",
            "gender": "female",
            "age": 31,
            "height_cm": 168.0,
            "weight_kg": 60.5,
            "primary_goal": "muscle_gain",
            "custom_goal_note": "连续高负荷下肢训练后需兼顾膝部保护与科学减载恢复",
            "weekly_training_days": 5,
            "session_duration_min": 45,
            "available_equipment": ["bodyweight", "dumbbells", "resistance_band"],
            "chronic_injuries": ["knee"],
            "created_at": now - timedelta(days=28),
            "updated_at": now,
        }
        sessions = _build_overtrained_sessions(now)

    fatigue_logs = _build_fatigue_logs(persona_key, now)
    revisions = _build_seed_revisions(persona_key, plans, now)
    return SeedPersonaBundle(
        user_payload=user_payload,
        workout_plans=plans,
        sessions=sessions,
        fatigue_logs=fatigue_logs,
        plan_revisions=revisions,
    )
