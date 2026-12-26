from fastapi import APIRouter, Depends

from app.schemas.health import HealthResponse
from app.services.dependencies import get_health_service
from app.services.health_service import HealthService

router = APIRouter(tags=["System"])


@router.get("/health", response_model=HealthResponse, operation_id="getHealth")
def get_health(service: HealthService = Depends(get_health_service)) -> HealthResponse:
    return service.get_health()
