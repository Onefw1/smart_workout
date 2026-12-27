import { describe, expect, it } from 'vitest'
import { createExerciseStateMachine } from '../../src/vision/exerciseRegistry'
import { LungeStateMachine } from '../../src/vision/lungeStateMachine'
import {
  FRAME_INTERVAL_MS,
  appendLungeJitter,
  appendLungeRepCycle,
  buildLungeLandmarks,
  type SyntheticFrame,
} from './fixtures/landmarkBuilder'

describe('Lunge pure-logic state machine (FR-06 / AC-06-5)', () => {
  it('counts_7_reps_detects_depth_and_lean_errors_zero_false_positive_with_jitter', () => {
    const sm = createExerciseStateMachine('lunge')
    const frames: SyntheticFrame[] = []
    let ts = 0

    // Initial standing baseline
    ts = appendLungeJitter(frames, ts, 500)

    // 5 standard lunges: lead knee 86-94 deg, trunk lean <= 16 deg
    const standardConfigs = [
      { minKneeDeg: 86, trunkLeanDeg: 12 },
      { minKneeDeg: 89, trunkLeanDeg: 14 },
      { minKneeDeg: 92, trunkLeanDeg: 15 },
      { minKneeDeg: 94, trunkLeanDeg: 16 },
      { minKneeDeg: 88, trunkLeanDeg: 13 },
    ]
    for (const cfg of standardConfigs) {
      ts = appendLungeRepCycle(frames, ts, cfg)
    }

    // 2 seconds of standing jitter (164-176 deg) -> 0 false counts
    ts = appendLungeJitter(frames, ts, 2000)

    // Rep #6: insufficient depth (min knee 122 deg > 105 deg)
    ts = appendLungeRepCycle(frames, ts, {
      minKneeDeg: 122,
      trunkLeanDeg: 14,
    })

    // Rep #7: excessive forward trunk lean (42 deg > 30 deg for 6 frames)
    ts = appendLungeRepCycle(frames, ts, {
      minKneeDeg: 90,
      trunkLeanDeg: 14,
      valleyTrunkLeanDeg: 42,
      valleyTrunkLeanFrames: 6,
    })

    for (const frame of frames) {
      sm.processFrame(frame.landmarks, frame.timestampMs)
    }

    const reps = sm.getCompletedReps()
    expect(sm.repCount).toBe(7)
    expect(reps).toHaveLength(7)

    // 5 standard lunges: 0 false positives, score >= 85
    for (let i = 0; i < 5; i += 1) {
      const rep = reps[i]!
      expect(rep.errorCodes).toEqual([])
      expect(rep.isAnomalous).toBe(false)
      expect(rep.qualityScore).toBeGreaterThanOrEqual(85)
    }

    // Rep #6: LUNGE_INSUFFICIENT_DEPTH
    const shallowRep = reps[5]!
    expect(shallowRep.errorCodes).toEqual(['LUNGE_INSUFFICIENT_DEPTH'])
    expect(shallowRep.minPrimaryAngleDeg).toBeCloseTo(122, 0)
    expect(shallowRep.qualityScore).toBeLessThan(80)
    expect(shallowRep.shouldCaptureSnapshot).toBe(true)

    // Rep #7: LUNGE_EXCESSIVE_LEAN
    const leanRep = reps[6]!
    expect(leanRep.errorCodes).toEqual(['LUNGE_EXCESSIVE_LEAN'])
    expect(leanRep.maxTrunkLeanDeg).toBeCloseTo(42, 0)
    expect(leanRep.qualityScore).toBeLessThan(85)
    expect(leanRep.shouldCaptureSnapshot).toBe(true)
  })

  it('aborts_micro_lunge_and_debounces_2_frame_trunk_lean_glitch', () => {
    const sm = new LungeStateMachine()
    let ts = 0

    // Micro bend enters DESCENDING (~142 deg) without reaching <= 132 deg -> abort
    for (const angle of [172, 172, 146, 144, 142, 142, 162, 166, 170, 172]) {
      sm.processFrame(buildLungeLandmarks({ leadKneeAngleDeg: angle }), Math.round(ts))
      ts += FRAME_INTERVAL_MS
    }
    expect(sm.repCount).toBe(0)
    expect(sm.currentPhase).toBe('IDLE')

    // Standard lunge with 2-frame trunk lean spike (45 deg) -> 0 errors
    const frames: SyntheticFrame[] = []
    ts = appendLungeRepCycle(frames, ts, {
      minKneeDeg: 90,
      trunkLeanDeg: 14,
      valleyTrunkLeanDeg: 45,
      valleyTrunkLeanFrames: 2,
    })
    for (const f of frames) {
      sm.processFrame(f.landmarks, f.timestampMs)
    }

    expect(sm.repCount).toBe(1)
    expect(sm.getCompletedReps()[0]!.errorCodes).toEqual([])
  })
})
