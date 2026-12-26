from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.enums import PersonaKey, ReadinessLevel


class PersonaProfile(BaseModel):
    model_config = ConfigDict(extra="forbid")

    persona_key: PersonaKey
    display_name: str
    description: str
    fitness_level: str
    is_active: bool
    readiness_score: float = Field(ge=0.0, le=100.0)
    readiness_level: ReadinessLevel
    red_muscle_count: int = Field(ge=0, le=10)


class PersonaListResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    active_persona_key: PersonaKey
    personas: list[PersonaProfile] = Field(min_length=2, max_length=2)


class PersonaActionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    persona_key: PersonaKey


class PersonaSwitchResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    active_persona: PersonaProfile
    switched_at: datetime


class SandboxResetResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    persona_key: PersonaKey
    reset_completed_at: datetime
    elapsed_ms: int = Field(ge=0)
    restored_readiness_score: float = Field(ge=0.0, le=100.0)
    restored_session_count: int = Field(ge=0)
    restored_audit_log_count: int = Field(ge=0)
