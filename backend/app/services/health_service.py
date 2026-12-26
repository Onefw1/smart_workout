from datetime import UTC, datetime

from app.core.config import Settings
from app.repositories.system_repository import SystemRepository
from app.schemas.health import HealthResponse


class HealthService:
    """Application service for system liveness, database check, and LLM mode detection."""

    def __init__(self, system_repo: SystemRepository, settings: Settings) -> None:
        self._system_repo = system_repo
        self._settings = settings

    def get_health(self, now: datetime | None = None) -> HealthResponse:
        db_ok = self._system_repo.ping()
        return HealthResponse(
            status="ok" if db_ok else "degraded",
            app_version=self._settings.app_version,
            database="ok" if db_ok else "error",
            llm_mode=self._settings.llm_mode,
            timestamp=now or datetime.now(UTC),
        )
