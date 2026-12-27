// Pure TypeScript biomechanical geometry, visibility gating, smoothing, and debounce utilities.
// Strictly aligned with docs/04-core-implementation.md §1.1.

import {
  POSE_LANDMARK_INDEX,
  type ActiveBodySide,
  type NormalizedLandmark,
  type Point2D,
} from './types'

export const VISIBILITY_MIN = 0.5
export const VISIBILITY_BOTH = 0.65
export const VECTOR_EPSILON = 1e-6
export const FRONT_VIEW_HIP_WIDTH_MIN = 0.08
export const FRONT_VIEW_ANKLE_WIDTH_MIN = 0.06
export const TRACKING_LOST_RESET_MS = 1500

export interface PairedAngleResult {
  angleDeg: number | null
  activeSide: ActiveBodySide | null
  leftAngleDeg: number | null
  rightAngleDeg: number | null
}

export function clamp(value: number, min: number, max: number): number {
  if (value < min) return min
  if (value > max) return max
  return value
}

export function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals
  return Math.round((value + Number.EPSILON) * factor) / factor
}

export function isValidLandmark(landmark: NormalizedLandmark | undefined): landmark is NormalizedLandmark {
  if (!landmark) return false
  return (
    Number.isFinite(landmark.x) &&
    Number.isFinite(landmark.y) &&
    Number.isFinite(landmark.visibility)
  )
}

/**
 * Computes the 2D angle (in degrees, [0, 180]) formed at vertex B by segments BA and BC
 * using vector dot product. Returns null if either vector magnitude is smaller than 1e-6.
 */
export function calculateAngle2D(a: Point2D, b: Point2D, c: Point2D): number | null {
  const ux = a.x - b.x
  const uy = a.y - b.y
  const vx = c.x - b.x
  const vy = c.y - b.y

  const normU = Math.hypot(ux, uy)
  const normV = Math.hypot(vx, vy)
  if (normU < VECTOR_EPSILON || normV < VECTOR_EPSILON) {
    return null
  }

  const cosTheta = clamp((ux * vx + uy * vy) / (normU * normV), -1.0, 1.0)
  return Math.acos(cosTheta) * (180 / Math.PI)
}

function evaluateTriplet(
  landmarks: readonly NormalizedLandmark[],
  indices: readonly [number, number, number],
): { angleDeg: number | null; minVis: number; avgVis: number } {
  const a = landmarks[indices[0]]
  const b = landmarks[indices[1]]
  const c = landmarks[indices[2]]
  if (!isValidLandmark(a) || !isValidLandmark(b) || !isValidLandmark(c)) {
    return { angleDeg: null, minVis: 0, avgVis: 0 }
  }

  const minVis = Math.min(a.visibility, b.visibility, c.visibility)
  const avgVis = (a.visibility + b.visibility + c.visibility) / 3
  const angleDeg = calculateAngle2D(a, b, c)
  return { angleDeg, minVis, avgVis }
}

/**
 * Visibility-gated bilateral joint angle selection per docs/04-core-implementation.md §1.1:
 * 1. If both sides have min visibility >= 0.65, average left and right angles.
 * 2. Otherwise select the side with higher average visibility whose min visibility >= 0.50.
 * 3. If neither side meets 0.50, return null (tracking_lost).
 */
export function computePairedJointAngle(
  landmarks: readonly NormalizedLandmark[],
  leftIndices: readonly [number, number, number],
  rightIndices: readonly [number, number, number],
): PairedAngleResult {
  const left = evaluateTriplet(landmarks, leftIndices)
  const right = evaluateTriplet(landmarks, rightIndices)

  const leftBothReady = left.minVis >= VISIBILITY_BOTH && left.angleDeg !== null
  const rightBothReady = right.minVis >= VISIBILITY_BOTH && right.angleDeg !== null
  if (leftBothReady && rightBothReady && left.angleDeg !== null && right.angleDeg !== null) {
    return {
      angleDeg: (left.angleDeg + right.angleDeg) / 2,
      activeSide: 'both',
      leftAngleDeg: left.angleDeg,
      rightAngleDeg: right.angleDeg,
    }
  }

  const leftValid = left.minVis >= VISIBILITY_MIN && left.angleDeg !== null
  const rightValid = right.minVis >= VISIBILITY_MIN && right.angleDeg !== null

  if (leftValid && rightValid) {
    if (left.avgVis >= right.avgVis) {
      return {
        angleDeg: left.angleDeg,
        activeSide: 'left',
        leftAngleDeg: left.angleDeg,
        rightAngleDeg: right.angleDeg,
      }
    }
    return {
      angleDeg: right.angleDeg,
      activeSide: 'right',
      leftAngleDeg: left.angleDeg,
      rightAngleDeg: right.angleDeg,
    }
  }

  if (leftValid) {
    return {
      angleDeg: left.angleDeg,
      activeSide: 'left',
      leftAngleDeg: left.angleDeg,
      rightAngleDeg: right.angleDeg,
    }
  }

  if (rightValid) {
    return {
      angleDeg: right.angleDeg,
      activeSide: 'right',
      leftAngleDeg: left.angleDeg,
      rightAngleDeg: right.angleDeg,
    }
  }

  return {
    angleDeg: null,
    activeSide: null,
    leftAngleDeg: left.angleDeg,
    rightAngleDeg: right.angleDeg,
  }
}

/** Knee angle: HIP - KNEE - ANKLE (23,25,27) / (24,26,28) */
export function computeKneeAngle(landmarks: readonly NormalizedLandmark[]): PairedAngleResult {
  return computePairedJointAngle(
    landmarks,
    [POSE_LANDMARK_INDEX.LEFT_HIP, POSE_LANDMARK_INDEX.LEFT_KNEE, POSE_LANDMARK_INDEX.LEFT_ANKLE],
    [POSE_LANDMARK_INDEX.RIGHT_HIP, POSE_LANDMARK_INDEX.RIGHT_KNEE, POSE_LANDMARK_INDEX.RIGHT_ANKLE],
  )
}

/** Hip angle (for sector overlay): SHOULDER - HIP - KNEE (11,23,25) / (12,24,26) */
export function computeHipAngle(landmarks: readonly NormalizedLandmark[]): PairedAngleResult {
  return computePairedJointAngle(
    landmarks,
    [POSE_LANDMARK_INDEX.LEFT_SHOULDER, POSE_LANDMARK_INDEX.LEFT_HIP, POSE_LANDMARK_INDEX.LEFT_KNEE],
    [
      POSE_LANDMARK_INDEX.RIGHT_SHOULDER,
      POSE_LANDMARK_INDEX.RIGHT_HIP,
      POSE_LANDMARK_INDEX.RIGHT_KNEE,
    ],
  )
}

/**
 * Trunk forward lean angle: angle between trunk vector (shoulder midpoint - hip midpoint)
 * and vertical upward unit vector (0, -1) in image coordinates (+y downward).
 * Falls back to the visible single shoulder-hip pair when one side is occluded.
 */
export function computeTrunkLeanAngle(landmarks: readonly NormalizedLandmark[]): number | null {
  const ls = landmarks[POSE_LANDMARK_INDEX.LEFT_SHOULDER]
  const rs = landmarks[POSE_LANDMARK_INDEX.RIGHT_SHOULDER]
  const lh = landmarks[POSE_LANDMARK_INDEX.LEFT_HIP]
  const rh = landmarks[POSE_LANDMARK_INDEX.RIGHT_HIP]

  const leftOk =
    isValidLandmark(ls) &&
    isValidLandmark(lh) &&
    ls.visibility >= VISIBILITY_MIN &&
    lh.visibility >= VISIBILITY_MIN
  const rightOk =
    isValidLandmark(rs) &&
    isValidLandmark(rh) &&
    rs.visibility >= VISIBILITY_MIN &&
    rh.visibility >= VISIBILITY_MIN

  let shoulderPoint: Point2D
  let hipPoint: Point2D

  if (leftOk && rightOk && ls && rs && lh && rh) {
    shoulderPoint = { x: (ls.x + rs.x) / 2, y: (ls.y + rs.y) / 2 }
    hipPoint = { x: (lh.x + rh.x) / 2, y: (lh.y + rh.y) / 2 }
  } else if (leftOk && ls && lh) {
    shoulderPoint = { x: ls.x, y: ls.y }
    hipPoint = { x: lh.x, y: lh.y }
  } else if (rightOk && rs && rh) {
    shoulderPoint = { x: rs.x, y: rs.y }
    hipPoint = { x: rh.x, y: rh.y }
  } else {
    return null
  }

  const dx = shoulderPoint.x - hipPoint.x
  const dy = shoulderPoint.y - hipPoint.y
  const norm = Math.hypot(dx, dy)
  if (norm < VECTOR_EPSILON) {
    return null
  }

  const cosTheta = clamp(-dy / norm, -1.0, 1.0)
  return Math.acos(cosTheta) * (180 / Math.PI)
}

/**
 * Knee-to-ankle horizontal width ratio for frontal/semi-frontal valgus detection:
 * R_ka = |x_25 - x_26| / |x_27 - x_28|
 * Active only when landmarks 23..28 all have visibility >= 0.50,
 * |x_23 - x_24| >= 0.08, and |x_27 - x_28| >= 0.06.
 */
export function computeKneeAnkleRatio(landmarks: readonly NormalizedLandmark[]): number | null {
  const lh = landmarks[POSE_LANDMARK_INDEX.LEFT_HIP]
  const rh = landmarks[POSE_LANDMARK_INDEX.RIGHT_HIP]
  const lk = landmarks[POSE_LANDMARK_INDEX.LEFT_KNEE]
  const rk = landmarks[POSE_LANDMARK_INDEX.RIGHT_KNEE]
  const la = landmarks[POSE_LANDMARK_INDEX.LEFT_ANKLE]
  const ra = landmarks[POSE_LANDMARK_INDEX.RIGHT_ANKLE]

  if (
    !isValidLandmark(lh) ||
    !isValidLandmark(rh) ||
    !isValidLandmark(lk) ||
    !isValidLandmark(rk) ||
    !isValidLandmark(la) ||
    !isValidLandmark(ra)
  ) {
    return null
  }

  const minVis = Math.min(
    lh.visibility,
    rh.visibility,
    lk.visibility,
    rk.visibility,
    la.visibility,
    ra.visibility,
  )
  if (minVis < VISIBILITY_MIN) {
    return null
  }

  const hipWidth = Math.abs(lh.x - rh.x)
  const ankleWidth = Math.abs(la.x - ra.x)
  if (hipWidth < FRONT_VIEW_HIP_WIDTH_MIN || ankleWidth < FRONT_VIEW_ANKLE_WIDTH_MIN) {
    return null
  }

  const kneeWidth = Math.abs(lk.x - rk.x)
  return kneeWidth / ankleWidth
}

/** Elbow angle: SHOULDER - ELBOW - WRIST (11,13,15) / (12,14,16) */
export function computeElbowAngle(landmarks: readonly NormalizedLandmark[]): PairedAngleResult {
  return computePairedJointAngle(
    landmarks,
    [
      POSE_LANDMARK_INDEX.LEFT_SHOULDER,
      POSE_LANDMARK_INDEX.LEFT_ELBOW,
      POSE_LANDMARK_INDEX.LEFT_WRIST,
    ],
    [
      POSE_LANDMARK_INDEX.RIGHT_SHOULDER,
      POSE_LANDMARK_INDEX.RIGHT_ELBOW,
      POSE_LANDMARK_INDEX.RIGHT_WRIST,
    ],
  )
}

/** Body straight-line angle: SHOULDER - HIP - ANKLE (11,23,27) / (12,24,28) */
export function computeBodyLineAngle(landmarks: readonly NormalizedLandmark[]): PairedAngleResult {
  return computePairedJointAngle(
    landmarks,
    [
      POSE_LANDMARK_INDEX.LEFT_SHOULDER,
      POSE_LANDMARK_INDEX.LEFT_HIP,
      POSE_LANDMARK_INDEX.LEFT_ANKLE,
    ],
    [
      POSE_LANDMARK_INDEX.RIGHT_SHOULDER,
      POSE_LANDMARK_INDEX.RIGHT_HIP,
      POSE_LANDMARK_INDEX.RIGHT_ANKLE,
    ],
  )
}

/**
 * Lead (active/front) knee angle for lunge:
 * When both knees pass VISIBILITY_BOTH (0.65), picks the more flexed knee min(theta_L, theta_R)
 * so the active front leg is tracked cleanly without dilution by the rear leg.
 * Otherwise falls back to the higher-visibility valid side (>= 0.50).
 */
export function computeLeadKneeAngle(landmarks: readonly NormalizedLandmark[]): PairedAngleResult {
  const left = evaluateTriplet(landmarks, [
    POSE_LANDMARK_INDEX.LEFT_HIP,
    POSE_LANDMARK_INDEX.LEFT_KNEE,
    POSE_LANDMARK_INDEX.LEFT_ANKLE,
  ])
  const right = evaluateTriplet(landmarks, [
    POSE_LANDMARK_INDEX.RIGHT_HIP,
    POSE_LANDMARK_INDEX.RIGHT_KNEE,
    POSE_LANDMARK_INDEX.RIGHT_ANKLE,
  ])

  const leftBothReady = left.minVis >= VISIBILITY_BOTH && left.angleDeg !== null
  const rightBothReady = right.minVis >= VISIBILITY_BOTH && right.angleDeg !== null
  if (leftBothReady && rightBothReady && left.angleDeg !== null && right.angleDeg !== null) {
    if (left.angleDeg <= right.angleDeg) {
      return {
        angleDeg: left.angleDeg,
        activeSide: 'left',
        leftAngleDeg: left.angleDeg,
        rightAngleDeg: right.angleDeg,
      }
    }
    return {
      angleDeg: right.angleDeg,
      activeSide: 'right',
      leftAngleDeg: left.angleDeg,
      rightAngleDeg: right.angleDeg,
    }
  }

  return computeKneeAngle(landmarks)
}

function evaluateUpperArmDrift(
  landmarks: readonly NormalizedLandmark[],
  shoulderIdx: number,
  elbowIdx: number,
): { angleDeg: number | null; minVis: number; avgVis: number } {
  const s = landmarks[shoulderIdx]
  const e = landmarks[elbowIdx]
  if (!isValidLandmark(s) || !isValidLandmark(e)) {
    return { angleDeg: null, minVis: 0, avgVis: 0 }
  }
  const minVis = Math.min(s.visibility, e.visibility)
  const avgVis = (s.visibility + e.visibility) / 2
  const dx = e.x - s.x
  const dy = e.y - s.y
  const norm = Math.hypot(dx, dy)
  if (norm < VECTOR_EPSILON) {
    return { angleDeg: null, minVis, avgVis }
  }
  // Angle between upper-arm vector (shoulder -> elbow) and vertical downward (0, +1)
  const cosTheta = clamp(dy / norm, -1.0, 1.0)
  return {
    angleDeg: Math.acos(cosTheta) * (180 / Math.PI),
    minVis,
    avgVis,
  }
}

/**
 * Upper-arm vertical drift angle for bicep curl elbow swing detection.
 * When both arms pass VISIBILITY_BOTH, returns the larger drift angle so single-arm swing is caught.
 */
export function computeUpperArmDriftAngle(landmarks: readonly NormalizedLandmark[]): number | null {
  const left = evaluateUpperArmDrift(
    landmarks,
    POSE_LANDMARK_INDEX.LEFT_SHOULDER,
    POSE_LANDMARK_INDEX.LEFT_ELBOW,
  )
  const right = evaluateUpperArmDrift(
    landmarks,
    POSE_LANDMARK_INDEX.RIGHT_SHOULDER,
    POSE_LANDMARK_INDEX.RIGHT_ELBOW,
  )

  const leftBoth = left.minVis >= VISIBILITY_BOTH && left.angleDeg !== null
  const rightBoth = right.minVis >= VISIBILITY_BOTH && right.angleDeg !== null
  if (leftBoth && rightBoth && left.angleDeg !== null && right.angleDeg !== null) {
    return Math.max(left.angleDeg, right.angleDeg)
  }

  const leftValid = left.minVis >= VISIBILITY_MIN && left.angleDeg !== null
  const rightValid = right.minVis >= VISIBILITY_MIN && right.angleDeg !== null
  if (leftValid && rightValid) {
    return left.avgVis >= right.avgVis ? left.angleDeg : right.angleDeg
  }
  if (leftValid) return left.angleDeg
  if (rightValid) return right.angleDeg
  return null
}

/**
 * 3-frame sliding median filter (median3) for single-frame spike suppression
 * with zero attenuation on >= 2 consecutive valley frames.
 */
export class Median3Filter {
  private readonly samples: number[] = []
  private lastOutput: number | null = null

  push(value: number): number {
    this.samples.push(value)
    if (this.samples.length > 3) {
      this.samples.shift()
    }

    let output: number
    if (this.samples.length === 1) {
      output = this.samples[0] ?? value
    } else if (this.samples.length === 2) {
      output = ((this.samples[0] ?? value) + (this.samples[1] ?? value)) / 2
    } else {
      const sorted = [...this.samples].sort((a, b) => a - b)
      output = sorted[1] ?? value
    }

    this.lastOutput = output
    return output
  }

  current(): number | null {
    return this.lastOutput
  }

  reset(): void {
    this.samples.length = 0
    this.lastOutput = null
  }
}

/**
 * Pure consecutive-frame counter for deterministic state & error debouncing.
 */
export class ConsecutiveFrameCounter {
  private streak = 0

  update(conditionMet: boolean): number {
    if (conditionMet) {
      this.streak += 1
    } else {
      this.streak = 0
    }
    return this.streak
  }

  get count(): number {
    return this.streak
  }

  reset(): void {
    this.streak = 0
  }
}
