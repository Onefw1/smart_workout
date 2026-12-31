from fastapi import APIRouter, Depends

from app.schemas.coach import CoachChatRequest, CoachChatResponse
from app.services.coach_service import CoachService
from app.services.dependencies import get_coach_service

router = APIRouter(prefix="/api/v1/coach", tags=["Coach"])


@router.post(
    "/chat",
    response_model=CoachChatResponse,
    operation_id="chatWithCoach",
)
async def chat_with_coach(
    payload: CoachChatRequest,
    service: CoachService = Depends(get_coach_service),
) -> CoachChatResponse:
    return await service.chat(payload)
