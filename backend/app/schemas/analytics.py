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
