from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import inspect, select

from app.core.config import get_settings
from app.core.database import get_engine, get_session_factory, reset_database_engine
from app.models import RepMetric
from app.seeds.init_db import ensure_seeded
from tests.integration.conftest import BACKEND_ROOT, run_alembic_upgrade
from tests.integration.test_sessions_api import _build_squat_rep


def _payload_with_reps(reps: list[dict[str, Any]]) -> dict[str, Any]:
    ended_at = datetime.now(UTC) - timedelta(seconds=1)
    started_at = ended_at - timedelta(seconds=12)
    return {
        "persona_key": "normal_trainee",
        "workout_plan_id": None,
        "exercise_code": "squat",
        "input_source": "sandbox_video",
        "started_at": started_at.isoformat(),
        "ended_at": ended_at.isoformat(),
        "total_duration_ms": 12000,
        "reps": reps,
    }


def test_rep_timing_offsets_persist_and_read_back(api_client: TestClient) -> None:
    """AC-18-1: start_offset_ms / end_offset_ms persist, partial null allowed, legacy null."""
    rep_one = _build_squat_rep(1)
    rep_one["start_offset_ms"] = 420
    rep_one["end_offset_ms"] = 2520
    rep_two = _build_squat_rep(2)
    rep_two["start_offset_ms"] = 2600
    rep_two["end_offset_ms"] = 5100
    rep_three = _build_squat_rep(3)
    rep_three["start_offset_ms"] = 5300
    rep_three["end_offset_ms"] = None

    create_resp = api_client.post(
        "/api/v1/sessions",
        json=_payload_with_reps([rep_one, rep_two, rep_three]),
    )
    assert create_resp.status_code == 201, create_resp.text
    created = create_resp.json()
    session_id = created["session_id"]

    assert (created["reps"][0]["start_offset_ms"], created["reps"][0]["end_offset_ms"]) == (
        420,
        2520,
    )
    assert (created["reps"][1]["start_offset_ms"], created["reps"][1]["end_offset_ms"]) == (
        2600,
        5100,
    )
    assert (created["reps"][2]["start_offset_ms"], created["reps"][2]["end_offset_ms"]) == (
        5300,
        None,
    )

    detail_resp = api_client.get(
        f"/api/v1/sessions/{session_id}",
        params={"persona_key": "normal_trainee"},
    )
    assert detail_resp.status_code == 200
    detail = detail_resp.json()
    assert [rep["start_offset_ms"] for rep in detail["reps"]] == [420, 2600, 5300]
    assert [rep["end_offset_ms"] for rep in detail["reps"]] == [2520, 5100, None]

    # Legacy client without offset fields remains fully compatible -> null offsets.
    legacy_resp = api_client.post(
        "/api/v1/sessions",
        json=_payload_with_reps([_build_squat_rep(1), _build_squat_rep(2)]),
    )
    assert legacy_resp.status_code == 201, legacy_resp.text
    legacy = legacy_resp.json()
    for rep in legacy["reps"]:
        assert rep["start_offset_ms"] is None
        assert rep["end_offset_ms"] is None

    # Seeded historical sessions return null offsets as well.
    list_resp = api_client.get("/api/v1/sessions", params={"persona_key": "normal_trainee"})
    assert list_resp.status_code == 200
    seeded_items = [
        item for item in list_resp.json()["items"] if item["session_id"] != session_id
    ]
    assert seeded_items, "Expected seeded historical sessions for normal_trainee"
    seeded_detail = api_client.get(
        f"/api/v1/sessions/{seeded_items[0]['session_id']}",
        params={"persona_key": "normal_trainee"},
    )
    assert seeded_detail.status_code == 200
    assert all(rep["start_offset_ms"] is None for rep in seeded_detail.json()["reps"])
    assert all(rep["end_offset_ms"] is None for rep in seeded_detail.json()["reps"])


def test_rep_timing_offsets_reject_invalid_range_with_422(api_client: TestClient) -> None:
    """AC-18-1: end_offset_ms < start_offset_ms or negative offsets return 422."""
    before_total = api_client.get(
        "/api/v1/sessions", params={"persona_key": "normal_trainee"}
    ).json()["total"]

    invalid_range_rep = _build_squat_rep(1)
    invalid_range_rep["start_offset_ms"] = 3000
    invalid_range_rep["end_offset_ms"] = 2000
    resp_invalid_range = api_client.post(
        "/api/v1/sessions",
        json=_payload_with_reps([invalid_range_rep]),
    )
    assert resp_invalid_range.status_code == 422
    error_body = resp_invalid_range.json()["error"]
    assert error_body["code"] == "VALIDATION_ERROR"
    assert "end_offset_ms" in str(error_body["details"])

    negative_rep = _build_squat_rep(1)
    negative_rep["start_offset_ms"] = -1
    negative_rep["end_offset_ms"] = 1000
    resp_negative = api_client.post(
        "/api/v1/sessions",
        json=_payload_with_reps([negative_rep]),
    )
    assert resp_negative.status_code == 422
    assert resp_negative.json()["error"]["code"] == "VALIDATION_ERROR"

    after_total = api_client.get(
        "/api/v1/sessions", params={"persona_key": "normal_trainee"}
    ).json()["total"]
    assert after_total == before_total


def test_blank_sqlite_migration_downgrade_and_seed_with_offsets(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """AC-18-1 / AC-NFR-04: blank SQLite upgrade head, downgrade, re-upgrade and seeding."""
    db_file = tmp_path / "blank_rep_timing.db"
    db_url = f"sqlite:///{db_file.as_posix()}"
    monkeypatch.setenv("DATABASE_URL", db_url)
    get_settings.cache_clear()
    reset_database_engine()

    try:
        run_alembic_upgrade(db_url)
        inspector = inspect(get_engine())
        rep_cols = {col["name"]: col for col in inspector.get_columns("rep_metrics")}
        assert "start_offset_ms" in rep_cols
        assert "end_offset_ms" in rep_cols
        assert rep_cols["start_offset_ms"]["nullable"] is True
        assert rep_cols["end_offset_ms"]["nullable"] is True

        alembic_cfg = Config(str(BACKEND_ROOT / "alembic.ini"))
        alembic_cfg.set_main_option("script_location", str(BACKEND_ROOT / "alembic"))
        alembic_cfg.set_main_option("sqlalchemy.url", db_url)
        command.downgrade(alembic_cfg, "0005_add_session_recording")
        downgraded_cols = {col["name"] for col in inspect(get_engine()).get_columns("rep_metrics")}
        assert "start_offset_ms" not in downgraded_cols
        assert "end_offset_ms" not in downgraded_cols

        command.upgrade(alembic_cfg, "head")
        with get_session_factory()() as db:
            seeded = ensure_seeded(db)
            assert seeded == {
                "normal_trainee": "created",
                "overtrained_alert": "created",
            }
            reps = list(db.scalars(select(RepMetric)).all())
            assert reps, "Seeding should populate historical rep metrics"
            assert all(rep.start_offset_ms is None for rep in reps)
            assert all(rep.end_offset_ms is None for rep in reps)
    finally:
        reset_database_engine()
        get_settings.cache_clear()
