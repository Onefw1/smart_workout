from typing import TYPE_CHECKING, Any

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Double,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    false,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base

if TYPE_CHECKING:
    from app.models.training_session import TrainingSession


class RepMetric(Base):
    """Per-repetition biomechanical metrics and offscreen snapshot table."""

    __tablename__ = "rep_metrics"
    __table_args__ = (
        UniqueConstraint("session_id", "rep_index", name="uq_rep_metrics_session_rep"),
        CheckConstraint("rep_index >= 1", name="ck_rep_metrics_rep_index"),
        CheckConstraint(
            "quality_score >= 0 AND quality_score <= 100",
            name="ck_rep_metrics_quality_score",
        ),
        CheckConstraint("duration_ms > 0", name="ck_rep_metrics_duration_ms"),
        CheckConstraint("eccentric_ms >= 0", name="ck_rep_metrics_eccentric_ms"),
        CheckConstraint(
            "snapshot_mime_type IS NULL OR snapshot_mime_type IN "
            "('image/jpeg', 'image/webp', 'image/png', 'image/svg+xml')",
            name="ck_rep_metrics_snapshot_mime_type",
        ),
        CheckConstraint(
            "snapshot_size_bytes IS NULL OR "
            "(snapshot_size_bytes > 0 AND snapshot_size_bytes <= 153600)",
            name="ck_rep_metrics_snapshot_size_bytes",
        ),
        CheckConstraint(
            "start_offset_ms IS NULL OR start_offset_ms >= 0",
            name="ck_rep_metrics_start_offset_ms",
        ),
        CheckConstraint(
            "end_offset_ms IS NULL OR end_offset_ms >= 0",
            name="ck_rep_metrics_end_offset_ms",
        ),
        CheckConstraint(
            "start_offset_ms IS NULL OR end_offset_ms IS NULL "
            "OR end_offset_ms >= start_offset_ms",
            name="ck_rep_metrics_offset_range",
        ),
        Index("idx_rep_metrics_session_rep", "session_id", "rep_index"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    session_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("training_sessions.id", ondelete="CASCADE"),
        nullable=False,
    )
    rep_index: Mapped[int] = mapped_column(Integer, nullable=False)
    quality_score: Mapped[float] = mapped_column(Double, nullable=False)
    duration_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    eccentric_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    min_primary_angle_deg: Mapped[float] = mapped_column(Double, nullable=False)
    max_trunk_lean_deg: Mapped[float | None] = mapped_column(Double, nullable=True)
    min_body_line_angle_deg: Mapped[float | None] = mapped_column(Double, nullable=True)
    min_knee_ankle_ratio: Mapped[float | None] = mapped_column(Double, nullable=True)
    error_codes: Mapped[list[str]] = mapped_column(JSON, nullable=False)
    angle_deviations: Mapped[list[dict[str, Any]]] = mapped_column(JSON, nullable=False)
    is_anomalous: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=false(),
    )
    is_inflection_point: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=false(),
    )
    snapshot_path: Mapped[str | None] = mapped_column(String(255), nullable=True)
    snapshot_data_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    snapshot_mime_type: Mapped[str | None] = mapped_column(String(32), nullable=True)
    snapshot_size_bytes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    start_offset_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    end_offset_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)

    session: Mapped["TrainingSession"] = relationship(back_populates="rep_metrics")
