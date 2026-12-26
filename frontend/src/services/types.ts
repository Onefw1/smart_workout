// Strictly aligned with docs/contracts/api-schema.yaml (SSOT)

export const PERSONA_KEYS = ['normal_trainee', 'overtrained_alert'] as const
export type PersonaKey = (typeof PERSONA_KEYS)[number]

export const MUSCLE_GROUP_KEYS = [
  'chest',
  'shoulders',
  'abs',
  'quads',
  'upper_back',
  'triceps',
  'lower_back',
  'glutes',
  'hamstrings',
  'calves',
] as const
export type MuscleGroupKey = (typeof MUSCLE_GROUP_KEYS)[number]

export const MUSCLE_VIEW_SIDES = ['front', 'back'] as const
export type MuscleViewSide = (typeof MUSCLE_VIEW_SIDES)[number]

export const FATIGUE_LEVELS = ['green', 'amber', 'red'] as const
export type FatigueLevel = (typeof FATIGUE_LEVELS)[number]

export const READINESS_LEVELS = ['optimal', 'moderate', 'overtrained'] as const
export type ReadinessLevel = (typeof READINESS_LEVELS)[number]

export const STATE_CONSTRAINT_KEYS = ['time_15min', 'knee_discomfort', 'poor_sleep'] as const
export type StateConstraintKey = (typeof STATE_CONSTRAINT_KEYS)[number]

export const VISION_EXERCISE_CODES = ['squat', 'pushup'] as const
export type VisionExerciseCode = (typeof VISION_EXERCISE_CODES)[number]

export const PLAN_EXERCISE_CODES = [
  'squat',
  'pushup',
  'lunge',
  'glute_bridge',
  'plank',
  'band_row',
  'bird_dog',
  'wall_pushup',
  'calf_raise',
  'dynamic_stretch',
] as const
export type PlanExerciseCode = (typeof PLAN_EXERCISE_CODES)[number]

export const KNEE_LOAD_LEVELS = ['low', 'moderate', 'high'] as const
export type KneeLoadLevel = (typeof KNEE_LOAD_LEVELS)[number]

export const FORM_ERROR_CODES = [
  'SQUAT_INSUFFICIENT_DEPTH',
  'SQUAT_EXCESSIVE_LEAN',
  'SQUAT_KNEE_VALGUS',
  'PUSHUP_INSUFFICIENT_DEPTH',
  'PUSHUP_HIP_SAG_OR_PIKE',
  'PUSHUP_FAST_ECCENTRIC',
] as const
export type FormErrorCode = (typeof FORM_ERROR_CODES)[number]

export const ORCHESTRATION_SOURCES = ['llm', 'rule_fallback'] as const
export type OrchestrationSource = (typeof ORCHESTRATION_SOURCES)[number]

export const FALLBACK_REASONS = [
  'api_key_missing',
  'timeout',
  'http_error',
  'network_error',
  'invalid_json',
  'schema_validation_failed',
  'guardrail_violation_fallback',
] as const
export type FallbackReason = (typeof FALLBACK_REASONS)[number]

export const DIFF_CHANGE_TYPES = ['kept', 'removed', 'replaced', 'modified', 'added'] as const
export type DiffChangeType = (typeof DIFF_CHANGE_TYPES)[number]

export const PLAN_DAY_STATUSES = [
  'completed',
  'scheduled_today',
  'adjusted',
  'upcoming',
  'rest',
] as const
export type PlanDayStatus = (typeof PLAN_DAY_STATUSES)[number]

export const REVISION_STATUSES = ['proposed', 'adopted', 'discarded'] as const
export type RevisionStatus = (typeof REVISION_STATUSES)[number]

export const INPUT_SOURCES = ['camera', 'sandbox_video'] as const
export type InputSource = (typeof INPUT_SOURCES)[number]

export const INFLECTION_REASONS = [
  'consecutive_score_drop',
  'duration_spike_low_score',
] as const
export type InflectionReason = (typeof INFLECTION_REASONS)[number]

export const RISK_ALERT_TYPES = ['plateau', 'overtraining'] as const
export type RiskAlertType = (typeof RISK_ALERT_TYPES)[number]

export const RISK_ALERT_SEVERITIES = ['warning', 'critical'] as const
export type RiskAlertSeverity = (typeof RISK_ALERT_SEVERITIES)[number]

export const ERROR_CODES = [
  'VALIDATION_ERROR',
  'INVALID_PERSONA',
  'RESOURCE_NOT_FOUND',
  'REVISION_STATE_CONFLICT',
  'SNAPSHOT_LIMIT_EXCEEDED',
  'UNSUPPORTED_EXERCISE_FOR_VISION',
  'SANDBOX_RESET_FAILED',
  'INTERNAL_SERVER_ERROR',
] as const
export type ErrorCode = (typeof ERROR_CODES)[number]

export interface ErrorDetail {
  code: ErrorCode
  message: string
  details: Record<string, unknown>
  request_id: string
}

export interface ErrorResponse {
  error: ErrorDetail
}

export interface HealthResponse {
  status: 'ok' | 'degraded'
  app_version: string
  database: 'ok' | 'error'
  llm_mode: 'hybrid_llm' | 'rule_only'
  timestamp: string
}

export interface PersonaProfile {
  persona_key: PersonaKey
  display_name: string
  description: string
  fitness_level: string
  is_active: boolean
  readiness_score: number
  readiness_level: ReadinessLevel
  red_muscle_count: number
}

export interface PersonaListResponse {
  active_persona_key: PersonaKey
  personas: PersonaProfile[]
}

export interface PersonaActionRequest {
  persona_key: PersonaKey
}

export interface PersonaSwitchResponse {
  active_persona: PersonaProfile
  switched_at: string
}

export interface SandboxResetResponse {
  persona_key: PersonaKey
  reset_completed_at: string
  elapsed_ms: number
  restored_readiness_score: number
  restored_session_count: number
  restored_audit_log_count: number
}

export type AngleDeviationUnit = 'deg' | 'ratio' | 'ms'

export interface AngleDeviation {
  metric_key: string
  joint_name: string
  measured_deg: number
  target_range: string
  delta_deg: number
  unit: AngleDeviationUnit
  is_error: boolean
}

export interface RepMetricInput {
  rep_index: number
  quality_score: number
  duration_ms: number
  eccentric_ms: number
  min_primary_angle_deg: number
  max_trunk_lean_deg: number | null
  min_body_line_angle_deg: number | null
  min_knee_ankle_ratio: number | null
  error_codes: FormErrorCode[]
  angle_deviations: AngleDeviation[]
  snapshot_data_url: string | null
}

export interface SessionCreateRequest {
  persona_key: PersonaKey
  workout_plan_id: number | null
  exercise_code: VisionExerciseCode
  input_source: InputSource
  started_at: string
  ended_at: string
  total_duration_ms: number
  reps: RepMetricInput[]
}

export interface RepErrorExplanation {
  error_code: FormErrorCode
  label: string
  biomechanics_cause: string
  correction_cue: string
}

export interface RepMetricDetail {
  rep_index: number
  quality_score: number
  duration_ms: number
  duration_sec: number
  eccentric_ms: number
  min_primary_angle_deg: number
  max_trunk_lean_deg: number | null
  min_body_line_angle_deg: number | null
  min_knee_ankle_ratio: number | null
  error_codes: FormErrorCode[]
  error_explanations: RepErrorExplanation[]
  angle_deviations: AngleDeviation[]
  is_anomalous: boolean
  is_inflection_point: boolean
  has_snapshot: boolean
  snapshot_data_url: string | null
  snapshot_path: string | null
  snapshot_size_bytes: number | null
}

export interface SessionSummaryItem {
  session_id: number
  exercise_code: VisionExerciseCode
  exercise_name: string
  input_source: InputSource
  ended_at: string
  valid_reps: number
  overall_score: number
  total_duration_ms: number
  inflection_rep_index: number | null
  anomaly_count: number
  snapshot_count: number
}

export interface SessionListResponse {
  persona_key: PersonaKey
  total: number
  items: SessionSummaryItem[]
}

export interface SessionReviewDetail {
  session_id: number
  persona_key: PersonaKey
  workout_plan_id: number | null
  exercise_code: VisionExerciseCode
  exercise_name: string
  input_source: InputSource
  started_at: string
  ended_at: string
  total_duration_ms: number
  valid_reps: number
  overall_score: number
  baseline_score: number
  baseline_duration_ms: number
  inflection_rep_index: number | null
  inflection_reason: InflectionReason | null
  inflection_message: string
  session_load_score: number
  error_summary: Record<string, number>
  weakness_summary: string
  next_set_advice: string
  reps: RepMetricDetail[]
}
