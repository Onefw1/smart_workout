import { describe, expect, it } from 'vitest'
import {
  MovementTrailTracker,
  TRAIL_BREAK_GAP_MS,
  TRAIL_MAX_SAMPLES,
  TRAIL_WINDOW_MS,
  extractTrailAnchor,
  resolveTrailBand,
  type TrailFrameInput,
  type TrailRenderSegment,
} from '../../src/vision/movementTrail'
import {
  POSE_LANDMARK_COUNT,
  POSE_LANDMARK_INDEX,
  type NormalizedLandmark,
  type VisionExerciseCode,
} from '../../src/vision/types'
import {
  buildBicepCurlLandmarks,
  buildGluteBridgeLandmarks,
  buildLungeLandmarks,
  buildPushupLandmarks,
  buildShoulderPressLandmarks,
  buildSquatLandmarks,
} from './fixtures/landmarkBuilder'

function baseInput(
  exerciseCode: VisionExerciseCode,
  landmarks: readonly NormalizedLandmark[],
  timestampMs: number,
  overrides: Partial<TrailFrameInput> = {},
): TrailFrameInput {
  return {
    exerciseCode,
    landmarks,
    timestampMs,
    phase: 'ASCENDING',
    hasError: false,
    repIndex: 1,
    trackingLost: false,
    activeSide: null,
    ...overrides,
  }
}

function hipOnlyLandmarks(lx: number, ly: number, rx: number, ry: number): NormalizedLandmark[] {
  const landmarks = Array.from({ length: POSE_LANDMARK_COUNT }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility: 0.9,
  }))
  landmarks[POSE_LANDMARK_INDEX.LEFT_HIP] = { x: lx, y: ly, z: 0, visibility: 0.95 }
  landmarks[POSE_LANDMARK_INDEX.RIGHT_HIP] = { x: rx, y: ry, z: 0, visibility: 0.95 }
  return landmarks
}

function cloneLandmarks(landmarks: readonly NormalizedLandmark[]): NormalizedLandmark[] {
  return landmarks.map((lm) => ({ ...lm }))
}

function segmentStartsAt(segments: readonly TrailRenderSegment[], x: number, y: number): boolean {
  return segments.some((segment) => {
    const first = segment.points[0]
    return first !== undefined && Math.abs(first.x - x) < 1e-6 && Math.abs(first.y - y) < 1e-6
  })
}

describe('MovementTrailTracker pure geometry engine (FR-17 / AC-17-1)', () => {
  it('extracts_primary_anchor_for_all_six_exercises', () => {
    // squat / lunge / glute_bridge -> hip centre (midpoint when both hips visible)
    const squatLm = buildSquatLandmarks({ kneeAngleDeg: 120 })
    const squatHipMid = {
      x: (squatLm[23]!.x + squatLm[24]!.x) / 2,
      y: (squatLm[23]!.y + squatLm[24]!.y) / 2,
    }
    const squatAnchor = extractTrailAnchor('squat', squatLm)
    expect(squatAnchor).not.toBeNull()
    expect(squatAnchor!.x).toBeCloseTo(squatHipMid.x, 6)
    expect(squatAnchor!.y).toBeCloseTo(squatHipMid.y, 6)

    const lungeLm = buildLungeLandmarks({ leadKneeAngleDeg: 120 })
    const lungeHipMid = {
      x: (lungeLm[23]!.x + lungeLm[24]!.x) / 2,
      y: (lungeLm[23]!.y + lungeLm[24]!.y) / 2,
    }
    const lungeAnchor = extractTrailAnchor('lunge', lungeLm, 'left')
    expect(lungeAnchor!.x).toBeCloseTo(lungeHipMid.x, 6)
    expect(lungeAnchor!.y).toBeCloseTo(lungeHipMid.y, 6)

    const bridgeLm = buildGluteBridgeLandmarks({ hipAngleDeg: 150 })
    const bridgeHipMid = {
      x: (bridgeLm[23]!.x + bridgeLm[24]!.x) / 2,
      y: (bridgeLm[23]!.y + bridgeLm[24]!.y) / 2,
    }
    const bridgeAnchor = extractTrailAnchor('glute_bridge', bridgeLm)
    expect(bridgeAnchor!.x).toBeCloseTo(bridgeHipMid.x, 6)
    expect(bridgeAnchor!.y).toBeCloseTo(bridgeHipMid.y, 6)

    // pushup -> shoulder centre
    const pushupLm = buildPushupLandmarks({ elbowAngleDeg: 120 })
    const pushupShoulderMid = {
      x: (pushupLm[11]!.x + pushupLm[12]!.x) / 2,
      y: (pushupLm[11]!.y + pushupLm[12]!.y) / 2,
    }
    const pushupAnchor = extractTrailAnchor('pushup', pushupLm)
    expect(pushupAnchor!.x).toBeCloseTo(pushupShoulderMid.x, 6)
    expect(pushupAnchor!.y).toBeCloseTo(pushupShoulderMid.y, 6)

    // bicep_curl / shoulder_press -> wrist midpoint when both wrists highly visible
    const curlLm = buildBicepCurlLandmarks({ elbowAngleDeg: 80 })
    const curlWristMid = {
      x: (curlLm[15]!.x + curlLm[16]!.x) / 2,
      y: (curlLm[15]!.y + curlLm[16]!.y) / 2,
    }
    const curlAnchor = extractTrailAnchor('bicep_curl', curlLm)
    expect(curlAnchor!.x).toBeCloseTo(curlWristMid.x, 6)
    expect(curlAnchor!.y).toBeCloseTo(curlWristMid.y, 6)

    const pressLm = buildShoulderPressLandmarks({ elbowAngleDeg: 150 })
    const pressWristMid = {
      x: (pressLm[15]!.x + pressLm[16]!.x) / 2,
      y: (pressLm[15]!.y + pressLm[16]!.y) / 2,
    }
    const pressAnchor = extractTrailAnchor('shoulder_press', pressLm)
    expect(pressAnchor!.x).toBeCloseTo(pressWristMid.x, 6)
    expect(pressAnchor!.y).toBeCloseTo(pressWristMid.y, 6)
  })

  it('falls_back_to_active_or_high_visibility_side_when_one_side_is_occluded', () => {
    // squat: left hip below visibility gate -> right hip
    const squatLm = buildSquatLandmarks({
      kneeAngleDeg: 120,
      leftVisibility: 0.4,
      rightVisibility: 0.9,
    })
    const squatAnchor = extractTrailAnchor('squat', squatLm, 'right')
    expect(squatAnchor!.x).toBeCloseTo(squatLm[24]!.x, 6)
    expect(squatAnchor!.y).toBeCloseTo(squatLm[24]!.y, 6)

    // pushup: both shoulders visible -> midpoint, occluded side -> active / visible shoulder
    const pushupLm = cloneLandmarks(buildPushupLandmarks({ elbowAngleDeg: 120 }))
    pushupLm[11] = { x: 0.2, y: 0.4, z: 0, visibility: 0.9 }
    pushupLm[12] = { x: 0.8, y: 0.4, z: 0, visibility: 0.9 }
    expect(extractTrailAnchor('pushup', pushupLm, 'left')).toEqual({ x: 0.5, y: 0.4 })
    pushupLm[11] = { ...pushupLm[11]!, visibility: 0.4 }
    expect(extractTrailAnchor('pushup', pushupLm, 'right')).toEqual({ x: 0.8, y: 0.4 })

    // bicep curl: both wrists 0.60 (< 0.65 high-visibility gate) -> single wrist, never averaged
    const curlLm = cloneLandmarks(buildBicepCurlLandmarks({ elbowAngleDeg: 80 }))
    curlLm[15] = { ...curlLm[15]!, x: 0.3, y: 0.7, visibility: 0.6 }
    curlLm[16] = { ...curlLm[16]!, x: 0.7, y: 0.7, visibility: 0.6 }
    const curlAnchor = extractTrailAnchor('bicep_curl', curlLm)
    expect(curlAnchor).toEqual({ x: 0.3, y: 0.7 })

    // active side wrist used when the low side is invalid
    curlLm[15] = { ...curlLm[15]!, visibility: 0.3 }
    curlLm[16] = { ...curlLm[16]!, visibility: 0.9 }
    expect(extractTrailAnchor('bicep_curl', curlLm, 'right')).toEqual({ x: 0.7, y: 0.7 })

    // no usable landmarks -> null (no sample emitted)
    const hidden = cloneLandmarks(buildSquatLandmarks({ kneeAngleDeg: 120 }))
    for (const lm of hidden) lm.visibility = 0.2
    expect(extractTrailAnchor('squat', hidden)).toBeNull()
  })

  it('keeps_ring_buffer_within_sample_cap_and_time_window', () => {
    const tracker = new MovementTrailTracker('squat')
    const lm = buildSquatLandmarks({ kneeAngleDeg: 120 })

    for (let i = 0; i < 200; i += 1) {
      tracker.push(baseInput('squat', lm, i * 30))
    }
    expect(tracker.count).toBe(TRAIL_MAX_SAMPLES)
    const samples = tracker.getSamples()
    const first = samples[0]!
    const latest = samples[samples.length - 1]!
    expect(latest.timestampMs).toBe(199 * 30)
    expect(latest.timestampMs - first.timestampMs).toBeLessThanOrEqual(TRAIL_WINDOW_MS)
    expect(samples.length).toBe(180)

    // 45 frames at 150 ms => 6600 ms total; samples older than 5500 ms window are dropped
    const timedTracker = new MovementTrailTracker('squat')
    for (let i = 0; i < 45; i += 1) {
      timedTracker.push(baseInput('squat', lm, i * 150))
    }
    const timedSamples = timedTracker.getSamples()
    const timedLatest = timedSamples[timedSamples.length - 1]!
    expect(timedLatest.timestampMs).toBe(6600)
    expect(timedLatest.timestampMs - timedSamples[0]!.timestampMs).toBeLessThanOrEqual(
      TRAIL_WINDOW_MS,
    )
    expect(timedSamples.length).toBeLessThan(45)
    for (const sample of timedSamples) {
      expect(sample.timestampMs).toBeGreaterThanOrEqual(6600 - TRAIL_WINDOW_MS)
      expect(sample).toEqual({
        x: expect.any(Number),
        y: expect.any(Number),
        timestampMs: expect.any(Number),
        phase: expect.any(String),
        hasError: expect.any(Boolean),
        repIndex: expect.any(Number),
        segmentKind: expect.any(String),
      })
    }
  })

  it('breaks_polyline_on_tracking_lost_gap_and_displacement_jump_and_clears_on_reset', () => {
    const lm = buildSquatLandmarks({ kneeAngleDeg: 120 })

    // 1. trackingLost does not append and forces a new segment on the next valid sample
    const lostTracker = new MovementTrailTracker('squat')
    lostTracker.push(baseInput('squat', lm, 0))
    const lostResult = lostTracker.push(baseInput('squat', lm, 100, { trackingLost: true }))
    expect(lostResult).toBeNull()
    expect(lostTracker.count).toBe(1)
    lostTracker.push(baseInput('squat', lm, 200))
    const lostSegments = lostTracker.getRenderSegments()
    expect(lostSegments).toHaveLength(2)
    expect(lostSegments[0]!.points).toHaveLength(1)
    expect(lostSegments[1]!.points).toHaveLength(1)

    // 2. gap > 500 ms breaks the polyline
    const gapTracker = new MovementTrailTracker('squat')
    gapTracker.push(baseInput('squat', lm, 0))
    gapTracker.push(baseInput('squat', lm, 100))
    gapTracker.push(baseInput('squat', lm, 100 + TRAIL_BREAK_GAP_MS + 1))
    const gapSegments = gapTracker.getRenderSegments()
    expect(gapSegments).toHaveLength(2)
    expect(gapSegments[0]!.points).toHaveLength(2)
    expect(gapSegments[1]!.points).toHaveLength(1)
    // gap exactly 500 ms stays continuous
    const edgeTracker = new MovementTrailTracker('squat')
    edgeTracker.push(baseInput('squat', lm, 0))
    edgeTracker.push(baseInput('squat', lm, TRAIL_BREAK_GAP_MS))
    expect(edgeTracker.getRenderSegments()).toHaveLength(1)

    // 3. normalized displacement jump > 0.25 breaks the polyline
    const jumpTracker = new MovementTrailTracker('squat')
    jumpTracker.push(baseInput('squat', hipOnlyLandmarks(0.4, 0.5, 0.44, 0.5), 0))
    jumpTracker.push(baseInput('squat', hipOnlyLandmarks(0.8, 0.5, 0.84, 0.5), 33))
    const jumpSegments = jumpTracker.getRenderSegments()
    expect(jumpSegments).toHaveLength(2)
    expect(segmentStartsAt(jumpSegments, 0.42, 0.5)).toBe(true)
    expect(segmentStartsAt(jumpSegments, 0.82, 0.5)).toBe(true)

    // 4. reset clears samples, segments and drift
    expect(jumpTracker.getHorizontalDriftRatio()).toBeGreaterThan(0)
    jumpTracker.reset()
    expect(jumpTracker.count).toBe(0)
    expect(jumpTracker.getSamples()).toEqual([])
    expect(jumpTracker.getRenderSegments()).toEqual([])
    expect(jumpTracker.getHorizontalDriftRatio()).toBe(0)
    expect(jumpTracker.latestTimestampMs).toBeNull()
  })

  it('maps_phase_and_error_flags_to_render_bands', () => {
    expect(resolveTrailBand('DESCENDING', false)).toBe('eccentric')
    expect(resolveTrailBand('ASCENDING', false)).toBe('concentric')
    expect(resolveTrailBand('BOTTOM', false)).toBe('bottom_or_peak')
    expect(resolveTrailBand('PEAK', false)).toBe('bottom_or_peak')
    expect(resolveTrailBand('IDLE', false)).toBe('concentric')
    expect(resolveTrailBand('REP_COMPLETE', false)).toBe('concentric')

    for (const phase of ['DESCENDING', 'ASCENDING', 'BOTTOM', 'PEAK', 'IDLE'] as const) {
      expect(resolveTrailBand(phase, true)).toBe('error')
    }

    const tracker = new MovementTrailTracker('squat')
    const lm = buildSquatLandmarks({ kneeAngleDeg: 120 })
    const eccentric = tracker.push(baseInput('squat', lm, 0, { phase: 'DESCENDING' }))
    const peakError = tracker.push(
      baseInput('squat', lm, 40, { phase: 'PEAK', hasError: true, repIndex: 3 }),
    )
    const concentric = tracker.push(baseInput('squat', lm, 80, { phase: 'ASCENDING' }))
    expect(eccentric!.segmentKind).toBe('eccentric')
    expect(peakError!.segmentKind).toBe('error')
    expect(peakError!.hasError).toBe(true)
    expect(peakError!.repIndex).toBe(3)
    expect(concentric!.segmentKind).toBe('concentric')

    const segments = tracker.getRenderSegments()
    expect(segments.map((seg) => seg.band)).toEqual(['eccentric', 'error', 'concentric'])
    // band switches keep a shared junction point so the stroke never gaps
    expect(segments[1]!.points[0]).toEqual({ x: eccentric!.x, y: eccentric!.y })
    expect(segments[2]!.points[0]).toEqual({ x: peakError!.x, y: peakError!.y })
  })

  it('computes_horizontal_drift_ratio_for_vertical_and_lateral_trajectories', () => {
    const vertical = new MovementTrailTracker('squat')
    for (let i = 0; i < 6; i += 1) {
      vertical.push(baseInput('squat', hipOnlyLandmarks(0.45, 0.4 + i * 0.03, 0.55, 0.4 + i * 0.03), i * 33))
    }
    expect(vertical.getHorizontalDriftRatio()).toBe(0)

    const lateral = new MovementTrailTracker('squat')
    for (let i = 0; i < 6; i += 1) {
      const offset = i * 0.02
      lateral.push(
        baseInput('squat', hipOnlyLandmarks(0.45 + offset, 0.5 + i * 0.01, 0.55 + offset, 0.5 + i * 0.01), i * 33),
      )
    }
    const drift = lateral.getHorizontalDriftRatio()
    expect(drift).toBeGreaterThan(0)
    // horizontal span 0.10 / vertical span 0.05 = 2.0
    expect(drift).toBeCloseTo(2, 2)
  })
})
