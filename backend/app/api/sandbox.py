from fastapi import APIRouter, Depends

from app.schemas.sandbox import (
    PersonaActionRequest,
    PersonaListResponse,
    PersonaSwitchResponse,
    SandboxResetResponse,
)
from app.services.dependencies import get_sandbox_service
from app.services.sandbox_service import SandboxService

router = APIRouter(prefix="/api/v1/sandbox", tags=["Sandbox"])


@router.get(
    "/personas",
    response_model=PersonaListResponse,
    operation_id="listSandboxPersonas",
)
def list_sandbox_personas(
    service: SandboxService = Depends(get_sandbox_service),
) -> PersonaListResponse:
    return service.list_personas()


@router.post(
    "/switch",
    response_model=PersonaSwitchResponse,
    operation_id="switchSandboxPersona",
)
def switch_sandbox_persona(
    payload: PersonaActionRequest,
    service: SandboxService = Depends(get_sandbox_service),
) -> PersonaSwitchResponse:
    return service.switch_persona(payload.persona_key)


@router.post(
    "/reset",
    response_model=SandboxResetResponse,
    operation_id="resetSandboxPersona",
)
def reset_sandbox_persona(
    payload: PersonaActionRequest,
    service: SandboxService = Depends(get_sandbox_service),
) -> SandboxResetResponse:
    return service.reset_persona(payload.persona_key)
