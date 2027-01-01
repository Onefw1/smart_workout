from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.schemas.enums import (
    FormErrorCode,
    InflectionReason,
    InputSource,
    PersonaKey,
    VisionExerciseCode,
)


class AngleDeviation(BaseModel):
    model_config = ConfigDict(extra="forbid")

    metric_key: str
    joint_name: str
    measured_deg: float
    target_range: str
    delta_deg: float
    unit: Literal["deg", "ratio", "ms"]
    is_error: bool


class RepMetricInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    rep_index: int = Field(ge=1)
    quality_score: float = Field(ge=0.0, le=100.0)
    duration_ms: int = Field(ge=100, le=60000)
    eccentric_ms: int = Field(ge=0, le=30000)
    min_primary_angle_deg: float = Field(ge=0.0, le=180.0)
    max_trunk_lean_deg: float | None = Field(default=None, ge=0.0, le=180.0)
    min_body_line_angle_deg: float | None = Field(default=None, ge=0.0, le=180.0)
    min_knee_ankle_ratio: float | None = Field(default=None, ge=0.0, le=5.0)
    error_codes: list[FormErrorCode]
    angle_deviations: list[AngleDeviation]
    snapshot_data_url: str | None = None
    start_offset_ms: int | None = Field(default=None, ge=0)
    end_offset_ms: int | None = Field(default=None, ge=0)

    @model_validator(mode="after")
    def validate_timing_offsets(self) -> "RepMetricInput":
        if (
            self.start_offset_ms is not None
            and self.end_offset_ms is not None
            and self.end_offset_ms < self.start_offset_ms
        ):
            raise ValueError("end_offset_ms 必须大于或等于 start_offset_ms")
        return self


class SessionCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    persona_key: PersonaKey
    workout_plan_id: int | None = Field(default=None, ge=1)
    exercise_code: VisionExerciseCode
    input_source: InputSource
    started_at: datetime
    ended_at: datetime
    total_duration_ms: int = Field(ge=500)
    rpe_score: int | None = Field(default=None, ge=1, le=10)
    reps: list[RepMetricInput] = Field(min_length=1, max_length=200)


class RepErrorExplanation(BaseModel):
    model_config = ConfigDict(extra="forbid")

    error_code: FormErrorCode
    label: str
    biomechanics_cause: str
    correction_cue: str


class RepMetricDetail(BaseModel):
    model_config = ConfigDict(extra="forbid")

    rep_index: int = Field(ge=1)
    quality_score: float = Field(ge=0.0, le=100.0)
    duration_ms: int = Field(ge=1)
    duration_sec: float = Field(ge=0.0)
    eccentric_ms: int = Field(ge=0)
    min_primary_angle_deg: float
    max_trunk_lean_deg: float | None
    min_body_line_angle_deg: float | None
    min_knee_ankle_ratio: float | None
    error_codes: list[FormErrorCode]
    error_explanations: list[RepErrorExplanation]
    angle_deviations: list[AngleDeviation]
    is_anomalous: bool
    is_inflection_point: bool
    has_snapshot: bool
    snapshot_data_url: str | None
    snapshot_path: str | None
    snapshot_size_bytes: int | None = Field(default=None, ge=1, le=153600)
    start_offset_ms: int | None = Field(default=None, ge=0)
    end_offset_ms: int | None = Field(default=None, ge=0)


class SessionSummaryItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    session_id: int = Field(ge=1)
    exercise_code: VisionExerciseCode
    exercise_name: str
    input_source: InputSource
    ended_at: datetime
    valid_reps: int = Field(ge=1)
    overall_score: float = Field(ge=0.0, le=100.0)
    total_duration_ms: int = Field(ge=1)
    inflection_rep_index: int | None
    anomaly_count: int = Field(ge=0)
    snapshot_count: int = Field(ge=0, le=5)
    rpe_score: int | None = Field(default=None, ge=1, le=10)
    rpe_calibration_factor: float = Field(ge=0.70, le=1.25)


class SessionListResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    persona_key: PersonaKey
    total: int = Field(ge=0)
    items: list[SessionSummaryItem]


class SessionReviewDetail(BaseModel):
    model_config = ConfigDict(extra="forbid")

    session_id: int = Field(ge=1)
    persona_key: PersonaKey
    workout_plan_id: int | None
    exercise_code: VisionExerciseCode
    exercise_name: str
    input_source: InputSource
    started_at: datetime
    ended_at: datetime
    total_duration_ms: int = Field(ge=1)
    valid_reps: int = Field(ge=1)
    overall_score: float = Field(ge=0.0, le=100.0)
    baseline_score: float = Field(ge=0.0, le=100.0)
    baseline_duration_ms: float = Field(ge=0.0)
    inflection_rep_index: int | None
    inflection_reason: InflectionReason | None
    inflection_message: str
    session_load_score: float = Field(ge=0.0)
    rpe_score: int | None = Field(default=None, ge=1, le=10)
    rpe_calibration_factor: float = Field(ge=0.70, le=1.25)
    error_summary: dict[str, int]
    weakness_summary: str
    next_set_advice: str
    reps: list[RepMetricDetail] = Field(min_length=1)
    has_recording: bool
    recording_mime_type: Literal["video/webm", "video/mp4"] | None
    recording_size_bytes: int | None = Field(default=None, ge=1, le=67_108_864)
    recording_duration_ms: int | None = Field(default=None, ge=1, le=600_000)
