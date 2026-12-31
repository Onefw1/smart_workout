// Pure TypeScript movement-trail engine for the AI Trainer lab-grade HUD.
// Ring buffer (<= 180 samples / <= 5500 ms) with anti-fly-line segmentation and
// phase-based rendering bands. Zero DOM/BOM/Canvas/Vue/MediaPipe dependencies (AGENTS.md §3.1).

import {
  VISIBILITY_BOTH,
  VISIBILITY_MIN,
  clamp,
  isValidLandmark,
} from './geometry'
import {
  POSE_LANDMARK_INDEX,
  type ActiveBodySide,
  type ExercisePhase,
  type NormalizedLandmark,
  type Point2D,
  type VisionExerciseCode,
} from './types'

export const TRAIL_MAX_SAMPLES = 180
export const TRAIL_WINDOW_MS = 5500
export const TRAIL_BREAK_GAP_MS = 500
export const TRAIL_BREAK_JUMP_NORM = 0.25

/** Semantic rendering band derived from motion phase and form-error state. */
export type TrailBand = 'eccentric' | 'concentric' | 'bottom_or_peak' | 'error'

export interface TrailSample {
  x: number
  y: number
  timestampMs: number
  phase: ExercisePhase
  hasError: boolean
  repIndex: number
  segmentKind: TrailBand
}

export interface TrailPoint {
  x: number
  y: number
}

export interface TrailRenderSegment {
  band: TrailBand
  points: readonly TrailPoint[]
}

export interface TrailFrameInput {
  exerciseCode: VisionExerciseCode
  landmarks: readonly NormalizedLandmark[]
  timestampMs: number
  phase: ExercisePhase
  hasError: boolean
  repIndex: number
  trackingLost: boolean
  activeSide?: ActiveBodySide | null
}

/**
 * Maps motion phase + error state to the pure rendering colour band.
 * Errors always win over the motion phase so compensatory frames stay readable.
 */
export function resolveTrailBand(phase: ExercisePhase, hasError: boolean): TrailBand {
  if (hasError) return 'error'
  switch (phase) {
    case 'DESCENDING':
      return 'eccentric'
    case 'BOTTOM':
    case 'PEAK':
      return 'bottom_or_peak'
    case 'ASCENDING':
    case 'IDLE':
    case 'REP_COMPLETE':
    default:
      return 'concentric'
  }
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

/**
 * Resolves a bilateral pair anchor:
 * - both sides visible above `bothThreshold` -> midpoint;
 * - otherwise active side when valid -> that side;
 * - otherwise the valid side with higher visibility.
 */
function resolvePairedAnchor(
  left: NormalizedLandmark | null,
  right: NormalizedLandmark | null,
  activeSide: ActiveBodySide | null,
  bothThreshold: number,
): Point2D | null {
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

/**
 * Primary tracked anchor for each of the 6 vision-supported exercises:
 * - squat / lunge / glute_bridge: hip centre (both visible) else active / high-visibility hip;
 * - pushup: shoulder centre (both visible) else active / high-visibility shoulder;
 * - bicep_curl / shoulder_press: active wrist (both wrists highly visible -> wrist midpoint).
 * Returns `null` when the required landmarks are not reliably visible.
 */
export function extractTrailAnchor(
  exerciseCode: VisionExerciseCode,
  landmarks: readonly NormalizedLandmark[],
  activeSide: ActiveBodySide | null = null,
): Point2D | null {
  if (landmarks.length === 0) return null

  const leftHip = visibleLandmark(landmarks, POSE_LANDMARK_INDEX.LEFT_HIP, VISIBILITY_MIN)
  const rightHip = visibleLandmark(landmarks, POSE_LANDMARK_INDEX.RIGHT_HIP, VISIBILITY_MIN)
  const leftShoulder = visibleLandmark(landmarks, POSE_LANDMARK_INDEX.LEFT_SHOULDER, VISIBILITY_MIN)
  const rightShoulder = visibleLandmark(landmarks, POSE_LANDMARK_INDEX.RIGHT_SHOULDER, VISIBILITY_MIN)
  const leftWrist = visibleLandmark(landmarks, POSE_LANDMARK_INDEX.LEFT_WRIST, VISIBILITY_MIN)
  const rightWrist = visibleLandmark(landmarks, POSE_LANDMARK_INDEX.RIGHT_WRIST, VISIBILITY_MIN)

  switch (exerciseCode) {
    case 'squat':
    case 'lunge':
    case 'glute_bridge':
      return resolvePairedAnchor(leftHip, rightHip, activeSide, VISIBILITY_MIN)
    case 'pushup':
      return resolvePairedAnchor(leftShoulder, rightShoulder, activeSide, VISIBILITY_MIN)
    case 'bicep_curl':
    case 'shoulder_press':
      return resolvePairedAnchor(leftWrist, rightWrist, activeSide, VISIBILITY_BOTH)
    default:
      return null
  }
}

function distance(a: Point2D, b: Point2D): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

/**
 * Stateful but fully deterministic trail tracker: callers inject the frame timestamp,
 * keeping the module free of implicit clocks so pure-Node tests stay reproducible.
 */
export class MovementTrailTracker {
  private exerciseCode: VisionExerciseCode
  private samples: TrailSample[] = []
  private breakBefore: boolean[] = []
  private lastAcceptedTsMs: number | null = null
  private pendingBreak = false

  constructor(exerciseCode: VisionExerciseCode = 'squat') {
    this.exerciseCode = exerciseCode
  }

  setExercise(exerciseCode: VisionExerciseCode): void {
    this.exerciseCode = exerciseCode
    this.reset()
  }

  get count(): number {
    return this.samples.length
  }

  /** Appends a valid sample when possible; returns the created sample or null. */
  push(input: TrailFrameInput): TrailSample | null {
    if (input.trackingLost) {
      this.pendingBreak = true
      return null
    }

    const anchor = extractTrailAnchor(input.exerciseCode, input.landmarks, input.activeSide ?? null)
    if (!anchor) {
      this.pendingBreak = true
      return null
    }

    const timestampMs = input.timestampMs
    const previous = this.samples.length > 0 ? this.samples[this.samples.length - 1] : null

    let discontinuity = this.pendingBreak
    if (previous) {
      const gapMs = timestampMs - previous.timestampMs
      if (gapMs > TRAIL_BREAK_GAP_MS || gapMs < 0) {
        discontinuity = true
      }
      if (distance(anchor, previous) > TRAIL_BREAK_JUMP_NORM) {
        discontinuity = true
      }
    }

    const sample: TrailSample = {
      x: anchor.x,
      y: anchor.y,
      timestampMs,
      phase: input.phase,
      hasError: input.hasError,
      repIndex: input.repIndex,
      segmentKind: resolveTrailBand(input.phase, input.hasError),
    }

    if (!previous) {
      this.samples.push(sample)
      this.breakBefore.push(false)
    } else {
      this.samples.push(sample)
      this.breakBefore.push(discontinuity)
    }

    this.pendingBreak = false
    this.lastAcceptedTsMs = timestampMs
    this.prune(timestampMs)
    return sample
  }

  private prune(latestTsMs: number): void {
    const minTs = latestTsMs - TRAIL_WINDOW_MS
    let dropCount = 0
    while (dropCount < this.samples.length) {
      const head = this.samples[dropCount]
      if (!head) break
      const tooOld = head.timestampMs < minTs
      const tooMany = this.samples.length - dropCount > TRAIL_MAX_SAMPLES
      if (!tooOld && !tooMany) break
      dropCount += 1
    }
    if (dropCount > 0) {
      this.samples.splice(0, dropCount)
      this.breakBefore.splice(0, dropCount)
      if (this.breakBefore.length > 0) {
        this.breakBefore[0] = false
      }
    }
  }

  getSamples(): readonly TrailSample[] {
    return this.samples.slice()
  }

  getLatestSample(): TrailSample | null {
    return this.samples.length > 0 ? (this.samples[this.samples.length - 1] ?? null) : null
  }

  /**
   * Groups buffered samples into contiguous render polylines. A discontinuity flag or a
   * colour-band switch starts a new segment; band switches share the junction point so the
   * stroke stays visually continuous while the new colour takes over from that frame on.
   */
  getRenderSegments(): TrailRenderSegment[] {
    const segments: Array<{ band: TrailBand; points: TrailPoint[] }> = []
    let current: { band: TrailBand; points: TrailPoint[] } | null = null
    let previousPoint: TrailPoint | null = null

    for (let i = 0; i < this.samples.length; i += 1) {
      const sample = this.samples[i]
      if (!sample) continue
      const point: TrailPoint = { x: sample.x, y: sample.y }
      const startsNew = i === 0 || this.breakBefore[i] === true || current === null

      if (startsNew) {
        current = { band: sample.segmentKind, points: [point] }
        segments.push(current)
      } else if (current && current.band !== sample.segmentKind) {
        const junction = previousPoint ?? point
        current = { band: sample.segmentKind, points: [{ x: junction.x, y: junction.y }, point] }
        segments.push(current)
      } else if (current) {
        current.points.push(point)
      }
      previousPoint = point
    }

    return segments
  }

  /**
   * Horizontal drift ratio: lateral excursion (maxX - minX) divided by vertical excursion
   * (maxY - minY, floored at 0.02 to stay finite). A pure vertical trajectory yields 0.
   */
  getHorizontalDriftRatio(): number {
    if (this.samples.length < 2) return 0
    let minX = Number.POSITIVE_INFINITY
    let maxX = Number.NEGATIVE_INFINITY
    let minY = Number.POSITIVE_INFINITY
    let maxY = Number.NEGATIVE_INFINITY
    for (const sample of this.samples) {
      if (sample.x < minX) minX = sample.x
      if (sample.x > maxX) maxX = sample.x
      if (sample.y < minY) minY = sample.y
      if (sample.y > maxY) maxY = sample.y
    }
    const horizontalSpan = Math.max(0, maxX - minX)
    const verticalSpan = Math.max(0, maxY - minY)
    const ratio = horizontalSpan / Math.max(verticalSpan, 0.02)
    return clamp(roundTo4(ratio), 0, Number.POSITIVE_INFINITY)
  }

  /** Time of the latest accepted sample (ms), or null when empty. */
  get latestTimestampMs(): number | null {
    return this.lastAcceptedTsMs
  }

  reset(): void {
    this.samples = []
    this.breakBefore = []
    this.lastAcceptedTsMs = null
    this.pendingBreak = false
  }

  get exercise(): VisionExerciseCode {
    return this.exerciseCode
  }
}

function roundTo4(value: number): number {
  return Math.round(value * 10000) / 10000
}
