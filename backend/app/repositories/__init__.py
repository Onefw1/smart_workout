"""Data access repositories encapsulating all SQLAlchemy queries."""

from app.repositories.profile_repository import ProfileRepository
from app.repositories.weekly_proposal_repository import WeeklyProposalRepository

__all__ = [
    "ProfileRepository",
    "WeeklyProposalRepository",
]
