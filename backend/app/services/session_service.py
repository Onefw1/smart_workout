from collections.abc import AsyncIterator
from datetime import UTC, datetime
from pathlib import Path
from uuid import uuid4

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.exceptions import (
    AppError,
    InvalidPersonaError,
    RecordingLimitExceededError,
    ResourceNotFoundError,
    SnapshotLimitExceededError,
)
from app.core.recording_storage import (
    ALLOWED_RECORDING_MIME_TO_EXT,
    build_recording_filename,
    delete_recording_file,
    ensure_recording_storage_dir,
    resolve_recording_path,
)
from app.engines.session_diagnosis import (
    MAX_SNAPSHOTS_PER_SESSION,
    RepDiagnosisInput,
    ValidatedSnapshot,
    compute_rpe_calibration_factor,
    compute_session_fatigue_stimuli,
    diagnose_session,
    format_inflection_message,
    get_error_explanation,
    validate_snapshot_data_url,
)
from app.models.muscle_fatigue_log import MuscleFatigueLog
from app.models.rep_metric import RepMetric
from app.models.training_session import TrainingSession
from app.models.user import User
from app.repositories.session_repository import SessionRepository
from app.schemas.enums import (
    ErrorCode,
    FormErrorCode,
    InflectionReason,
    InputSource,
    PersonaKey,
    VisionExerciseCode,
)
from app.schemas.sessions import (
    AngleDeviation,
    RepErrorExplanation,
    RepMetricDetail,
    SessionCreateRequest,
    SessionListResponse,
    SessionReviewDetail,
    SessionSummaryItem,
)


def _ensure_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


class SessionService:
    """Application service for archiving training sessions and querying session reviews."""

    def __init__(self, db: Session, repo: SessionRepository) -> None:
        self._db = db
        self._repo = repo

    def _resolve_user(self, persona_key: PersonaKey | None) -> User:
        if persona_key is not None:
            user = self._repo.get_user_by_persona_key(persona_key.value)
            if user is None:
                raise InvalidPersonaError(persona_key.value)
            return user

        active_user = self._repo.get_active_user()
        if active_user is None:
            raise ResourceNotFoundError("当前未找到激活的演示沙盒角色")
        return active_user

    def _to_rep_detail(self, rep: RepMetric) -> RepMetricDetail:
        codes = [FormErrorCode(code) for code in rep.error_codes]
        explanations = [
            RepErrorExplanation(
                error_code=spec.error_code,
                label=spec.label,
                biomechanics_cause=spec.biomechanics_cause,
                correction_cue=spec.correction_cue,
            )
            for spec in (get_error_explanation(code) for code in codes)
        ]
        deviations = [AngleDeviation.model_validate(item) for item in rep.angle_deviations]
        has_snapshot = bool(rep.snapshot_data_url or rep.snapshot_path)

        return RepMetricDetail(
            rep_index=rep.rep_index,
            quality_score=float(rep.quality_score),
            duration_ms=int(rep.duration_ms),
            duration_sec=round(rep.duration_ms / 1000.0, 2),
            eccentric_ms=int(rep.eccentric_ms),
            min_primary_angle_deg=float(rep.min_primary_angle_deg),
            max_trunk_lean_deg=(
                float(rep.max_trunk_lean_deg) if rep.max_trunk_lean_deg is not None else None
            ),
            min_body_line_angle_deg=(
                float(rep.min_body_line_angle_deg)
                if rep.min_body_line_angle_deg is not None
                else None
            ),
            min_knee_ankle_ratio=(
                float(rep.min_knee_ankle_ratio) if rep.min_knee_ankle_ratio is not None else None
            ),
            error_codes=codes,
            error_explanations=explanations,
            angle_deviations=deviations,
            is_anomalous=bool(rep.is_anomalous),
            is_inflection_point=bool(rep.is_inflection_point),
            has_snapshot=has_snapshot,
            snapshot_data_url=rep.snapshot_data_url,
            snapshot_path=rep.snapshot_path,
            snapshot_size_bytes=rep.snapshot_size_bytes,
            start_offset_ms=(
                int(rep.start_offset_ms) if rep.start_offset_ms is not None else None
            ),
            end_offset_ms=int(rep.end_offset_ms) if rep.end_offset_ms is not None else None,
        )

    def _to_session_review_detail(
        self,
        session: TrainingSession,
        persona_key: PersonaKey,
    ) -> SessionReviewDetail:
        ordered_reps = sorted(session.rep_metrics, key=lambda item: item.rep_index)
        return SessionReviewDetail(
            session_id=session.id,
            persona_key=persona_key,
            workout_plan_id=session.workout_plan_id,
            exercise_code=VisionExerciseCode(session.exercise_code),
            exercise_name=session.exercise_name,
            input_source=InputSource(session.input_source),
            started_at=_ensure_utc(session.started_at),
            ended_at=_ensure_utc(session.ended_at),
            total_duration_ms=int(session.total_duration_ms),
            valid_reps=int(session.valid_reps),
            overall_score=float(session.overall_score),
            baseline_score=float(session.baseline_score),
            baseline_duration_ms=float(session.baseline_duration_ms),
            inflection_rep_index=session.inflection_rep_index,
            inflection_reason=(
                InflectionReason(session.inflection_reason)
                if session.inflection_reason is not None
                else None
            ),
            inflection_message=format_inflection_message(session.inflection_rep_index),
            session_load_score=float(session.session_load_score),
            rpe_score=session.rpe_score,
            rpe_calibration_factor=compute_rpe_calibration_factor(session.rpe_score),
            error_summary={str(k): int(v) for k, v in session.error_summary.items()},
            weakness_summary=session.weakness_summary,
            next_set_advice=session.next_set_advice,
            reps=[self._to_rep_detail(rep) for rep in ordered_reps],
            has_recording=bool(
                session.recording_path
                and session.recording_mime_type
                and session.recording_size_bytes is not None
                and session.recording_duration_ms is not None
            ),
            recording_mime_type=session.recording_mime_type,
            recording_size_bytes=(
                int(session.recording_size_bytes)
                if session.recording_size_bytes is not None
                else None
            ),
            recording_duration_ms=(
                int(session.recording_duration_ms)
                if session.recording_duration_ms is not None
                else None
            ),
        )

    def create_session(
        self,
        payload: SessionCreateRequest,
        now: datetime | None = None,
    ) -> SessionReviewDetail:
        ref_now = _ensure_utc(now or datetime.now(UTC))
        user = self._resolve_user(payload.persona_key)

        started_at = _ensure_utc(payload.started_at)
        ended_at = _ensure_utc(payload.ended_at)
        if ended_at < started_at:
            raise AppError(
                code=ErrorCode.VALIDATION_ERROR,
                message="训练结束时间不能早于开始时间",
                status_code=422,
                details={
                    "started_at": started_at.isoformat(),
                    "ended_at": ended_at.isoformat(),
                },
            )

        if payload.workout_plan_id is not None:
            plan = self._repo.get_workout_plan_for_user(user.id, payload.workout_plan_id)
            if plan is None:
                raise ResourceNotFoundError(
                    "未找到关联的训练课表记录",
                    details={
                        "workout_plan_id": payload.workout_plan_id,
                        "persona_key": payload.persona_key.value,
                    },
                )

        # Ensure unique rep_index and sort ascending
        rep_indices = [rep.rep_index for rep in payload.reps]
        if len(set(rep_indices)) != len(rep_indices):
            raise AppError(
                code=ErrorCode.VALIDATION_ERROR,
                message="逐次动作明细中存在重复的 rep_index",
                status_code=422,
                details={"rep_indices": rep_indices},
            )
        ordered_inputs = sorted(payload.reps, key=lambda item: item.rep_index)

        # Enforce snapshot quota (<= 5) and per-image byte limit (<= 150 KB)
        validated_snapshots: dict[int, ValidatedSnapshot] = {}
        for rep_in in ordered_inputs:
            if rep_in.snapshot_data_url is not None:
                try:
                    validated = validate_snapshot_data_url(rep_in.snapshot_data_url)
                except ValueError as exc:
                    raise SnapshotLimitExceededError(
                        str(exc),
                        details={"rep_index": rep_in.rep_index},
                    ) from exc
                validated_snapshots[rep_in.rep_index] = validated

        if len(validated_snapshots) > MAX_SNAPSHOTS_PER_SESSION:
            raise SnapshotLimitExceededError(
                f"单组异常抓拍图数量 {len(validated_snapshots)} "
                f"超过上限 {MAX_SNAPSHOTS_PER_SESSION} 张",
                details={
                    "snapshot_count": len(validated_snapshots),
                    "max_allowed": MAX_SNAPSHOTS_PER_SESSION,
                },
            )

        diagnosis_inputs = [
            RepDiagnosisInput(
                rep_index=rep_in.rep_index,
                quality_score=rep_in.quality_score,
                duration_ms=rep_in.duration_ms,
                error_codes=tuple(rep_in.error_codes),
            )
            for rep_in in ordered_inputs
        ]
        diagnosis = diagnose_session(
            payload.exercise_code,
            diagnosis_inputs,
            rpe_score=payload.rpe_score,
        )
        fatigue_plan = compute_session_fatigue_stimuli(
            exercise_code=payload.exercise_code,
            valid_reps=diagnosis.valid_reps,
            overall_score=diagnosis.overall_score,
            rpe_score=payload.rpe_score,
        )

        session_row = TrainingSession(
            user_id=user.id,
            workout_plan_id=payload.workout_plan_id,
            exercise_code=payload.exercise_code.value,
            exercise_name=diagnosis.exercise_name,
            input_source=payload.input_source.value,
            started_at=started_at,
            ended_at=ended_at,
            total_duration_ms=payload.total_duration_ms,
            valid_reps=diagnosis.valid_reps,
            overall_score=diagnosis.overall_score,
            baseline_score=diagnosis.baseline_score,
            baseline_duration_ms=diagnosis.baseline_duration_ms,
            inflection_rep_index=diagnosis.inflection_rep_index,
            inflection_reason=(
                diagnosis.inflection_reason.value
                if diagnosis.inflection_reason is not None
                else None
            ),
            session_load_score=fatigue_plan.session_load_score,
            rpe_score=payload.rpe_score,
            error_summary=diagnosis.error_summary,
            weakness_summary=diagnosis.weakness_summary,
            next_set_advice=diagnosis.next_set_advice,
            created_at=ref_now,
        )

        rep_rows: list[RepMetric] = []
        for rep_in in ordered_inputs:
            snap_info = validated_snapshots.get(rep_in.rep_index)
            rep_rows.append(
                RepMetric(
                    rep_index=rep_in.rep_index,
                    quality_score=rep_in.quality_score,
                    duration_ms=rep_in.duration_ms,
                    eccentric_ms=rep_in.eccentric_ms,
                    min_primary_angle_deg=rep_in.min_primary_angle_deg,
                    max_trunk_lean_deg=rep_in.max_trunk_lean_deg,
                    min_body_line_angle_deg=rep_in.min_body_line_angle_deg,
                    min_knee_ankle_ratio=rep_in.min_knee_ankle_ratio,
                    error_codes=[code.value for code in rep_in.error_codes],
                    angle_deviations=[
                        item.model_dump(mode="json") for item in rep_in.angle_deviations
                    ],
                    is_anomalous=len(rep_in.error_codes) > 0,
                    is_inflection_point=(
                        diagnosis.inflection_rep_index is not None
                        and rep_in.rep_index == diagnosis.inflection_rep_index
                    ),
                    snapshot_path=None,
                    snapshot_data_url=rep_in.snapshot_data_url,
                    snapshot_mime_type=snap_info.mime_type if snap_info else None,
                    snapshot_size_bytes=snap_info.size_bytes if snap_info else None,
                    start_offset_ms=rep_in.start_offset_ms,
                    end_offset_ms=rep_in.end_offset_ms,
                )
            )

        fatigue_rows = [
            MuscleFatigueLog(
                user_id=user.id,
                muscle_key=stimulus.muscle_key.value,
                exercise_code=stimulus.exercise_code,
                stimulus_source=stimulus.stimulus_source,
                role=stimulus.role,
                raw_volume=stimulus.raw_volume,
                muscle_weight=stimulus.muscle_weight,
                initial_fatigue_delta=stimulus.initial_fatigue_delta,
                recorded_at=ended_at,
            )
            for stimulus in fatigue_plan.stimuli
        ]

        created = self._repo.create_session_bundle(
            session_row=session_row,
            rep_rows=rep_rows,
            fatigue_rows=fatigue_rows,
        )
        self._db.commit()

        loaded = self._repo.get_session_for_user(session_id=created.id, user_id=user.id)
        if loaded is None:  # pragma: no cover - defensive guard
            raise ResourceNotFoundError("会话归档后查询失败", details={"session_id": created.id})
        return self._to_session_review_detail(loaded, PersonaKey(user.persona_key))

    def list_sessions(
        self,
        *,
        persona_key: PersonaKey | None = None,
        limit: int = 20,
    ) -> SessionListResponse:
        user = self._resolve_user(persona_key)
        total, sessions = self._repo.list_sessions_for_user(user_id=user.id, limit=limit)
        items = [
            SessionSummaryItem(
                session_id=session.id,
                exercise_code=VisionExerciseCode(session.exercise_code),
                exercise_name=session.exercise_name,
                input_source=InputSource(session.input_source),
                ended_at=_ensure_utc(session.ended_at),
                valid_reps=int(session.valid_reps),
                overall_score=float(session.overall_score),
                total_duration_ms=int(session.total_duration_ms),
                inflection_rep_index=session.inflection_rep_index,
                anomaly_count=sum(1 for rep in session.rep_metrics if rep.is_anomalous),
                snapshot_count=sum(
                    1
                    for rep in session.rep_metrics
                    if bool(rep.snapshot_data_url or rep.snapshot_path)
                ),
                rpe_score=session.rpe_score,
                rpe_calibration_factor=compute_rpe_calibration_factor(session.rpe_score),
            )
            for session in sessions
        ]
        return SessionListResponse(
            persona_key=PersonaKey(user.persona_key),
            total=total,
            items=items,
        )

    def get_session_detail(
        self,
        *,
        session_id: int,
        persona_key: PersonaKey | None = None,
    ) -> SessionReviewDetail:
        user = self._resolve_user(persona_key)
        session = self._repo.get_session_for_user(session_id=session_id, user_id=user.id)
        if session is None:
            raise ResourceNotFoundError(
                "未找到指定的训练会话复盘记录",
                details={
                    "session_id": session_id,
                    "persona_key": user.persona_key,
                },
            )
        return self._to_session_review_detail(session, PersonaKey(user.persona_key))

    async def save_session_recording(
        self,
        *,
        session_id: int,
        persona_key: PersonaKey | None,
        content_type: str,
        duration_ms: int,
        chunks: AsyncIterator[bytes],
    ) -> SessionReviewDetail:
        settings = get_settings()
        normalized_type = (content_type or "").split(";")[0].strip().lower()
        if normalized_type not in ALLOWED_RECORDING_MIME_TO_EXT:
            raise AppError(
                code=ErrorCode.VALIDATION_ERROR,
                message="不支持的训练录像媒体类型，仅支持 video/webm 或 video/mp4",
                status_code=422,
                details={"content_type": content_type},
            )
        if duration_ms < 100 or duration_ms > settings.recording_max_duration_ms:
            raise AppError(
                code=ErrorCode.VALIDATION_ERROR,
                message="训练录像有效时长超出允许范围",
                status_code=422,
                details={
                    "duration_ms": duration_ms,
                    "min_duration_ms": 100,
                    "max_duration_ms": settings.recording_max_duration_ms,
                },
            )

        user = self._resolve_user(persona_key)
        session = self._repo.get_session_for_user(session_id=session_id, user_id=user.id)
        if session is None:
            raise ResourceNotFoundError(
                "未找到指定的训练会话复盘记录",
                details={"session_id": session_id, "persona_key": user.persona_key},
            )

        storage_dir = ensure_recording_storage_dir(settings)
        final_name = build_recording_filename(session.id, normalized_type)
        final_path = resolve_recording_path(final_name, settings)
        temp_path = storage_dir / f".{final_name}.{uuid4().hex}.tmp"

        total_bytes = 0
        try:
            with temp_path.open("wb") as handle:
                async for chunk in chunks:
                    if not chunk:
                        continue
                    total_bytes += len(chunk)
                    if total_bytes > settings.recording_max_bytes:
                        raise RecordingLimitExceededError(
                            "训练录像体积超过服务端上限",
                            details={
                                "session_id": session_id,
                                "max_bytes": settings.recording_max_bytes,
                            },
                        )
                    handle.write(chunk)

            if total_bytes <= 0:
                raise AppError(
                    code=ErrorCode.VALIDATION_ERROR,
                    message="训练录像内容为空",
                    status_code=422,
                    details={"session_id": session_id},
                )

            old_name = session.recording_path
            temp_path.replace(final_path)
        except Exception:
            temp_path.unlink(missing_ok=True)
            raise

        if old_name and old_name != final_name:
            delete_recording_file(old_name, settings)

        updated = self._repo.update_session_recording(
            session_id=session.id,
            user_id=user.id,
            recording_path=final_name,
            recording_mime_type=normalized_type,
            recording_size_bytes=total_bytes,
            recording_duration_ms=duration_ms,
        )
        if updated is None:  # pragma: no cover - defensive guard
            final_path.unlink(missing_ok=True)
            raise ResourceNotFoundError(
                "训练会话不存在，无法关联录像",
                details={"session_id": session_id},
            )
        self._db.commit()

        loaded = self._repo.get_session_for_user(session_id=session.id, user_id=user.id)
        if loaded is None:  # pragma: no cover - defensive guard
            raise ResourceNotFoundError(
                "录像上传后查询会话失败",
                details={"session_id": session.id},
            )
        return self._to_session_review_detail(loaded, PersonaKey(user.persona_key))

    def get_session_recording_path(
        self,
        *,
        session_id: int,
        persona_key: PersonaKey | None = None,
    ) -> tuple[Path, str]:
        settings = get_settings()
        user = self._resolve_user(persona_key)
        session = self._repo.get_session_for_user(session_id=session_id, user_id=user.id)
        if session is None:
            raise ResourceNotFoundError(
                "未找到指定的训练会话复盘记录",
                details={"session_id": session_id, "persona_key": user.persona_key},
            )
        if not session.recording_path or not session.recording_mime_type:
            raise ResourceNotFoundError(
                "该训练会话暂无可回放的训练录像",
                details={"session_id": session_id},
            )
        try:
            file_path = resolve_recording_path(session.recording_path, settings)
        except ValueError as exc:
            raise ResourceNotFoundError(
                "训练录像路径非法",
                details={"session_id": session_id},
            ) from exc
        if not file_path.is_file():
            raise ResourceNotFoundError(
                "训练录像文件不存在或已被清理",
                details={"session_id": session_id},
            )
        return file_path, session.recording_mime_type
