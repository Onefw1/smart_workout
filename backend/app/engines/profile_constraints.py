"""Pure Python deterministic profile constraints, BMI and avatar validation.

Zero FastAPI, SQLAlchemy, network or implicit-clock dependencies (AGENTS.md §3.2).
"""

from __future__ import annotations

import base64
import binascii
import re
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Protocol

from app.schemas.enums import (
    ChronicInjuryKey,
    EquipmentKey,
    FitnessLevel,
    PrimaryGoal,
    ProfileGender,
    StateConstraintKey,
)
from app.schemas.profile import BmiCategory

AVATAR_MAX_BYTES = 153_600  # 150 KB hard cap

ALLOWED_AVATAR_PRESETS: frozenset[str] = frozenset(
    {
        "preset:emerald_bolt",
        "preset:indigo_pulse",
        "preset:amber_flame",
        "preset:crimson_core",
        "preset:cyan_stride",
        "preset:violet_zen",
    }
)
_DATA_URL_AVATAR_RE = re.compile(r"^data:image/(jpeg|webp|png);base64,([A-Za-z0-9+/=]+)$")

GOAL_DISPLAY_NAMES: dict[PrimaryGoal, str] = {
    PrimaryGoal.FAT_LOSS: "减脂燃脂",
    PrimaryGoal.MUSCLE_GAIN: "增肌塑形",
    PrimaryGoal.POSTURE_CORRECTION: "体态改善",
    PrimaryGoal.CORE_STRENGTH: "核心强化",
    PrimaryGoal.RECOVERY_WELLNESS: "恢复减压",
}


class ProfileConstraintSource(Protocol):
    """Structural protocol accepted by derive_profile_constraints."""

    chronic_injuries: Sequence[ChronicInjuryKey | str]
    available_equipment: Sequence[EquipmentKey | str]


@dataclass(frozen=True)
class UserProfileInput:
    """Framework-free user profile value object consumed by pure weekly planning functions."""

    display_name: str
    gender: ProfileGender
    age: int
    height_cm: float
    weight_kg: float
    fitness_level: FitnessLevel
    primary_goal: PrimaryGoal
    custom_goal_note: str | None
    weekly_training_days: int
    session_duration_min: int
    available_equipment: tuple[EquipmentKey, ...]
    chronic_injuries: tuple[ChronicInjuryKey, ...]


# ---------------------------------------------------------------------------
# 5.1 BMI calculation, long-term constraint derivation & avatar validation
# ---------------------------------------------------------------------------


def classify_bmi_category(bmi: float) -> BmiCategory:
    """Map BMI to Chinese adult body-mass category labels per docs/04 §5.1."""
    if bmi < 18.5:
        return "偏瘦"
    if bmi < 24.0:
        return "正常"
    if bmi < 28.0:
        return "超重"
    return "肥胖"


def compute_bmi(height_cm: float, weight_kg: float) -> tuple[float, BmiCategory]:
    """Compute BMI rounded to 1 decimal place along with its Chinese adult category label."""
    if height_cm <= 0.0:
        raise ValueError("height_cm must be positive")
    if weight_kg <= 0.0:
        raise ValueError("weight_kg must be positive")
    height_m = height_cm / 100.0
    bmi = round(weight_kg / (height_m * height_m), 1)
    return bmi, classify_bmi_category(bmi)


def derive_profile_constraints(profile: ProfileConstraintSource) -> list[StateConstraintKey]:
    """Derive persistent safety constraints from chronic injuries and available equipment."""
    injuries = {ChronicInjuryKey(item) for item in profile.chronic_injuries}
    equipment = {EquipmentKey(item) for item in profile.available_equipment}

    constraints: list[StateConstraintKey] = []
    if ChronicInjuryKey.KNEE in injuries:
        constraints.append(StateConstraintKey.KNEE_DISCOMFORT)
    if ChronicInjuryKey.SHOULDER in injuries:
        constraints.append(StateConstraintKey.SHOULDER_DISCOMFORT)
    if ChronicInjuryKey.LOWER_BACK in injuries:
        constraints.append(StateConstraintKey.LOWER_BACK_TIGHT)
    if (
        EquipmentKey.DUMBBELLS not in equipment
        and EquipmentKey.RESISTANCE_BAND not in equipment
    ):
        constraints.append(StateConstraintKey.NO_EQUIPMENT)
    return constraints


def validate_avatar_data(avatar_data: str | None) -> str | None:
    """Validate avatar against 6 preset:* tokens or <= 150 KB base64 jpeg/webp/png data URL."""
    if avatar_data is None:
        return None

    cleaned = avatar_data.strip()
    if not cleaned:
        raise ValueError("avatar_data must not be an empty string; pass null to clear")

    if cleaned in ALLOWED_AVATAR_PRESETS:
        return cleaned

    if cleaned.startswith("preset:"):
        raise ValueError(f"Unsupported avatar preset: {cleaned}")

    match = _DATA_URL_AVATAR_RE.match(cleaned)
    if match is None:
        raise ValueError(
            "avatar_data must be an allowed preset:* token or a base64 data URL "
            "with MIME type image/jpeg, image/webp, or image/png"
        )

    b64_payload = match.group(2)
    try:
        decoded = base64.b64decode(b64_payload, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise ValueError("avatar_data contains invalid base64 payload") from exc

    if len(decoded) == 0:
        raise ValueError("avatar_data decoded image payload must not be empty")
    if len(decoded) > AVATAR_MAX_BYTES:
        raise ValueError(
            f"avatar_data decoded size ({len(decoded)} bytes) exceeds "
            f"150 KB limit ({AVATAR_MAX_BYTES} bytes)"
        )
    return cleaned
