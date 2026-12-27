"""Filesystem helpers for persisted composite training recordings."""

from pathlib import Path

from app.core.config import Settings, get_settings

ALLOWED_RECORDING_MIME_TO_EXT: dict[str, str] = {
    "video/webm": "webm",
    "video/mp4": "mp4",
}


def recording_storage_dir(settings: Settings | None = None) -> Path:
    cfg = settings or get_settings()
    return Path(cfg.recording_storage_dir).resolve()


def ensure_recording_storage_dir(settings: Settings | None = None) -> Path:
    base = recording_storage_dir(settings)
    base.mkdir(parents=True, exist_ok=True)
    return base


def build_recording_filename(session_id: int, mime_type: str) -> str:
    ext = ALLOWED_RECORDING_MIME_TO_EXT[mime_type]
    return f"session_{session_id}.{ext}"


def resolve_recording_path(relative_name: str, settings: Settings | None = None) -> Path:
    base = recording_storage_dir(settings)
    candidate = (base / relative_name).resolve()
    if candidate.parent != base:
        raise ValueError("Invalid recording path outside storage directory")
    return candidate


def delete_recording_file(relative_name: str | None, settings: Settings | None = None) -> None:
    """Best-effort removal of a persisted recording file confined to storage dir."""
    if not relative_name:
        return
    try:
        target = resolve_recording_path(relative_name, settings)
    except ValueError:
        return
    try:
        target.unlink(missing_ok=True)
    except OSError:
        return
