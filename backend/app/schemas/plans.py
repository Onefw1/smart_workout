from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.schemas.enums import (
    DiffChangeType,
    FallbackReason,
    GuideSourceType,
    KneeLoadLevel,
    MuscleGroupKey,
    OrchestrationSource,
    PersonaKey,
    PipelineStageStatus,
    PlanDayStatus,
    PlanExerciseCode,
    ReadinessLevel,
    RevisionStatus,
    StateConstraintKey,
    VisionExerciseCode,
    WeeklyDayAction,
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


class WeeklyPlanGenerateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    persona_key: PersonaKey | None = None
    custom_goal_input: str | None = Field(default=None, max_length=300)
    enable_online_search: bool = True
    pasted_note_urls: list[Annotated[str, Field(min_length=10, max_length=500)]] = Field(
        default_factory=list,
        max_length=3,
    )
    pasted_note_text: str | None = Field(default=None, max_length=4000)


class PipelineStageTrace(BaseModel):
    model_config = ConfigDict(extra="forbid")

    stage_key: Literal["discover", "ssr_parse", "llm_synthesize", "align_guardrail"]
    label: str
    status: PipelineStageStatus
    duration_ms: int = Field(ge=0)
    detail: str


class GuideSourceItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    guide_id: str
    title: str
    source_type: GuideSourceType
    url: str | None
    author_label: str
    excerpt: str
    key_points: list[str]


class ExerciseAlignmentItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    raw_name: str
    matched_code: PlanExerciseCode | None
    standard_name: str | None
    vision_supported: bool
    target_muscles: list[MuscleGroupKey]
    alignment_note: str


class WeeklyExtractedInsights(BaseModel):
    model_config = ConfigDict(extra="forbid")

    split_summary: str
    search_query: str
    key_takeaways: list[str]
    pitfalls: list[str]
    exercise_alignments: list[ExerciseAlignmentItem]


class WeeklyPlanDayDiff(BaseModel):
    model_config = ConfigDict(extra="forbid")

    plan_date: date
    day_of_week: int = Field(ge=1, le=7)
    day_label: str
    day_action: WeeklyDayAction
    before_title: str
    after_title: str
    before_duration_min: int = Field(ge=0)
    after_duration_min: int = Field(ge=0)
    summary: str


class WeeklyPlanGenerateResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    proposal_id: int = Field(ge=1)
    persona_key: PersonaKey
    status: RevisionStatus
    orchestration_source: OrchestrationSource
    fallback_reason: FallbackReason | None
    is_fallback: bool
    guardrail_triggered: bool
    guardrail_notes: list[str]
    pipeline_stages: list[PipelineStageTrace] = Field(min_length=4, max_length=4)
    source_guides: list[GuideSourceItem] = Field(min_length=1)
    extracted_insights: WeeklyExtractedInsights
    before_week: list[WorkoutPlanDay] = Field(min_length=7, max_length=7)
    after_week: list[WorkoutPlanDay] = Field(min_length=7, max_length=7)
    day_diffs: list[WeeklyPlanDayDiff] = Field(min_length=7, max_length=7)
    preserved_completed_days: int = Field(ge=0, le=7)
    latency_ms: int = Field(ge=0)
    created_at: datetime


class WeeklyPlanProposalAdoptResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    proposal_id: int = Field(ge=1)
    persona_key: PersonaKey
    status: Literal["adopted"] = "adopted"
    adopted_at: datetime
    updated_days_count: int = Field(ge=0, le=7)
    preserved_completed_days: int = Field(ge=0, le=7)
    audit_revision_id: int = Field(ge=1)
    weekly_plan: WeeklyPlanResponse


class WeeklyPlanProposalDiscardResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    proposal_id: int = Field(ge=1)
    status: Literal["discarded"] = "discarded"
    message: str

class WeeklyLLMExercise(BaseModel):
    """Tolerant Pydantic v2 schema for a single LLM-proposed weekly exercise."""

    model_config = ConfigDict(extra="ignore")

    exercise_code: str | None = Field(default=None, max_length=64)
    raw_name: str | None = Field(default=None, max_length=64)
    name: str | None = Field(default=None, max_length=64)
    exercise: str | None = Field(default=None, max_length=64)
    sets: int = Field(default=3, ge=1, le=10)
    reps: int = Field(default=12, ge=0, le=100)
    duration_sec: int = Field(default=0, ge=0, le=600)
    estimated_min: int = Field(default=8, ge=1, le=60)

    @model_validator(mode="after")
    def ensure_action_name(self) -> "WeeklyLLMExercise":
        if not self.resolved_name:
            raise ValueError("weekly exercise requires raw_name or exercise_code")
        return self

    @property
    def resolved_name(self) -> str:
        for candidate in (
            self.raw_name,
            self.name,
            self.exercise,
            self.exercise_code,
        ):
            if candidate is not None and candidate.strip():
                return candidate.strip()
        return ""


class WeeklyLLMDay(BaseModel):
    """Pydantic v2 schema for one day of the LLM-proposed 7-day weekly plan."""

    model_config = ConfigDict(extra="ignore")

    day_of_week: int = Field(ge=1, le=7)
    title: str = Field(min_length=1, max_length=80)
    is_rest: bool = False
    exercises: list[WeeklyLLMExercise] = Field(default_factory=list, max_length=8)


class WeeklyLLMSynthesis(BaseModel):
    """Strict Pydantic v2 schema for the weekly LLM synthesis JSON payload."""

    model_config = ConfigDict(extra="ignore")

    split_summary: str = Field(min_length=2, max_length=600)
    key_takeaways: list[str] = Field(default_factory=list, max_length=10)
    pitfalls: list[str] = Field(default_factory=list, max_length=10)
    exercise_alignments: list[object] = Field(default_factory=list)
    days: list[WeeklyLLMDay] = Field(min_length=7, max_length=7)

    @model_validator(mode="after")
    def ensure_seven_unique_days(self) -> "WeeklyLLMSynthesis":
        day_numbers = [day.day_of_week for day in self.days]
        if sorted(day_numbers) != [1, 2, 3, 4, 5, 6, 7]:
            raise ValueError("days must cover day_of_week 1..7 exactly once each")
        return self
