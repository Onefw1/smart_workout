from __future__ import annotations

import argparse
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_session_factory
from app.core.recording_storage import delete_recording_file
from app.models.muscle_fatigue_log import MuscleFatigueLog
from app.models.plan_revision import PlanRevision
from app.models.rep_metric import RepMetric
from app.models.training_session import TrainingSession
from app.models.user import User
from app.models.workout_plan import WorkoutPlan
from app.repositories.sandbox_repository import SandboxRepository
from app.schemas.enums import PersonaKey
from app.seeds.seed_data import build_persona_seed_bundle

ALL_PERSONA_KEYS: tuple[PersonaKey, ...] = (
    PersonaKey.NORMAL_TRAINEE,
    PersonaKey.OVERTRAINED_ALERT,
)


def _populate_persona_domain_data(
    db: Session,
    user: User,
    persona_key: PersonaKey,
    now: datetime,
) -> None:
    bundle = build_persona_seed_bundle(persona_key, now)

    plan_by_date: dict[object, WorkoutPlan] = {}
    for plan_data in bundle.workout_plans:
        plan = WorkoutPlan(user_id=user.id, **plan_data)
        db.add(plan)
        db.flush()
        plan_by_date[plan.plan_date] = plan

    session_by_key: dict[str, TrainingSession] = {}
    for session_data in bundle.sessions:
        session_copy = dict(session_data)
        session_key = str(session_copy.pop("key"))
        reps_data = list(session_copy.pop("reps"))
        linked_plan = plan_by_date.get(session_copy["ended_at"].date())
        session_obj = TrainingSession(
            user_id=user.id,
            workout_plan_id=linked_plan.id if linked_plan else None,
            **session_copy,
        )
        db.add(session_obj)
        db.flush()
        session_by_key[session_key] = session_obj

        for rep_data in reps_data:
            db.add(RepMetric(session_id=session_obj.id, **rep_data))

    for log_data in bundle.fatigue_logs:
        log_copy = dict(log_data)
        session_key = log_copy.pop("session_key")
        linked_session = session_by_key.get(session_key) if session_key else None
        db.add(
            MuscleFatigueLog(
                user_id=user.id,
                session_id=linked_session.id if linked_session else None,
                **log_copy,
            )
        )

    for revision_data in bundle.plan_revisions:
        rev_copy = dict(revision_data)
        target_plan = plan_by_date[rev_copy["plan_date"]]
        db.add(
            PlanRevision(
                user_id=user.id,
                workout_plan_id=target_plan.id,
                **rev_copy,
            )
        )

    db.flush()


def ensure_seeded(db: Session, now: datetime | None = None) -> dict[str, str]:
    """Idempotently ensure both sandbox personas and their initial data exist."""
    ref_now = now or datetime.now(UTC)
    existing_users = {
        user.persona_key: user for user in db.scalars(select(User)).all()
    }
    actions: dict[str, str] = {}

    for persona_key in ALL_PERSONA_KEYS:
        if persona_key.value in existing_users:
            actions[persona_key.value] = "skipped"
            continue

        bundle = build_persona_seed_bundle(persona_key, ref_now)
        user_payload = dict(bundle.user_payload)
        if any(u.is_active for u in existing_users.values()):
            user_payload["is_active"] = False
        user = User(**user_payload)
        db.add(user)
        db.flush()
        _populate_persona_domain_data(db, user, persona_key, ref_now)
        existing_users[persona_key.value] = user
        actions[persona_key.value] = "created"

    # Guarantee exactly one active persona if none is active
    all_users = list(db.scalars(select(User).order_by(User.id.asc())).all())
    if all_users and not any(u.is_active for u in all_users):
        default_user = next(
            (u for u in all_users if u.persona_key == PersonaKey.NORMAL_TRAINEE.value),
            all_users[0],
        )
        default_user.is_active = True

    db.commit()
    return actions


def reset_persona_seed(
    db: Session,
    persona_key: PersonaKey,
    now: datetime | None = None,
) -> User:
    """Atomically wipe and restore a single persona's data to its initial seed snapshot."""
    ref_now = now or datetime.now(UTC)
    repo = SandboxRepository(db)
    bundle = build_persona_seed_bundle(persona_key, ref_now)

    removed_recordings: list[str] = []
    user = repo.get_user_by_persona_key(persona_key.value)
    if user is None:
        user = User(**bundle.user_payload)
        db.add(user)
        db.flush()
    else:
        removed_recordings = repo.delete_user_domain_data(user.id)
        user.display_name = bundle.user_payload["display_name"]
        user.description = bundle.user_payload["description"]
        user.fitness_level = bundle.user_payload["fitness_level"]
        user.baseline_weekly_load = bundle.user_payload["baseline_weekly_load"]
        user.avatar_data = bundle.user_payload["avatar_data"]
        user.gender = bundle.user_payload["gender"]
        user.age = bundle.user_payload["age"]
        user.height_cm = bundle.user_payload["height_cm"]
        user.weight_kg = bundle.user_payload["weight_kg"]
        user.primary_goal = bundle.user_payload["primary_goal"]
        user.custom_goal_note = bundle.user_payload["custom_goal_note"]
        user.weekly_training_days = bundle.user_payload["weekly_training_days"]
        user.session_duration_min = bundle.user_payload["session_duration_min"]
        user.available_equipment = list(bundle.user_payload["available_equipment"])
        user.chronic_injuries = list(bundle.user_payload["chronic_injuries"])
        user.updated_at = ref_now
        db.flush()

    _populate_persona_domain_data(db, user, persona_key, ref_now)
    db.commit()
    for recording_name in removed_recordings:
        delete_recording_file(recording_name)
    db.refresh(user)
    return user


def reset_all_seeds(db: Session, now: datetime | None = None) -> None:
    """Reset both sandbox personas and restore default active persona to normal_trainee."""
    ref_now = now or datetime.now(UTC)
    for persona_key in ALL_PERSONA_KEYS:
        reset_persona_seed(db, persona_key, now=ref_now)

    repo = SandboxRepository(db)
    repo.set_active_persona(PersonaKey.NORMAL_TRAINEE.value, updated_at=ref_now)
    db.commit()


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Initialize or reset smart-fitness-coach demo sandbox seed data."
    )
    parser.add_argument(
        "--reset",
        action="store_true",
        help="Force reset both demo personas back to their initial seed snapshots.",
    )
    args = parser.parse_args()

    session_factory = get_session_factory()
    with session_factory() as db:
        if args.reset:
            reset_all_seeds(db)
            print("Sandbox seed data forcibly reset for normal_trainee and overtrained_alert.")
        else:
            actions = ensure_seeded(db)
            print(f"Sandbox seed initialization complete: {actions}")


if __name__ == "__main__":
    main()
