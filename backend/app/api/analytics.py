from fastapi import APIRouter, Depends, Query

from app.schemas.analytics import AuditLogListResponse
from app.schemas.enums import PersonaKey
from app.services.dependencies import get_plan_orchestrator_service
from app.services.plan_orchestrator import PlanOrchestratorService

router = APIRouter(prefix="/api/v1/analytics", tags=["Analytics"])


@router.get(
    "/audit-logs",
    response_model=AuditLogListResponse,
    operation_id="getPlanAuditLogs",
)
def get_plan_audit_logs(
    persona_key: PersonaKey | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=50),
    service: PlanOrchestratorService = Depends(get_plan_orchestrator_service),
) -> AuditLogListResponse:
    return service.list_audit_logs(persona_key=persona_key, limit=limit)
