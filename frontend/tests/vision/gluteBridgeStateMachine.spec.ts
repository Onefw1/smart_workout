import { describe, expect, it } from 'vitest'
import { createExerciseStateMachine } from '../../src/vision/exerciseRegistry'
import { GluteBridgeStateMachine } from '../../src/vision/gluteBridgeStateMachine'
import {
  FRAME_INTERVAL_MS,
  appendGluteBridgeJitter,
  appendGluteBridgeRepCycle,
  buildGluteBridgeLandmarks,
  type SyntheticFrame,
} from './fixtures/landmarkBuilder'

describe('Glute Bridge pure-logic state machine (FR-06 / AC-06-6)', () => {
  it('counts_8_reps_detects_extension_and_incomplete_reset_zero_false_positive_with_jitter', () => {
    const sm = createExerciseStateMachine('glute_bridge')
    const frames: SyntheticFrame[] = []
    let ts = 0

    // Initial supine baseline
    ts = appendGluteBridgeJitter(frames, ts, 500)

    // 5 standard glute bridges (peak hip 170-178 deg, full reset <= 122 deg)
    const standardPeaks = [170, 173, 175, 178, 172]
    for (const maxHipDeg of standardPeaks) {
      ts = appendGluteBridgeRepCycle(frames, ts, { maxHipDeg, startHipDeg: 120, endHipDeg: 120 })
    }

    // 2 seconds of supine resting jitter (114-126 deg) -> 0 false counts
    ts = appendGluteBridgeJitter(frames, ts, 2000)

    // Rep #6: incomplete peak hip extension (max hip 152 deg < 165 deg), full reset
    ts = appendGluteBridgeRepCycle(frames, ts, {
      startHipDeg: 120,
      maxHipDeg: 152,
      endHipDeg: 120,
    })

    // Rep #7: reaches full peak (174 deg) but lowers only to 144 deg (> 132 deg) and rebounds immediately
    ts = appendGluteBridgeRepCycle(frames, ts, {
      startHipDeg: 120,
      maxHipDeg: 174,
      endHipDeg: 144,
      settleFrames: 2,
    })

    // Rep #8: rebounds from 144 deg up to 174 deg and lowers cleanly back to 120 deg
    ts = appendGluteBridgeRepCycle(frames, ts, {
      startHipDeg: 144,
      maxHipDeg: 174,
      endHipDeg: 120,
      settleFrames: 10,
    })

    for (const frame of frames) {
      sm.processFrame(frame.landmarks, frame.timestampMs)
    }

    const reps = sm.getCompletedReps()
    // 5 standard + 1 incomplete extension + 1 incomplete reset + 1 clean rebound rep = 8 exact!
    expect(sm.repCount).toBe(8)
    expect(reps).toHaveLength(8)

    // First 5 standard reps: 0 false positives, score >= 85
    for (let i = 0; i < 5; i += 1) {
      const rep = reps[i]!
      expect(rep.errorCodes).toEqual([])
      expect(rep.isAnomalous).toBe(false)
      expect(rep.qualityScore).toBeGreaterThanOrEqual(85)
    }

    // Rep #6: GLUTE_BRIDGE_INCOMPLETE_EXTENSION
    const shallowExtRep = reps[5]!
    expect(shallowExtRep.errorCodes).toEqual(['GLUTE_BRIDGE_INCOMPLETE_EXTENSION'])
    expect(shallowExtRep.minPrimaryAngleDeg).toBeCloseTo(152, 0)
    expect(shallowExtRep.qualityScore).toBeLessThan(80)
    expect(shallowExtRep.shouldCaptureSnapshot).toBe(true)

    // Rep #7: GLUTE_BRIDGE_INCOMPLETE_RESET
    const noResetRep = reps[6]!
    expect(noResetRep.errorCodes).toEqual(['GLUTE_BRIDGE_INCOMPLETE_RESET'])
    expect(noResetRep.qualityScore).toBeLessThan(85)
    expect(noResetRep.shouldCaptureSnapshot).toBe(true)
    expect(
      noResetRep.angleDeviations.find((d) => d.metric_key === 'min_hip_reset_angle')?.is_error,
    ).toBe(true)

    // Rep #8: clean finish back to floor -> 0 errors
    const cleanFinalRep = reps[7]!
    expect(cleanFinalRep.errorCodes).toEqual([])
    expect(cleanFinalRep.qualityScore).toBeGreaterThanOrEqual(95)
  })

  it('aborts_micro_pelvic_tilt_and_resets_after_tracking_loss', () => {
    const sm = new GluteBridgeStateMachine()
    let ts = 0

    // Micro lift enters ASCENDING (138-142 deg, never >= 148) then returns <= 130 -> abort
    for (const angle of [120, 120, 138, 140, 142, 141, 126, 122, 120, 120]) {
      sm.processFrame(buildGluteBridgeLandmarks({ hipAngleDeg: angle }), Math.round(ts))
      ts += FRAME_INTERVAL_MS
    }
    expect(sm.repCount).toBe(0)
    expect(sm.currentPhase).toBe('IDLE')

    // Start lifting, then lose tracking > 1500 ms -> reset to IDLE
    for (const angle of [120, 120, 138, 141, 144, 145]) {
      sm.processFrame(buildGluteBridgeLandmarks({ hipAngleDeg: angle }), Math.round(ts))
      ts += FRAME_INTERVAL_MS
    }
    expect(sm.currentPhase).toBe('ASCENDING')

    const lostLm = buildGluteBridgeLandmarks({ hipAngleDeg: 145, visibility: 0.1 })
    const lostStart = Math.round(ts)
    sm.processFrame(lostLm, lostStart)
    const afterReset = sm.processFrame(lostLm, lostStart + 1600)
    expect(afterReset.trackingLost).toBe(true)
    expect(afterReset.phase).toBe('IDLE')
    expect(afterReset.repCount).toBe(0)
  })
})
