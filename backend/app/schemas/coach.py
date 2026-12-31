"""Pydantic v2 contracts for FR-16 Coach Copilot chat API and LLM output validation."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.enums import (
    CoachCitationKind,
    CoachIntent,
    FallbackReason,
    OrchestrationSource,
    PersonaKey,
    StateConstraintKey,
)
from app.schemas.plans import PlanAdaptResponse

MESSAGE_MAX_LENGTH = 500
HISTORY_MAX_TURNS = 20


class CoachHistoryTurn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=1000)


class CoachChatRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    persona_key: PersonaKey
    message: str = Field(min_length=1, max_length=MESSAGE_MAX_LENGTH)
    history: list[CoachHistoryTurn] = Field(default_factory=list, max_length=HISTORY_MAX_TURNS)
    current_route: str | None = Field(default=None, max_length=120)

    @field_validator("message", mode="before")
    @classmethod
    def strip_message(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip()
        return value


class CoachEvidenceCitation(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: CoachCitationKind
    label: str = Field(min_length=1, max_length=64)
    value: str = Field(min_length=1, max_length=200)
    target_route: str = Field(min_length=1, max_length=120)
    target_session_id: int | None = Field(default=None, ge=1)


class CoachAdaptSuggestion(BaseModel):
    model_config = ConfigDict(extra="forbid")

    detected_constraints: list[StateConstraintKey]
    custom_note: str = Field(min_length=1, max_length=200)
    proposal: PlanAdaptResponse | None = None


class CoachChatResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    persona_key: PersonaKey
    reply: str = Field(min_length=1)
    intent: CoachIntent
    orchestration_source: OrchestrationSource
    fallback_reason: FallbackReason | None
    latency_ms: int = Field(ge=0)
    citations: list[CoachEvidenceCitation]
    suggested_adapt: CoachAdaptSuggestion | None
    follow_up_prompts: list[str] = Field(min_length=2, max_length=3)


class LLMCoachReply(BaseModel):
    """Strict Pydantic v2 schema for the Coach Copilot LLM JSON content."""

    model_config = ConfigDict(extra="forbid")

    reply: str = Field(min_length=8, max_length=1200)
    follow_up_prompts: list[str] = Field(min_length=2, max_length=3)

    @field_validator("reply")
    @classmethod
    def normalize_reply(cls, value: str) -> str:
        stripped = value.strip()
        if len(stripped) < 8:
            raise ValueError("reply is too short")
        return stripped

    @field_validator("follow_up_prompts")
    @classmethod
    def normalize_follow_ups(cls, prompts: list[str]) -> list[str]:
        cleaned: list[str] = []
        for prompt in prompts:
            stripped = prompt.strip()
            if not stripped:
                raise ValueError("follow_up_prompts must not contain blank items")
            if len(stripped) > 60:
                raise ValueError("follow_up_prompts items must be at most 60 characters")
            cleaned.append(stripped)
        if len(cleaned) < 2:
            raise ValueError("follow_up_prompts must contain at least 2 items")
        return cleaned
