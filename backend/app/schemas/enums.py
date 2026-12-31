from enum import StrEnum


class PersonaKey(StrEnum):
    NORMAL_TRAINEE = "normal_trainee"
    OVERTRAINED_ALERT = "overtrained_alert"


class MuscleGroupKey(StrEnum):
    CHEST = "chest"
    SHOULDERS = "shoulders"
    ABS = "abs"
    QUADS = "quads"
    UPPER_BACK = "upper_back"
    TRICEPS = "triceps"
    LOWER_BACK = "lower_back"
    GLUTES = "glutes"
    HAMSTRINGS = "hamstrings"
    CALVES = "calves"


class MuscleViewSide(StrEnum):
    FRONT = "front"
    BACK = "back"


class FatigueLevel(StrEnum):
    GREEN = "green"
    AMBER = "amber"
    RED = "red"


class ReadinessLevel(StrEnum):
    OPTIMAL = "optimal"
    MODERATE = "moderate"
    OVERTRAINED = "overtrained"


class StateConstraintKey(StrEnum):
    TIME_15MIN = "time_15min"
    KNEE_DISCOMFORT = "knee_discomfort"
    POOR_SLEEP = "poor_sleep"
    SHOULDER_DISCOMFORT = "shoulder_discomfort"
    LOWER_BACK_TIGHT = "lower_back_tight"
    NO_EQUIPMENT = "no_equipment"


class VisionExerciseCode(StrEnum):
    SQUAT = "squat"
    PUSHUP = "pushup"
    BICEP_CURL = "bicep_curl"
    SHOULDER_PRESS = "shoulder_press"
    LUNGE = "lunge"
    GLUTE_BRIDGE = "glute_bridge"


class PlanExerciseCode(StrEnum):
    SQUAT = "squat"
    PUSHUP = "pushup"
    BICEP_CURL = "bicep_curl"
    SHOULDER_PRESS = "shoulder_press"
    LUNGE = "lunge"
    GLUTE_BRIDGE = "glute_bridge"
    PLANK = "plank"
    BAND_ROW = "band_row"
    BIRD_DOG = "bird_dog"
    WALL_PUSHUP = "wall_pushup"
    CALF_RAISE = "calf_raise"
    DYNAMIC_STRETCH = "dynamic_stretch"


class KneeLoadLevel(StrEnum):
    LOW = "low"
    MODERATE = "moderate"
    HIGH = "high"


class FormErrorCode(StrEnum):
    SQUAT_INSUFFICIENT_DEPTH = "SQUAT_INSUFFICIENT_DEPTH"
    SQUAT_EXCESSIVE_LEAN = "SQUAT_EXCESSIVE_LEAN"
    SQUAT_KNEE_VALGUS = "SQUAT_KNEE_VALGUS"
    PUSHUP_INSUFFICIENT_DEPTH = "PUSHUP_INSUFFICIENT_DEPTH"
    PUSHUP_HIP_SAG_OR_PIKE = "PUSHUP_HIP_SAG_OR_PIKE"
    PUSHUP_FAST_ECCENTRIC = "PUSHUP_FAST_ECCENTRIC"
    BICEP_CURL_INSUFFICIENT_RANGE = "BICEP_CURL_INSUFFICIENT_RANGE"
    BICEP_CURL_ELBOW_SWING = "BICEP_CURL_ELBOW_SWING"
    SHOULDER_PRESS_INCOMPLETE_LOCKOUT = "SHOULDER_PRESS_INCOMPLETE_LOCKOUT"
    SHOULDER_PRESS_TRUNK_LEAN = "SHOULDER_PRESS_TRUNK_LEAN"
    LUNGE_INSUFFICIENT_DEPTH = "LUNGE_INSUFFICIENT_DEPTH"
    LUNGE_EXCESSIVE_LEAN = "LUNGE_EXCESSIVE_LEAN"
    GLUTE_BRIDGE_INCOMPLETE_EXTENSION = "GLUTE_BRIDGE_INCOMPLETE_EXTENSION"
    GLUTE_BRIDGE_INCOMPLETE_RESET = "GLUTE_BRIDGE_INCOMPLETE_RESET"


class OrchestrationSource(StrEnum):
    LLM = "llm"
    RULE_FALLBACK = "rule_fallback"


class FallbackReason(StrEnum):
    API_KEY_MISSING = "api_key_missing"
    TIMEOUT = "timeout"
    HTTP_ERROR = "http_error"
    NETWORK_ERROR = "network_error"
    INVALID_JSON = "invalid_json"
    SCHEMA_VALIDATION_FAILED = "schema_validation_failed"
    GUARDRAIL_VIOLATION_FALLBACK = "guardrail_violation_fallback"


class DiffChangeType(StrEnum):
    KEPT = "kept"
    REMOVED = "removed"
    REPLACED = "replaced"
    MODIFIED = "modified"
    ADDED = "added"


class PlanDayStatus(StrEnum):
    COMPLETED = "completed"
    SCHEDULED_TODAY = "scheduled_today"
    ADJUSTED = "adjusted"
    UPCOMING = "upcoming"
    REST = "rest"


class RevisionStatus(StrEnum):
    PROPOSED = "proposed"
    ADOPTED = "adopted"
    DISCARDED = "discarded"


class InputSource(StrEnum):
    CAMERA = "camera"
    SANDBOX_VIDEO = "sandbox_video"


class InflectionReason(StrEnum):
    CONSECUTIVE_SCORE_DROP = "consecutive_score_drop"
    DURATION_SPIKE_LOW_SCORE = "duration_spike_low_score"


class RiskAlertType(StrEnum):
    PLATEAU = "plateau"
    OVERTRAINING = "overtraining"


class RiskAlertSeverity(StrEnum):
    WARNING = "warning"
    CRITICAL = "critical"


class ProfileGender(StrEnum):
    MALE = "male"
    FEMALE = "female"
    OTHER = "other"
    PREFER_NOT_TO_SAY = "prefer_not_to_say"


class FitnessLevel(StrEnum):
    BEGINNER = "beginner"
    INTERMEDIATE = "intermediate"
    ADVANCED = "advanced"


class PrimaryGoal(StrEnum):
    FAT_LOSS = "fat_loss"
    MUSCLE_GAIN = "muscle_gain"
    POSTURE_CORRECTION = "posture_correction"
    CORE_STRENGTH = "core_strength"
    RECOVERY_WELLNESS = "recovery_wellness"


class EquipmentKey(StrEnum):
    BODYWEIGHT = "bodyweight"
    DUMBBELLS = "dumbbells"
    RESISTANCE_BAND = "resistance_band"
    YOGA_MAT = "yoga_mat"


class ChronicInjuryKey(StrEnum):
    KNEE = "knee"
    SHOULDER = "shoulder"
    LOWER_BACK = "lower_back"


class GuideSourceType(StrEnum):
    XHS_SSR_LIVE = "xhs_ssr_live"
    SEARCH_SNIPPET = "search_snippet"
    USER_PASTED = "user_pasted"
    CURATED_FALLBACK = "curated_fallback"


class PipelineStageStatus(StrEnum):
    OK = "ok"
    DEGRADED = "degraded"
    SKIPPED = "skipped"


class WeeklyDayAction(StrEnum):
    PRESERVED_COMPLETED = "preserved_completed"
    UPDATED = "updated"
    UNCHANGED = "unchanged"


class CoachIntent(StrEnum):
    QA_DIAGNOSIS = "qa_diagnosis"
    PLAN_ADAPT_REQUEST = "plan_adapt_request"
    FATIGUE_RECOVERY = "fatigue_recovery"
    TREND_RISK = "trend_risk"
    GENERAL_GUIDANCE = "general_guidance"


class CoachCitationKind(StrEnum):
    READINESS = "readiness"
    MUSCLE_FATIGUE = "muscle_fatigue"
    SESSION_REVIEW = "session_review"
    ANALYTICS_RISK = "analytics_risk"
    PROFILE_CONSTRAINT = "profile_constraint"


class ErrorCode(StrEnum):
    VALIDATION_ERROR = "VALIDATION_ERROR"
    INVALID_PERSONA = "INVALID_PERSONA"
    RESOURCE_NOT_FOUND = "RESOURCE_NOT_FOUND"
    REVISION_STATE_CONFLICT = "REVISION_STATE_CONFLICT"
    SNAPSHOT_LIMIT_EXCEEDED = "SNAPSHOT_LIMIT_EXCEEDED"
    RECORDING_LIMIT_EXCEEDED = "RECORDING_LIMIT_EXCEEDED"
    UNSUPPORTED_EXERCISE_FOR_VISION = "UNSUPPORTED_EXERCISE_FOR_VISION"
    SANDBOX_RESET_FAILED = "SANDBOX_RESET_FAILED"
    INTERNAL_SERVER_ERROR = "INTERNAL_SERVER_ERROR"
