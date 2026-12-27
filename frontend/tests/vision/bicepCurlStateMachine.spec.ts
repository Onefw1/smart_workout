import { describe, expect, it } from 'vitest'
import { BicepCurlStateMachine } from '../../src/vision/bicepCurlStateMachine'
import { createExerciseStateMachine } from '../../src/vision/exerciseRegistry'
import { toRepMetricInputPayload } from '../../src/vision/repAggregator'
import {
  FRAME_INTERVAL_MS,
  appendBicepCurlJitter,
  appendBicepCurlRepCycle,
  buildBicepCurlLandmarks,
  type SyntheticFrame,
} from './fixtures/landmarkBuilder'

describe('Bicep Curl pure-logic state machine (FR-06 / AC-06-3)', () => {
  it('counts_7_reps_detects_range_and_swing_errors_zero_false_positive_with_jitter', () => {
    const sm = createExerciseStateMachine('bicep_curl')
    const frames: SyntheticFrame[] = []
    let ts = 0

    // Initial hanging baseline
    ts = appendBicepCurlJitter(frames, ts, 500)

    // 5 standard bicep curls (min elbow 38-48 deg, drift <= 15 deg, trunk <= 8 deg)
    const standardConfigs = [
      { minElbowDeg: 38, elbowDriftDeg: 8, trunkLeanDeg: 4 },
      { minElbowDeg: 42, elbowDriftDeg: 10, trunkLeanDeg: 5 },
      { minElbowDeg: 45, elbowDriftDeg: 12, trunkLeanDeg: 6 },
      { minElbowDeg: 48, elbowDriftDeg: 14, trunkLeanDeg: 5 },
      { minElbowDeg: 40, elbowDriftDeg: 9, trunkLeanDeg: 4 },
    ]
    for (const cfg of standardConfigs) {
      ts = appendBicepCurlRepCycle(frames, ts, cfg)
    }

    // 2 seconds of hanging arm jitter (160-174 deg) -> 0 false counts
    ts = appendBicepCurlJitter(frames, ts, 2000)

    // Rep #6: insufficient range (min elbow 82 deg > 60 deg)
    ts = appendBicepCurlRepCycle(frames, ts, {
      minElbowDeg: 82,
      elbowDriftDeg: 10,
      trunkLeanDeg: 4,
    })

    // Rep #7: elbow forward drift / swing cheating (42 deg for 6 frames)
    ts = appendBicepCurlRepCycle(frames, ts, {
      minElbowDeg: 46,
      elbowDriftDeg: 10,
      peakElbowDriftDeg: 42,
      peakDriftFrames: 6,
      trunkLeanDeg: 6,
    })

    for (const frame of frames) {
      sm.processFrame(frame.landmarks, frame.timestampMs)
    }

    const reps = sm.getCompletedReps()
    expect(sm.repCount).toBe(7)
    expect(reps).toHaveLength(7)

    // 5 standard reps: 0 false positives, score >= 85
    for (let i = 0; i < 5; i += 1) {
      const rep = reps[i]!
      expect(rep.errorCodes).toEqual([])
      expect(rep.isAnomalous).toBe(false)
      expect(rep.qualityScore).toBeGreaterThanOrEqual(85)
    }

    // Rep #6: BICEP_CURL_INSUFFICIENT_RANGE
    const shallowRep = reps[5]!
    expect(shallowRep.errorCodes).toEqual(['BICEP_CURL_INSUFFICIENT_RANGE'])
    expect(shallowRep.minPrimaryAngleDeg).toBeCloseTo(82, 0)
    expect(shallowRep.qualityScore).toBeLessThan(80)
    expect(shallowRep.shouldCaptureSnapshot).toBe(true)

    // Rep #7: BICEP_CURL_ELBOW_SWING
    const swingRep = reps[6]!
    expect(swingRep.errorCodes).toEqual(['BICEP_CURL_ELBOW_SWING'])
    expect(swingRep.qualityScore).toBeLessThan(85)
    expect(swingRep.shouldCaptureSnapshot).toBe(true)

    // Verify DTO payload compatibility with rep_metrics contract
    const dto = toRepMetricInputPayload(shallowRep, 'data:image/jpeg;base64,AAAA')
    expect(dto.rep_index).toBe(6)
    expect(dto.error_codes).toEqual(['BICEP_CURL_INSUFFICIENT_RANGE'])
    expect(dto.angle_deviations.find((d) => d.metric_key === 'min_elbow_angle')?.is_error).toBe(
      true,
    )
  })

  it('aborts_micro_curl_and_debounces_2_frame_swing_glitches_and_detects_trunk_sway', () => {
    const sm = new BicepCurlStateMachine()
    let ts = 0

    // Micro curl enters DESCENDING (~135 deg) but never <= 105 deg, returns >= 155 -> 0 count
    for (const angle of [166, 166, 140, 138, 136, 135, 158, 162, 166, 166]) {
      sm.processFrame(buildBicepCurlLandmarks({ elbowAngleDeg: angle }), Math.round(ts))
      ts += FRAME_INTERVAL_MS
    }
    expect(sm.repCount).toBe(0)
    expect(sm.currentPhase).toBe('IDLE')

    // 2-frame transient elbow swing glitch (< 3 frames) must NOT trigger error
    const frames: SyntheticFrame[] = []
    ts = appendBicepCurlRepCycle(frames, ts, {
      minElbowDeg: 44,
      elbowDriftDeg: 10,
      peakElbowDriftDeg: 45,
      peakDriftFrames: 2,
    })

    // Rep #2: trunk momentum sway (28 deg > 20 deg for 6 frames) triggers BICEP_CURL_ELBOW_SWING
    ts = appendBicepCurlRepCycle(frames, ts, {
      minElbowDeg: 44,
      elbowDriftDeg: 10,
      trunkLeanDeg: 5,
      peakTrunkLeanDeg: 28,
      peakTrunkFrames: 6,
    })

    for (const f of frames) {
      sm.processFrame(f.landmarks, f.timestampMs)
    }

    expect(sm.repCount).toBe(2)
    expect(sm.getCompletedReps()[0]!.errorCodes).toEqual([])
    expect(sm.getCompletedReps()[1]!.errorCodes).toEqual(['BICEP_CURL_ELBOW_SWING'])
  })
})
