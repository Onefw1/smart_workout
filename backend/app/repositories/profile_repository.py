from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.user import User


class ProfileRepository:
    """SQLAlchemy data access layer for user personal profile and avatar fields."""

    def __init__(self, db: Session) -> None:
        self._db = db

    def get_user_by_persona_key(self, persona_key: str) -> User | None:
        stmt = select(User).where(User.persona_key == persona_key)
        return self._db.scalar(stmt)

    def get_active_user(self) -> User | None:
        stmt = select(User).where(User.is_active.is_(True)).limit(1)
        return self._db.scalar(stmt)

    def update_user_profile(
        self,
        user: User,
        *,
        display_name: str,
        avatar_data: str | None,
        gender: str,
        age: int,
        height_cm: float,
        weight_kg: float,
        fitness_level: str,
        primary_goal: str,
        custom_goal_note: str | None,
        weekly_training_days: int,
        session_duration_min: int,
        available_equipment: list[str],
        chronic_injuries: list[str],
        updated_at: datetime,
    ) -> User:
        user.display_name = display_name
        user.avatar_data = avatar_data
        user.gender = gender
        user.age = age
        user.height_cm = height_cm
        user.weight_kg = weight_kg
        user.fitness_level = fitness_level
        user.primary_goal = primary_goal
        user.custom_goal_note = custom_goal_note
        user.weekly_training_days = weekly_training_days
        user.session_duration_min = session_duration_min
        user.available_equipment = list(available_equipment)
        user.chronic_injuries = list(chronic_injuries)
        user.updated_at = updated_at
        self._db.flush()
        return user
