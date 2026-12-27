"""Shared deterministic seed payloads, exercise catalog and weekly plan builders.

Pure deterministic seed data with zero network/framework dependencies.
"""

from __future__ import annotations

import base64
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any

from app.schemas.enums import PersonaKey

_SEED_ANOMALY_SVG_TEMPLATE = (
    '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="320" viewBox="0 0 480 320">'
    '<rect width="480" height="320" fill="#0B1220"/>'
    '<line x1="240" y1="68" x2="225" y2="150" stroke="#F43F5E" stroke-width="6" '
    'stroke-linecap="round"/>'
    '<line x1="225" y1="150" x2="268" y2="212" stroke="#F43F5E" stroke-width="6" '
    'stroke-linecap="round"/>'
    '<line x1="268" y1="212" x2="255" y2="278" stroke="#22C55E" stroke-width="6" '
    'stroke-linecap="round"/>'
    '<circle cx="240" cy="68" r="7" fill="#38BDF8"/>'
    '<circle cx="225" cy="150" r="7" fill="#F43F5E"/>'
    '<circle cx="268" cy="212" r="7" fill="#F43F5E"/>'
    '<circle cx="255" cy="278" r="7" fill="#22C55E"/>'
    '<rect x="16" y="264" width="320" height="38" rx="8" fill="#111827" fill-opacity="0.9"/>'
    '<text x="28" y="288" fill="#F8FAFC" font-family="sans-serif" font-size="14">'
    "{caption}</text></svg>"
)


def _make_svg_data_url(caption: str) -> tuple[str, int]:
    svg_bytes = _SEED_ANOMALY_SVG_TEMPLATE.format(caption=caption).encode("utf-8")
    encoded = base64.b64encode(svg_bytes).decode("ascii")
    return f"data:image/svg+xml;base64,{encoded}", len(svg_bytes)


def _exercise_item(
    *,
    exercise_code: str,
    name: str,
    sets: int,
    reps: int,
    duration_sec: int,
    estimated_min: int,
    volume_score: float,
    knee_load: str,
    vision_supported: bool,
    primary_muscles: list[str],
    secondary_muscles: list[str],
) -> dict[str, Any]:
    return {
        "exercise_code": exercise_code,
        "name": name,
        "sets": sets,
        "reps": reps,
        "duration_sec": duration_sec,
        "estimated_min": estimated_min,
        "volume_score": volume_score,
        "knee_load": knee_load,
        "vision_supported": vision_supported,
        "primary_muscles": primary_muscles,
        "secondary_muscles": secondary_muscles,
    }


def _standard_exercises() -> dict[str, dict[str, Any]]:
    return {
        "squat": _exercise_item(
            exercise_code="squat",
            name="自重深蹲",
            sets=4,
            reps=12,
            duration_sec=0,
            estimated_min=10,
            volume_score=120.0,
            knee_load="high",
            vision_supported=True,
            primary_muscles=["quads", "glutes"],
            secondary_muscles=["hamstrings", "abs", "lower_back"],
        ),
        "bicep_curl": _exercise_item(
            exercise_code="bicep_curl",
            name="哑铃弯举",
            sets=3,
            reps=12,
            duration_sec=0,
            estimated_min=7,
            volume_score=64.8,
            knee_load="low",
            vision_supported=True,
            primary_muscles=["upper_back", "shoulders"],
            secondary_muscles=["triceps", "abs"],
        ),
        "shoulder_press": _exercise_item(
            exercise_code="shoulder_press",
            name="过头推举",
            sets=3,
            reps=10,
            duration_sec=0,
            estimated_min=8,
            volume_score=66.0,
            knee_load="low",
            vision_supported=True,
            primary_muscles=["shoulders", "triceps"],
            secondary_muscles=["upper_back", "abs"],
        ),
        "lunge": _exercise_item(
            exercise_code="lunge",
            name="弓箭步蹲",
            sets=3,
            reps=10,
            duration_sec=0,
            estimated_min=9,
            volume_score=78.0,
            knee_load="high",
            vision_supported=True,
            primary_muscles=["quads", "glutes"],
            secondary_muscles=["hamstrings", "calves"],
        ),
        "pushup": _exercise_item(
            exercise_code="pushup",
            name="标准俯卧撑",
            sets=4,
            reps=12,
            duration_sec=0,
            estimated_min=9,
            volume_score=115.2,
            knee_load="low",
            vision_supported=True,
            primary_muscles=["chest", "triceps"],
            secondary_muscles=["shoulders", "abs"],
        ),
        "glute_bridge": _exercise_item(
            exercise_code="glute_bridge",
            name="仰卧臀桥",
            sets=3,
            reps=15,
            duration_sec=0,
            estimated_min=8,
            volume_score=72.0,
            knee_load="low",
            vision_supported=True,
            primary_muscles=["glutes"],
            secondary_muscles=["hamstrings", "abs"],
        ),
        "plank": _exercise_item(
            exercise_code="plank",
            name="平板支撑",
            sets=3,
            reps=0,
            duration_sec=45,
            estimated_min=7,
            volume_score=33.8,
            knee_load="low",
            vision_supported=False,
            primary_muscles=["abs"],
            secondary_muscles=["shoulders", "lower_back"],
        ),
        "band_row": _exercise_item(
            exercise_code="band_row",
            name="弹力带划船",
            sets=3,
            reps=14,
            duration_sec=0,
            estimated_min=8,
            volume_score=84.0,
            knee_load="low",
            vision_supported=False,
            primary_muscles=["upper_back"],
            secondary_muscles=["shoulders", "triceps"],
        ),
        "bird_dog": _exercise_item(
            exercise_code="bird_dog",
            name="鸟狗式核心控制",
            sets=3,
            reps=12,
            duration_sec=0,
            estimated_min=7,
            volume_score=43.2,
            knee_load="low",
            vision_supported=False,
            primary_muscles=["abs", "lower_back"],
            secondary_muscles=["glutes"],
        ),
        "dynamic_stretch": _exercise_item(
            exercise_code="dynamic_stretch",
            name="全身动态拉伸恢复",
            sets=2,
            reps=0,
            duration_sec=180,
            estimated_min=8,
            volume_score=12.0,
            knee_load="low",
            vision_supported=False,
            primary_muscles=["hamstrings", "lower_back"],
            secondary_muscles=["shoulders", "calves"],
        ),
    }


@dataclass(frozen=True)
class SeedPersonaBundle:
    user_payload: dict[str, Any]
    workout_plans: list[dict[str, Any]]
    sessions: list[dict[str, Any]]
    fatigue_logs: list[dict[str, Any]]
    plan_revisions: list[dict[str, Any]]


def _build_weekly_plans(
    persona_key: PersonaKey,
    today: date,
    now: datetime,
) -> list[dict[str, Any]]:
    ex = _standard_exercises()
    monday = today - timedelta(days=today.weekday())
    today_dow = today.isoweekday()

    if persona_key == PersonaKey.NORMAL_TRAINEE:
        day_templates: dict[int, tuple[str, list[dict[str, Any]]]] = {
            1: ("下肢与核心力量", [ex["squat"], ex["lunge"], ex["plank"]]),
            2: ("上肢推拉与肩臂", [ex["pushup"], ex["shoulder_press"], ex["bicep_curl"]]),
            3: ("主动恢复与拉伸", [ex["dynamic_stretch"]]),
            4: ("全身综合力量", [ex["squat"], ex["lunge"], ex["pushup"], ex["plank"]]),
            5: ("臀腿稳定性训练", [ex["glute_bridge"], ex["band_row"], ex["plank"]]),
            6: ("肩臂塑形与核心", [ex["shoulder_press"], ex["bicep_curl"], ex["bird_dog"]]),
            7: ("完全休息日", []),
        }
        # Ensure today's plan always contains squat, lunge, pushup, plank (35 min)
        day_templates[today_dow] = (
            "下肢与全身综合强化",
            [ex["squat"], ex["lunge"], ex["pushup"], ex["plank"]],
        )
    else:
        day_templates = {
            1: ("高容量下肢冲击", [ex["squat"], ex["lunge"], ex["glute_bridge"]]),
            2: ("核心与上肢强化", [ex["pushup"], ex["band_row"], ex["plank"]]),
            3: ("下肢连续加量", [ex["squat"], ex["lunge"], ex["plank"]]),
            4: ("高负荷深蹲进阶", [ex["squat"], ex["glute_bridge"], ex["plank"]]),
            5: ("上肢推力训练", [ex["pushup"], ex["band_row"], ex["bird_dog"]]),
            6: ("下肢与核心巩固", [ex["squat"], ex["glute_bridge"], ex["dynamic_stretch"]]),
            7: ("主动恢复日", [ex["dynamic_stretch"]]),
        }
        # Ensure today's plan contains squat + glute_bridge + plank + dynamic_stretch
        day_templates[today_dow] = (
            "下肢与核心高负荷课表（待安全评估）",
            [ex["squat"], ex["glute_bridge"], ex["plank"], ex["dynamic_stretch"]],
        )

    plans: list[dict[str, Any]] = []
    for offset in range(7):
        plan_dt = monday + timedelta(days=offset)
        dow = plan_dt.isoweekday()
        title, exercises = day_templates[dow]
        if not exercises:
            status = "rest"
        elif plan_dt < today:
            status = "completed"
        elif plan_dt == today:
            status = "scheduled_today"
        else:
            status = "upcoming"

        target_muscles = sorted(
            {muscle for item in exercises for muscle in item["primary_muscles"]}
        )
        total_min = sum(int(item["estimated_min"]) for item in exercises)
        total_vol = round(sum(float(item["volume_score"]) for item in exercises), 1)
        plans.append(
            {
                "plan_date": plan_dt,
                "day_of_week": dow,
                "title": title,
                "status": status,
                "estimated_duration_min": total_min,
                "total_volume_score": total_vol,
                "target_muscles": target_muscles,
                "exercises": exercises,
                "created_at": now - timedelta(days=7),
                "updated_at": now,
            }
        )
    return plans
