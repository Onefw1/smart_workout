import base64

from fastapi.testclient import TestClient

from app.engines.weekly_planner import (
    UserProfileInput,
    compute_bmi,
    derive_profile_constraints,
)
from app.schemas.enums import (
    ChronicInjuryKey,
    EquipmentKey,
    FitnessLevel,
    PrimaryGoal,
    ProfileGender,
)


def _base_update_payload(**overrides):
    payload = {
        "display_name": "正常训练者",
        "avatar_data": "preset:emerald_bolt",
        "gender": "male",
        "age": 26,
        "height_cm": 175.0,
        "weight_kg": 70.0,
        "fitness_level": "intermediate",
        "primary_goal": "fat_loss",
        "custom_goal_note": "工作日 35 分钟高效居家力量与核心塑形，保持稳步减脂节奏",
        "weekly_training_days": 4,
        "session_duration_min": 35,
        "available_equipment": ["bodyweight", "dumbbells", "resistance_band", "yoga_mat"],
        "chronic_injuries": [],
    }
    payload.update(overrides)
    return payload


def test_ac_13_1_profile_crud_bmi_constraints_isolation_and_reset(
    api_client: TestClient,
) -> None:
    """AC-13-1 scenarios 1 & 2: BMI/constraints, dual-persona isolation, sandbox reset."""
    # Scenario 1 (pure engine): BMI 22.9 ('正常') and derived constraints exact order
    profile_input = UserProfileInput(
        display_name="引擎校验画像",
        gender=ProfileGender.MALE,
        age=28,
        height_cm=175.0,
        weight_kg=70.0,
        fitness_level=FitnessLevel.INTERMEDIATE,
        primary_goal=PrimaryGoal.FAT_LOSS,
        custom_goal_note=None,
        weekly_training_days=4,
        session_duration_min=30,
        available_equipment=(EquipmentKey.BODYWEIGHT,),
        chronic_injuries=(ChronicInjuryKey.KNEE, ChronicInjuryKey.LOWER_BACK),
    )
    assert compute_bmi(175.0, 70.0) == (22.9, "正常")
    assert [c.value for c in derive_profile_constraints(profile_input)] == [
        "knee_discomfort",
        "lower_back_tight",
        "no_equipment",
    ]

    # GET seed profiles for both personas
    normal_resp = api_client.get("/api/v1/profile", params={"persona_key": "normal_trainee"})
    assert normal_resp.status_code == 200
    normal_seed = normal_resp.json()
    assert normal_seed["persona_key"] == "normal_trainee"
    assert normal_seed["bmi"] == 22.9
    assert normal_seed["bmi_category"] == "正常"
    assert normal_seed["avatar_data"] == "preset:emerald_bolt"
    assert normal_seed["derived_constraints"] == []
    assert normal_seed["search_provider_configured"] is False

    over_resp = api_client.get("/api/v1/profile", params={"persona_key": "overtrained_alert"})
    assert over_resp.status_code == 200
    over_seed = over_resp.json()
    assert over_seed["bmi"] == 21.4
    assert over_seed["bmi_category"] == "正常"
    assert over_seed["avatar_data"] == "preset:crimson_core"
    assert over_seed["derived_constraints"] == ["knee_discomfort"]

    # PUT update normal_trainee with avatar data URL, dimensions, days, injuries, custom goal
    small_png_b64 = base64.b64encode(b"fake-png-avatar-bytes").decode("ascii")
    data_url_avatar = f"data:image/png;base64,{small_png_b64}"
    update_payload = _base_update_payload(
        display_name="隔离测试正常者",
        avatar_data=data_url_avatar,
        gender="other",
        age=29,
        height_cm=180.0,
        weight_kg=81.0,
        fitness_level="advanced",
        primary_goal="core_strength",
        custom_goal_note="强化核心稳定与呼吸控制",
        weekly_training_days=5,
        session_duration_min=45,
        available_equipment=["bodyweight"],
        chronic_injuries=["knee", "lower_back"],
    )
    update_payload["persona_key"] = "normal_trainee"
    put_resp = api_client.put("/api/v1/profile", json=update_payload)
    assert put_resp.status_code == 200
    updated = put_resp.json()
    assert updated["display_name"] == "隔离测试正常者"
    assert updated["avatar_data"] == data_url_avatar
    assert updated["bmi"] == 25.0
    assert updated["bmi_category"] == "超重"
    assert updated["derived_constraints"] == [
        "knee_discomfort",
        "lower_back_tight",
        "no_equipment",
    ]
    assert updated["weekly_training_days"] == 5
    assert updated["custom_goal_note"] == "强化核心稳定与呼吸控制"

    # Persistence check
    fetched = api_client.get(
        "/api/v1/profile", params={"persona_key": "normal_trainee"}
    ).json()
    assert fetched["avatar_data"] == data_url_avatar
    assert fetched["bmi"] == 25.0

    # Isolation: overtrained_alert remains completely untouched
    over_after = api_client.get(
        "/api/v1/profile", params={"persona_key": "overtrained_alert"}
    ).json()
    assert over_after == over_seed

    # Active persona switching resolves GET /profile without query param correctly
    switch_resp = api_client.post(
        "/api/v1/sandbox/switch", json={"persona_key": "overtrained_alert"}
    )
    assert switch_resp.status_code == 200
    active_profile = api_client.get("/api/v1/profile").json()
    assert active_profile["persona_key"] == "overtrained_alert"
    api_client.post("/api/v1/sandbox/switch", json={"persona_key": "normal_trainee"})

    # Sandbox reset restores normal_trainee profile & avatar exactly to seed snapshot
    reset_resp = api_client.post(
        "/api/v1/sandbox/reset", json={"persona_key": "normal_trainee"}
    )
    assert reset_resp.status_code == 200
    restored = api_client.get(
        "/api/v1/profile", params={"persona_key": "normal_trainee"}
    ).json()
    assert restored["display_name"] == normal_seed["display_name"]
    assert restored["avatar_data"] == normal_seed["avatar_data"]
    assert restored["height_cm"] == normal_seed["height_cm"]
    assert restored["weight_kg"] == normal_seed["weight_kg"]
    assert restored["bmi"] == normal_seed["bmi"]
    assert restored["primary_goal"] == normal_seed["primary_goal"]
    assert restored["weekly_training_days"] == normal_seed["weekly_training_days"]
    assert restored["available_equipment"] == normal_seed["available_equipment"]
    assert restored["chronic_injuries"] == normal_seed["chronic_injuries"]
    assert restored["derived_constraints"] == normal_seed["derived_constraints"]
    assert restored["custom_goal_note"] == normal_seed["custom_goal_note"]


def test_ac_13_1_profile_rejects_invalid_avatar_and_out_of_range_fields(
    api_client: TestClient,
) -> None:
    """AC-13-1 scenario 3: invalid MIME/preset/oversize avatar & out-of-range params -> 422."""
    over_limit_bytes = b"X" * (153_600 + 1)
    over_limit_b64 = base64.b64encode(over_limit_bytes).decode("ascii")
    invalid_avatar_payloads = [
        _base_update_payload(persona_key="normal_trainee", avatar_data="preset:not_allowed"),
        _base_update_payload(
            persona_key="normal_trainee",
            avatar_data="data:image/gif;base64,R0lGODlhAQABAAAAACw=",
        ),
        _base_update_payload(
            persona_key="normal_trainee",
            avatar_data="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
        ),
        _base_update_payload(
            persona_key="normal_trainee",
            avatar_data=f"data:image/png;base64,{over_limit_b64}",
        ),
    ]
    for payload in invalid_avatar_payloads:
        resp = api_client.put("/api/v1/profile", json=payload)
        assert resp.status_code == 422
        assert resp.json()["error"]["code"] == "VALIDATION_ERROR"

    out_of_range_payloads = [
        _base_update_payload(persona_key="normal_trainee", age=10),
        _base_update_payload(persona_key="normal_trainee", age=86),
        _base_update_payload(persona_key="normal_trainee", weekly_training_days=8),
        _base_update_payload(persona_key="normal_trainee", height_cm=100.0),
        _base_update_payload(persona_key="normal_trainee", weight_kg=25.0),
    ]
    for payload in out_of_range_payloads:
        resp = api_client.put("/api/v1/profile", json=payload)
        assert resp.status_code == 422
        assert resp.json()["error"]["code"] == "VALIDATION_ERROR"

    # Original seed profile remains intact after rejected writes
    normal = api_client.get(
        "/api/v1/profile", params={"persona_key": "normal_trainee"}
    ).json()
    assert normal["avatar_data"] == "preset:emerald_bolt"
    assert normal["age"] == 26


def test_ac_13_1_dashboard_adapt_inherits_profile_chronic_injury_constraints(
    api_client: TestClient,
) -> None:
    """AC-13-1 scenario 4: adapt merges profile knee constraint even when capsule omitted."""
    put_resp = api_client.put(
        "/api/v1/profile",
        json=_base_update_payload(
            persona_key="normal_trainee",
            chronic_injuries=["knee"],
            available_equipment=["bodyweight", "dumbbells", "resistance_band", "yoga_mat"],
        ),
    )
    assert put_resp.status_code == 200
    assert put_resp.json()["derived_constraints"] == ["knee_discomfort"]

    adapt_resp = api_client.post(
        "/api/v1/plans/adapt",
        json={
            "persona_key": "normal_trainee",
            "constraints": ["time_15min"],
        },
    )
    assert adapt_resp.status_code == 200
    data = adapt_resp.json()
    assert data["orchestration_source"] == "rule_fallback"
    assert "knee_discomfort" in data["constraints"]
    assert "time_15min" in data["constraints"]
    assert data["after_plan"]["estimated_duration_min"] <= 15
    high_knee_exercises = [
        ex for ex in data["after_plan"]["exercises"] if ex["knee_load"] == "high"
    ]
    assert high_knee_exercises == []
    assert len(data["reasoning_tags"]) >= 2
