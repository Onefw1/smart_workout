from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy.orm import Session

from app.core.exceptions import InvalidPersonaError, ResourceNotFoundError
from app.engines.fatigue import (
    FatigueLogInput,
    build_dashboard_risk_alerts,
    evaluate_muscle_fatigue,
    simulate_muscle_fatigue,
)
from app.models.muscle_fatigue_log import MuscleFatigueLog
from app.models.user import User
from app.models.workout_plan import WorkoutPlan
from app.repositories.dashboard_repository import DashboardRepository
from app.schemas.dashboard import DashboardOverviewResponse, FatigueHeatmapResponse
from app.schemas.enums import (
    MuscleGroupKey,
    PersonaKey,
    PlanDayStatus,
    VisionExerciseCode,
)
from app.schemas.plans import PlanExerciseItem, WorkoutPlanDay
from app.schemas.sandbox import PersonaProfile

DAY_LABELS: dict[int, str] = {
    1: "周一",
    2: "周二",
    3: "周三",
    4: "周四",
    5: "周五",
    6: "周六",
    7: "周日",
}

SAFETY_DISCLAIMER = (
    "本系统仅提供居家健身动作参考与运动负荷管理建议，不构成医疗诊断或康复处方；"
    "如出现关节剧痛或持续不适，请立即停止训练并咨询专业医师。"
)


def _ensure_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


def orm_logs_to_fatigue_inputs(logs: list[MuscleFatigueLog]) -> list[FatigueLogInput]:
    inputs: list[FatigueLogInput] = []
    for log in logs:
        inputs.append(
            FatigueLogInput(
                muscle_key=MuscleGroupKey(log.muscle_key),
                initial_fatigue_delta=float(log.initial_fatigue_delta),
                recorded_at=_ensure_utc(log.recorded_at),
                stimulus_source=log.stimulus_source,
                session_id=log.session_id,
            )
        )
    return inputs


def workout_plan_to_day_dto(plan: WorkoutPlan) -> WorkoutPlanDay:
    exercises = [PlanExerciseItem.model_validate(item) for item in plan.exercises]
    target_muscles = [MuscleGroupKey(m) for m in plan.target_muscles]
    status = PlanDayStatus(plan.status)

    default_vision: VisionExerciseCode | None = None
    for ex in exercises:
        if ex.vision_supported:
            default_vision = VisionExerciseCode(ex.exercise_code.value)
            break

    can_launch = default_vision is not None and status != PlanDayStatus.REST
    return WorkoutPlanDay(
        plan_id=plan.id,
        plan_date=plan.plan_date,
        day_of_week=int(plan.day_of_week),
        day_label=DAY_LABELS.get(int(plan.day_of_week), f"周{plan.day_of_week}"),
        title=plan.title,
        status=status,
        estimated_duration_min=int(plan.estimated_duration_min),
        total_volume_score=float(plan.total_volume_score),
        target_muscles=target_muscles,
        exercises=exercises,
        can_launch_trainer=can_launch,
        default_vision_exercise=default_vision,
    )


class DashboardService:
    """Application service for Dashboard readiness KPI, today plan, and 72h fatigue heatmap."""

    def __init__(self, db: Session, repo: DashboardRepository) -> None:
        self._db = db
        self._repo = repo

    def _resolve_user(self, persona_key: PersonaKey | None) -> User:
        if persona_key is not None:
            user = self._repo.get_user_by_persona_key(persona_key.value)
            if user is None:
                raise InvalidPersonaError(persona_key.value)
            return user

        active_user = self._repo.get_active_user()
        if active_user is None:
            raise ResourceNotFoundError("当前未找到激活的演示沙盒角色")
        return active_user

    def get_fatigue_heatmap(
        self,
        *,
        persona_key: PersonaKey | None = None,
        offset_hours: int = 0,
        preview_today_plan: bool = False,
        now: datetime | None = None,
    ) -> FatigueHeatmapResponse:
        ref_now = _ensure_utc(now or datetime.now(UTC))
        user = self._resolve_user(persona_key)
        logs = self._repo.list_recent_fatigue_logs(user_id=user.id, now=ref_now, window_hours=72)
        sessions_72h = self._repo.count_recent_sessions(
            user_id=user.id,
            now=ref_now,
            window_hours=72,
        )

        planned_exercises: list[PlanExerciseItem] | None = None
        plan_status: PlanDayStatus | None = None
        if preview_today_plan:
            today_plan = self._repo.get_today_plan(user_id=user.id, today=ref_now.date())
            if today_plan is not None:
                today_plan_dto = workout_plan_to_day_dto(today_plan)
                planned_exercises = today_plan_dto.exercises
                plan_status = today_plan_dto.status

        simulation = simulate_muscle_fatigue(
            orm_logs_to_fatigue_inputs(logs),
            now=ref_now,
            offset_hours=offset_hours,
            preview_today_plan=preview_today_plan,
            planned_exercises=planned_exercises,
            plan_status=plan_status,
            sessions_count_72h=sessions_72h,
        )
        return FatigueHeatmapResponse(
            persona_key=PersonaKey(user.persona_key),
            calculated_at=simulation.calculated_at,
            window_hours=72,
            readiness_score=simulation.baseline_readiness_score,
            readiness_level=simulation.baseline_readiness_level,
            offset_hours=simulation.offset_hours,
            preview_today_plan=simulation.preview_today_plan,
            preview_applied=simulation.preview_applied,
            simulated_readiness_score=simulation.simulated_readiness_score,
            simulated_readiness_level=simulation.simulated_readiness_level,
            simulated_readiness_label=simulation.simulated_readiness_label,
            readiness_delta=simulation.readiness_delta,
            muscles=list(simulation.muscles),
        )

    def get_overview(
        self,
        *,
        persona_key: PersonaKey | None = None,
        now: datetime | None = None,
    ) -> DashboardOverviewResponse:
        ref_now = _ensure_utc(now or datetime.now(UTC))
        user = self._resolve_user(persona_key)
        logs = self._repo.list_recent_fatigue_logs(user_id=user.id, now=ref_now, window_hours=72)
        sessions_72h = self._repo.count_recent_sessions(
            user_id=user.id,
            now=ref_now,
            window_hours=72,
        )
        evaluation = evaluate_muscle_fatigue(
            orm_logs_to_fatigue_inputs(logs),
            now=ref_now,
            sessions_count_72h=sessions_72h,
        )

        today_plan = self._repo.get_today_plan(user_id=user.id, today=ref_now.date())
        if today_plan is None:
            raise ResourceNotFoundError(
                "未找到当前角色的今日训练课表",
                details={"persona_key": user.persona_key},
            )

        persona_profile = PersonaProfile(
            persona_key=PersonaKey(user.persona_key),
            display_name=user.display_name,
            description=user.description,
            fitness_level=user.fitness_level,
            is_active=user.is_active,
            readiness_score=evaluation.readiness_score,
            readiness_level=evaluation.readiness_level,
            red_muscle_count=evaluation.load_72h_summary.red_muscle_count,
        )
        alerts = build_dashboard_risk_alerts(evaluation)

        return DashboardOverviewResponse(
            persona=persona_profile,
            calculated_at=evaluation.calculated_at,
            readiness_score=evaluation.readiness_score,
            readiness_level=evaluation.readiness_level,
            readiness_label=evaluation.readiness_label,
            recommended_focus=evaluation.recommended_focus,
            load_72h_summary=evaluation.load_72h_summary,
            today_plan=workout_plan_to_day_dto(today_plan),
            active_risk_alerts=alerts,
            safety_disclaimer=SAFETY_DISCLAIMER,
        )
