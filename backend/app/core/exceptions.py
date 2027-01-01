from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.schemas.common import ErrorDetail, ErrorResponse
from app.schemas.enums import ErrorCode


class AppError(Exception):
    """Domain/application error serialized into ErrorResponse envelope."""

    def __init__(
        self,
        *,
        code: ErrorCode,
        message: str,
        status_code: int,
        details: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code
        self.details = details or {}


class InvalidPersonaError(AppError):
    def __init__(self, persona_key: str) -> None:
        super().__init__(
            code=ErrorCode.INVALID_PERSONA,
            message="未找到指定的演示沙盒角色",
            status_code=status.HTTP_404_NOT_FOUND,
            details={"persona_key": persona_key},
        )


class ResourceNotFoundError(AppError):
    def __init__(self, message: str, details: dict[str, Any] | None = None) -> None:
        super().__init__(
            code=ErrorCode.RESOURCE_NOT_FOUND,
            message=message,
            status_code=status.HTTP_404_NOT_FOUND,
            details=details,
        )


class RevisionStateConflictError(AppError):
    def __init__(self, revision_id: int, current_status: str) -> None:
        super().__init__(
            code=ErrorCode.REVISION_STATE_CONFLICT,
            message="该课表调优草案已处理，不可重复采纳或修改",
            status_code=status.HTTP_409_CONFLICT,
            details={
                "revision_id": revision_id,
                "current_status": current_status,
            },
        )


class SandboxResetFailedError(AppError):
    def __init__(self, persona_key: str, reason: str) -> None:
        super().__init__(
            code=ErrorCode.SANDBOX_RESET_FAILED,
            message="沙盒角色数据重置失败",
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            details={"persona_key": persona_key, "reason": reason},
        )


class SnapshotLimitExceededError(AppError):
    def __init__(self, message: str, details: dict[str, Any] | None = None) -> None:
        super().__init__(
            code=ErrorCode.SNAPSHOT_LIMIT_EXCEEDED,
            message=message,
            status_code=422,
            details=details,
        )


class RecordingLimitExceededError(AppError):
    def __init__(self, message: str, details: dict[str, Any] | None = None) -> None:
        super().__init__(
            code=ErrorCode.RECORDING_LIMIT_EXCEEDED,
            message=message,
            status_code=413,
            details=details,
        )


class UnsupportedExerciseForVisionError(AppError):
    def __init__(self, exercise_code: str) -> None:
        supported = [
            "squat",
            "pushup",
            "bicep_curl",
            "shoulder_press",
            "lunge",
            "glute_bridge",
        ]
        super().__init__(
            code=ErrorCode.UNSUPPORTED_EXERCISE_FOR_VISION,
            message=(
                "实时视觉工作台仅支持 6 类计次动作："
                "squat / pushup / bicep_curl / shoulder_press / lunge / glute_bridge"
            ),
            status_code=422,
            details={"exercise_code": exercise_code, "supported": supported},
        )


def _sanitize_validation_errors(errors: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Converts non-JSON-serializable validator context values (e.g. ValueError) to strings."""
    sanitized: list[dict[str, Any]] = []
    for err in errors:
        item = dict(err)
        ctx = item.get("ctx")
        if isinstance(ctx, dict):
            item["ctx"] = {
                str(key): (
                    value
                    if isinstance(value, (str, int, float, bool, type(None)))
                    else str(value)
                )
                for key, value in ctx.items()
            }
        sanitized.append(item)
    return sanitized


def _generate_request_id() -> str:
    today = datetime.now(UTC).strftime("%Y%m%d")
    return f"req_{today}_{uuid4().hex[:6]}"


def _build_error_json(
    *,
    code: ErrorCode,
    message: str,
    status_code: int,
    details: dict[str, Any] | None = None,
) -> JSONResponse:
    payload = ErrorResponse(
        error=ErrorDetail(
            code=code,
            message=message,
            details=details or {},
            request_id=_generate_request_id(),
        )
    )
    return JSONResponse(status_code=status_code, content=payload.model_dump(mode="json"))


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def handle_app_error(_request: Request, exc: AppError) -> JSONResponse:
        return _build_error_json(
            code=exc.code,
            message=exc.message,
            status_code=exc.status_code,
            details=exc.details,
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(
        request: Request,
        exc: RequestValidationError,
    ) -> JSONResponse:
        errors = _sanitize_validation_errors(exc.errors())
        if request.url.path == "/api/v1/sessions" and request.method.upper() == "POST":
            for err in errors:
                loc = err.get("loc", ())
                if len(loc) >= 2 and loc[0] == "body" and loc[1] == "exercise_code":
                    return _build_error_json(
                        code=ErrorCode.UNSUPPORTED_EXERCISE_FOR_VISION,
                        message=(
                            "实时视觉工作台仅支持 6 类计次动作："
                            "squat / pushup / bicep_curl / shoulder_press / lunge / glute_bridge"
                        ),
                        status_code=422,
                        details={"errors": errors},
                    )
        return _build_error_json(
            code=ErrorCode.VALIDATION_ERROR,
            message="请求参数校验失败",
            status_code=422,
            details={"errors": errors},
        )

    @app.exception_handler(Exception)
    async def handle_unexpected_error(_request: Request, _exc: Exception) -> JSONResponse:
        return _build_error_json(
            code=ErrorCode.INTERNAL_SERVER_ERROR,
            message="服务端发生未预期错误",
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            details={},
        )
