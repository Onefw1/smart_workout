from fastapi import APIRouter, Depends, Path, Query

from app.schemas.enums import PersonaKey
from app.schemas.plans import (
    PlanAdaptRequest,
    PlanAdaptResponse,
    PlanRevisionAdoptResponse,
    PlanRevisionDiscardResponse,
    WeeklyPlanResponse,
)
from app.schemas.sandbox import PersonaActionRequest
from app.services.dependencies import get_plan_orchestrator_service
from app.services.plan_orchestrator import PlanOrchestratorService

router = APIRouter(prefix="/api/v1/plans", tags=["Plans"])


@router.post(
    "/adapt",
    response_model=PlanAdaptResponse,
    operation_id="adaptWorkoutPlan",
)
async def adapt_workout_plan(
    payload: PlanAdaptRequest,
    service: PlanOrchestratorService = Depends(get_plan_orchestrator_service),
) -> PlanAdaptResponse:
    return await service.adapt_plan(payload)


@router.post(
    "/revisions/{revision_id}/adopt",
    response_model=PlanRevisionAdoptResponse,
    operation_id="adoptPlanRevision",
)
def adopt_plan_revision(
    payload: PersonaActionRequest,
    revision_id: int = Path(ge=1),
    service: PlanOrchestratorService = Depends(get_plan_orchestrator_service),
) -> PlanRevisionAdoptResponse:
    return service.adopt_revision(
        revision_id=revision_id,
        persona_key=payload.persona_key,
    )


@router.post(
    "/revisions/{revision_id}/discard",
    response_model=PlanRevisionDiscardResponse,
    operation_id="discardPlanRevision",
)
def discard_plan_revision(
    payload: PersonaActionRequest,
    revision_id: int = Path(ge=1),
    service: PlanOrchestratorService = Depends(get_plan_orchestrator_service),
) -> PlanRevisionDiscardResponse:
    return service.discard_revision(
        revision_id=revision_id,
        persona_key=payload.persona_key,
    )


@router.get(
    "/weekly",
    response_model=WeeklyPlanResponse,
    operation_id="getWeeklyPlan",
)
def get_weekly_plan(
    persona_key: PersonaKey | None = Query(default=None),
    service: PlanOrchestratorService = Depends(get_plan_orchestrator_service),
) -> WeeklyPlanResponse:
    return service.get_weekly_plan(persona_key=persona_key)
