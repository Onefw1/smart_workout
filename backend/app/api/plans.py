from fastapi import APIRouter, Depends, Path, Query

from app.schemas.enums import PersonaKey
from app.schemas.plans import (
    PlanAdaptRequest,
    PlanAdaptResponse,
    PlanRevisionAdoptResponse,
    PlanRevisionDiscardResponse,
    WeeklyPlanGenerateRequest,
    WeeklyPlanGenerateResponse,
    WeeklyPlanProposalAdoptResponse,
    WeeklyPlanProposalDiscardResponse,
    WeeklyPlanResponse,
)
from app.schemas.sandbox import PersonaActionRequest
from app.services.dependencies import (
    get_plan_orchestrator_service,
    get_weekly_plan_service,
)
from app.services.plan_orchestrator import PlanOrchestratorService
from app.services.weekly_plan_service import WeeklyPlanService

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

@router.post(
    "/generate-weekly",
    response_model=WeeklyPlanGenerateResponse,
    operation_id="generateWeeklyPlan",
)
async def generate_weekly_plan(
    payload: WeeklyPlanGenerateRequest,
    service: WeeklyPlanService = Depends(get_weekly_plan_service),
) -> WeeklyPlanGenerateResponse:
    return await service.generate_weekly_plan(payload)


@router.post(
    "/weekly-proposals/{proposal_id}/adopt",
    response_model=WeeklyPlanProposalAdoptResponse,
    operation_id="adoptWeeklyPlanProposal",
)
def adopt_weekly_plan_proposal(
    payload: PersonaActionRequest,
    proposal_id: int = Path(ge=1),
    service: WeeklyPlanService = Depends(get_weekly_plan_service),
) -> WeeklyPlanProposalAdoptResponse:
    return service.adopt_weekly_proposal(
        proposal_id=proposal_id,
        persona_key=payload.persona_key,
    )


@router.post(
    "/weekly-proposals/{proposal_id}/discard",
    response_model=WeeklyPlanProposalDiscardResponse,
    operation_id="discardWeeklyPlanProposal",
)
def discard_weekly_plan_proposal(
    payload: PersonaActionRequest,
    proposal_id: int = Path(ge=1),
    service: WeeklyPlanService = Depends(get_weekly_plan_service),
) -> WeeklyPlanProposalDiscardResponse:
    return service.discard_weekly_proposal(
        proposal_id=proposal_id,
        persona_key=payload.persona_key,
    )
