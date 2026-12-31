from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import inspect

from app.api.analytics import router as analytics_router
from app.api.coach import router as coach_router
from app.api.dashboard import router as dashboard_router
from app.api.health import router as health_router
from app.api.plans import router as plans_router
from app.api.profile import router as profile_router
from app.api.sandbox import router as sandbox_router
from app.api.sessions import router as sessions_router
from app.core.config import get_settings
from app.core.database import get_engine, get_session_factory
from app.core.exceptions import register_exception_handlers
from app.seeds.init_db import ensure_seeded


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    if settings.auto_seed_demo_data:
        inspector = inspect(get_engine())
        if inspector.has_table("users"):
            with get_session_factory()() as db:
                ensure_seeded(db)
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="smart-fitness-coach API",
        version=settings.app_version,
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    register_exception_handlers(app)
    app.include_router(health_router)
    app.include_router(sandbox_router)
    app.include_router(dashboard_router)
    app.include_router(profile_router)
    app.include_router(plans_router)
    app.include_router(sessions_router)
    app.include_router(analytics_router)
    app.include_router(coach_router)
    return app


app = create_app()
