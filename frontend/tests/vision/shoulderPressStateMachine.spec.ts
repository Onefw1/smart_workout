import { describe, expect, it } from 'vitest'
import { createExerciseStateMachine } from '../../src/vision/exerciseRegistry'
import { ShoulderPressStateMachine } from '../../src/vision/shoulderPressStateMachine'
import type { ExercisePhase } from '../../src/vision/types'
import {
  FRAME_INTERVAL_MS,
  appendShoulderPressJitter,
  appendShoulderPressRepCycle,
  buildShoulderPressLandmarks,
  type SyntheticFrame,
} from './fixtures/landmarkBuilder'

describe('Shoulder Press pure-logic state machine (FR-06 / AC-06-4)', () => {
  it('counts_7_reps_detects_lockout_and_trunk_lean_errors_zero_false_positive_with_jitter', () => {
    const sm = createExerciseStateMachine('shoulder_press')
    const frames: SyntheticFrame[] = []
    let ts = 0

    // Initial rack baseline
    ts = appendShoulderPressJitter(frames, ts, 500)

    // 5 standard overhead presses (max elbow 168-176 deg, trunk lean <= 10 deg)
    const standardConfigs = [
      { maxElbowDeg: 168, trunkLeanDeg: 5 },
      { maxElbowDeg: 170, trunkLeanDeg: 6 },
      { maxElbowDeg: 173, trunkLeanDeg: 8 },
      { maxElbowDeg: 176, trunkLeanDeg: 7 },
      { maxElbowDeg: 171, trunkLeanDeg: 9 },
    ]
    for (const cfg of standardConfigs) {
      ts = appendShoulderPressRepCycle(frames, ts, cfg)
    }

    // 2 seconds of rack jitter (78-96 deg) -> 0 false counts
    ts = appendShoulderPressJitter(frames, ts, 2000)

    // Rep #6: incomplete top lockout (max elbow 142 deg < 160 deg)
    ts = appendShoulderPressRepCycle(frames, ts, {
      maxElbowDeg: 142,
      trunkLeanDeg: 6,
    })

    // Rep #7: excessive trunk lean / backward arch (32 deg > 20 deg for 6 frames)
    ts = appendShoulderPressRepCycle(frames, ts, {
      maxElbowDeg: 170,
      trunkLeanDeg: 6,
      peakTrunkLeanDeg: 32,
      peakTrunkFrames: 6,
    })

    const observedTransitions: ExercisePhase[] = []
    for (const frame of frames) {
      const out = sm.processFrame(frame.landmarks, frame.timestampMs)
      observedTransitions.push(...out.phaseTransitions)
    }

    const reps = sm.getCompletedReps()
    expect(sm.repCount).toBe(7)
    expect(reps).toHaveLength(7)

    // Peak-mode phase lifecycle verification
    expect(observedTransitions).toContain('ASCENDING')
    expect(observedTransitions).toContain('PEAK')
    expect(observedTransitions).toContain('DESCENDING')
    expect(observedTransitions).toContain('REP_COMPLETE')

    // 5 standard reps: 0 false positives, score >= 85
    for (let i = 0; i < 5; i += 1) {
      const rep = reps[i]!
      expect(rep.errorCodes).toEqual([])
      expect(rep.isAnomalous).toBe(false)
      expect(rep.qualityScore).toBeGreaterThanOrEqual(85)
    }

    // Rep #6: SHOULDER_PRESS_INCOMPLETE_LOCKOUT
    const lockoutRep = reps[5]!
    expect(lockoutRep.errorCodes).toEqual(['SHOULDER_PRESS_INCOMPLETE_LOCKOUT'])
    expect(lockoutRep.minPrimaryAngleDeg).toBeCloseTo(142, 0)
    expect(lockoutRep.qualityScore).toBeLessThan(80)
    expect(lockoutRep.shouldCaptureSnapshot).toBe(true)

    // Rep #7: SHOULDER_PRESS_TRUNK_LEAN
    const leanRep = reps[6]!
    expect(leanRep.errorCodes).toEqual(['SHOULDER_PRESS_TRUNK_LEAN'])
    expect(leanRep.maxTrunkLeanDeg).toBeCloseTo(32, 0)
    expect(leanRep.qualityScore).toBeLessThan(85)
    expect(leanRep.shouldCaptureSnapshot).toBe(true)
  })

  it('aborts_micro_press_and_debounces_2_frame_lean_glitch_and_resets_after_tracking_loss', () => {
    const sm = new ShoulderPressStateMachine()
    let ts = 0

    // Micro press enters ASCENDING (112-118 deg, never >= 130) then drops <= 98 -> abort
    for (const angle of [85, 85, 110, 114, 118, 116, 94, 90, 86, 85]) {
      sm.processFrame(buildShoulderPressLandmarks({ elbowAngleDeg: angle }), Math.round(ts))
      ts += FRAME_INTERVAL_MS
    }
    expect(sm.repCount).toBe(0)
    expect(sm.currentPhase).toBe('IDLE')

    // Standard rep with 2-frame trunk lean glitch (35 deg) -> 0 errors
    const frames: SyntheticFrame[] = []
    ts = appendShoulderPressRepCycle(frames, ts, {
      maxElbowDeg: 172,
      trunkLeanDeg: 6,
      peakTrunkLeanDeg: 35,
      peakTrunkFrames: 2,
    })
    for (const f of frames) {
      sm.processFrame(f.landmarks, f.timestampMs)
    }
    expect(sm.repCount).toBe(1)
    expect(sm.getCompletedReps()[0]!.errorCodes).toEqual([])

    // Tracking loss > 1500 ms resets phase to IDLE while preserving repCount
    for (const angle of [85, 85, 112, 116, 120, 122]) {
      sm.processFrame(buildShoulderPressLandmarks({ elbowAngleDeg: angle }), Math.round(ts))
      ts += FRAME_INTERVAL_MS
    }
    expect(sm.currentPhase).toBe('ASCENDING')

    const lostLm = buildShoulderPressLandmarks({ elbowAngleDeg: 122, visibility: 0.1 })
    const lostStart = Math.round(ts)
    sm.processFrame(lostLm, lostStart)
    const afterReset = sm.processFrame(lostLm, lostStart + 1600)
    expect(afterReset.trackingLost).toBe(true)
    expect(afterReset.phase).toBe('IDLE')
    expect(afterReset.repCount).toBe(1)
  })
})
