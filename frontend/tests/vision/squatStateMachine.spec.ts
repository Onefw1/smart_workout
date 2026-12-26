import { describe, expect, it } from 'vitest'
import { SquatStateMachine } from '../../src/vision/squatStateMachine'
import { toRepMetricInputPayload } from '../../src/vision/repAggregator'
import { MAX_SNAPSHOTS_PER_SESSION, type ExercisePhase, type SnapshotSignal } from '../../src/vision/types'
import {
  FRAME_INTERVAL_MS,
  appendSquatRepCycle,
  appendSquatStandingJitter,
  buildSquatLandmarks,
  type SyntheticFrame,
} from './fixtures/landmarkBuilder'

describe('Squat pure-logic state machine (FR-06 / AC-06-1)', () => {
  it('counts_8_reps_detects_3_errors_zero_false_positive_with_jitter', () => {
    const sm = new SquatStateMachine()
    const frames: SyntheticFrame[] = []
    let ts = 0

    // Initial standing baseline
    ts = appendSquatStandingJitter(frames, ts, 500)

    // 5 standard squats: min knee 85-92 deg, trunk lean 20-30 deg, knee/ankle ratio >= 0.92
    const standardConfigs = [
      { minKneeDeg: 85, trunkLeanDeg: 22, kneeAnkleRatio: 0.96 },
      { minKneeDeg: 88, trunkLeanDeg: 25, kneeAnkleRatio: 0.95 },
      { minKneeDeg: 90, trunkLeanDeg: 27, kneeAnkleRatio: 0.93 },
      { minKneeDeg: 92, trunkLeanDeg: 28, kneeAnkleRatio: 0.92 },
      { minKneeDeg: 86, trunkLeanDeg: 24, kneeAnkleRatio: 0.94 },
    ]
    for (const cfg of standardConfigs) {
      ts = appendSquatRepCycle(frames, ts, cfg)
    }

    // 2 seconds of standing jitter noise (168-178 deg) -> must produce 0 false counts
    ts = appendSquatStandingJitter(frames, ts, 2000)

    // Rep #6: insufficient depth (min knee 120 deg)
    ts = appendSquatRepCycle(frames, ts, {
      minKneeDeg: 120,
      trunkLeanDeg: 24,
      kneeAnkleRatio: 0.95,
    })

    // Rep #7: excessive trunk lean (55 deg for 6 frames around bottom)
    ts = appendSquatRepCycle(frames, ts, {
      minKneeDeg: 90,
      trunkLeanDeg: 25,
      valleyTrunkLeanDeg: 55,
      valleyTrunkLeanFrames: 6,
      kneeAnkleRatio: 0.95,
    })

    // Rep #8: knee valgus (frontal view, knee/ankle ratio 0.65 for 6 frames around bottom)
    ts = appendSquatRepCycle(frames, ts, {
      minKneeDeg: 90,
      trunkLeanDeg: 25,
      kneeAnkleRatio: 0.95,
      valleyKneeAnkleRatio: 0.65,
      valleyKneeAnkleFrames: 6,
    })

    const observedTransitions: ExercisePhase[] = []
    const snapshotActions: SnapshotSignal[] = []
    for (const frame of frames) {
      const out = sm.processFrame(frame.landmarks, frame.timestampMs)
      observedTransitions.push(...out.phaseTransitions)
      if (out.snapshotSignal.shouldCapture) {
        snapshotActions.push(out.snapshotSignal)
      }
    }

    const reps = sm.getCompletedReps()
    // Exact rep count: 5 standard + 3 anomalous = 8 (0 error, 0 false counts from 2s jitter)
    expect(sm.repCount).toBe(8)
    expect(reps).toHaveLength(8)

    // Verify full state machine phase lifecycle occurred
    expect(observedTransitions).toContain('DESCENDING')
    expect(observedTransitions).toContain('BOTTOM')
    expect(observedTransitions).toContain('ASCENDING')
    expect(observedTransitions).toContain('REP_COMPLETE')

    // 5 standard reps: 0 false positives, score >= 85, no snapshot committed
    for (let i = 0; i < 5; i += 1) {
      const rep = reps[i]!
      expect(rep.repIndex).toBe(i + 1)
      expect(rep.errorCodes).toEqual([])
      expect(rep.isAnomalous).toBe(false)
      expect(rep.qualityScore).toBeGreaterThanOrEqual(85)
      expect(rep.shouldCaptureSnapshot).toBe(false)
    }

    // Rep #6: SQUAT_INSUFFICIENT_DEPTH (minKnee ~ 120 deg -> score ~ 73.0)
    const shallowRep = reps[5]!
    expect(shallowRep.errorCodes).toEqual(['SQUAT_INSUFFICIENT_DEPTH'])
    expect(shallowRep.minPrimaryAngleDeg).toBeCloseTo(120, 0)
    expect(shallowRep.qualityScore).toBeLessThan(85)
    expect(shallowRep.shouldCaptureSnapshot).toBe(true)
    expect(shallowRep.snapshotErrorCode).toBe('SQUAT_INSUFFICIENT_DEPTH')

    // Rep #7: SQUAT_EXCESSIVE_LEAN (maxTrunkLean ~ 55 deg -> score ~ 79.0)
    const leanRep = reps[6]!
    expect(leanRep.errorCodes).toEqual(['SQUAT_EXCESSIVE_LEAN'])
    expect(leanRep.maxTrunkLeanDeg).toBeCloseTo(55, 0)
    expect(leanRep.qualityScore).toBeLessThan(85)
    expect(leanRep.shouldCaptureSnapshot).toBe(true)
    expect(leanRep.snapshotErrorCode).toBe('SQUAT_EXCESSIVE_LEAN')

    // Rep #8: SQUAT_KNEE_VALGUS (minKneeAnkleRatio ~ 0.65 -> score ~ 77.6)
    const valgusRep = reps[7]!
    expect(valgusRep.errorCodes).toEqual(['SQUAT_KNEE_VALGUS'])
    expect(valgusRep.minKneeAnkleRatio).toBeCloseTo(0.65, 2)
    expect(valgusRep.qualityScore).toBeLessThan(85)
    expect(valgusRep.shouldCaptureSnapshot).toBe(true)
    expect(valgusRep.snapshotErrorCode).toBe('SQUAT_KNEE_VALGUS')

    // Verify snapshot signals included bottom promotion (for depth) and realtime worst frame (for lean/valgus)
    expect(snapshotActions.some((s) => s.action === 'promote_bottom_candidate')).toBe(true)
    expect(snapshotActions.some((s) => s.action === 'capture_error_worst_frame')).toBe(true)
    expect(snapshotActions.filter((s) => s.action === 'commit_rep_snapshot')).toHaveLength(3)

    // Verify API DTO serialization helper
    const dto = toRepMetricInputPayload(shallowRep, 'data:image/webp;base64,AAAA')
    expect(dto.rep_index).toBe(6)
    expect(dto.error_codes).toEqual(['SQUAT_INSUFFICIENT_DEPTH'])
    expect(dto.angle_deviations.find((d) => d.metric_key === 'min_knee_angle')?.is_error).toBe(true)
    expect(dto.snapshot_data_url).toBe('data:image/webp;base64,AAAA')
  })

  it('aborts_shallow_micro_bend_without_counting_and_ignores_transient_2_frame_glitches', () => {
    const sm = new SquatStateMachine()
    let ts = 0

    // 1. Enter DESCENDING (145 deg, > 135 so never BOTTOM), then return to >= 162 deg -> abort to IDLE
    const microBendAngles = [175, 175, 175, 150, 148, 146, 145, 145, 165, 168, 172, 175, 175]
    for (const angle of microBendAngles) {
      sm.processFrame(buildSquatLandmarks({ kneeAngleDeg: angle }), Math.round(ts))
      ts += FRAME_INTERVAL_MS
    }
    expect(sm.repCount).toBe(0)
    expect(sm.currentPhase).toBe('IDLE')

    // 2. Complete a standard squat with a 2-frame trunk lean spike (55 deg) and 2-frame valgus spike (0.60)
    // Both are < 3 consecutive frames, so neither error may trigger!
    const frames: SyntheticFrame[] = []
    ts = appendSquatRepCycle(frames, ts, {
      minKneeDeg: 88,
      trunkLeanDeg: 24,
      valleyTrunkLeanDeg: 55,
      valleyTrunkLeanFrames: 2,
      kneeAnkleRatio: 0.95,
      valleyKneeAnkleRatio: 0.6,
      valleyKneeAnkleFrames: 2,
    })

    for (const f of frames) {
      sm.processFrame(f.landmarks, f.timestampMs)
    }

    expect(sm.repCount).toBe(1)
    const rep = sm.getCompletedReps()[0]!
    expect(rep.errorCodes).toEqual([])
    expect(rep.qualityScore).toBeGreaterThanOrEqual(95)
  })

  it('handles_side_view_without_valgus_and_resets_only_after_1500ms_tracking_loss', () => {
    const sm = new SquatStateMachine()
    const frames: SyntheticFrame[] = []
    let ts = 0

    // 1. Side-view standard squat -> kneeAnkleRatio stays null, rep still counts cleanly
    ts = appendSquatRepCycle(frames, ts, {
      minKneeDeg: 88,
      trunkLeanDeg: 25,
      sideView: true,
    })
    for (const f of frames) {
      sm.processFrame(f.landmarks, f.timestampMs)
    }
    expect(sm.repCount).toBe(1)
    expect(sm.getCompletedReps()[0]!.minKneeAnkleRatio).toBeNull()

    // 2. Start descending into rep #2, then lose tracking briefly (500 ms -> keep DESCENDING)
    for (const angle of [175, 175, 150, 146, 142, 140]) {
      sm.processFrame(buildSquatLandmarks({ kneeAngleDeg: angle }), Math.round(ts))
      ts += FRAME_INTERVAL_MS
    }
    expect(sm.currentPhase).toBe('DESCENDING')

    const lostLm = buildSquatLandmarks({ kneeAngleDeg: 140, visibility: 0.2 })
    const briefLossStart = Math.round(ts)
    const outBrief = sm.processFrame(lostLm, briefLossStart)
    expect(outBrief.trackingLost).toBe(true)
    expect(outBrief.phase).toBe('DESCENDING')

    const outStillBrief = sm.processFrame(lostLm, briefLossStart + 500)
    expect(outStillBrief.trackingLost).toBe(true)
    expect(outStillBrief.phase).toBe('DESCENDING')

    // 3. Exceed 1500 ms tracking loss -> safely resets to IDLE while preserving completed repCount = 1
    const outReset = sm.processFrame(lostLm, briefLossStart + 1600)
    expect(outReset.trackingLost).toBe(true)
    expect(outReset.phase).toBe('IDLE')
    expect(outReset.repCount).toBe(1)
  })

  it('enforces_max_5_snapshots_per_session_quota_and_tracks_worst_realtime_frame', () => {
    const sm = new SquatStateMachine()
    const frames: SyntheticFrame[] = []
    let ts = 0

    // Generate 7 anomalous shallow squats -> only first 5 get shouldCaptureSnapshot = true
    for (let i = 0; i < 7; i += 1) {
      ts = appendSquatRepCycle(frames, ts, {
        minKneeDeg: 118,
        trunkLeanDeg: 25,
        kneeAnkleRatio: 0.95,
      })
    }

    for (const f of frames) {
      sm.processFrame(f.landmarks, f.timestampMs)
    }

    const reps = sm.getCompletedReps()
    expect(reps).toHaveLength(7)
    const capturedCount = reps.filter((r) => r.shouldCaptureSnapshot).length
    expect(capturedCount).toBe(MAX_SNAPSHOTS_PER_SESSION)
    expect(reps[5]!.shouldCaptureSnapshot).toBe(false)
    expect(reps[5]!.errorCodes).toEqual(['SQUAT_INSUFFICIENT_DEPTH'])
    expect(reps[6]!.shouldCaptureSnapshot).toBe(false)

    const summary = sm.getSessionSummary()
    expect(summary.validReps).toBe(7)
    expect(summary.committedSnapshotCount).toBe(5)
    expect(summary.remainingSnapshotQuota).toBe(0)
    expect(summary.errorCounts.SQUAT_INSUFFICIENT_DEPTH).toBe(7)
  })
})
