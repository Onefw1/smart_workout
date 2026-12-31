// Pure TypeScript AR ghost standard-reference geometry engine for the AI Trainer HUD.
// Produces normalized [0, 1] line / safety-envelope primitives for all 6 vision exercises,
// hiding gracefully when required landmarks are unreliable. Zero DOM/BOM/Canvas/Vue dependencies.

import { calculateAngle2D, clamp, isValidLandmark } from './geometry'
import {
  POSE_LANDMARK_INDEX,
  type ActiveBodySide,
  type NormalizedLandmark,
  type Point2D,
  type VisionExerciseCode,
} from './types'

export const GHOST_VISIBILITY_MIN = 0.5
export const GHOST_SQUAT_TORSO_LIMIT_DEG = 45
export const GHOST_LUNGE_TORSO_LIMIT_DEG = 30
export const GHOST_BICEP_CURL_DRIFT_LIMIT_DEG = 30
export const GHOST_SHOULDER_PRESS_TRUNK_LIMIT_DEG = 20
export const GHOST_PUSHUP_BODY_LINE_MIN_DEG = 160
export const GHOST_GLUTE_BRIDGE_HIP_MIN_DEG = 165

export type GhostGuideTone = 'safe' | 'error'

export interface GhostGuideLinePrimitive {
  kind: 'line'
  x1: number
  y1: number
  x2: number
  y2: number
  /** `error` marks an out-of-envelope boundary drawn in coral red. */
  tone: GhostGuideTone
  dashed: boolean
}

export interface GhostGuidePolygonPrimitive {
  kind: 'polygon'
  points: readonly Point2D[]
  tone: GhostGuideTone
  dashed: boolean
}

export type GhostGuidePrimitive = GhostGuideLinePrimitive | GhostGuidePolygonPrimitive

export interface GhostGuideOverlay {
  exerciseCode: VisionExerciseCode
  primitives: readonly GhostGuidePrimitive[]
  /** True when the current posture breaches the safety envelope (boundary turns coral red). */
  outOfBounds: boolean
  /** Measured guard angle in degrees (trunk lean, body line, drift or hip extension). */
  measuredAngleDeg: number | null
  /** Safe boundary threshold in degrees. */
  safeLimitDeg: number | null
}

export interface GhostGuideInput {
  exerciseCode: VisionExerciseCode
  landmarks: readonly NormalizedLandmark[]
  activeSide?: ActiveBodySide | null
  trackingLost?: boolean
}

function r4(value: number): number {
  return Math.round(value * 10000) / 10000
}

function visibleLandmark(
  landmarks: readonly NormalizedLandmark[],
  index: number,
  minVisibility: number,
): NormalizedLandmark | null {
  const lm = landmarks[index]
  if (!isValidLandmark(lm) || lm.visibility < minVisibility) return null
  return lm
}

function toPoint(lm: NormalizedLandmark): Point2D {
  return { x: lm.x, y: lm.y }
}

function distance(a: Point2D, b: Point2D): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

/**
 * Bilateral anchor resolution: both sides above `bothThreshold` -> midpoint;
 * otherwise active side when valid; otherwise the valid side with higher visibility.
 */
function resolvePairPoint(
  landmarks: readonly NormalizedLandmark[],
  leftIndex: number,
  rightIndex: number,
  activeSide: ActiveBodySide | null,
  bothThreshold: number = GHOST_VISIBILITY_MIN,
): Point2D | null {
  const left = visibleLandmark(landmarks, leftIndex, GHOST_VISIBILITY_MIN)
  const right = visibleLandmark(landmarks, rightIndex, GHOST_VISIBILITY_MIN)
  if (left && right && left.visibility >= bothThreshold && right.visibility >= bothThreshold) {
    return { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 }
  }
  if (activeSide === 'left' && left) return toPoint(left)
  if (activeSide === 'right' && right) return toPoint(right)
  if (left && right) {
    return left.visibility >= right.visibility ? toPoint(left) : toPoint(right)
  }
  if (left) return toPoint(left)
  if (right) return toPoint(right)
  return null
}

/** Resolves the reference knee: lunge tracks the active/lead knee, squat uses the knee midpoint. */
function resolveKneePoint(
  landmarks: readonly NormalizedLandmark[],
  activeSide: ActiveBodySide | null,
  preferActive: boolean,
): Point2D | null {
  const left = visibleLandmark(landmarks, POSE_LANDMARK_INDEX.LEFT_KNEE, GHOST_VISIBILITY_MIN)
  const right = visibleLandmark(landmarks, POSE_LANDMARK_INDEX.RIGHT_KNEE, GHOST_VISIBILITY_MIN)
  if (!left && !right) return null
  if (preferActive) {
    if (activeSide === 'left' && left) return toPoint(left)
    if (activeSide === 'right' && right) return toPoint(right)
    if (left && right) {
      return left.visibility >= right.visibility ? toPoint(left) : toPoint(right)
    }
    return toPoint((left ?? right) as NormalizedLandmark)
  }
  if (left && right) {
    return { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 }
  }
  return toPoint((left ?? right) as NormalizedLandmark)
}

interface ArmSelection {
  shoulder: Point2D
  elbow: Point2D
  wrist: Point2D | null
  score: number
}

/** Picks the active / higher-visibility arm chain. `requireWrist` demands a reliable wrist. */
function pickArm(
  landmarks: readonly NormalizedLandmark[],
  activeSide: ActiveBodySide | null,
  requireWrist: boolean,
): ArmSelection | null {
  const build = (sIdx: number, eIdx: number, wIdx: number): ArmSelection | null => {
    const s = visibleLandmark(landmarks, sIdx, GHOST_VISIBILITY_MIN)
    const e = visibleLandmark(landmarks, eIdx, GHOST_VISIBILITY_MIN)
    const w = visibleLandmark(landmarks, wIdx, GHOST_VISIBILITY_MIN)
    if (!s || !e) return null
    if (requireWrist && !w) return null
    const score = Math.min(s.visibility, e.visibility, w ? w.visibility : 1)
    return {
      shoulder: toPoint(s),
      elbow: toPoint(e),
      wrist: w ? toPoint(w) : null,
      score,
    }
  }

  const left = build(
    POSE_LANDMARK_INDEX.LEFT_SHOULDER,
    POSE_LANDMARK_INDEX.LEFT_ELBOW,
    POSE_LANDMARK_INDEX.LEFT_WRIST,
  )
  const right = build(
    POSE_LANDMARK_INDEX.RIGHT_SHOULDER,
    POSE_LANDMARK_INDEX.RIGHT_ELBOW,
    POSE_LANDMARK_INDEX.RIGHT_WRIST,
  )
  if (activeSide === 'left' && left) return left
  if (activeSide === 'right' && right) return right
  if (left && right) return left.score >= right.score ? left : right
  return left ?? right
}

/** Trunk forward lean: angle between hip->shoulder vector and straight up (0..180 deg). */
function measureTrunkLeanDeg(hip: Point2D, shoulder: Point2D): number | null {
  const dx = shoulder.x - hip.x
  const dy = shoulder.y - hip.y
  if (Math.hypot(dx, dy) < 1e-6) return null
  return Math.atan2(Math.abs(dx), -dy) * (180 / Math.PI)
}

/** Upper-arm drift: angle between shoulder->elbow vector and straight down (0..180 deg). */
function measureUpperArmDriftDeg(shoulder: Point2D, elbow: Point2D): number | null {
  const dx = elbow.x - shoulder.x
  const dy = elbow.y - shoulder.y
  if (Math.hypot(dx, dy) < 1e-6) return null
  return Math.atan2(Math.abs(dx), dy) * (180 / Math.PI)
}

/**
 * Builds a filled safety-envelope wedge polygon around `centerAngleRad`.
 * Angle convention matches normalized image coordinates (0 = +x, +PI/2 = down, -PI/2 = up).
 */
function buildSectorPolygon(
  vertex: Point2D,
  radius: number,
  centerAngleRad: number,
  halfAngleDeg: number,
  tone: GhostGuideTone,
): GhostGuidePolygonPrimitive {
  const halfRad = (halfAngleDeg * Math.PI) / 180
  const start = centerAngleRad - halfRad
  const end = centerAngleRad + halfRad
  const steps = 10
  const points: Point2D[] = [{ x: r4(vertex.x), y: r4(vertex.y) }]
  for (let i = 0; i <= steps; i += 1) {
    const angle = start + ((end - start) * i) / steps
    points.push({
      x: r4(vertex.x + Math.cos(angle) * radius),
      y: r4(vertex.y + Math.sin(angle) * radius),
    })
  }
  return { kind: 'polygon', points, tone, dashed: false }
}

function buildTorsoEnvelopeGuide(
  exerciseCode: VisionExerciseCode,
  landmarks: readonly NormalizedLandmark[],
  activeSide: ActiveBodySide | null,
  limitDeg: number,
): GhostGuideOverlay | null {
  const hip = resolvePairPoint(
    landmarks,
    POSE_LANDMARK_INDEX.LEFT_HIP,
    POSE_LANDMARK_INDEX.RIGHT_HIP,
    activeSide,
  )
  const shoulder = resolvePairPoint(
    landmarks,
    POSE_LANDMARK_INDEX.LEFT_SHOULDER,
    POSE_LANDMARK_INDEX.RIGHT_SHOULDER,
    activeSide,
  )
  const knee = resolveKneePoint(landmarks, activeSide, exerciseCode === 'lunge')
  if (!hip || !shoulder || !knee) return null

  const leanDeg = measureTrunkLeanDeg(hip, shoulder)
  if (leanDeg === null) return null

  const outOfBounds = leanDeg > limitDeg + 1e-6
  const radius = clamp(distance(hip, shoulder), 0.14, 0.45)
  const primitives: GhostGuidePrimitive[] = [
    {
      kind: 'line',
      x1: 0.04,
      y1: r4(knee.y),
      x2: 0.96,
      y2: r4(knee.y),
      tone: 'safe',
      dashed: true,
    },
    buildSectorPolygon(hip, radius, -Math.PI / 2, limitDeg, outOfBounds ? 'error' : 'safe'),
  ]

  return {
    exerciseCode,
    primitives,
    outOfBounds,
    measuredAngleDeg: r4(leanDeg),
    safeLimitDeg: limitDeg,
  }
}

function buildPushupGuide(
  landmarks: readonly NormalizedLandmark[],
  activeSide: ActiveBodySide | null,
): GhostGuideOverlay | null {
  const shoulder = resolvePairPoint(
    landmarks,
    POSE_LANDMARK_INDEX.LEFT_SHOULDER,
    POSE_LANDMARK_INDEX.RIGHT_SHOULDER,
    activeSide,
  )
  const hip = resolvePairPoint(
    landmarks,
    POSE_LANDMARK_INDEX.LEFT_HIP,
    POSE_LANDMARK_INDEX.RIGHT_HIP,
    activeSide,
  )
  const ankle = resolvePairPoint(
    landmarks,
    POSE_LANDMARK_INDEX.LEFT_ANKLE,
    POSE_LANDMARK_INDEX.RIGHT_ANKLE,
    activeSide,
  )
  if (!shoulder || !hip || !ankle) return null

  const bodyLineDeg = calculateAngle2D(shoulder, hip, ankle)
  if (bodyLineDeg === null) return null

  const outOfBounds = bodyLineDeg < GHOST_PUSHUP_BODY_LINE_MIN_DEG - 1e-6
  const primitives: GhostGuidePrimitive[] = [
    {
      kind: 'line',
      x1: r4(shoulder.x),
      y1: r4(shoulder.y),
      x2: r4(ankle.x),
      y2: r4(ankle.y),
      tone: outOfBounds ? 'error' : 'safe',
      dashed: true,
    },
  ]

  return {
    exerciseCode: 'pushup',
    primitives,
    outOfBounds,
    measuredAngleDeg: r4(bodyLineDeg),
    safeLimitDeg: GHOST_PUSHUP_BODY_LINE_MIN_DEG,
  }
}

function buildBicepCurlGuide(
  landmarks: readonly NormalizedLandmark[],
  activeSide: ActiveBodySide | null,
): GhostGuideOverlay | null {
  const arm = pickArm(landmarks, activeSide, false)
  if (!arm) return null

  const driftDeg = measureUpperArmDriftDeg(arm.shoulder, arm.elbow)
  if (driftDeg === null) return null

  const outOfBounds = driftDeg > GHOST_BICEP_CURL_DRIFT_LIMIT_DEG + 1e-6
  const radius = clamp(distance(arm.shoulder, arm.elbow), 0.08, 0.45)
  const primitives: GhostGuidePrimitive[] = [
    buildSectorPolygon(
      arm.shoulder,
      radius,
      Math.PI / 2,
      GHOST_BICEP_CURL_DRIFT_LIMIT_DEG,
      outOfBounds ? 'error' : 'safe',
    ),
    {
      kind: 'line',
      x1: r4(arm.shoulder.x),
      y1: r4(arm.shoulder.y),
      x2: r4(arm.shoulder.x),
      y2: r4(arm.shoulder.y + radius),
      tone: 'safe',
      dashed: true,
    },
  ]

  return {
    exerciseCode: 'bicep_curl',
    primitives,
    outOfBounds,
    measuredAngleDeg: r4(driftDeg),
    safeLimitDeg: GHOST_BICEP_CURL_DRIFT_LIMIT_DEG,
  }
}

function buildShoulderPressGuide(
  landmarks: readonly NormalizedLandmark[],
  activeSide: ActiveBodySide | null,
): GhostGuideOverlay | null {
  const hip = resolvePairPoint(
    landmarks,
    POSE_LANDMARK_INDEX.LEFT_HIP,
    POSE_LANDMARK_INDEX.RIGHT_HIP,
    activeSide,
  )
  const shoulder = resolvePairPoint(
    landmarks,
    POSE_LANDMARK_INDEX.LEFT_SHOULDER,
    POSE_LANDMARK_INDEX.RIGHT_SHOULDER,
    activeSide,
  )
  if (!hip || !shoulder) return null

  const leanDeg = measureTrunkLeanDeg(hip, shoulder)
  if (leanDeg === null) return null

  const arm = pickArm(landmarks, activeSide, true)
  if (!arm || !arm.wrist) return null

  const outOfBounds = leanDeg > GHOST_SHOULDER_PRESS_TRUNK_LIMIT_DEG + 1e-6
  const radius = clamp(distance(hip, shoulder), 0.14, 0.45)
  const armLength = distance(arm.shoulder, arm.elbow) + distance(arm.elbow, arm.wrist)
  const yTop = r4(shoulder.y - armLength)
  const x1 = clamp(r4(shoulder.x - 0.22), 0.04, 0.96)
  const x2 = clamp(r4(shoulder.x + 0.22), 0.04, 0.96)

  const primitives: GhostGuidePrimitive[] = [
    buildSectorPolygon(
      hip,
      radius,
      -Math.PI / 2,
      GHOST_SHOULDER_PRESS_TRUNK_LIMIT_DEG,
      outOfBounds ? 'error' : 'safe',
    ),
    {
      kind: 'line',
      x1,
      y1: yTop,
      x2,
      y2: yTop,
      tone: 'safe',
      dashed: true,
    },
  ]

  return {
    exerciseCode: 'shoulder_press',
    primitives,
    outOfBounds,
    measuredAngleDeg: r4(leanDeg),
    safeLimitDeg: GHOST_SHOULDER_PRESS_TRUNK_LIMIT_DEG,
  }
}

function buildGluteBridgeGuide(
  landmarks: readonly NormalizedLandmark[],
  activeSide: ActiveBodySide | null,
): GhostGuideOverlay | null {
  const shoulder = resolvePairPoint(
    landmarks,
    POSE_LANDMARK_INDEX.LEFT_SHOULDER,
    POSE_LANDMARK_INDEX.RIGHT_SHOULDER,
    activeSide,
  )
  const hip = resolvePairPoint(
    landmarks,
    POSE_LANDMARK_INDEX.LEFT_HIP,
    POSE_LANDMARK_INDEX.RIGHT_HIP,
    activeSide,
  )
  const knee = resolvePairPoint(
    landmarks,
    POSE_LANDMARK_INDEX.LEFT_KNEE,
    POSE_LANDMARK_INDEX.RIGHT_KNEE,
    activeSide,
  )
  if (!shoulder || !hip || !knee) return null

  const hipAngleDeg = calculateAngle2D(shoulder, hip, knee)
  if (hipAngleDeg === null) return null

  const outOfBounds = hipAngleDeg < GHOST_GLUTE_BRIDGE_HIP_MIN_DEG - 1e-6
  const primitives: GhostGuidePrimitive[] = [
    {
      kind: 'line',
      x1: r4(shoulder.x),
      y1: r4(shoulder.y),
      x2: r4(knee.x),
      y2: r4(knee.y),
      tone: outOfBounds ? 'error' : 'safe',
      dashed: true,
    },
  ]

  return {
    exerciseCode: 'glute_bridge',
    primitives,
    outOfBounds,
    measuredAngleDeg: r4(hipAngleDeg),
    safeLimitDeg: GHOST_GLUTE_BRIDGE_HIP_MIN_DEG,
  }
}

/**
 * Computes normalized AR ghost guide primitives for the active exercise frame.
 * Returns `null` when tracking is lost or required landmarks fall below 0.50 visibility.
 */
export function computeGhostGuide(input: GhostGuideInput): GhostGuideOverlay | null {
  const { exerciseCode, landmarks, activeSide = null, trackingLost = false } = input
  if (trackingLost || landmarks.length === 0) return null

  switch (exerciseCode) {
    case 'squat':
      return buildTorsoEnvelopeGuide(
        'squat',
        landmarks,
        activeSide,
        GHOST_SQUAT_TORSO_LIMIT_DEG,
      )
    case 'lunge':
      return buildTorsoEnvelopeGuide(
        'lunge',
        landmarks,
        activeSide,
        GHOST_LUNGE_TORSO_LIMIT_DEG,
      )
    case 'pushup':
      return buildPushupGuide(landmarks, activeSide)
    case 'bicep_curl':
      return buildBicepCurlGuide(landmarks, activeSide)
    case 'shoulder_press':
      return buildShoulderPressGuide(landmarks, activeSide)
    case 'glute_bridge':
      return buildGluteBridgeGuide(landmarks, activeSide)
    default:
      return null
  }
}
