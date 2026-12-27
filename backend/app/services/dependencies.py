from fastapi import Depends
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.repositories.analytics_repository import AnalyticsRepository
from app.repositories.dashboard_repository import DashboardRepository
from app.repositories.plan_repository import PlanRepository
from app.repositories.sandbox_repository import SandboxRepository
from app.repositories.session_repository import SessionRepository
from app.repositories.system_repository import SystemRepository
from app.services.analytics_service import AnalyticsService
from app.services.dashboard_service import DashboardService
from app.services.health_service import HealthService
from app.services.llm_client import OpenAICompatibleLLMClient
from app.services.plan_orchestrator import PlanOrchestratorService
from app.services.sandbox_service import SandboxService
from app.services.session_service import SessionService


def get_health_service(db: Session = Depends(get_db)) -> HealthService:
    return HealthService(
        system_repo=SystemRepository(db),
        settings=get_settings(),
    )


def get_sandbox_service(db: Session = Depends(get_db)) -> SandboxService:
    return SandboxService(
        db=db,
        repo=SandboxRepository(db),
    )


def get_session_service(db: Session = Depends(get_db)) -> SessionService:
    return SessionService(
        db=db,
        repo=SessionRepository(db),
    )


def get_dashboard_service(db: Session = Depends(get_db)) -> DashboardService:
    return DashboardService(
        db=db,
        repo=DashboardRepository(db),
    )


def get_llm_client() -> OpenAICompatibleLLMClient:
    return OpenAICompatibleLLMClient(settings=get_settings())


def get_plan_orchestrator_service(
    db: Session = Depends(get_db),
    llm_client: OpenAICompatibleLLMClient = Depends(get_llm_client),
) -> PlanOrchestratorService:
    return PlanOrchestratorService(
        db=db,
        repo=PlanRepository(db),
        llm_client=llm_client,
    )


def get_analytics_service(db: Session = Depends(get_db)) -> AnalyticsService:
    return AnalyticsService(
        db=db,
        repo=AnalyticsRepository(db),
    )
