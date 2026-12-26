import { describe, expect, it } from 'vitest'
import {
  ConsecutiveFrameCounter,
  Median3Filter,
  calculateAngle2D,
  computeBodyLineAngle,
  computeElbowAngle,
  computeHipAngle,
  computeKneeAngle,
  computeKneeAnkleRatio,
  computeTrunkLeanAngle,
} from '../../src/vision/geometry'
import { POSE_LANDMARK_INDEX } from '../../src/vision/types'
import { buildPushupLandmarks, buildSquatLandmarks } from './fixtures/landmarkBuilder'

describe('Vision geometry & smoothing utilities (FR-05 / AC-05-1)', () => {
  it('computes_joint_angles_and_trunk_lean_within_0_1_deg', () => {
    // 1. Exact vector dot-product angles
    expect(calculateAngle2D({ x: 0, y: 1 }, { x: 0, y: 0 }, { x: 1, y: 0 })).toBeCloseTo(90, 5)
    expect(calculateAngle2D({ x: -1, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 0 })).toBeCloseTo(180, 5)
    expect(calculateAngle2D({ x: 1, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 1 })).toBeCloseTo(45, 5)
    expect(calculateAngle2D({ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 0 })).toBeNull()

    // 2. Squat joint angles, trunk lean, and frontal knee-ankle ratio within 0.1 deg
    const squatSamples = [
      { knee: 175, lean: 15, ratio: 0.96 },
      { knee: 90, lean: 28, ratio: 0.92 },
      { knee: 120, lean: 55, ratio: 0.65 },
    ]
    for (const sample of squatSamples) {
      const lm = buildSquatLandmarks({
        kneeAngleDeg: sample.knee,
        trunkLeanDeg: sample.lean,
        kneeAnkleRatio: sample.ratio,
      })
      const knee = computeKneeAngle(lm)
      const hip = computeHipAngle(lm)
      const trunk = computeTrunkLeanAngle(lm)
      const ratio = computeKneeAnkleRatio(lm)

      expect(knee.activeSide).toBe('both')
      expect(knee.angleDeg).not.toBeNull()
      expect(Math.abs((knee.angleDeg ?? 0) - sample.knee)).toBeLessThanOrEqual(0.1)

      expect(hip.angleDeg).not.toBeNull()
      expect(trunk).not.toBeNull()
      expect(Math.abs((trunk ?? 0) - sample.lean)).toBeLessThanOrEqual(0.1)

      expect(ratio).not.toBeNull()
      expect(Math.abs((ratio ?? 0) - sample.ratio)).toBeLessThanOrEqual(0.001)
    }

    // 3. Pushup elbow & body-line angles within 0.1 deg
    const pushupSamples = [
      { elbow: 172, body: 176 },
      { elbow: 82, body: 174 },
      { elbow: 118, body: 145 },
    ]
    for (const sample of pushupSamples) {
      const lm = buildPushupLandmarks({
        elbowAngleDeg: sample.elbow,
        bodyLineAngleDeg: sample.body,
      })
      const elbow = computeElbowAngle(lm)
      const body = computeBodyLineAngle(lm)

      expect(elbow.activeSide).toBe('both')
      expect(Math.abs((elbow.angleDeg ?? 0) - sample.elbow)).toBeLessThanOrEqual(0.1)
      expect(body.activeSide).toBe('both')
      expect(Math.abs((body.angleDeg ?? 0) - sample.body)).toBeLessThanOrEqual(0.1)
    }
  })

  it('enforces_visibility_gating_and_side_selection_strategy', () => {
    // Left meets 0.55 (< 0.65), right meets 0.85 (>= 0.65) -> selects higher-average right side
    const lmRightPreferred = buildSquatLandmarks({
      kneeAngleDeg: 100,
      leftVisibility: 0.55,
      rightVisibility: 0.85,
    })
    const resRight = computeKneeAngle(lmRightPreferred)
    expect(resRight.activeSide).toBe('right')
    expect(resRight.angleDeg).toBeCloseTo(100, 1)

    // Left visible (0.70), right occluded (0.30) -> selects left side; trunk falls back to left side
    const lmLeftOnly = buildSquatLandmarks({
      kneeAngleDeg: 95,
      trunkLeanDeg: 32,
      leftVisibility: 0.7,
      rightVisibility: 0.3,
    })
    const resLeft = computeKneeAngle(lmLeftOnly)
    expect(resLeft.activeSide).toBe('left')
    expect(resLeft.angleDeg).toBeCloseTo(95, 1)
    expect(computeTrunkLeanAngle(lmLeftOnly)).not.toBeNull()

    // Both sides below 0.50 -> tracking lost (null)
    const lmLost = buildSquatLandmarks({
      kneeAngleDeg: 95,
      leftVisibility: 0.4,
      rightVisibility: 0.45,
    })
    const resLost = computeKneeAngle(lmLost)
    expect(resLost.angleDeg).toBeNull()
    expect(resLost.activeSide).toBeNull()
    expect(computeTrunkLeanAngle(lmLost)).toBeNull()
  })

  it('disables_knee_ankle_ratio_in_side_view_or_low_visibility', () => {
    const sideViewLm = buildSquatLandmarks({
      kneeAngleDeg: 90,
      sideView: true,
    })
    expect(computeKneeAnkleRatio(sideViewLm)).toBeNull()

    const occludedKneeLm = buildSquatLandmarks({
      kneeAngleDeg: 90,
      kneeAnkleRatio: 0.65,
    })
    occludedKneeLm[POSE_LANDMARK_INDEX.RIGHT_KNEE]!.visibility = 0.42
    expect(computeKneeAnkleRatio(occludedKneeLm)).toBeNull()
  })

  it('filters_single_frame_spikes_with_zero_valley_attenuation_via_median3', () => {
    const filter = new Median3Filter()
    expect(filter.push(175)).toBe(175)
    expect(filter.push(175)).toBe(175)
    // Single-frame glitch down to 70 deg is 100% suppressed
    expect(filter.push(70)).toBe(175)
    expect(filter.push(175)).toBe(175)
    expect(filter.push(175)).toBe(175)

    // True >= 2-frame valley at 88 deg experiences 0 deg attenuation
    expect(filter.push(110)).toBe(175)
    expect(filter.push(88)).toBe(110)
    expect(filter.push(88)).toBe(88)
    expect(filter.push(105)).toBe(88)
    expect(filter.current()).toBe(88)

    filter.reset()
    expect(filter.current()).toBeNull()
  })

  it('counts_consecutive_frames_deterministically', () => {
    const counter = new ConsecutiveFrameCounter()
    expect(counter.update(true)).toBe(1)
    expect(counter.update(true)).toBe(2)
    expect(counter.update(false)).toBe(0)
    expect(counter.update(true)).toBe(1)
    counter.reset()
    expect(counter.count).toBe(0)
  })
})
