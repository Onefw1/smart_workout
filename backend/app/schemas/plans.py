from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.enums import (
    DiffChangeType,
    FallbackReason,
    KneeLoadLevel,
    MuscleGroupKey,
    OrchestrationSource,
    PersonaKey,
    PlanDayStatus,
    PlanExerciseCode,
    ReadinessLevel,
    RevisionStatus,
    StateConstraintKey,
    VisionExerciseCode,
)


class PlanExerciseItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    exercise_code: PlanExerciseCode
    name: str
    sets: int = Field(ge=1, le=10)
    reps: int = Field(ge=0, le=100)
    duration_sec: int = Field(ge=0, le=600)
    estimated_min: int = Field(ge=1, le=60)
    volume_score: float = Field(ge=0.0)
    knee_load: KneeLoadLevel
    vision_supported: bool
    primary_muscles: list[MuscleGroupKey]
    secondary_muscles: list[MuscleGroupKey]


class PlanSnapshot(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str
    estimated_duration_min: int = Field(ge=0)
    total_volume_score: float = Field(ge=0.0)
    target_muscles: list[MuscleGroupKey]
    exercises: list[PlanExerciseItem]


class WorkoutPlanDay(BaseModel):
    model_config = ConfigDict(extra="forbid")

    plan_id: int = Field(ge=1)
    plan_date: date
    day_of_week: int = Field(ge=1, le=7)
    day_label: str
    title: str
    status: PlanDayStatus
    estimated_duration_min: int = Field(ge=0)
    total_volume_score: float = Field(ge=0.0)
    target_muscles: list[MuscleGroupKey]
    exercises: list[PlanExerciseItem]
    can_launch_trainer: bool
    default_vision_exercise: VisionExerciseCode | None


class WeeklyPlanResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    persona_key: PersonaKey
    week_start_date: date
    week_end_date: date
    days: list[WorkoutPlanDay] = Field(min_length=7, max_length=7)


class PlanAdaptRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    persona_key: PersonaKey
    plan_date: date | None = None
    constraints: list[StateConstraintKey] = Field(min_length=1)
    custom_note: str | None = Field(default=None, max_length=200)

    @field_validator("constraints")
    @classmethod
    def ensure_unique_constraints(
        cls,
        value: list[StateConstraintKey],
    ) -> list[StateConstraintKey]:
        if len(set(value)) != len(value):
            raise ValueError("constraints must not contain duplicate items")
        return value


class PlanDiffItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    change_type: DiffChangeType
    before_exercise: PlanExerciseItem | None
    after_exercise: PlanExerciseItem | None
    sets_delta: int
    reps_delta: int
    duration_delta_min: int
    reason_tag: str
    reason_detail: str


class RedMuscleSnapshot(BaseModel):
    model_config = ConfigDict(extra="forbid")

    muscle_key: MuscleGroupKey
    display_name: str
    fatigue_score: float = Field(ge=70.0, le=100.0)


class AmberMuscleSnapshot(BaseModel):
    model_config = ConfigDict(extra="forbid")

    muscle_key: MuscleGroupKey
    display_name: str
    fatigue_score: float = Field(ge=40.0, le=69.99)


class PhysiologicalSnapshot(BaseModel):
    model_config = ConfigDict(extra="forbid")

    calculated_at: datetime
    readiness_score: float = Field(ge=0.0, le=100.0)
    readiness_level: ReadinessLevel
    red_muscles: list[RedMuscleSnapshot]
    amber_muscles: list[AmberMuscleSnapshot]


class PlanAdaptResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    revision_id: int = Field(ge=1)
    persona_key: PersonaKey
    plan_date: date
    status: RevisionStatus
    constraints: list[StateConstraintKey]
    custom_note: str | None
    orchestration_source: OrchestrationSource
    fallback_reason: FallbackReason | None
    is_fallback: bool
    guardrail_triggered: bool
    guardrail_notes: list[str]
    latency_ms: int = Field(ge=0)
    reasoning_tags: list[str] = Field(min_length=1)
    explanation: str
    physiological_snapshot: PhysiologicalSnapshot
    before_plan: PlanSnapshot
    after_plan: PlanSnapshot
    diff_items: list[PlanDiffItem]
    duration_delta_min: int
    volume_delta_pct: float
    created_at: datetime


class PlanRevisionAdoptResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    revision_id: int = Field(ge=1)
    status: Literal["adopted"] = "adopted"
    adopted_at: datetime
    updated_plan: WorkoutPlanDay


class PlanRevisionDiscardResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    revision_id: int = Field(ge=1)
    status: Literal["discarded"] = "discarded"


class LLMExerciseProposal(BaseModel):
    """Strict Pydantic v2 schema for individual LLM-proposed exercise (docs/04 §3.3)."""

    model_config = ConfigDict(extra="forbid")

    exercise_code: PlanExerciseCode
    sets: int = Field(ge=1, le=6)
    reps: int = Field(ge=0, le=40)
    duration_sec: int = Field(ge=0, le=180)
    estimated_min: int = Field(ge=1, le=20)
    reason_tag: str = Field(min_length=2, max_length=24)
    reason_detail: str = Field(min_length=4, max_length=100)


class LLMPlanProposal(BaseModel):
    """Strict Pydantic v2 schema for LLM JSON response validation (docs/04 §3.3)."""

    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=2, max_length=64)
    explanation: str = Field(min_length=10, max_length=300)
    reasoning_tags: list[str] = Field(min_length=2, max_length=6)
    exercises: list[LLMExerciseProposal] = Field(min_length=1, max_length=6)

    @field_validator("reasoning_tags")
    @classmethod
    def validate_tag_lengths(cls, tags: list[str]) -> list[str]:
        for tag in tags:
            if not (2 <= len(tag) <= 24):
                raise ValueError("Each reasoning_tag must be 2..24 characters")
        return tags
