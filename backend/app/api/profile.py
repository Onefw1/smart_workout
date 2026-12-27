from fastapi import APIRouter, Depends, Query

from app.schemas.enums import PersonaKey
from app.schemas.profile import UserProfileResponse, UserProfileUpdateRequest
from app.services.dependencies import get_profile_service
from app.services.profile_service import ProfileService

router = APIRouter(prefix="/api/v1", tags=["Profile"])


@router.get(
    "/profile",
    response_model=UserProfileResponse,
    operation_id="getUserProfile",
)
def get_user_profile(
    persona_key: PersonaKey | None = Query(default=None),
    service: ProfileService = Depends(get_profile_service),
) -> UserProfileResponse:
    return service.get_profile(persona_key=persona_key)


@router.put(
    "/profile",
    response_model=UserProfileResponse,
    operation_id="updateUserProfile",
)
def update_user_profile(
    payload: UserProfileUpdateRequest,
    service: ProfileService = Depends(get_profile_service),
) -> UserProfileResponse:
    return service.update_profile(payload)
