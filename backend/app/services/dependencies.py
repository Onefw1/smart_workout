from fastapi import Depends
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.repositories.analytics_repository import AnalyticsRepository
from app.repositories.dashboard_repository import DashboardRepository
from app.repositories.plan_repository import PlanRepository
from app.repositories.profile_repository import ProfileRepository
from app.repositories.sandbox_repository import SandboxRepository
from app.repositories.session_repository import SessionRepository
from app.repositories.system_repository import SystemRepository
from app.repositories.weekly_proposal_repository import WeeklyProposalRepository
from app.services.analytics_service import AnalyticsService
from app.services.coach_service import CoachService
from app.services.dashboard_service import DashboardService
from app.services.health_service import HealthService
from app.services.llm_client import OpenAICompatibleLLMClient
from app.services.plan_orchestrator import PlanOrchestratorService
from app.services.profile_service import ProfileService
from app.services.sandbox_service import SandboxService
from app.services.session_service import SessionService
from app.services.weekly_plan_service import WeeklyPlanService
from app.services.xhs_collector import XhsCollector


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

def get_xhs_collector(settings: Settings = Depends(get_settings)) -> XhsCollector:
    return XhsCollector(settings=settings)


def get_profile_service(
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> ProfileService:
    return ProfileService(
        db=db,
        repo=ProfileRepository(db),
        settings=settings,
    )


def get_weekly_plan_service(
    db: Session = Depends(get_db),
    llm_client: OpenAICompatibleLLMClient = Depends(get_llm_client),
    collector: XhsCollector = Depends(get_xhs_collector),
    settings: Settings = Depends(get_settings),
) -> WeeklyPlanService:
    return WeeklyPlanService(
        db=db,
        repo=WeeklyProposalRepository(db),
        llm_client=llm_client,
        collector=collector,
        settings=settings,
    )


def get_coach_service(
    db: Session = Depends(get_db),
    llm_client: OpenAICompatibleLLMClient = Depends(get_llm_client),
    plan_orchestrator: PlanOrchestratorService = Depends(get_plan_orchestrator_service),
) -> CoachService:
    return CoachService(
        db=db,
        dashboard_repo=DashboardRepository(db),
        session_repo=SessionRepository(db),
        analytics_repo=AnalyticsRepository(db),
        profile_repo=ProfileRepository(db),
        plan_orchestrator=plan_orchestrator,
        llm_client=llm_client,
    )
