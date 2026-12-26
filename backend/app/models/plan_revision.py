from datetime import date, datetime
from typing import TYPE_CHECKING, Any

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Double,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    false,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base

if TYPE_CHECKING:
    from app.models.user import User
    from app.models.workout_plan import WorkoutPlan


class PlanRevision(Base):
    """Adaptive plan revision proposals and immutable adopted audit logs."""

    __tablename__ = "plan_revisions"
    __table_args__ = (
        CheckConstraint(
            "status IN ('proposed', 'adopted', 'discarded')",
            name="ck_plan_revisions_status",
        ),
        CheckConstraint(
            "orchestration_source IN ('llm', 'rule_fallback')",
            name="ck_plan_revisions_orchestration_source",
        ),
        CheckConstraint("latency_ms >= 0", name="ck_plan_revisions_latency_ms"),
        Index(
            "idx_plan_revisions_audit",
            "user_id",
            "status",
            "adopted_at",
        ),
        Index("idx_plan_revisions_plan", "workout_plan_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )
    workout_plan_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("workout_plans.id", ondelete="CASCADE"),
        nullable=False,
    )
    plan_date: Mapped[date] = mapped_column(Date, nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False)
    constraints: Mapped[list[str]] = mapped_column(JSON, nullable=False)
    custom_note: Mapped[str | None] = mapped_column(String(200), nullable=True)
    orchestration_source: Mapped[str] = mapped_column(String(24), nullable=False)
    fallback_reason: Mapped[str | None] = mapped_column(String(64), nullable=True)
    guardrail_triggered: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=false(),
    )
    guardrail_notes: Mapped[list[str]] = mapped_column(JSON, nullable=False)
    reasoning_tags: Mapped[list[str]] = mapped_column(JSON, nullable=False)
    explanation: Mapped[str] = mapped_column(Text, nullable=False)
    physiological_snapshot: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    before_plan: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    after_plan: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    diff_items: Mapped[list[dict[str, Any]]] = mapped_column(JSON, nullable=False)
    duration_delta_min: Mapped[int] = mapped_column(Integer, nullable=False)
    volume_delta_pct: Mapped[float] = mapped_column(Double, nullable=False)
    latency_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    adopted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    user: Mapped["User"] = relationship(back_populates="plan_revisions")
    workout_plan: Mapped["WorkoutPlan"] = relationship(back_populates="revisions")
