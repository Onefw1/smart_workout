"""Application service for personal profile CRUD, BMI & derived long-term constraints."""

from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.exceptions import AppError, InvalidPersonaError, ResourceNotFoundError
from app.engines.weekly_planner import (
    compute_bmi,
    derive_profile_constraints,
    validate_avatar_data,
)
from app.models.user import User
from app.repositories.profile_repository import ProfileRepository
from app.schemas.enums import (
    ChronicInjuryKey,
    EquipmentKey,
    ErrorCode,
    FitnessLevel,
    PersonaKey,
    PrimaryGoal,
    ProfileGender,
)
from app.schemas.profile import UserProfileResponse, UserProfileUpdateRequest


def _ensure_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


class ProfileService:
    """Owns profile reads/updates while delegating pure calculations to engines."""

    def __init__(
        self,
        db: Session,
        repo: ProfileRepository,
        settings: Settings,
    ) -> None:
        self._db = db
        self._repo = repo
        self._settings = settings

    def _resolve_user(self, persona_key: PersonaKey | None) -> User:
        if persona_key is not None:
            user = self._repo.get_user_by_persona_key(persona_key.value)
            if user is None:
                raise InvalidPersonaError(persona_key.value)
            return user
        active_user = self._repo.get_active_user()
        if active_user is None:
            raise ResourceNotFoundError("当前未找到激活的演示沙盒角色")
        return active_user

    def _to_response(self, user: User) -> UserProfileResponse:
        bmi, bmi_category = compute_bmi(float(user.height_cm), float(user.weight_kg))
        derived = derive_profile_constraints(user)
        return UserProfileResponse(
            persona_key=PersonaKey(user.persona_key),
            display_name=user.display_name,
            avatar_data=user.avatar_data,
            gender=ProfileGender(user.gender),
            age=int(user.age),
            height_cm=float(user.height_cm),
            weight_kg=float(user.weight_kg),
            bmi=bmi,
            bmi_category=bmi_category,
            fitness_level=FitnessLevel(user.fitness_level),
            primary_goal=PrimaryGoal(user.primary_goal),
            custom_goal_note=user.custom_goal_note,
            weekly_training_days=int(user.weekly_training_days),
            session_duration_min=int(user.session_duration_min),
            available_equipment=[EquipmentKey(item) for item in user.available_equipment],
            chronic_injuries=[ChronicInjuryKey(item) for item in user.chronic_injuries],
            derived_constraints=derived,
            search_provider_configured=self._settings.search_provider_configured,
            updated_at=_ensure_utc(user.updated_at),
        )

    def get_profile(self, *, persona_key: PersonaKey | None = None) -> UserProfileResponse:
        user = self._resolve_user(persona_key)
        return self._to_response(user)

    def update_profile(
        self,
        payload: UserProfileUpdateRequest,
        *,
        now: datetime | None = None,
    ) -> UserProfileResponse:
        ref_now = now or datetime.now(UTC)
        if ref_now.tzinfo is None:
            ref_now = ref_now.replace(tzinfo=UTC)
        user = self._resolve_user(payload.persona_key)

        try:
            validated_avatar = validate_avatar_data(payload.avatar_data)
        except ValueError as exc:
            raise AppError(
                code=ErrorCode.VALIDATION_ERROR,
                message="个人画像参数校验失败",
                status_code=422,
                details={"field": "avatar_data", "reason": str(exc)},
            ) from exc

        custom_note = payload.custom_goal_note
        if custom_note is not None:
            stripped_note = custom_note.strip()
            custom_note = stripped_note or None

        self._repo.update_user_profile(
            user,
            display_name=payload.display_name,
            avatar_data=validated_avatar,
            gender=payload.gender.value,
            age=int(payload.age),
            height_cm=float(payload.height_cm),
            weight_kg=float(payload.weight_kg),
            fitness_level=payload.fitness_level.value,
            primary_goal=payload.primary_goal.value,
            custom_goal_note=custom_note,
            weekly_training_days=int(payload.weekly_training_days),
            session_duration_min=int(payload.session_duration_min),
            available_equipment=[item.value for item in payload.available_equipment],
            chronic_injuries=[item.value for item in payload.chronic_injuries],
            updated_at=ref_now,
        )
        self._db.commit()
        self._db.refresh(user)
        return self._to_response(user)


__all__ = ["ProfileService"]
