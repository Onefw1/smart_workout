"""Deterministic normal-trainee training session seed payloads."""
# 纯数据构造，无网络/框架/时钟依赖（时间由调用方显式传入）。
from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any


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
