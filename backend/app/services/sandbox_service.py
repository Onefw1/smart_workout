from datetime import UTC, datetime
from time import perf_counter

from sqlalchemy.orm import Session

from app.core.exceptions import InvalidPersonaError, SandboxResetFailedError
from app.engines.fatigue import evaluate_muscle_fatigue
from app.models.user import User
from app.repositories.sandbox_repository import SandboxRepository
from app.schemas.enums import PersonaKey, ReadinessLevel
from app.schemas.sandbox import (
    PersonaListResponse,
    PersonaProfile,
    PersonaSwitchResponse,
    SandboxResetResponse,
)
from app.seeds.init_db import reset_persona_seed
from app.services.dashboard_service import orm_logs_to_fatigue_inputs


class SandboxService:
    """Application service for demo sandbox persona listing, switching, and reset."""

    def __init__(self, db: Session, repo: SandboxRepository) -> None:
        self._db = db
        self._repo = repo

    def _summarize_readiness(
        self,
        user_id: int,
        now: datetime,
    ) -> tuple[float, ReadinessLevel, int]:
        """Compute 72h exponential-decay readiness via pure engines/fatigue.py."""
        logs = self._repo.list_recent_fatigue_logs(user_id=user_id, now=now, window_hours=72)
        evaluation = evaluate_muscle_fatigue(orm_logs_to_fatigue_inputs(logs), now=now)
        return (
            evaluation.readiness_score,
            evaluation.readiness_level,
            evaluation.load_72h_summary.red_muscle_count,
        )

    def _to_persona_profile(self, user: User, now: datetime) -> PersonaProfile:
        readiness_score, readiness_level, red_muscle_count = self._summarize_readiness(
            user_id=user.id,
            now=now,
        )
        return PersonaProfile(
            persona_key=PersonaKey(user.persona_key),
            display_name=user.display_name,
            description=user.description,
            fitness_level=user.fitness_level,
            is_active=user.is_active,
            readiness_score=readiness_score,
            readiness_level=readiness_level,
            red_muscle_count=red_muscle_count,
        )

    def list_personas(self, now: datetime | None = None) -> PersonaListResponse:
        ref_now = now or datetime.now(UTC)
        users = self._repo.list_users()
        profiles = [self._to_persona_profile(user, ref_now) for user in users]
        active_profile = next((p for p in profiles if p.is_active), profiles[0])
        return PersonaListResponse(
            active_persona_key=active_profile.persona_key,
            personas=profiles,
        )

    def switch_persona(
        self,
        persona_key: PersonaKey,
        now: datetime | None = None,
    ) -> PersonaSwitchResponse:
        ref_now = now or datetime.now(UTC)
        user = self._repo.set_active_persona(persona_key.value, updated_at=ref_now)
        if user is None:
            raise InvalidPersonaError(persona_key.value)
        self._db.commit()
        self._db.refresh(user)
        return PersonaSwitchResponse(
            active_persona=self._to_persona_profile(user, ref_now),
            switched_at=ref_now,
        )

    def reset_persona(
        self,
        persona_key: PersonaKey,
        now: datetime | None = None,
    ) -> SandboxResetResponse:
        ref_now = now or datetime.now(UTC)
        existing = self._repo.get_user_by_persona_key(persona_key.value)
        if existing is None:
            raise InvalidPersonaError(persona_key.value)

        start = perf_counter()
        try:
            restored_user = reset_persona_seed(self._db, persona_key, now=ref_now)
        except Exception as exc:
            self._db.rollback()
            raise SandboxResetFailedError(persona_key.value, str(exc)) from exc

        elapsed_ms = max(0, int((perf_counter() - start) * 1000))
        readiness_score, _, _ = self._summarize_readiness(
            user_id=restored_user.id,
            now=ref_now,
        )
        session_count = self._repo.count_sessions_for_user(restored_user.id)
        audit_count = self._repo.count_adopted_audit_logs_for_user(restored_user.id)
        return SandboxResetResponse(
            persona_key=persona_key,
            reset_completed_at=ref_now,
            elapsed_ms=elapsed_ms,
            restored_readiness_score=readiness_score,
            restored_session_count=session_count,
            restored_audit_log_count=audit_count,
        )
