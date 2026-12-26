from fastapi import Depends
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.repositories.sandbox_repository import SandboxRepository
from app.repositories.session_repository import SessionRepository
from app.repositories.system_repository import SystemRepository
from app.services.health_service import HealthService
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
