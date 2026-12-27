from fastapi import APIRouter, Depends, Path, Query, Request, status
from fastapi.responses import FileResponse

from app.schemas.enums import PersonaKey
from app.schemas.sessions import (
    SessionCreateRequest,
    SessionListResponse,
    SessionReviewDetail,
)
from app.services.dependencies import get_session_service
from app.services.session_service import SessionService

router = APIRouter(prefix="/api/v1/sessions", tags=["Sessions"])


@router.get(
    "",
    response_model=SessionListResponse,
    operation_id="listTrainingSessions",
)
def list_training_sessions(
    persona_key: PersonaKey | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=50),
    service: SessionService = Depends(get_session_service),
) -> SessionListResponse:
    return service.list_sessions(persona_key=persona_key, limit=limit)


@router.post(
    "",
    response_model=SessionReviewDetail,
    status_code=status.HTTP_201_CREATED,
    operation_id="createTrainingSession",
)
def create_training_session(
    payload: SessionCreateRequest,
    service: SessionService = Depends(get_session_service),
) -> SessionReviewDetail:
    return service.create_session(payload)


@router.get(
    "/{session_id}",
    response_model=SessionReviewDetail,
    operation_id="getSessionReviewDetail",
)
def get_session_review_detail(
    session_id: int = Path(ge=1),
    persona_key: PersonaKey | None = Query(default=None),
    service: SessionService = Depends(get_session_service),
) -> SessionReviewDetail:
    return service.get_session_detail(session_id=session_id, persona_key=persona_key)


@router.post(
    "/{session_id}/recording",
    response_model=SessionReviewDetail,
    operation_id="uploadSessionRecording",
)
async def upload_session_recording(
    request: Request,
    session_id: int = Path(ge=1),
    duration_ms: int = Query(ge=100, le=600_000),
    persona_key: PersonaKey | None = Query(default=None),
    service: SessionService = Depends(get_session_service),
) -> SessionReviewDetail:
    return await service.save_session_recording(
        session_id=session_id,
        persona_key=persona_key,
        content_type=request.headers.get("content-type", ""),
        duration_ms=duration_ms,
        chunks=request.stream(),
    )


@router.get(
    "/{session_id}/recording",
    operation_id="getSessionRecording",
    response_class=FileResponse,
)
def get_session_recording(
    session_id: int = Path(ge=1),
    persona_key: PersonaKey | None = Query(default=None),
    service: SessionService = Depends(get_session_service),
) -> FileResponse:
    file_path, media_type = service.get_session_recording_path(
        session_id=session_id,
        persona_key=persona_key,
    )
    return FileResponse(
        path=file_path,
        media_type=media_type,
        filename=file_path.name,
        content_disposition_type="inline",
    )
