from datetime import datetime
from typing import TYPE_CHECKING, Any

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    false,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base

if TYPE_CHECKING:
    from app.models.user import User


class WeeklyPlanProposal(Base):
    """Generated 7-day weekly plan proposals and Xiaohongshu guide provenance."""

    __tablename__ = "weekly_plan_proposals"
    __table_args__ = (
        CheckConstraint(
            "status IN ('proposed', 'adopted', 'discarded')",
            name="ck_weekly_plan_proposals_status",
        ),
        CheckConstraint(
            "orchestration_source IN ('llm', 'rule_fallback')",
            name="ck_weekly_plan_proposals_orchestration_source",
        ),
        CheckConstraint(
            "latency_ms >= 0",
            name="ck_weekly_plan_proposals_latency_ms",
        ),
        Index(
            "idx_weekly_proposals_user_created",
            "user_id",
            "created_at",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )
    status: Mapped[str] = mapped_column(String(24), nullable=False)
    profile_snapshot: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    custom_goal_input: Mapped[str | None] = mapped_column(String(300), nullable=True)
    source_guides: Mapped[list[dict[str, Any]]] = mapped_column(JSON, nullable=False)
    extracted_insights: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    pipeline_stages: Mapped[list[dict[str, Any]]] = mapped_column(JSON, nullable=False)
    orchestration_source: Mapped[str] = mapped_column(String(24), nullable=False)
    fallback_reason: Mapped[str | None] = mapped_column(String(64), nullable=True)
    guardrail_triggered: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=false(),
    )
    guardrail_notes: Mapped[list[str]] = mapped_column(JSON, nullable=False)
    before_week: Mapped[list[dict[str, Any]]] = mapped_column(JSON, nullable=False)
    after_week: Mapped[list[dict[str, Any]]] = mapped_column(JSON, nullable=False)
    day_diffs: Mapped[list[dict[str, Any]]] = mapped_column(JSON, nullable=False)
    latency_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    adopted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    user: Mapped["User"] = relationship(back_populates="weekly_plan_proposals")
