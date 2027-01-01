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

export const STATE_CONSTRAINT_KEYS = [
  'time_15min',
  'knee_discomfort',
  'poor_sleep',
  'shoulder_discomfort',
  'lower_back_tight',
  'no_equipment',
] as const
export type StateConstraintKey = (typeof STATE_CONSTRAINT_KEYS)[number]

export const VISION_EXERCISE_CODES = [
  'squat',
  'pushup',
  'bicep_curl',
  'shoulder_press',
  'lunge',
  'glute_bridge',
] as const
export type VisionExerciseCode = (typeof VISION_EXERCISE_CODES)[number]

export const PLAN_EXERCISE_CODES = [
  'squat',
  'pushup',
  'bicep_curl',
  'shoulder_press',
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
  'BICEP_CURL_INSUFFICIENT_RANGE',
  'BICEP_CURL_ELBOW_SWING',
  'SHOULDER_PRESS_INCOMPLETE_LOCKOUT',
  'SHOULDER_PRESS_TRUNK_LEAN',
  'LUNGE_INSUFFICIENT_DEPTH',
  'LUNGE_EXCESSIVE_LEAN',
  'GLUTE_BRIDGE_INCOMPLETE_EXTENSION',
  'GLUTE_BRIDGE_INCOMPLETE_RESET',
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

export const PROFILE_GENDERS = ['male', 'female', 'other', 'prefer_not_to_say'] as const
export type ProfileGender = (typeof PROFILE_GENDERS)[number]

export const FITNESS_LEVELS = ['beginner', 'intermediate', 'advanced'] as const
export type FitnessLevel = (typeof FITNESS_LEVELS)[number]

export const PRIMARY_GOALS = [
  'fat_loss',
  'muscle_gain',
  'posture_correction',
  'core_strength',
  'recovery_wellness',
] as const
export type PrimaryGoal = (typeof PRIMARY_GOALS)[number]

export const EQUIPMENT_KEYS = [
  'bodyweight',
  'dumbbells',
  'resistance_band',
  'yoga_mat',
] as const
export type EquipmentKey = (typeof EQUIPMENT_KEYS)[number]

export const CHRONIC_INJURY_KEYS = ['knee', 'shoulder', 'lower_back'] as const
export type ChronicInjuryKey = (typeof CHRONIC_INJURY_KEYS)[number]

export const GUIDE_SOURCE_TYPES = [
  'xhs_ssr_live',
  'search_snippet',
  'user_pasted',
  'curated_fallback',
] as const
export type GuideSourceType = (typeof GUIDE_SOURCE_TYPES)[number]

export const PIPELINE_STAGE_STATUSES = ['ok', 'degraded', 'skipped'] as const
export type PipelineStageStatus = (typeof PIPELINE_STAGE_STATUSES)[number]

export const WEEKLY_DAY_ACTIONS = ['preserved_completed', 'updated', 'unchanged'] as const
export type WeeklyDayAction = (typeof WEEKLY_DAY_ACTIONS)[number]

export const COACH_INTENTS = [
  'qa_diagnosis',
  'plan_adapt_request',
  'fatigue_recovery',
  'trend_risk',
  'general_guidance',
] as const
export type CoachIntent = (typeof COACH_INTENTS)[number]

export const COACH_CITATION_KINDS = [
  'readiness',
  'muscle_fatigue',
  'session_review',
  'analytics_risk',
  'profile_constraint',
] as const
export type CoachCitationKind = (typeof COACH_CITATION_KINDS)[number]

export const BMI_CATEGORIES = ['偏瘦', '正常', '超重', '肥胖'] as const
export type BmiCategory = (typeof BMI_CATEGORIES)[number]

export const ERROR_CODES = [
  'VALIDATION_ERROR',
  'INVALID_PERSONA',
  'RESOURCE_NOT_FOUND',
  'REVISION_STATE_CONFLICT',
  'SNAPSHOT_LIMIT_EXCEEDED',
  'RECORDING_LIMIT_EXCEEDED',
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

// ---------- Dashboard, 72h Heatmap & Risk Alerts ----------
export interface RiskAlert {
  alert_type: RiskAlertType
  severity: RiskAlertSeverity
  title: string
  message: string
  recommendation: string
  trigger_metrics: Record<string, number>
}

export interface Load72hSummary {
  total_effective_load: number
  sessions_count_72h: number
  green_muscle_count: number
  amber_muscle_count: number
  red_muscle_count: number
}

export interface MuscleFatigueItem {
  muscle_key: MuscleGroupKey
  display_name: string
  view_side: MuscleViewSide
  fatigue_score: number
  fatigue_delta: number
  level: FatigueLevel
  level_label: string
  hours_to_green: number
  effective_load_72h: number
  last_stimulus_source: string | null
  last_stimulus_at: string | null
}

export interface FatigueHeatmapResponse {
  persona_key: PersonaKey
  calculated_at: string
  window_hours: 72
  readiness_score: number
  readiness_level: ReadinessLevel
  offset_hours: number
  preview_today_plan: boolean
  preview_applied: boolean
  simulated_readiness_score: number
  simulated_readiness_level: ReadinessLevel
  simulated_readiness_label: string
  readiness_delta: number
  muscles: MuscleFatigueItem[]
}

// ---------- Workout Plans, Adaptation & Diff ----------
export interface PlanExerciseItem {
  exercise_code: PlanExerciseCode
  name: string
  sets: number
  reps: number
  duration_sec: number
  estimated_min: number
  volume_score: number
  knee_load: KneeLoadLevel
  vision_supported: boolean
  primary_muscles: MuscleGroupKey[]
  secondary_muscles: MuscleGroupKey[]
}

export interface PlanSnapshot {
  title: string
  estimated_duration_min: number
  total_volume_score: number
  target_muscles: MuscleGroupKey[]
  exercises: PlanExerciseItem[]
}

export interface WorkoutPlanDay {
  plan_id: number
  plan_date: string
  day_of_week: number
  day_label: string
  title: string
  status: PlanDayStatus
  estimated_duration_min: number
  total_volume_score: number
  target_muscles: MuscleGroupKey[]
  exercises: PlanExerciseItem[]
  can_launch_trainer: boolean
  default_vision_exercise: VisionExerciseCode | null
}

export interface WeeklyPlanResponse {
  persona_key: PersonaKey
  week_start_date: string
  week_end_date: string
  days: WorkoutPlanDay[]
}

export interface DashboardOverviewResponse {
  persona: PersonaProfile
  calculated_at: string
  readiness_score: number
  readiness_level: ReadinessLevel
  readiness_label: string
  recommended_focus: string
  load_72h_summary: Load72hSummary
  today_plan: WorkoutPlanDay
  active_risk_alerts: RiskAlert[]
  safety_disclaimer: string
}

export interface PlanAdaptRequest {
  persona_key: PersonaKey
  plan_date?: string | null
  constraints: StateConstraintKey[]
  custom_note?: string | null
}

export interface PlanDiffItem {
  change_type: DiffChangeType
  before_exercise: PlanExerciseItem | null
  after_exercise: PlanExerciseItem | null
  sets_delta: number
  reps_delta: number
  duration_delta_min: number
  reason_tag: string
  reason_detail: string
}

export interface RedMuscleSnapshot {
  muscle_key: MuscleGroupKey
  display_name: string
  fatigue_score: number
}

export interface AmberMuscleSnapshot {
  muscle_key: MuscleGroupKey
  display_name: string
  fatigue_score: number
}

export interface PhysiologicalSnapshot {
  calculated_at: string
  readiness_score: number
  readiness_level: ReadinessLevel
  red_muscles: RedMuscleSnapshot[]
  amber_muscles: AmberMuscleSnapshot[]
}

export interface PlanAdaptResponse {
  revision_id: number
  persona_key: PersonaKey
  plan_date: string
  status: RevisionStatus
  constraints: StateConstraintKey[]
  custom_note: string | null
  orchestration_source: OrchestrationSource
  fallback_reason: FallbackReason | null
  is_fallback: boolean
  guardrail_triggered: boolean
  guardrail_notes: string[]
  latency_ms: number
  reasoning_tags: string[]
  explanation: string
  physiological_snapshot: PhysiologicalSnapshot
  before_plan: PlanSnapshot
  after_plan: PlanSnapshot
  diff_items: PlanDiffItem[]
  duration_delta_min: number
  volume_delta_pct: number
  created_at: string
}

export interface PlanRevisionAdoptResponse {
  revision_id: number
  status: 'adopted'
  adopted_at: string
  updated_plan: WorkoutPlanDay
}

export interface PlanRevisionDiscardResponse {
  revision_id: number
  status: 'discarded'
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
  start_offset_ms?: number | null
  end_offset_ms?: number | null
}

export interface SessionCreateRequest {
  persona_key: PersonaKey
  workout_plan_id: number | null
  exercise_code: VisionExerciseCode
  input_source: InputSource
  started_at: string
  ended_at: string
  total_duration_ms: number
  rpe_score?: number | null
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
  start_offset_ms?: number | null
  end_offset_ms?: number | null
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
  rpe_score: number | null
  rpe_calibration_factor: number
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
  rpe_score: number | null
  rpe_calibration_factor: number
  error_summary: Record<string, number>
  weakness_summary: string
  next_set_advice: string
  reps: RepMetricDetail[]
  has_recording: boolean
  recording_mime_type: 'video/webm' | 'video/mp4' | null
  recording_size_bytes: number | null
  recording_duration_ms: number | null
}

// ---------- Analytics Dual-Track Trends & Audit Logs ----------
export const WEEK_LABELS = ['W-3', 'W-2', 'W-1', 'W0', 'W+1', 'W+2'] as const
export type WeekLabel = (typeof WEEK_LABELS)[number]

export interface WeeklyTrendPoint {
  week_label: WeekLabel
  week_start_date: string
  week_end_date: string
  is_forecast: boolean
  weekly_load: number
  avg_quality_score: number
  avg_readiness_score: number
  sessions_count: number
}

export interface AnalyticsTrendsResponse {
  persona_key: PersonaKey
  calculated_at: string
  history_weeks: WeeklyTrendPoint[]
  forecast_weeks: WeeklyTrendPoint[]
  acwr_7d_28d: number
  consecutive_low_readiness_days: number
  quality_score_2w_delta: number
  risk_alerts: RiskAlert[]
}

export interface AuditLogItem {
  revision_id: number
  plan_date: string
  adopted_at: string
  status: 'adopted'
  constraints: StateConstraintKey[]
  custom_note: string | null
  orchestration_source: OrchestrationSource
  fallback_reason: FallbackReason | null
  is_fallback: boolean
  guardrail_triggered: boolean
  guardrail_notes: string[]
  reasoning_tags: string[]
  explanation: string
  physiological_snapshot: PhysiologicalSnapshot
  before_plan: PlanSnapshot
  after_plan: PlanSnapshot
  diff_items: PlanDiffItem[]
  duration_delta_min: number
  volume_delta_pct: number
}

export interface AuditLogListResponse {
  persona_key: PersonaKey
  total: number
  items: AuditLogItem[]
}

// ---------- User Profile & Avatar (FR-13) ----------
export interface UserProfileResponse {
  persona_key: PersonaKey
  display_name: string
  avatar_data: string | null
  gender: ProfileGender
  age: number
  height_cm: number
  weight_kg: number
  bmi: number
  bmi_category: BmiCategory
  fitness_level: FitnessLevel
  primary_goal: PrimaryGoal
  custom_goal_note: string | null
  weekly_training_days: number
  session_duration_min: number
  available_equipment: EquipmentKey[]
  chronic_injuries: ChronicInjuryKey[]
  derived_constraints: StateConstraintKey[]
  search_provider_configured: boolean
  updated_at: string
}

export interface UserProfileUpdateRequest {
  persona_key?: PersonaKey
  display_name: string
  avatar_data?: string | null
  gender: ProfileGender
  age: number
  height_cm: number
  weight_kg: number
  fitness_level: FitnessLevel
  primary_goal: PrimaryGoal
  custom_goal_note?: string | null
  weekly_training_days: number
  session_duration_min: number
  available_equipment: EquipmentKey[]
  chronic_injuries: ChronicInjuryKey[]
}

// ---------- XHS Guide Extraction & Weekly Plan Generation (FR-14) ----------
export interface WeeklyPlanGenerateRequest {
  persona_key?: PersonaKey
  custom_goal_input?: string | null
  enable_online_search: boolean
  pasted_note_urls: string[]
  pasted_note_text?: string | null
}

export const PIPELINE_STAGE_KEYS = [
  'discover',
  'ssr_parse',
  'llm_synthesize',
  'align_guardrail',
] as const
export type PipelineStageKey = (typeof PIPELINE_STAGE_KEYS)[number]

export interface PipelineStageTrace {
  stage_key: PipelineStageKey
  label: string
  status: PipelineStageStatus
  duration_ms: number
  detail: string
}

export interface GuideSourceItem {
  guide_id: string
  title: string
  source_type: GuideSourceType
  url: string | null
  author_label: string
  excerpt: string
  key_points: string[]
}

export interface ExerciseAlignmentItem {
  raw_name: string
  matched_code: PlanExerciseCode | null
  standard_name: string | null
  vision_supported: boolean
  target_muscles: MuscleGroupKey[]
  alignment_note: string
}

export interface WeeklyExtractedInsights {
  split_summary: string
  search_query: string
  key_takeaways: string[]
  pitfalls: string[]
  exercise_alignments: ExerciseAlignmentItem[]
}

export interface WeeklyPlanDayDiff {
  plan_date: string
  day_of_week: number
  day_label: string
  day_action: WeeklyDayAction
  before_title: string
  after_title: string
  before_duration_min: number
  after_duration_min: number
  summary: string
}

export interface WeeklyPlanGenerateResponse {
  proposal_id: number
  persona_key: PersonaKey
  status: RevisionStatus
  orchestration_source: OrchestrationSource
  fallback_reason: FallbackReason | null
  is_fallback: boolean
  guardrail_triggered: boolean
  guardrail_notes: string[]
  pipeline_stages: PipelineStageTrace[]
  source_guides: GuideSourceItem[]
  extracted_insights: WeeklyExtractedInsights
  before_week: WorkoutPlanDay[]
  after_week: WorkoutPlanDay[]
  day_diffs: WeeklyPlanDayDiff[]
  preserved_completed_days: number
  latency_ms: number
  created_at: string
}

export interface WeeklyPlanProposalAdoptResponse {
  proposal_id: number
  persona_key: PersonaKey
  status: 'adopted'
  adopted_at: string
  updated_days_count: number
  preserved_completed_days: number
  audit_revision_id: number
  weekly_plan: WeeklyPlanResponse
}

export interface WeeklyPlanProposalDiscardResponse {
  proposal_id: number
  status: 'discarded'
  message: string
}

// ---------- AI Coach Copilot Chat (FR-16) ----------
export interface CoachHistoryTurn {
  role: 'user' | 'assistant'
  content: string
}

export interface CoachChatRequest {
  persona_key: PersonaKey
  message: string
  history?: CoachHistoryTurn[]
  current_route?: string | null
}

export interface CoachEvidenceCitation {
  kind: CoachCitationKind
  label: string
  value: string
  target_route: string
  target_session_id: number | null
}

export interface CoachAdaptSuggestion {
  detected_constraints: StateConstraintKey[]
  custom_note: string
  proposal: PlanAdaptResponse | null
}

export interface CoachChatResponse {
  persona_key: PersonaKey
  reply: string
  intent: CoachIntent
  orchestration_source: OrchestrationSource
  fallback_reason: FallbackReason | null
  latency_ms: number
  citations: CoachEvidenceCitation[]
  suggested_adapt: CoachAdaptSuggestion | null
  follow_up_prompts: string[]
}
