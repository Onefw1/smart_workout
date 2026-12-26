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

export type VisionExerciseCode = 'squat' | 'pushup'

export type SquatErrorCode =
  | 'SQUAT_INSUFFICIENT_DEPTH'
  | 'SQUAT_EXCESSIVE_LEAN'
  | 'SQUAT_KNEE_VALGUS'

export type PushupErrorCode =
  | 'PUSHUP_INSUFFICIENT_DEPTH'
  | 'PUSHUP_HIP_SAG_OR_PIKE'
  | 'PUSHUP_FAST_ECCENTRIC'

export type FormErrorCode = SquatErrorCode | PushupErrorCode

export const EXERCISE_PHASES = [
  'IDLE',
  'DESCENDING',
  'BOTTOM',
  'ASCENDING',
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
}

export type SkeletonSegment = readonly [PoseLandmarkIndex, PoseLandmarkIndex]

export interface FormErrorMetadata {
  code: FormErrorCode
  exerciseCode: VisionExerciseCode
  label: string
  voiceCue: string
  highlightSegments: readonly SkeletonSegment[]
}

export const FORM_ERROR_METADATA: Readonly<Record<FormErrorCode, FormErrorMetadata>> = {
  SQUAT_INSUFFICIENT_DEPTH: {
    code: 'SQUAT_INSUFFICIENT_DEPTH',
    exerciseCode: 'squat',
    label: '下蹲深度不足',
    voiceCue: '下蹲再深一点，大腿尽量平行地面',
    highlightSegments: [
      [POSE_LANDMARK_INDEX.LEFT_HIP, POSE_LANDMARK_INDEX.LEFT_KNEE],
      [POSE_LANDMARK_INDEX.LEFT_KNEE, POSE_LANDMARK_INDEX.LEFT_ANKLE],
      [POSE_LANDMARK_INDEX.RIGHT_HIP, POSE_LANDMARK_INDEX.RIGHT_KNEE],
      [POSE_LANDMARK_INDEX.RIGHT_KNEE, POSE_LANDMARK_INDEX.RIGHT_ANKLE],
    ],
  },
  SQUAT_EXCESSIVE_LEAN: {
    code: 'SQUAT_EXCESSIVE_LEAN',
    exerciseCode: 'squat',
    label: '躯干过度前倾',
    voiceCue: '保持背部挺直，减少身体过度前倾',
    highlightSegments: [
      [POSE_LANDMARK_INDEX.LEFT_SHOULDER, POSE_LANDMARK_INDEX.LEFT_HIP],
      [POSE_LANDMARK_INDEX.RIGHT_SHOULDER, POSE_LANDMARK_INDEX.RIGHT_HIP],
    ],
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
    highlightSegments: [
      [POSE_LANDMARK_INDEX.LEFT_SHOULDER, POSE_LANDMARK_INDEX.LEFT_ELBOW],
      [POSE_LANDMARK_INDEX.LEFT_ELBOW, POSE_LANDMARK_INDEX.LEFT_WRIST],
      [POSE_LANDMARK_INDEX.RIGHT_SHOULDER, POSE_LANDMARK_INDEX.RIGHT_ELBOW],
      [POSE_LANDMARK_INDEX.RIGHT_ELBOW, POSE_LANDMARK_INDEX.RIGHT_WRIST],
    ],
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
    highlightSegments: [
      [POSE_LANDMARK_INDEX.LEFT_SHOULDER, POSE_LANDMARK_INDEX.LEFT_ELBOW],
      [POSE_LANDMARK_INDEX.LEFT_ELBOW, POSE_LANDMARK_INDEX.LEFT_WRIST],
      [POSE_LANDMARK_INDEX.RIGHT_SHOULDER, POSE_LANDMARK_INDEX.RIGHT_ELBOW],
      [POSE_LANDMARK_INDEX.RIGHT_ELBOW, POSE_LANDMARK_INDEX.RIGHT_WRIST],
    ],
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

export interface SquatFrameMetrics {
  rawKneeAngleDeg: number | null
  filteredKneeAngleDeg: number | null
  hipAngleDeg: number | null
  trunkLeanAngleDeg: number | null
  kneeAnkleRatio: number | null
  activeSide: ActiveBodySide | null
}

export interface PushupFrameMetrics {
  rawElbowAngleDeg: number | null
  filteredElbowAngleDeg: number | null
  bodyLineAngleDeg: number | null
  activeSide: ActiveBodySide | null
}

export interface ExerciseFrameOutput<TMetrics> {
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
