// Pure TypeScript vision types & constants (zero DOM/BOM/Vue/MediaPipe runtime dependencies)

export interface NormalizedLandmark {
  x: number
  y: number
  z: number
  visibility: number
}

export interface Point2D {
  x: number
  y: number
}

export const POSE_LANDMARK_INDEX = {
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
} as const

export type PoseLandmarkIndexKey = keyof typeof POSE_LANDMARK_INDEX
export type PoseLandmarkIndex = (typeof POSE_LANDMARK_INDEX)[PoseLandmarkIndexKey]

export const POSE_LANDMARK_COUNT = 33

export const VISION_EXERCISE_CODES = [
  'squat',
  'pushup',
  'bicep_curl',
  'shoulder_press',
  'lunge',
  'glute_bridge',
] as const

export type VisionExerciseCode = (typeof VISION_EXERCISE_CODES)[number]

export type SquatErrorCode =
  | 'SQUAT_INSUFFICIENT_DEPTH'
  | 'SQUAT_EXCESSIVE_LEAN'
  | 'SQUAT_KNEE_VALGUS'

export type PushupErrorCode =
  | 'PUSHUP_INSUFFICIENT_DEPTH'
  | 'PUSHUP_HIP_SAG_OR_PIKE'
  | 'PUSHUP_FAST_ECCENTRIC'

export type BicepCurlErrorCode =
  | 'BICEP_CURL_INSUFFICIENT_RANGE'
  | 'BICEP_CURL_ELBOW_SWING'

export type ShoulderPressErrorCode =
  | 'SHOULDER_PRESS_INCOMPLETE_LOCKOUT'
  | 'SHOULDER_PRESS_TRUNK_LEAN'

export type LungeErrorCode =
  | 'LUNGE_INSUFFICIENT_DEPTH'
  | 'LUNGE_EXCESSIVE_LEAN'

export type GluteBridgeErrorCode =
  | 'GLUTE_BRIDGE_INCOMPLETE_EXTENSION'
  | 'GLUTE_BRIDGE_INCOMPLETE_RESET'

export type FormErrorCode =
  | SquatErrorCode
  | PushupErrorCode
  | BicepCurlErrorCode
  | ShoulderPressErrorCode
  | LungeErrorCode
  | GluteBridgeErrorCode

export const EXERCISE_PHASES = [
  'IDLE',
  'DESCENDING',
  'BOTTOM',
  'ASCENDING',
  'PEAK',
  'REP_COMPLETE',
] as const

export type ExercisePhase = (typeof EXERCISE_PHASES)[number]

export type ActiveBodySide = 'left' | 'right' | 'both'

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

export interface RepMetricInputPayload {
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
  start_offset_ms: number | null
  end_offset_ms: number | null
}

export type SkeletonSegment = readonly [PoseLandmarkIndex, PoseLandmarkIndex]

export interface FormErrorMetadata {
  code: FormErrorCode
  exerciseCode: VisionExerciseCode
  label: string
  voiceCue: string
  highlightSegments: readonly SkeletonSegment[]
}

const BOTH_ARMS_SEGMENTS: readonly SkeletonSegment[] = [
  [POSE_LANDMARK_INDEX.LEFT_SHOULDER, POSE_LANDMARK_INDEX.LEFT_ELBOW],
  [POSE_LANDMARK_INDEX.LEFT_ELBOW, POSE_LANDMARK_INDEX.LEFT_WRIST],
  [POSE_LANDMARK_INDEX.RIGHT_SHOULDER, POSE_LANDMARK_INDEX.RIGHT_ELBOW],
  [POSE_LANDMARK_INDEX.RIGHT_ELBOW, POSE_LANDMARK_INDEX.RIGHT_WRIST],
]

const BOTH_LEGS_SEGMENTS: readonly SkeletonSegment[] = [
  [POSE_LANDMARK_INDEX.LEFT_HIP, POSE_LANDMARK_INDEX.LEFT_KNEE],
  [POSE_LANDMARK_INDEX.LEFT_KNEE, POSE_LANDMARK_INDEX.LEFT_ANKLE],
  [POSE_LANDMARK_INDEX.RIGHT_HIP, POSE_LANDMARK_INDEX.RIGHT_KNEE],
  [POSE_LANDMARK_INDEX.RIGHT_KNEE, POSE_LANDMARK_INDEX.RIGHT_ANKLE],
]

const TORSO_SEGMENTS: readonly SkeletonSegment[] = [
  [POSE_LANDMARK_INDEX.LEFT_SHOULDER, POSE_LANDMARK_INDEX.LEFT_HIP],
  [POSE_LANDMARK_INDEX.RIGHT_SHOULDER, POSE_LANDMARK_INDEX.RIGHT_HIP],
]

const HIP_EXTENSION_SEGMENTS: readonly SkeletonSegment[] = [
  [POSE_LANDMARK_INDEX.LEFT_SHOULDER, POSE_LANDMARK_INDEX.LEFT_HIP],
  [POSE_LANDMARK_INDEX.LEFT_HIP, POSE_LANDMARK_INDEX.LEFT_KNEE],
  [POSE_LANDMARK_INDEX.RIGHT_SHOULDER, POSE_LANDMARK_INDEX.RIGHT_HIP],
  [POSE_LANDMARK_INDEX.RIGHT_HIP, POSE_LANDMARK_INDEX.RIGHT_KNEE],
]

export const FORM_ERROR_METADATA: Readonly<Record<FormErrorCode, FormErrorMetadata>> = {
  SQUAT_INSUFFICIENT_DEPTH: {
    code: 'SQUAT_INSUFFICIENT_DEPTH',
    exerciseCode: 'squat',
    label: '下蹲深度不足',
    voiceCue: '下蹲再深一点，大腿尽量平行地面',
    highlightSegments: BOTH_LEGS_SEGMENTS,
  },
  SQUAT_EXCESSIVE_LEAN: {
    code: 'SQUAT_EXCESSIVE_LEAN',
    exerciseCode: 'squat',
    label: '躯干过度前倾',
    voiceCue: '保持背部挺直，减少身体过度前倾',
    highlightSegments: TORSO_SEGMENTS,
  },
  SQUAT_KNEE_VALGUS: {
    code: 'SQUAT_KNEE_VALGUS',
    exerciseCode: 'squat',
    label: '膝盖内扣代偿',
    voiceCue: '膝盖不要内扣，顺着脚尖方向外展',
    highlightSegments: [
      [POSE_LANDMARK_INDEX.LEFT_KNEE, POSE_LANDMARK_INDEX.LEFT_ANKLE],
      [POSE_LANDMARK_INDEX.RIGHT_KNEE, POSE_LANDMARK_INDEX.RIGHT_ANKLE],
      [POSE_LANDMARK_INDEX.LEFT_KNEE, POSE_LANDMARK_INDEX.RIGHT_KNEE],
    ],
  },
  PUSHUP_INSUFFICIENT_DEPTH: {
    code: 'PUSHUP_INSUFFICIENT_DEPTH',
    exerciseCode: 'pushup',
    label: '下放深度不足',
    voiceCue: '胸部再下放低一些，充分屈肘',
    highlightSegments: BOTH_ARMS_SEGMENTS,
  },
  PUSHUP_HIP_SAG_OR_PIKE: {
    code: 'PUSHUP_HIP_SAG_OR_PIKE',
    exerciseCode: 'pushup',
    label: '塌腰或翘臀失稳',
    voiceCue: '收紧核心和臀部，保持身体呈一条直线',
    highlightSegments: [
      [POSE_LANDMARK_INDEX.LEFT_SHOULDER, POSE_LANDMARK_INDEX.LEFT_HIP],
      [POSE_LANDMARK_INDEX.LEFT_HIP, POSE_LANDMARK_INDEX.LEFT_ANKLE],
      [POSE_LANDMARK_INDEX.RIGHT_SHOULDER, POSE_LANDMARK_INDEX.RIGHT_HIP],
      [POSE_LANDMARK_INDEX.RIGHT_HIP, POSE_LANDMARK_INDEX.RIGHT_ANKLE],
    ],
  },
  PUSHUP_FAST_ECCENTRIC: {
    code: 'PUSHUP_FAST_ECCENTRIC',
    exerciseCode: 'pushup',
    label: '离心下放过快',
    voiceCue: '下放速度太快了，请控制离心节奏',
    highlightSegments: BOTH_ARMS_SEGMENTS,
  },
  BICEP_CURL_INSUFFICIENT_RANGE: {
    code: 'BICEP_CURL_INSUFFICIENT_RANGE',
    exerciseCode: 'bicep_curl',
    label: '上举幅度不足',
    voiceCue: '弯举再抬高一点，充分收缩肱二头肌',
    highlightSegments: BOTH_ARMS_SEGMENTS,
  },
  BICEP_CURL_ELBOW_SWING: {
    code: 'BICEP_CURL_ELBOW_SWING',
    exerciseCode: 'bicep_curl',
    label: '肘部前移/借力晃动',
    voiceCue: '大臂贴紧躯干，不要前移肘部或晃身借力',
    highlightSegments: [
      [POSE_LANDMARK_INDEX.LEFT_SHOULDER, POSE_LANDMARK_INDEX.LEFT_ELBOW],
      [POSE_LANDMARK_INDEX.RIGHT_SHOULDER, POSE_LANDMARK_INDEX.RIGHT_ELBOW],
      ...TORSO_SEGMENTS,
    ],
  },
  SHOULDER_PRESS_INCOMPLETE_LOCKOUT: {
    code: 'SHOULDER_PRESS_INCOMPLETE_LOCKOUT',
    exerciseCode: 'shoulder_press',
    label: '顶部未推直',
    voiceCue: '手臂再向上推直一些，顶部充分锁定',
    highlightSegments: BOTH_ARMS_SEGMENTS,
  },
  SHOULDER_PRESS_TRUNK_LEAN: {
    code: 'SHOULDER_PRESS_TRUNK_LEAN',
    exerciseCode: 'shoulder_press',
    label: '躯干过度后仰/侧倾',
    voiceCue: '收紧核心与肋骨，不要后仰或侧倾借力',
    highlightSegments: TORSO_SEGMENTS,
  },
  LUNGE_INSUFFICIENT_DEPTH: {
    code: 'LUNGE_INSUFFICIENT_DEPTH',
    exerciseCode: 'lunge',
    label: '下蹲深度不足',
    voiceCue: '弓箭步再蹲深一点，前侧膝角尽量接近九十度',
    highlightSegments: BOTH_LEGS_SEGMENTS,
  },
  LUNGE_EXCESSIVE_LEAN: {
    code: 'LUNGE_EXCESSIVE_LEAN',
    exerciseCode: 'lunge',
    label: '躯干过度前倾',
    voiceCue: '挺直上半身，核心收紧不要向前倾倒',
    highlightSegments: TORSO_SEGMENTS,
  },
  GLUTE_BRIDGE_INCOMPLETE_EXTENSION: {
    code: 'GLUTE_BRIDGE_INCOMPLETE_EXTENSION',
    exerciseCode: 'glute_bridge',
    label: '顶峰髋部未充分伸直',
    voiceCue: '顶峰时夹紧臀部，将髋部充分顶起伸直',
    highlightSegments: HIP_EXTENSION_SEGMENTS,
  },
  GLUTE_BRIDGE_INCOMPLETE_RESET: {
    code: 'GLUTE_BRIDGE_INCOMPLETE_RESET',
    exerciseCode: 'glute_bridge',
    label: '下放未复位',
    voiceCue: '每次下放让臀部充分回落接近地面，再进行下一次顶髋',
    highlightSegments: HIP_EXTENSION_SEGMENTS,
  },
}

export const MAX_SNAPSHOTS_PER_SESSION = 5

export type SnapshotTriggerAction =
  | 'none'
  | 'capture_bottom_candidate'
  | 'capture_error_worst_frame'
  | 'promote_bottom_candidate'
  | 'commit_rep_snapshot'

export interface SnapshotSignal {
  shouldCapture: boolean
  action: SnapshotTriggerAction
  reasonErrorCode: FormErrorCode | null
  severityScore: number
  repIndex: number | null
  remainingQuota: number
}

export interface RepCompletedEvent {
  repIndex: number
  exerciseCode: VisionExerciseCode
  startTimestampMs: number
  bottomTimestampMs: number
  endTimestampMs: number
  /** Non-negative offset (ms) from the effective set origin; paused intervals excluded. */
  startOffsetMs: number
  endOffsetMs: number
  durationMs: number
  eccentricMs: number
  minPrimaryAngleDeg: number
  maxTrunkLeanDeg: number | null
  minBodyLineAngleDeg: number | null
  minKneeAnkleRatio: number | null
  errorCodes: FormErrorCode[]
  angleDeviations: AngleDeviation[]
  qualityScore: number
  isAnomalous: boolean
  shouldCaptureSnapshot: boolean
  snapshotErrorCode: FormErrorCode | null
}

/**
 * Common telemetry shape shared across all 6 exercise strategies so runners,
 * renderers, and UI views consume metrics uniformly without exercise-specific branching.
 */
export interface UnifiedFrameMetrics {
  primaryAngleDeg: number | null
  rawPrimaryAngleDeg: number | null
  secondaryAngleDeg: number | null
  tertiaryMetricValue: number | null
  activeSide: ActiveBodySide | null
}

export interface SquatFrameMetrics extends UnifiedFrameMetrics {
  rawKneeAngleDeg: number | null
  filteredKneeAngleDeg: number | null
  hipAngleDeg: number | null
  trunkLeanAngleDeg: number | null
  kneeAnkleRatio: number | null
}

export interface PushupFrameMetrics extends UnifiedFrameMetrics {
  rawElbowAngleDeg: number | null
  filteredElbowAngleDeg: number | null
  bodyLineAngleDeg: number | null
}

export interface BicepCurlFrameMetrics extends UnifiedFrameMetrics {
  rawElbowAngleDeg: number | null
  filteredElbowAngleDeg: number | null
  elbowDriftAngleDeg: number | null
  trunkLeanAngleDeg: number | null
}

export interface ShoulderPressFrameMetrics extends UnifiedFrameMetrics {
  rawElbowAngleDeg: number | null
  filteredElbowAngleDeg: number | null
  trunkLeanAngleDeg: number | null
}

export interface LungeFrameMetrics extends UnifiedFrameMetrics {
  rawKneeAngleDeg: number | null
  filteredKneeAngleDeg: number | null
  hipAngleDeg: number | null
  trunkLeanAngleDeg: number | null
}

export interface GluteBridgeFrameMetrics extends UnifiedFrameMetrics {
  rawHipAngleDeg: number | null
  filteredHipAngleDeg: number | null
  kneeAngleDeg: number | null
}

export interface ExerciseFrameOutput<TMetrics extends UnifiedFrameMetrics = UnifiedFrameMetrics> {
  exerciseCode: VisionExerciseCode
  timestampMs: number
  phase: ExercisePhase
  phaseTransitions: ExercisePhase[]
  repCount: number
  trackingLost: boolean
  metrics: TMetrics
  activeErrors: FormErrorCode[]
  newlyTriggeredErrors: FormErrorCode[]
  highlightSegments: SkeletonSegment[]
  snapshotSignal: SnapshotSignal
  completedRep: RepCompletedEvent | null
}

export interface SessionMetricsSummary {
  exerciseCode: VisionExerciseCode
  validReps: number
  overallScore: number
  totalDurationMs: number
  errorCounts: Partial<Record<FormErrorCode, number>>
  committedSnapshotCount: number
  remainingSnapshotQuota: number
}

export interface ExerciseStateMachineOptions {
  maxSnapshotsPerSession?: number
}

export interface ExerciseStateMachine<
  TMetrics extends UnifiedFrameMetrics = UnifiedFrameMetrics,
> {
  readonly exerciseCode: VisionExerciseCode
  readonly currentPhase: ExercisePhase
  readonly repCount: number
  processFrame(
    landmarks: readonly NormalizedLandmark[],
    timestampMs: number,
  ): ExerciseFrameOutput<TMetrics>
  getCompletedReps(): readonly RepCompletedEvent[]
  getSessionSummary(): SessionMetricsSummary
  reset(): void
}

export type CameraViewRecommendation = 'front' | 'side' | 'front_or_45deg'

export interface AngleSectorConfig {
  id: string
  labelPrefix: string
  leftTriplet: readonly [PoseLandmarkIndex, PoseLandmarkIndex, PoseLandmarkIndex]
  rightTriplet: readonly [PoseLandmarkIndex, PoseLandmarkIndex, PoseLandmarkIndex]
  radiusScale: number
  drawRightWhenBoth: boolean
  errorCodes: readonly FormErrorCode[]
}

export interface ExercisePhaseStepConfig {
  key: ExercisePhase
  label: string
  subLabel: string
}

export interface ExerciseMetricDisplayConfig {
  primaryLabel: string
  primaryTarget: string
  primaryShortBadge: string
  secondaryLabel: string
  secondaryTarget: string
  secondaryShortBadge: string
  tertiaryLabel: string
  tertiaryTarget: string
  tertiaryMode: 'ratio' | 'angle' | 'session_score'
  reviewPrimaryMetricLabel: string
}

export interface ExerciseStrategyDefinition {
  code: VisionExerciseCode
  name: string
  englishName: string
  shortName: string
  targetMuscleTags: readonly string[]
  recommendedView: CameraViewRecommendation
  recommendedViewLabel: string
  cameraHint: string
  defaultTargetReps: number
  sandboxVideoPath: string
  /** Finite duration (ms) of the built-in 30 FPS procedural sandbox demo script played once. */
  sandboxScriptDurationMs: number
  phaseSteps: readonly ExercisePhaseStepConfig[]
  metricsDisplay: ExerciseMetricDisplayConfig
  angleSectors: readonly AngleSectorConfig[]
  errorCodes: readonly FormErrorCode[]
  createStateMachine: (options?: ExerciseStateMachineOptions) => ExerciseStateMachine
}
