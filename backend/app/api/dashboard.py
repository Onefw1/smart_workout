from fastapi import APIRouter, Depends, Query

from app.schemas.dashboard import DashboardOverviewResponse, FatigueHeatmapResponse
from app.schemas.enums import PersonaKey
from app.services.dashboard_service import DashboardService
from app.services.dependencies import get_dashboard_service

router = APIRouter(prefix="/api/v1/dashboard", tags=["Dashboard"])


@router.get(
    "/overview",
    response_model=DashboardOverviewResponse,
    operation_id="getDashboardOverview",
)
def get_dashboard_overview(
    persona_key: PersonaKey | None = Query(default=None),
    service: DashboardService = Depends(get_dashboard_service),
) -> DashboardOverviewResponse:
    return service.get_overview(persona_key=persona_key)


@router.get(
    "/fatigue-heatmap",
    response_model=FatigueHeatmapResponse,
    operation_id="getFatigueHeatmap",
)
def get_fatigue_heatmap(
    persona_key: PersonaKey | None = Query(default=None),
    offset_hours: int = Query(default=0, ge=0, le=72),
    preview_today_plan: bool = Query(default=False),
    service: DashboardService = Depends(get_dashboard_service),
) -> FatigueHeatmapResponse:
    return service.get_fatigue_heatmap(
        persona_key=persona_key,
        offset_hours=offset_hours,
        preview_today_plan=preview_today_plan,
    )
