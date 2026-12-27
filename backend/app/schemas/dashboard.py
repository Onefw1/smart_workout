from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.analytics import RiskAlert
from app.schemas.enums import (
    FatigueLevel,
    MuscleGroupKey,
    MuscleViewSide,
    PersonaKey,
    ReadinessLevel,
)
from app.schemas.plans import WorkoutPlanDay
from app.schemas.sandbox import PersonaProfile


class Load72hSummary(BaseModel):
    model_config = ConfigDict(extra="forbid")

    total_effective_load: float = Field(ge=0.0)
    sessions_count_72h: int = Field(ge=0)
    green_muscle_count: int = Field(ge=0, le=10)
    amber_muscle_count: int = Field(ge=0, le=10)
    red_muscle_count: int = Field(ge=0, le=10)


class MuscleFatigueItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    muscle_key: MuscleGroupKey
    display_name: str
    view_side: MuscleViewSide
    fatigue_score: float = Field(ge=0.0, le=100.0)
    fatigue_delta: float = Field(default=0.0, ge=-100.0, le=100.0)
    level: FatigueLevel
    level_label: str
    hours_to_green: float = Field(ge=0.0, le=72.0)
    effective_load_72h: float = Field(ge=0.0)
    last_stimulus_source: str | None
    last_stimulus_at: datetime | None


class FatigueHeatmapResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    persona_key: PersonaKey
    calculated_at: datetime
    window_hours: Literal[72] = 72
    readiness_score: float = Field(ge=0.0, le=100.0)
    readiness_level: ReadinessLevel
    offset_hours: int = Field(default=0, ge=0, le=72)
    preview_today_plan: bool = False
    preview_applied: bool = False
    simulated_readiness_score: float = Field(ge=0.0, le=100.0)
    simulated_readiness_level: ReadinessLevel
    simulated_readiness_label: str
    readiness_delta: float = Field(default=0.0, ge=-100.0, le=100.0)
    muscles: list[MuscleFatigueItem] = Field(min_length=10, max_length=10)


class DashboardOverviewResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    persona: PersonaProfile
    calculated_at: datetime
    readiness_score: float = Field(ge=0.0, le=100.0)
    readiness_level: ReadinessLevel
    readiness_label: str
    recommended_focus: str
    load_72h_summary: Load72hSummary
    today_plan: WorkoutPlanDay
    active_risk_alerts: list[RiskAlert]
    safety_disclaimer: str
