from datetime import UTC, datetime
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import inspect, select

from app.core.config import Settings, get_settings
from app.core.database import get_engine, get_session_factory, reset_database_engine
from app.models import WeeklyPlanProposal
from app.repositories import ProfileRepository, WeeklyProposalRepository
from app.schemas import (
    ChronicInjuryKey,
    EquipmentKey,
    FitnessLevel,
    GuideSourceType,
    PersonaKey,
    PipelineStageStatus,
    PrimaryGoal,
    ProfileGender,
    UserProfileUpdateRequest,
    WeeklyDayAction,
    WeeklyPlanGenerateRequest,
)
from tests.integration.conftest import BACKEND_ROOT, run_alembic_upgrade


def test_settings_profile_and_weekly_config_defaults_and_clamping() -> None:
    """Verify Slice 2 optional config defaults, clamping, and LLM_TIMEOUT_SECONDS <= 3.0."""
    defaults = Settings(_env_file=None)
    assert defaults.llm_timeout_seconds == 3.0
    assert defaults.weekly_llm_timeout_seconds == 8.0
    assert defaults.search_provider == "none"
    assert defaults.search_api_key == ""
    assert defaults.xhs_cookie == ""
    assert defaults.xhs_fetch_timeout_seconds == 4.0
    assert defaults.search_provider_configured is False

    clamped = Settings(
        _env_file=None,
        llm_timeout_seconds=12.0,
        weekly_llm_timeout_seconds=20.0,
        xhs_fetch_timeout_seconds=15.0,
        search_provider="  BOCHA ",
        search_api_key="test-key",
    )
    assert clamped.llm_timeout_seconds == 3.0
    assert clamped.weekly_llm_timeout_seconds == 8.0
    assert clamped.xhs_fetch_timeout_seconds == 4.0
    assert clamped.search_provider == "bocha"
    assert clamped.search_provider_configured is True

    non_positive = Settings(
        _env_file=None,
        llm_timeout_seconds=0,
        weekly_llm_timeout_seconds=-1.0,
        xhs_fetch_timeout_seconds=0.0,
        search_provider="",
    )
    assert non_positive.llm_timeout_seconds == 3.0
    assert non_positive.weekly_llm_timeout_seconds == 8.0
    assert non_positive.xhs_fetch_timeout_seconds == 4.0
    assert non_positive.search_provider == "none"


def test_alembic_0004_downgrade_and_reupgrade_roundtrip(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Ensure migration 0004 cleanly downgrades to 0003 and re-upgrades to head."""
    db_file = tmp_path / "roundtrip_0004.db"
    db_url = f"sqlite:///{db_file.as_posix()}"
    monkeypatch.setenv("DATABASE_URL", db_url)
    get_settings.cache_clear()
    reset_database_engine()

    try:
        run_alembic_upgrade(db_url)
        alembic_cfg = Config(str(BACKEND_ROOT / "alembic.ini"))
        alembic_cfg.set_main_option("script_location", str(BACKEND_ROOT / "alembic"))
        alembic_cfg.set_main_option("sqlalchemy.url", db_url)

        command.downgrade(alembic_cfg, "0003_add_session_rpe_score")
        inspector = inspect(get_engine())
        assert "weekly_plan_proposals" not in set(inspector.get_table_names())
        user_cols_after_down = {col["name"] for col in inspector.get_columns("users")}
        assert "avatar_data" not in user_cols_after_down
        assert "chronic_injuries" not in user_cols_after_down

        command.upgrade(alembic_cfg, "head")
        inspector = inspect(get_engine())
        assert "weekly_plan_proposals" in set(inspector.get_table_names())
        user_cols_after_up = {col["name"] for col in inspector.get_columns("users")}
        assert "avatar_data" in user_cols_after_up
        assert "chronic_injuries" in user_cols_after_up
    finally:
        reset_database_engine()
        get_settings.cache_clear()


def test_profile_and_weekly_proposal_repositories_and_sandbox_reset(
    api_client: TestClient,
) -> None:
    """Verify ProfileRepository, WeeklyProposalRepository, and /sandbox/reset cleanup."""
    now = datetime.now(UTC)

    with get_session_factory()() as db:
        profile_repo = ProfileRepository(db)
        proposal_repo = WeeklyProposalRepository(db)

        normal = profile_repo.get_user_by_persona_key(PersonaKey.NORMAL_TRAINEE.value)
        overtrained = profile_repo.get_user_by_persona_key(PersonaKey.OVERTRAINED_ALERT.value)
        assert normal is not None and overtrained is not None
        assert profile_repo.get_active_user() is not None

        orig_avatar = normal.avatar_data
        orig_height = normal.height_cm
        orig_goal = normal.primary_goal
        orig_injuries = list(normal.chronic_injuries)

        # Mutate normal_trainee profile and avatar via ProfileRepository
        profile_repo.update_user_profile(
            normal,
            display_name="自定义测试角色",
            avatar_data="preset:violet_zen",
            gender=ProfileGender.OTHER.value,
            age=33,
            height_cm=181.5,
            weight_kg=76.2,
            fitness_level=FitnessLevel.ADVANCED.value,
            primary_goal=PrimaryGoal.CORE_STRENGTH.value,
            custom_goal_note="强化核心稳定性",
            weekly_training_days=5,
            session_duration_min=45,
            available_equipment=[EquipmentKey.BODYWEIGHT.value],
            chronic_injuries=[ChronicInjuryKey.KNEE.value, ChronicInjuryKey.LOWER_BACK.value],
            updated_at=now,
        )

        # Create proposals for both personas via WeeklyProposalRepository
        normal_proposal = proposal_repo.create_proposal(
            WeeklyPlanProposal(
                user_id=normal.id,
                status="proposed",
                profile_snapshot={"bmi": 23.1},
                custom_goal_input="核心强化",
                source_guides=[],
                extracted_insights={"split_summary": "test"},
                pipeline_stages=[],
                orchestration_source="rule_fallback",
                fallback_reason="api_key_missing",
                guardrail_triggered=False,
                guardrail_notes=[],
                before_week=[],
                after_week=[],
                day_diffs=[],
                latency_ms=42,
                created_at=now,
                adopted_at=None,
            )
        )
        overtrained_proposal = proposal_repo.create_proposal(
            WeeklyPlanProposal(
                user_id=overtrained.id,
                status="proposed",
                profile_snapshot={"bmi": 21.4},
                custom_goal_input="减载恢复",
                source_guides=[],
                extracted_insights={"split_summary": "recovery"},
                pipeline_stages=[],
                orchestration_source="rule_fallback",
                fallback_reason="api_key_missing",
                guardrail_triggered=True,
                guardrail_notes=["红区保护"],
                before_week=[],
                after_week=[],
                day_diffs=[],
                latency_ms=35,
                created_at=now,
                adopted_at=None,
            )
        )
        proposal_repo.mark_proposal_discarded(overtrained_proposal)
        db.commit()

        assert proposal_repo.get_proposal_for_user(normal_proposal.id, normal.id) is not None
        assert len(proposal_repo.list_proposals_for_user(normal.id)) == 1
        assert overtrained_proposal.status == "discarded"

    # Reset normal_trainee via /api/v1/sandbox/reset
    reset_resp = api_client.post(
        "/api/v1/sandbox/reset",
        json={"persona_key": "normal_trainee"},
    )
    assert reset_resp.status_code == 200

    with get_session_factory()() as db:
        profile_repo = ProfileRepository(db)
        normal_after = profile_repo.get_user_by_persona_key(PersonaKey.NORMAL_TRAINEE.value)
        overtrained_after = profile_repo.get_user_by_persona_key(
            PersonaKey.OVERTRAINED_ALERT.value
        )
        assert normal_after is not None and overtrained_after is not None

        # normal_trainee profile and avatar are fully restored to seed snapshot
        assert normal_after.display_name == "正常训练者"
        assert normal_after.avatar_data == orig_avatar
        assert normal_after.height_cm == orig_height
        assert normal_after.primary_goal == orig_goal
        assert normal_after.chronic_injuries == orig_injuries

        # normal_trainee weekly_plan_proposals were wiped; overtrained_alert's remain intact
        normal_proposals = list(
            db.scalars(
                select(WeeklyPlanProposal).where(WeeklyPlanProposal.user_id == normal_after.id)
            ).all()
        )
        overtrained_proposals = list(
            db.scalars(
                select(WeeklyPlanProposal).where(
                    WeeklyPlanProposal.user_id == overtrained_after.id
                )
            ).all()
        )
        assert normal_proposals == []
        assert len(overtrained_proposals) == 1


def test_profile_and_weekly_plan_pydantic_schemas() -> None:
    """Validate Slice 2 Pydantic v2 enums and request schemas against api-schema.yaml."""
    assert GuideSourceType.XHS_SSR_LIVE.value == "xhs_ssr_live"
    assert PipelineStageStatus.DEGRADED.value == "degraded"
    assert WeeklyDayAction.PRESERVED_COMPLETED.value == "preserved_completed"

    req = UserProfileUpdateRequest(
        display_name="  测试用户  ",
        avatar_data="preset:cyan_stride",
        gender=ProfileGender.FEMALE,
        age=28,
        height_cm=166.0,
        weight_kg=56.0,
        fitness_level=FitnessLevel.INTERMEDIATE,
        primary_goal=PrimaryGoal.POSTURE_CORRECTION,
        custom_goal_note="改善圆肩驼背",
        weekly_training_days=4,
        session_duration_min=30,
        available_equipment=[EquipmentKey.BODYWEIGHT, EquipmentKey.BODYWEIGHT],
        chronic_injuries=[ChronicInjuryKey.SHOULDER, ChronicInjuryKey.SHOULDER],
    )
    assert req.display_name == "测试用户"
    assert req.available_equipment == [EquipmentKey.BODYWEIGHT]
    assert req.chronic_injuries == [ChronicInjuryKey.SHOULDER]

    with pytest.raises(ValidationError):
        UserProfileUpdateRequest(
            display_name="越界测试",
            gender=ProfileGender.MALE,
            age=10,
            height_cm=170.0,
            weight_kg=65.0,
            fitness_level=FitnessLevel.BEGINNER,
            primary_goal=PrimaryGoal.FAT_LOSS,
            weekly_training_days=4,
            session_duration_min=30,
            available_equipment=[EquipmentKey.BODYWEIGHT],
            chronic_injuries=[],
        )

    weekly_req = WeeklyPlanGenerateRequest(
        persona_key=PersonaKey.NORMAL_TRAINEE,
        custom_goal_input="马甲线燃脂",
        pasted_note_urls=["https://www.xiaohongshu.com/explore/1234567890"],
    )
    assert weekly_req.enable_online_search is True
    assert len(weekly_req.pasted_note_urls) == 1

    with pytest.raises(ValidationError):
        WeeklyPlanGenerateRequest(
            pasted_note_urls=[
                "https://www.xiaohongshu.com/explore/1",
                "https://www.xiaohongshu.com/explore/2",
                "https://www.xiaohongshu.com/explore/3",
                "https://www.xiaohongshu.com/explore/4",
            ]
        )
