from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.enums import (
    FallbackReason,
    OrchestrationSource,
    PersonaKey,
    RiskAlertSeverity,
    RiskAlertType,
    StateConstraintKey,
)
from app.schemas.plans import PhysiologicalSnapshot, PlanDiffItem, PlanSnapshot


class RiskAlert(BaseModel):
    model_config = ConfigDict(extra="forbid")

    alert_type: RiskAlertType
    severity: RiskAlertSeverity
    title: str
    message: str
    recommendation: str
    trigger_metrics: dict[str, float]


WeekLabel = Literal["W-3", "W-2", "W-1", "W0", "W+1", "W+2"]


class WeeklyTrendPoint(BaseModel):
    model_config = ConfigDict(extra="forbid")

    week_label: WeekLabel
    week_start_date: date
    week_end_date: date
    is_forecast: bool
    weekly_load: float = Field(ge=0.0)
    avg_quality_score: float = Field(ge=0.0, le=100.0)
    avg_readiness_score: float = Field(ge=0.0, le=100.0)
    sessions_count: int = Field(ge=0)


class AnalyticsTrendsResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    persona_key: PersonaKey
    calculated_at: datetime
    history_weeks: list[WeeklyTrendPoint] = Field(min_length=4, max_length=4)
    forecast_weeks: list[WeeklyTrendPoint] = Field(min_length=2, max_length=2)
    acwr_7d_28d: float = Field(ge=0.0)
    consecutive_low_readiness_days: int = Field(ge=0)
    quality_score_2w_delta: float
    risk_alerts: list[RiskAlert]


class AuditLogItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    revision_id: int = Field(ge=1)
    plan_date: date
    adopted_at: datetime
    status: Literal["adopted"] = "adopted"
    constraints: list[StateConstraintKey]
    custom_note: str | None
    orchestration_source: OrchestrationSource
    fallback_reason: FallbackReason | None
    is_fallback: bool
    guardrail_triggered: bool
    guardrail_notes: list[str]
    reasoning_tags: list[str]
    explanation: str
    physiological_snapshot: PhysiologicalSnapshot
    before_plan: PlanSnapshot
    after_plan: PlanSnapshot
    diff_items: list[PlanDiffItem]
    duration_delta_min: int
    volume_delta_pct: float


class AuditLogListResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    persona_key: PersonaKey
    total: int = Field(ge=0)
    items: list[AuditLogItem]
