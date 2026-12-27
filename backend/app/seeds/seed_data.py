from __future__ import annotations

import base64
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any

from app.schemas.enums import PersonaKey

# Pre-built compact SVG snapshot preview for seeded anomalous reps (<= 2 KB)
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


def _build_normal_sessions(now: datetime) -> list[dict[str, Any]]:
    def _clean_squat_reps(count: int, base_score: float) -> list[dict[str, Any]]:
        reps: list[dict[str, Any]] = []
        for idx in range(1, count + 1):
            knee = round(87.0 + (idx % 3) * 1.5, 1)
            lean = round(24.0 + (idx % 3) * 1.8, 1)
            reps.append(
                {
                    "rep_index": idx,
                    "quality_score": round(base_score - (idx % 3) * 1.2, 1),
                    "duration_ms": 2100 + (idx % 3) * 80,
                    "eccentric_ms": 950 + (idx % 2) * 60,
                    "min_primary_angle_deg": knee,
                    "max_trunk_lean_deg": lean,
                    "min_body_line_angle_deg": None,
                    "min_knee_ankle_ratio": 0.94,
                    "error_codes": [],
                    "angle_deviations": [
                        {
                            "metric_key": "min_knee_angle",
                            "joint_name": "最小膝关节角",
                            "measured_deg": knee,
                            "target_range": "<= 105°",
                            "delta_deg": 0.0,
                            "unit": "deg",
                            "is_error": False,
                        },
                        {
                            "metric_key": "max_trunk_lean",
                            "joint_name": "最大躯干前倾角",
                            "measured_deg": lean,
                            "target_range": "<= 45°",
                            "delta_deg": 0.0,
                            "unit": "deg",
                            "is_error": False,
                        },
                    ],
                    "is_anomalous": False,
                    "is_inflection_point": False,
                    "snapshot_path": None,
                    "snapshot_data_url": None,
                    "snapshot_mime_type": None,
                    "snapshot_size_bytes": None,
                }
            )
        return reps

    def _clean_pushup_reps(count: int, base_score: float) -> list[dict[str, Any]]:
        reps: list[dict[str, Any]] = []
        for idx in range(1, count + 1):
            elbow = round(82.0 + (idx % 3) * 2.0, 1)
            body_line = round(175.0 - (idx % 3) * 1.0, 1)
            reps.append(
                {
                    "rep_index": idx,
                    "quality_score": round(base_score - (idx % 3) * 1.0, 1),
                    "duration_ms": 1950 + (idx % 3) * 70,
                    "eccentric_ms": 880 + (idx % 2) * 50,
                    "min_primary_angle_deg": elbow,
                    "max_trunk_lean_deg": None,
                    "min_body_line_angle_deg": body_line,
                    "min_knee_ankle_ratio": None,
                    "error_codes": [],
                    "angle_deviations": [
                        {
                            "metric_key": "min_elbow_angle",
                            "joint_name": "最小肘关节角",
                            "measured_deg": elbow,
                            "target_range": "<= 100°",
                            "delta_deg": 0.0,
                            "unit": "deg",
                            "is_error": False,
                        },
                        {
                            "metric_key": "min_body_line_angle",
                            "joint_name": "身体直线角",
                            "measured_deg": body_line,
                            "target_range": ">= 160°",
                            "delta_deg": 0.0,
                            "unit": "deg",
                            "is_error": False,
                        },
                    ],
                    "is_anomalous": False,
                    "is_inflection_point": False,
                    "snapshot_path": None,
                    "snapshot_data_url": None,
                    "snapshot_mime_type": None,
                    "snapshot_size_bytes": None,
                }
            )
        return reps

    return [
        {
            "key": "normal_pushup_12h",
            "exercise_code": "pushup",
            "exercise_name": "标准俯卧撑",
            "input_source": "sandbox_video",
            "started_at": now - timedelta(hours=12, minutes=4),
            "ended_at": now - timedelta(hours=12),
            "total_duration_ms": 20500,
            "valid_reps": 10,
            "overall_score": 89.2,
            "baseline_score": 89.7,
            "baseline_duration_ms": 2010.0,
            "inflection_rep_index": None,
            "inflection_reason": None,
            "session_load_score": 24.0,
            "rpe_score": 6,
            "error_summary": {},
            "weakness_summary": "本组俯卧撑全程动作稳定，屈肘深度与核心稳定性均达标。",
            "next_set_advice": (
                "可保持当前 10-12 次标准节奏，下次训练尝试小幅增加 1 组或延长离心至 1.2 秒。"
            ),
            "created_at": now - timedelta(hours=12),
            "reps": _clean_pushup_reps(10, 90.0),
        },
        {
            "key": "normal_squat_24h",
            "exercise_code": "squat",
            "exercise_name": "自重深蹲",
            "input_source": "sandbox_video",
            "started_at": now - timedelta(hours=24, minutes=5),
            "ended_at": now - timedelta(hours=24),
            "total_duration_ms": 22100,
            "valid_reps": 10,
            "overall_score": 88.4,
            "baseline_score": 89.0,
            "baseline_duration_ms": 2160.0,
            "inflection_rep_index": None,
            "inflection_reason": None,
            "session_load_score": 25.0,
            "rpe_score": 7,
            "error_summary": {},
            "weakness_summary": "本组深蹲深度与躯干稳定度表现优秀，未出现明显力竭拐点。",
            "next_set_advice": "保持膝盖沿脚尖方向稳定发力，可在下次下肢日逐步增加至 12 次/组。",
            "created_at": now - timedelta(hours=24),
            "reps": _clean_squat_reps(10, 89.5),
        },
        {
            "key": "normal_squat_9d",
            "exercise_code": "squat",
            "exercise_name": "自重深蹲",
            "input_source": "sandbox_video",
            "started_at": now - timedelta(days=9, minutes=5),
            "ended_at": now - timedelta(days=9),
            "total_duration_ms": 21400,
            "valid_reps": 10,
            "overall_score": 86.5,
            "baseline_score": 87.2,
            "baseline_duration_ms": 2120.0,
            "inflection_rep_index": None,
            "inflection_reason": None,
            "session_load_score": 25.0,
            "rpe_score": 7,
            "error_summary": {},
            "weakness_summary": "动作节奏均匀，下肢控制良好。",
            "next_set_advice": "继续维持每周 3-4 次渐进式力量训练。",
            "created_at": now - timedelta(days=9),
            "reps": _clean_squat_reps(10, 87.5),
        },
        {
            "key": "normal_pushup_16d",
            "exercise_code": "pushup",
            "exercise_name": "标准俯卧撑",
            "input_source": "sandbox_video",
            "started_at": now - timedelta(days=16, minutes=4),
            "ended_at": now - timedelta(days=16),
            "total_duration_ms": 19800,
            "valid_reps": 10,
            "overall_score": 85.4,
            "baseline_score": 86.0,
            "baseline_duration_ms": 1980.0,
            "inflection_rep_index": None,
            "inflection_reason": None,
            "session_load_score": 24.0,
            "rpe_score": 6,
            "error_summary": {},
            "weakness_summary": "上肢推力输出平稳，核心无明显塌腰。",
            "next_set_advice": "注意底部停顿半秒提升胸肌募集效率。",
            "created_at": now - timedelta(days=16),
            "reps": _clean_pushup_reps(10, 86.2),
        },
        {
            "key": "normal_squat_23d",
            "exercise_code": "squat",
            "exercise_name": "自重深蹲",
            "input_source": "sandbox_video",
            "started_at": now - timedelta(days=23, minutes=5),
            "ended_at": now - timedelta(days=23),
            "total_duration_ms": 22000,
            "valid_reps": 10,
            "overall_score": 84.2,
            "baseline_score": 85.0,
            "baseline_duration_ms": 2180.0,
            "inflection_rep_index": None,
            "inflection_reason": None,
            "session_load_score": 25.0,
            "rpe_score": 6,
            "error_summary": {},
            "weakness_summary": "基础蹲姿达标，整体稳定性良好。",
            "next_set_advice": "下蹲时继续强化髋膝协同。",
            "created_at": now - timedelta(days=23),
            "reps": _clean_squat_reps(10, 85.0),
        },
    ]


def _build_overtrained_sessions(now: datetime) -> list[dict[str, Any]]:
    snap6_url, snap6_size = _make_svg_data_url("Rep #6 | Squat Shallow 118deg | Lean 52deg")
    snap7_url, snap7_size = _make_svg_data_url("Rep #7 | Squat Shallow 122deg | Valgus 0.71")
    snap8_url, snap8_size = _make_svg_data_url("Rep #8 | Squat Shallow 126deg | Lean 56deg")

    fatigued_reps: list[dict[str, Any]] = [
        {
            "rep_index": 1,
            "quality_score": 90.0,
            "duration_ms": 2000,
            "eccentric_ms": 920,
            "min_primary_angle_deg": 88.0,
            "max_trunk_lean_deg": 27.0,
            "min_body_line_angle_deg": None,
            "min_knee_ankle_ratio": 0.93,
            "error_codes": [],
            "angle_deviations": [
                {
                    "metric_key": "min_knee_angle",
                    "joint_name": "最小膝关节角",
                    "measured_deg": 88.0,
                    "target_range": "<= 105°",
                    "delta_deg": 0.0,
                    "unit": "deg",
                    "is_error": False,
                },
            ],
            "is_anomalous": False,
            "is_inflection_point": False,
            "snapshot_path": None,
            "snapshot_data_url": None,
            "snapshot_mime_type": None,
            "snapshot_size_bytes": None,
        },
        {
            "rep_index": 2,
            "quality_score": 89.0,
            "duration_ms": 2050,
            "eccentric_ms": 930,
            "min_primary_angle_deg": 90.0,
            "max_trunk_lean_deg": 29.0,
            "min_body_line_angle_deg": None,
            "min_knee_ankle_ratio": 0.91,
            "error_codes": [],
            "angle_deviations": [
                {
                    "metric_key": "min_knee_angle",
                    "joint_name": "最小膝关节角",
                    "measured_deg": 90.0,
                    "target_range": "<= 105°",
                    "delta_deg": 0.0,
                    "unit": "deg",
                    "is_error": False,
                },
            ],
            "is_anomalous": False,
            "is_inflection_point": False,
            "snapshot_path": None,
            "snapshot_data_url": None,
            "snapshot_mime_type": None,
            "snapshot_size_bytes": None,
        },
        {
            "rep_index": 3,
            "quality_score": 88.0,
            "duration_ms": 2100,
            "eccentric_ms": 950,
            "min_primary_angle_deg": 93.0,
            "max_trunk_lean_deg": 32.0,
            "min_body_line_angle_deg": None,
            "min_knee_ankle_ratio": 0.89,
            "error_codes": [],
            "angle_deviations": [
                {
                    "metric_key": "min_knee_angle",
                    "joint_name": "最小膝关节角",
                    "measured_deg": 93.0,
                    "target_range": "<= 105°",
                    "delta_deg": 0.0,
                    "unit": "deg",
                    "is_error": False,
                },
            ],
            "is_anomalous": False,
            "is_inflection_point": False,
            "snapshot_path": None,
            "snapshot_data_url": None,
            "snapshot_mime_type": None,
            "snapshot_size_bytes": None,
        },
        {
            "rep_index": 4,
            "quality_score": 82.0,
            "duration_ms": 2280,
            "eccentric_ms": 1000,
            "min_primary_angle_deg": 99.0,
            "max_trunk_lean_deg": 38.0,
            "min_body_line_angle_deg": None,
            "min_knee_ankle_ratio": 0.85,
            "error_codes": [],
            "angle_deviations": [
                {
                    "metric_key": "min_knee_angle",
                    "joint_name": "最小膝关节角",
                    "measured_deg": 99.0,
                    "target_range": "<= 105°",
                    "delta_deg": 0.0,
                    "unit": "deg",
                    "is_error": False,
                },
            ],
            "is_anomalous": False,
            "is_inflection_point": False,
            "snapshot_path": None,
            "snapshot_data_url": None,
            "snapshot_mime_type": None,
            "snapshot_size_bytes": None,
        },
        {
            "rep_index": 5,
            "quality_score": 78.0,
            "duration_ms": 2450,
            "eccentric_ms": 1080,
            "min_primary_angle_deg": 104.0,
            "max_trunk_lean_deg": 43.0,
            "min_body_line_angle_deg": None,
            "min_knee_ankle_ratio": 0.81,
            "error_codes": [],
            "angle_deviations": [
                {
                    "metric_key": "min_knee_angle",
                    "joint_name": "最小膝关节角",
                    "measured_deg": 104.0,
                    "target_range": "<= 105°",
                    "delta_deg": 0.0,
                    "unit": "deg",
                    "is_error": False,
                },
            ],
            "is_anomalous": False,
            "is_inflection_point": False,
            "snapshot_path": None,
            "snapshot_data_url": None,
            "snapshot_mime_type": None,
            "snapshot_size_bytes": None,
        },
        {
            "rep_index": 6,
            "quality_score": 66.0,
            "duration_ms": 2860,
            "eccentric_ms": 1220,
            "min_primary_angle_deg": 118.0,
            "max_trunk_lean_deg": 52.0,
            "min_body_line_angle_deg": None,
            "min_knee_ankle_ratio": 0.79,
            "error_codes": ["SQUAT_INSUFFICIENT_DEPTH", "SQUAT_EXCESSIVE_LEAN"],
            "angle_deviations": [
                {
                    "metric_key": "min_knee_angle",
                    "joint_name": "最小膝关节角",
                    "measured_deg": 118.0,
                    "target_range": "<= 105°",
                    "delta_deg": 13.0,
                    "unit": "deg",
                    "is_error": True,
                },
                {
                    "metric_key": "max_trunk_lean",
                    "joint_name": "最大躯干前倾角",
                    "measured_deg": 52.0,
                    "target_range": "<= 45°",
                    "delta_deg": 7.0,
                    "unit": "deg",
                    "is_error": True,
                },
            ],
            "is_anomalous": True,
            "is_inflection_point": True,
            "snapshot_path": None,
            "snapshot_data_url": snap6_url,
            "snapshot_mime_type": "image/svg+xml",
            "snapshot_size_bytes": snap6_size,
        },
        {
            "rep_index": 7,
            "quality_score": 61.0,
            "duration_ms": 3020,
            "eccentric_ms": 1300,
            "min_primary_angle_deg": 122.0,
            "max_trunk_lean_deg": 50.0,
            "min_body_line_angle_deg": None,
            "min_knee_ankle_ratio": 0.71,
            "error_codes": [
                "SQUAT_INSUFFICIENT_DEPTH",
                "SQUAT_EXCESSIVE_LEAN",
                "SQUAT_KNEE_VALGUS",
            ],
            "angle_deviations": [
                {
                    "metric_key": "min_knee_angle",
                    "joint_name": "最小膝关节角",
                    "measured_deg": 122.0,
                    "target_range": "<= 105°",
                    "delta_deg": 17.0,
                    "unit": "deg",
                    "is_error": True,
                },
                {
                    "metric_key": "min_knee_ankle_ratio",
                    "joint_name": "膝踝水平间距比",
                    "measured_deg": 0.71,
                    "target_range": ">= 0.78",
                    "delta_deg": -0.07,
                    "unit": "ratio",
                    "is_error": True,
                },
            ],
            "is_anomalous": True,
            "is_inflection_point": False,
            "snapshot_path": None,
            "snapshot_data_url": snap7_url,
            "snapshot_mime_type": "image/svg+xml",
            "snapshot_size_bytes": snap7_size,
        },
        {
            "rep_index": 8,
            "quality_score": 56.0,
            "duration_ms": 3240,
            "eccentric_ms": 1410,
            "min_primary_angle_deg": 126.0,
            "max_trunk_lean_deg": 56.0,
            "min_body_line_angle_deg": None,
            "min_knee_ankle_ratio": 0.74,
            "error_codes": [
                "SQUAT_INSUFFICIENT_DEPTH",
                "SQUAT_EXCESSIVE_LEAN",
                "SQUAT_KNEE_VALGUS",
            ],
            "angle_deviations": [
                {
                    "metric_key": "min_knee_angle",
                    "joint_name": "最小膝关节角",
                    "measured_deg": 126.0,
                    "target_range": "<= 105°",
                    "delta_deg": 21.0,
                    "unit": "deg",
                    "is_error": True,
                },
                {
                    "metric_key": "max_trunk_lean",
                    "joint_name": "最大躯干前倾角",
                    "measured_deg": 56.0,
                    "target_range": "<= 45°",
                    "delta_deg": 11.0,
                    "unit": "deg",
                    "is_error": True,
                },
            ],
            "is_anomalous": True,
            "is_inflection_point": False,
            "snapshot_path": None,
            "snapshot_data_url": snap8_url,
            "snapshot_mime_type": "image/svg+xml",
            "snapshot_size_bytes": snap8_size,
        },
    ]

    def _simple_reps(exercise_code: str, score: float, count: int = 8) -> list[dict[str, Any]]:
        rows: list[dict[str, Any]] = []
        for idx in range(1, count + 1):
            rows.append(
                {
                    "rep_index": idx,
                    "quality_score": score,
                    "duration_ms": 2200,
                    "eccentric_ms": 950,
                    "min_primary_angle_deg": 94.0 if exercise_code == "squat" else 88.0,
                    "max_trunk_lean_deg": 33.0 if exercise_code == "squat" else None,
                    "min_body_line_angle_deg": None if exercise_code == "squat" else 171.0,
                    "min_knee_ankle_ratio": 0.88 if exercise_code == "squat" else None,
                    "error_codes": [],
                    "angle_deviations": [],
                    "is_anomalous": False,
                    "is_inflection_point": False,
                    "snapshot_path": None,
                    "snapshot_data_url": None,
                    "snapshot_mime_type": None,
                    "snapshot_size_bytes": None,
                }
            )
        return rows

    return [
        {
            "key": "overtrained_squat_4h",
            "exercise_code": "squat",
            "exercise_name": "自重深蹲",
            "input_source": "sandbox_video",
            "started_at": now - timedelta(hours=4, minutes=4),
            "ended_at": now - timedelta(hours=4),
            "total_duration_ms": 20000,
            "valid_reps": 8,
            "overall_score": 76.2,
            "baseline_score": 89.0,
            "baseline_duration_ms": 2050.0,
            "inflection_rep_index": 6,
            "inflection_reason": "consecutive_score_drop",
            "session_load_score": 32.0,
            "rpe_score": 9,
            "error_summary": {
                "SQUAT_INSUFFICIENT_DEPTH": 3,
                "SQUAT_EXCESSIVE_LEAN": 3,
                "SQUAT_KNEE_VALGUS": 2,
            },
            "weakness_summary": (
                "第 6 次起出现明显力竭拐点，高频代偿为下蹲深度不足（3次）与躯干过度前倾（3次）。"
            ),
            "next_set_advice": (
                "股四头肌与下背已处于高疲劳红区，建议立即停止高负荷下肢训练并切换主动恢复拉伸。"
            ),
            "created_at": now - timedelta(hours=4),
            "reps": fatigued_reps,
        },
        {
            "key": "overtrained_squat_20h",
            "exercise_code": "squat",
            "exercise_name": "自重深蹲",
            "input_source": "sandbox_video",
            "started_at": now - timedelta(hours=20, minutes=4),
            "ended_at": now - timedelta(hours=20),
            "total_duration_ms": 19200,
            "valid_reps": 8,
            "overall_score": 71.5,
            "baseline_score": 82.0,
            "baseline_duration_ms": 2150.0,
            "inflection_rep_index": None,
            "inflection_reason": None,
            "session_load_score": 30.0,
            "rpe_score": 9,
            "error_summary": {"SQUAT_INSUFFICIENT_DEPTH": 2},
            "weakness_summary": "连续下肢加载导致后半程蹲深衰减。",
            "next_set_advice": "下肢肌群需至少 48 小时恢复窗口。",
            "created_at": now - timedelta(hours=20),
            "reps": _simple_reps("squat", 71.5),
        },
        {
            "key": "overtrained_pushup_42h",
            "exercise_code": "pushup",
            "exercise_name": "标准俯卧撑",
            "input_source": "sandbox_video",
            "started_at": now - timedelta(hours=42, minutes=4),
            "ended_at": now - timedelta(hours=42),
            "total_duration_ms": 17600,
            "valid_reps": 8,
            "overall_score": 73.0,
            "baseline_score": 79.0,
            "baseline_duration_ms": 2100.0,
            "inflection_rep_index": None,
            "inflection_reason": None,
            "session_load_score": 26.0,
            "rpe_score": 9,
            "error_summary": {"PUSHUP_HIP_SAG_OR_PIKE": 1},
            "weakness_summary": "疲劳累积引起末段核心稳定性轻度下滑。",
            "next_set_advice": "减载 2-3 天并保证充足睡眠。",
            "created_at": now - timedelta(hours=42),
            "reps": _simple_reps("pushup", 73.0),
        },
        {
            "key": "overtrained_squat_9d",
            "exercise_code": "squat",
            "exercise_name": "自重深蹲",
            "input_source": "sandbox_video",
            "started_at": now - timedelta(days=9, minutes=5),
            "ended_at": now - timedelta(days=9),
            "total_duration_ms": 18200,
            "valid_reps": 8,
            "overall_score": 74.0,
            "baseline_score": 78.0,
            "baseline_duration_ms": 2180.0,
            "inflection_rep_index": None,
            "inflection_reason": None,
            "session_load_score": 28.0,
            "rpe_score": 8,
            "error_summary": {},
            "weakness_summary": "训练密度开始偏高，质量分出现下滑苗头。",
            "next_set_advice": "控制每周递增幅度不超过 10%。",
            "created_at": now - timedelta(days=9),
            "reps": _simple_reps("squat", 74.0),
        },
        {
            "key": "overtrained_squat_16d",
            "exercise_code": "squat",
            "exercise_name": "自重深蹲",
            "input_source": "sandbox_video",
            "started_at": now - timedelta(days=16, minutes=5),
            "ended_at": now - timedelta(days=16),
            "total_duration_ms": 17800,
            "valid_reps": 8,
            "overall_score": 85.0,
            "baseline_score": 86.0,
            "baseline_duration_ms": 2100.0,
            "inflection_rep_index": None,
            "inflection_reason": None,
            "session_load_score": 26.0,
            "rpe_score": 7,
            "error_summary": {},
            "weakness_summary": "常规负荷期，动作控制良好。",
            "next_set_advice": "维持良好离心控制。",
            "created_at": now - timedelta(days=16),
            "reps": _simple_reps("squat", 85.0),
        },
        {
            "key": "overtrained_pushup_23d",
            "exercise_code": "pushup",
            "exercise_name": "标准俯卧撑",
            "input_source": "sandbox_video",
            "started_at": now - timedelta(days=23, minutes=4),
            "ended_at": now - timedelta(days=23),
            "total_duration_ms": 17500,
            "valid_reps": 8,
            "overall_score": 86.5,
            "baseline_score": 87.0,
            "baseline_duration_ms": 2080.0,
            "inflection_rep_index": None,
            "inflection_reason": None,
            "session_load_score": 25.0,
            "rpe_score": 7,
            "error_summary": {},
            "weakness_summary": "状态充沛，各项角度指标达标。",
            "next_set_advice": "循序渐进增加容量。",
            "created_at": now - timedelta(days=23),
            "reps": _simple_reps("pushup", 86.5),
        },
    ]


def _build_fatigue_logs(persona_key: PersonaKey, now: datetime) -> list[dict[str, Any]]:
    def _log(
        *,
        hours_ago: float,
        muscle_key: str,
        exercise_code: str,
        stimulus_source: str,
        role: str,
        raw_volume: float,
        muscle_weight: float,
        initial_fatigue_delta: float,
        session_key: str | None = None,
    ) -> dict[str, Any]:
        return {
            "session_key": session_key,
            "muscle_key": muscle_key,
            "exercise_code": exercise_code,
            "stimulus_source": stimulus_source,
            "role": role,
            "raw_volume": raw_volume,
            "muscle_weight": muscle_weight,
            "initial_fatigue_delta": initial_fatigue_delta,
            "recorded_at": now - timedelta(hours=hours_ago),
        }

    if persona_key == PersonaKey.NORMAL_TRAINEE:
        logs = [
            # Last 72h: calibrated so both Slice 1 raw sum and Slice 2 decay give readiness 80-90
            # and 0 red muscles.
            _log(
                hours_ago=12,
                muscle_key="chest",
                exercise_code="pushup",
                stimulus_source="标准俯卧撑 (10次)",
                role="primary",
                raw_volume=32.0,
                muscle_weight=0.75,
                initial_fatigue_delta=24.0,
                session_key="normal_pushup_12h",
            ),
            _log(
                hours_ago=12,
                muscle_key="triceps",
                exercise_code="pushup",
                stimulus_source="标准俯卧撑 (10次)",
                role="primary",
                raw_volume=32.0,
                muscle_weight=0.55,
                initial_fatigue_delta=17.6,
                session_key="normal_pushup_12h",
            ),
            _log(
                hours_ago=12,
                muscle_key="shoulders",
                exercise_code="pushup",
                stimulus_source="标准俯卧撑 (10次)",
                role="secondary",
                raw_volume=32.0,
                muscle_weight=0.35,
                initial_fatigue_delta=11.2,
                session_key="normal_pushup_12h",
            ),
            _log(
                hours_ago=12,
                muscle_key="abs",
                exercise_code="pushup",
                stimulus_source="标准俯卧撑 (10次)",
                role="secondary",
                raw_volume=32.0,
                muscle_weight=0.25,
                initial_fatigue_delta=8.0,
                session_key="normal_pushup_12h",
            ),
            _log(
                hours_ago=24,
                muscle_key="quads",
                exercise_code="squat",
                stimulus_source="自重深蹲 (10次)",
                role="primary",
                raw_volume=34.7,
                muscle_weight=0.75,
                initial_fatigue_delta=26.0,
                session_key="normal_squat_24h",
            ),
            _log(
                hours_ago=24,
                muscle_key="glutes",
                exercise_code="squat",
                stimulus_source="自重深蹲 (10次)",
                role="primary",
                raw_volume=34.5,
                muscle_weight=0.55,
                initial_fatigue_delta=19.0,
                session_key="normal_squat_24h",
            ),
            _log(
                hours_ago=24,
                muscle_key="hamstrings",
                exercise_code="squat",
                stimulus_source="自重深蹲 (10次)",
                role="secondary",
                raw_volume=34.4,
                muscle_weight=0.25,
                initial_fatigue_delta=8.6,
                session_key="normal_squat_24h",
            ),
            _log(
                hours_ago=24,
                muscle_key="abs",
                exercise_code="squat",
                stimulus_source="自重深蹲 (10次)",
                role="secondary",
                raw_volume=34.5,
                muscle_weight=0.20,
                initial_fatigue_delta=6.9,
                session_key="normal_squat_24h",
            ),
            _log(
                hours_ago=24,
                muscle_key="lower_back",
                exercise_code="squat",
                stimulus_source="自重深蹲 (10次)",
                role="secondary",
                raw_volume=34.5,
                muscle_weight=0.20,
                initial_fatigue_delta=6.9,
                session_key="normal_squat_24h",
            ),
            # Earlier W0 (> 72h ago, day -4 & -5) + W-1, W-2, W-3 for healthy 4-week progression
            _log(
                hours_ago=108,
                muscle_key="upper_back",
                exercise_code="band_row",
                stimulus_source="弹力带划船 (3组×14次)",
                role="primary",
                raw_volume=60.0,
                muscle_weight=0.75,
                initial_fatigue_delta=45.0,
            ),
            _log(
                hours_ago=108,
                muscle_key="abs",
                exercise_code="plank",
                stimulus_source="平板支撑 (3组×45秒)",
                role="primary",
                raw_volume=60.0,
                muscle_weight=0.70,
                initial_fatigue_delta=42.0,
            ),
            _log(
                hours_ago=204,
                muscle_key="quads",
                exercise_code="squat",
                stimulus_source="自重深蹲 (4组×12次)",
                role="primary",
                raw_volume=96.0,
                muscle_weight=0.75,
                initial_fatigue_delta=72.0,
                session_key="normal_squat_9d",
            ),
            _log(
                hours_ago=204,
                muscle_key="glutes",
                exercise_code="glute_bridge",
                stimulus_source="仰卧臀桥 (3组×15次)",
                role="primary",
                raw_volume=80.0,
                muscle_weight=0.65,
                initial_fatigue_delta=52.0,
            ),
            _log(
                hours_ago=252,
                muscle_key="chest",
                exercise_code="pushup",
                stimulus_source="标准俯卧撑 (4组×12次)",
                role="primary",
                raw_volume=106.0,
                muscle_weight=0.75,
                initial_fatigue_delta=80.0,
            ),
            _log(
                hours_ago=372,
                muscle_key="chest",
                exercise_code="pushup",
                stimulus_source="标准俯卧撑 (4组×12次)",
                role="primary",
                raw_volume=98.0,
                muscle_weight=0.75,
                initial_fatigue_delta=74.0,
                session_key="normal_pushup_16d",
            ),
            _log(
                hours_ago=420,
                muscle_key="quads",
                exercise_code="squat",
                stimulus_source="自重深蹲 (4组×10次)",
                role="primary",
                raw_volume=96.0,
                muscle_weight=0.75,
                initial_fatigue_delta=72.0,
            ),
            _log(
                hours_ago=444,
                muscle_key="upper_back",
                exercise_code="band_row",
                stimulus_source="弹力带划船 (3组×12次)",
                role="primary",
                raw_volume=61.3,
                muscle_weight=0.75,
                initial_fatigue_delta=46.0,
            ),
            _log(
                hours_ago=540,
                muscle_key="quads",
                exercise_code="squat",
                stimulus_source="自重深蹲 (3组×12次)",
                role="primary",
                raw_volume=90.0,
                muscle_weight=0.75,
                initial_fatigue_delta=68.0,
                session_key="normal_squat_23d",
            ),
            _log(
                hours_ago=588,
                muscle_key="chest",
                exercise_code="pushup",
                stimulus_source="标准俯卧撑 (3组×12次)",
                role="primary",
                raw_volume=88.0,
                muscle_weight=0.75,
                initial_fatigue_delta=66.0,
            ),
            _log(
                hours_ago=612,
                muscle_key="abs",
                exercise_code="plank",
                stimulus_source="平板支撑 (3组×40秒)",
                role="primary",
                raw_volume=65.7,
                muscle_weight=0.70,
                initial_fatigue_delta=46.0,
            ),
        ]
        return logs

    # OVERTRAINED_ALERT: >= 2 red muscles (quads, glutes, lower_back >= 70), readiness <= 45,
    # ACWR > 1.35 and 3+ consecutive low-readiness days.
    return [
        # 4h ago heavy lower-body overload
        _log(
            hours_ago=4,
            muscle_key="quads",
            exercise_code="squat",
            stimulus_source="高容量自重深蹲 + 箭步蹲",
            role="primary",
            raw_volume=69.3,
            muscle_weight=0.75,
            initial_fatigue_delta=52.0,
            session_key="overtrained_squat_4h",
        ),
        _log(
            hours_ago=4,
            muscle_key="glutes",
            exercise_code="squat",
            stimulus_source="高容量自重深蹲 + 箭步蹲",
            role="primary",
            raw_volume=73.8,
            muscle_weight=0.65,
            initial_fatigue_delta=48.0,
            session_key="overtrained_squat_4h",
        ),
        _log(
            hours_ago=4,
            muscle_key="lower_back",
            exercise_code="squat",
            stimulus_source="高容量自重深蹲（躯干前倾代偿）",
            role="secondary",
            raw_volume=115.0,
            muscle_weight=0.40,
            initial_fatigue_delta=46.0,
            session_key="overtrained_squat_4h",
        ),
        _log(
            hours_ago=4,
            muscle_key="hamstrings",
            exercise_code="lunge",
            stimulus_source="交替箭步蹲 (4组×12次)",
            role="secondary",
            raw_volume=106.7,
            muscle_weight=0.30,
            initial_fatigue_delta=32.0,
            session_key="overtrained_squat_4h",
        ),
        _log(
            hours_ago=4,
            muscle_key="abs",
            exercise_code="squat",
            stimulus_source="深蹲核心抗前倾维持",
            role="secondary",
            raw_volume=80.0,
            muscle_weight=0.30,
            initial_fatigue_delta=24.0,
            session_key="overtrained_squat_4h",
        ),
        _log(
            hours_ago=4,
            muscle_key="calves",
            exercise_code="lunge",
            stimulus_source="交替箭步蹲",
            role="secondary",
            raw_volume=90.0,
            muscle_weight=0.20,
            initial_fatigue_delta=18.0,
        ),
        # 20h ago consecutive lower-body overload
        _log(
            hours_ago=20,
            muscle_key="quads",
            exercise_code="squat",
            stimulus_source="自重深蹲进阶 (5组×12次)",
            role="primary",
            raw_volume=66.7,
            muscle_weight=0.75,
            initial_fatigue_delta=50.0,
            session_key="overtrained_squat_20h",
        ),
        _log(
            hours_ago=20,
            muscle_key="glutes",
            exercise_code="glute_bridge",
            stimulus_source="仰卧臀桥 + 深蹲超级组",
            role="primary",
            raw_volume=70.8,
            muscle_weight=0.65,
            initial_fatigue_delta=46.0,
            session_key="overtrained_squat_20h",
        ),
        _log(
            hours_ago=20,
            muscle_key="lower_back",
            exercise_code="plank",
            stimulus_source="平板支撑与下肢串联",
            role="secondary",
            raw_volume=105.0,
            muscle_weight=0.40,
            initial_fatigue_delta=42.0,
            session_key="overtrained_squat_20h",
        ),
        _log(
            hours_ago=20,
            muscle_key="hamstrings",
            exercise_code="glute_bridge",
            stimulus_source="仰卧臀桥 (4组×15次)",
            role="secondary",
            raw_volume=93.3,
            muscle_weight=0.30,
            initial_fatigue_delta=28.0,
        ),
        _log(
            hours_ago=20,
            muscle_key="abs",
            exercise_code="plank",
            stimulus_source="平板支撑 (4组×60秒)",
            role="primary",
            raw_volume=40.0,
            muscle_weight=0.70,
            initial_fatigue_delta=28.0,
        ),
        _log(
            hours_ago=20,
            muscle_key="shoulders",
            exercise_code="plank",
            stimulus_source="平板支撑",
            role="secondary",
            raw_volume=72.0,
            muscle_weight=0.25,
            initial_fatigue_delta=18.0,
        ),
        # 42h ago upper-body & back session
        _log(
            hours_ago=42,
            muscle_key="chest",
            exercise_code="pushup",
            stimulus_source="标准俯卧撑 (4组×12次)",
            role="primary",
            raw_volume=48.0,
            muscle_weight=0.75,
            initial_fatigue_delta=36.0,
            session_key="overtrained_pushup_42h",
        ),
        _log(
            hours_ago=42,
            muscle_key="triceps",
            exercise_code="pushup",
            stimulus_source="标准俯卧撑 (4组×12次)",
            role="primary",
            raw_volume=50.9,
            muscle_weight=0.55,
            initial_fatigue_delta=28.0,
            session_key="overtrained_pushup_42h",
        ),
        _log(
            hours_ago=42,
            muscle_key="upper_back",
            exercise_code="band_row",
            stimulus_source="弹力带划船 (4组×14次)",
            role="primary",
            raw_volume=42.7,
            muscle_weight=0.75,
            initial_fatigue_delta=32.0,
        ),
        _log(
            hours_ago=42,
            muscle_key="shoulders",
            exercise_code="pushup",
            stimulus_source="标准俯卧撑",
            role="secondary",
            raw_volume=62.9,
            muscle_weight=0.35,
            initial_fatigue_delta=22.0,
        ),
        # 84h ago (day -3.5) to guarantee 3+ consecutive low-readiness days
        _log(
            hours_ago=84,
            muscle_key="quads",
            exercise_code="squat",
            stimulus_source="高容量自重深蹲 (5组×15次)",
            role="primary",
            raw_volume=96.0,
            muscle_weight=0.75,
            initial_fatigue_delta=72.0,
        ),
        _log(
            hours_ago=84,
            muscle_key="glutes",
            exercise_code="lunge",
            stimulus_source="交替箭步蹲 (4组×12次)",
            role="primary",
            raw_volume=95.4,
            muscle_weight=0.65,
            initial_fatigue_delta=62.0,
        ),
        _log(
            hours_ago=84,
            muscle_key="lower_back",
            exercise_code="squat",
            stimulus_source="深蹲下背负荷",
            role="secondary",
            raw_volume=120.0,
            muscle_weight=0.45,
            initial_fatigue_delta=54.0,
        ),
        # W-1, W-2, W-3 baseline loads (~260-300/wk) so W0 spike (~738) yields ACWR > 1.35
        _log(
            hours_ago=216,
            muscle_key="quads",
            exercise_code="squat",
            stimulus_source="自重深蹲",
            role="primary",
            raw_volume=120.0,
            muscle_weight=0.75,
            initial_fatigue_delta=90.0,
            session_key="overtrained_squat_9d",
        ),
        _log(
            hours_ago=240,
            muscle_key="chest",
            exercise_code="pushup",
            stimulus_source="标准俯卧撑",
            role="primary",
            raw_volume=100.0,
            muscle_weight=0.75,
            initial_fatigue_delta=75.0,
        ),
        _log(
            hours_ago=264,
            muscle_key="glutes",
            exercise_code="glute_bridge",
            stimulus_source="仰卧臀桥",
            role="primary",
            raw_volume=115.4,
            muscle_weight=0.65,
            initial_fatigue_delta=75.0,
        ),
        _log(
            hours_ago=288,
            muscle_key="upper_back",
            exercise_code="band_row",
            stimulus_source="弹力带划船",
            role="primary",
            raw_volume=80.0,
            muscle_weight=0.75,
            initial_fatigue_delta=60.0,
        ),
        _log(
            hours_ago=384,
            muscle_key="quads",
            exercise_code="squat",
            stimulus_source="自重深蹲",
            role="primary",
            raw_volume=110.0,
            muscle_weight=0.75,
            initial_fatigue_delta=82.5,
            session_key="overtrained_squat_16d",
        ),
        _log(
            hours_ago=432,
            muscle_key="chest",
            exercise_code="pushup",
            stimulus_source="标准俯卧撑",
            role="primary",
            raw_volume=104.0,
            muscle_weight=0.75,
            initial_fatigue_delta=78.0,
        ),
        _log(
            hours_ago=456,
            muscle_key="abs",
            exercise_code="plank",
            stimulus_source="平板支撑",
            role="primary",
            raw_volume=100.0,
            muscle_weight=0.70,
            initial_fatigue_delta=70.0,
        ),
        _log(
            hours_ago=480,
            muscle_key="glutes",
            exercise_code="glute_bridge",
            stimulus_source="仰卧臀桥",
            role="primary",
            raw_volume=76.9,
            muscle_weight=0.65,
            initial_fatigue_delta=50.0,
        ),
        _log(
            hours_ago=552,
            muscle_key="chest",
            exercise_code="pushup",
            stimulus_source="标准俯卧撑",
            role="primary",
            raw_volume=100.0,
            muscle_weight=0.75,
            initial_fatigue_delta=75.0,
            session_key="overtrained_pushup_23d",
        ),
        _log(
            hours_ago=600,
            muscle_key="quads",
            exercise_code="squat",
            stimulus_source="自重深蹲",
            role="primary",
            raw_volume=106.7,
            muscle_weight=0.75,
            initial_fatigue_delta=80.0,
        ),
        _log(
            hours_ago=624,
            muscle_key="upper_back",
            exercise_code="band_row",
            stimulus_source="弹力带划船",
            role="primary",
            raw_volume=93.3,
            muscle_weight=0.75,
            initial_fatigue_delta=70.0,
        ),
        _log(
            hours_ago=648,
            muscle_key="abs",
            exercise_code="plank",
            stimulus_source="平板支撑",
            role="primary",
            raw_volume=50.0,
            muscle_weight=0.70,
            initial_fatigue_delta=35.0,
        ),
    ]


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
