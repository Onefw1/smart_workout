from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.enums import (
    ChronicInjuryKey,
    EquipmentKey,
    FitnessLevel,
    PersonaKey,
    PrimaryGoal,
    ProfileGender,
    StateConstraintKey,
)

BmiCategory = Literal["偏瘦", "正常", "超重", "肥胖"]


class UserProfileResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    persona_key: PersonaKey
    display_name: str = Field(min_length=1, max_length=64)
    avatar_data: str | None
    gender: ProfileGender
    age: int = Field(ge=14, le=85)
    height_cm: float = Field(ge=120.0, le=230.0)
    weight_kg: float = Field(ge=30.0, le=200.0)
    bmi: float = Field(ge=10.0, le=80.0)
    bmi_category: BmiCategory
    fitness_level: FitnessLevel
    primary_goal: PrimaryGoal
    custom_goal_note: str | None = Field(..., max_length=300)
    weekly_training_days: int = Field(ge=2, le=6)
    session_duration_min: int = Field(ge=15, le=90)
    available_equipment: list[EquipmentKey] = Field(min_length=1)
    chronic_injuries: list[ChronicInjuryKey]
    derived_constraints: list[StateConstraintKey]
    search_provider_configured: bool
    updated_at: datetime


class UserProfileUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    persona_key: PersonaKey | None = None
    display_name: str = Field(min_length=1, max_length=64)
    avatar_data: str | None = None
    gender: ProfileGender
    age: int = Field(ge=14, le=85)
    height_cm: float = Field(ge=120.0, le=230.0)
    weight_kg: float = Field(ge=30.0, le=200.0)
    fitness_level: FitnessLevel
    primary_goal: PrimaryGoal
    custom_goal_note: str | None = Field(default=None, max_length=300)
    weekly_training_days: int = Field(ge=2, le=6)
    session_duration_min: int = Field(ge=15, le=90)
    available_equipment: list[EquipmentKey] = Field(min_length=1)
    chronic_injuries: list[ChronicInjuryKey]

    @field_validator("display_name")
    @classmethod
    def validate_display_name_not_blank(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("display_name must not be blank")
        return stripped

    @field_validator("available_equipment")
    @classmethod
    def deduplicate_equipment(cls, value: list[EquipmentKey]) -> list[EquipmentKey]:
        return list(dict.fromkeys(value))

    @field_validator("chronic_injuries")
    @classmethod
    def deduplicate_injuries(cls, value: list[ChronicInjuryKey]) -> list[ChronicInjuryKey]:
        return list(dict.fromkeys(value))
