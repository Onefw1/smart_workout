from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.core.config import get_settings
from tests.integration.test_sessions_api import _build_squat_rep


def _create_camera_session(client: TestClient) -> int:
    ended_at = datetime.now(UTC) - timedelta(seconds=1)
    started_at = ended_at - timedelta(seconds=12)
    resp = client.post(
        "/api/v1/sessions",
        json={
            "persona_key": "normal_trainee",
            "workout_plan_id": None,
            "exercise_code": "squat",
            "input_source": "camera",
            "started_at": started_at.isoformat(),
            "ended_at": ended_at.isoformat(),
            "total_duration_ms": 12000,
            "rpe_score": 6,
            "reps": [_build_squat_rep(1), _build_squat_rep(2)],
        },
    )
    assert resp.status_code == 201
    return int(resp.json()["session_id"])


def _request_upload(
    client: TestClient,
    session_id: int,
    *,
    body: bytes,
    content_type: str = "video/webm",
    duration_ms: int | None = 4200,
    persona_key: str | None = "normal_trainee",
) -> Any:
    params: dict[str, Any] = {}
    if duration_ms is not None:
        params["duration_ms"] = duration_ms
    if persona_key is not None:
        params["persona_key"] = persona_key
    return client.post(
        f"/api/v1/sessions/{session_id}/recording",
        params=params,
        content=body,
        headers={"Content-Type": content_type},
    )


def test_session_recording_upload_playback_and_sandbox_reset_cleanup(
    api_client: TestClient,
    tmp_path: Path,
) -> None:
    """AC-05-7: persist composite recording, stream it back, replace old ext, clean on reset."""
    session_id = _create_camera_session(api_client)
    recordings_dir = tmp_path / "recordings"

    # Session detail before upload exposes explicit absent-recording fields.
    before = api_client.get(
        f"/api/v1/sessions/{session_id}", params={"persona_key": "normal_trainee"}
    )
    assert before.status_code == 200
    before_body = before.json()
    assert before_body["has_recording"] is False
    assert before_body["recording_mime_type"] is None
    assert before_body["recording_size_bytes"] is None
    assert before_body["recording_duration_ms"] is None

    # Missing recording stream returns 404.
    missing_stream = api_client.get(
        f"/api/v1/sessions/{session_id}/recording",
        params={"persona_key": "normal_trainee"},
    )
    assert missing_stream.status_code == 404
    assert missing_stream.json()["error"]["code"] == "RESOURCE_NOT_FOUND"

    webm_bytes = b"\x1aE\xdf\xa3" + b"smart-workout-webm-payload" * 40
    upload = _request_upload(
        api_client,
        session_id,
        body=webm_bytes,
        content_type="video/webm",
        duration_ms=4200,
    )
    assert upload.status_code == 200
    uploaded = upload.json()
    assert uploaded["session_id"] == session_id
    assert uploaded["has_recording"] is True
    assert uploaded["recording_mime_type"] == "video/webm"
    assert uploaded["recording_size_bytes"] == len(webm_bytes)
    assert uploaded["recording_duration_ms"] == 4200

    webm_file = recordings_dir / f"session_{session_id}.webm"
    assert webm_file.is_file()
    assert webm_file.read_bytes() == webm_bytes

    # Stream playback returns identical bytes with inline video content-type and range support.
    stream = api_client.get(
        f"/api/v1/sessions/{session_id}/recording",
        params={"persona_key": "normal_trainee"},
    )
    assert stream.status_code == 200
    assert stream.content == webm_bytes
    assert stream.headers["content-type"].startswith("video/webm")
    assert "inline" in stream.headers.get("content-disposition", "")

    ranged = api_client.get(
        f"/api/v1/sessions/{session_id}/recording",
        params={"persona_key": "normal_trainee"},
        headers={"Range": "bytes=0-9"},
    )
    assert ranged.status_code == 206
    assert ranged.content == webm_bytes[:10]

    # Cross-persona access is isolated.
    cross_persona = api_client.get(
        f"/api/v1/sessions/{session_id}/recording",
        params={"persona_key": "overtrained_alert"},
    )
    assert cross_persona.status_code == 404

    # Re-uploading as MP4 replaces the metadata and removes the previous WebM file.
    mp4_bytes = b"\x00\x00\x00\x18ftypmp42" + b"mp4-payload" * 30
    reupload = _request_upload(
        api_client,
        session_id,
        body=mp4_bytes,
        content_type="video/mp4",
        duration_ms=3900,
    )
    assert reupload.status_code == 200
    replaced = reupload.json()
    assert replaced["recording_mime_type"] == "video/mp4"
    assert replaced["recording_size_bytes"] == len(mp4_bytes)
    assert replaced["recording_duration_ms"] == 3900
    assert not webm_file.exists()
    assert (recordings_dir / f"session_{session_id}.mp4").read_bytes() == mp4_bytes

    # Uploading to a non-existent session returns 404.
    not_found = _request_upload(
        api_client,
        999_999,
        body=b"abc",
        content_type="video/webm",
    )
    assert not_found.status_code == 404

    # Sandbox reset wipes the session and removes the persisted recording file.
    sessions_before_reset = api_client.get(
        "/api/v1/sessions", params={"persona_key": "normal_trainee"}
    )
    assert sessions_before_reset.status_code == 200
    assert any(
        item["session_id"] == session_id
        for item in sessions_before_reset.json()["items"]
    )

    reset = api_client.post(
        "/api/v1/sandbox/reset",
        json={"persona_key": "normal_trainee"},
    )
    assert reset.status_code == 200
    assert not (recordings_dir / f"session_{session_id}.mp4").exists()
    assert list(recordings_dir.glob("session_*")) == []

    old_recording = api_client.get(
        f"/api/v1/sessions/{session_id}/recording",
        params={"persona_key": "normal_trainee"},
    )
    assert old_recording.status_code == 404
    sessions_after_reset = api_client.get(
        "/api/v1/sessions", params={"persona_key": "normal_trainee"}
    )
    assert sessions_after_reset.status_code == 200
    assert sessions_after_reset.json()["total"] == sessions_before_reset.json()["total"] - 1
    # SQLite may reuse rowid for freshly reseeded sessions; either way it must carry no recording.
    reset_detail = api_client.get(
        f"/api/v1/sessions/{session_id}", params={"persona_key": "normal_trainee"}
    )
    assert reset_detail.status_code in (200, 404)
    if reset_detail.status_code == 200:
        assert reset_detail.json()["has_recording"] is False


@pytest.mark.parametrize(
    ("content_type", "body"),
    [
        ("application/json", b'{"not":"a video"}'),
        ("text/plain", b"hello"),
    ],
)
def test_session_recording_rejects_unsupported_mime(
    api_client: TestClient,
    content_type: str,
    body: bytes,
) -> None:
    session_id = _create_camera_session(api_client)
    resp = _request_upload(
        api_client,
        session_id,
        body=body,
        content_type=content_type,
    )
    assert resp.status_code == 422
    assert resp.json()["error"]["code"] == "VALIDATION_ERROR"


def test_session_recording_rejects_empty_and_invalid_duration(
    api_client: TestClient,
) -> None:
    session_id = _create_camera_session(api_client)

    empty = _request_upload(api_client, session_id, body=b"", content_type="video/webm")
    assert empty.status_code == 422
    assert empty.json()["error"]["code"] == "VALIDATION_ERROR"

    too_short = _request_upload(
        api_client, session_id, body=b"abc", content_type="video/webm", duration_ms=99
    )
    assert too_short.status_code == 422
    assert too_short.json()["error"]["code"] == "VALIDATION_ERROR"

    too_long = _request_upload(
        api_client, session_id, body=b"abc", content_type="video/webm", duration_ms=600_001
    )
    assert too_long.status_code == 422
    assert too_long.json()["error"]["code"] == "VALIDATION_ERROR"

    missing_duration = _request_upload(
        api_client, session_id, body=b"abc", content_type="video/webm", duration_ms=None
    )
    assert missing_duration.status_code == 422
    assert missing_duration.json()["error"]["code"] == "VALIDATION_ERROR"


def test_session_recording_enforces_size_limit_without_leftovers(
    api_client: TestClient,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    session_id = _create_camera_session(api_client)
    monkeypatch.setenv("RECORDING_MAX_BYTES", "1024")
    get_settings.cache_clear()

    oversized = _request_upload(
        api_client,
        session_id,
        body=b"x" * 2048,
        content_type="video/webm",
        duration_ms=1000,
    )
    assert oversized.status_code == 413
    assert oversized.json()["error"]["code"] == "RECORDING_LIMIT_EXCEEDED"

    recordings_dir = tmp_path / "recordings"
    assert list(recordings_dir.glob("*")) == []
