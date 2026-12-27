from collections.abc import Generator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.core.database import get_session_factory, reset_database_engine
from app.main import create_app
from app.seeds.init_db import ensure_seeded

BACKEND_ROOT = Path(__file__).resolve().parents[2]


def run_alembic_upgrade(database_url: str) -> None:
    alembic_cfg = Config(str(BACKEND_ROOT / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(BACKEND_ROOT / "alembic"))
    alembic_cfg.set_main_option("sqlalchemy.url", database_url)
    command.upgrade(alembic_cfg, "head")


@pytest.fixture()
def isolated_db_url(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Generator[str, None, None]:
    db_file = tmp_path / "test_smart_fitness.db"
    db_url = f"sqlite:///{db_file.as_posix()}"
    monkeypatch.setenv("DATABASE_URL", db_url)
    monkeypatch.setenv("LLM_API_KEY", "")
    monkeypatch.setenv("LLM_ENABLED", "true")
    monkeypatch.setenv("SEARCH_PROVIDER", "none")
    monkeypatch.setenv("SEARCH_API_KEY", "")
    monkeypatch.setenv("XHS_COOKIE", "")
    monkeypatch.setenv("AUTO_SEED_DEMO_DATA", "true")
    monkeypatch.setenv("RECORDING_STORAGE_DIR", str(tmp_path / "recordings"))
    monkeypatch.setenv("RECORDING_MAX_BYTES", "67108864")
    monkeypatch.setenv("RECORDING_MAX_DURATION_MS", "600000")

    get_settings.cache_clear()
    reset_database_engine()

    run_alembic_upgrade(db_url)
    with get_session_factory()() as db:
        ensure_seeded(db)

    yield db_url

    reset_database_engine()
    get_settings.cache_clear()


@pytest.fixture()
def api_client(isolated_db_url: str) -> Generator[TestClient, None, None]:
    _ = isolated_db_url
    app = create_app()
    with TestClient(app) as client:
        yield client
