import { describe, expect, it } from 'vitest'
import { PushupStateMachine } from '../../src/vision/pushupStateMachine'
import { MAX_SNAPSHOTS_PER_SESSION, type ExercisePhase, type SnapshotSignal } from '../../src/vision/types'
import {
  FRAME_INTERVAL_MS,
  appendPushupRepCycle,
  buildPushupLandmarks,
  type SyntheticFrame,
} from './fixtures/landmarkBuilder'

describe('Pushup pure-logic state machine (FR-06 / AC-06-2)', () => {
  it('counts_8_reps_detects_3_errors_zero_false_positive', () => {
    const sm = new PushupStateMachine()
    const frames: SyntheticFrame[] = []
    let ts = 0

    // Initial plank settle frames (172 deg)
    for (let i = 0; i < 15; i += 1) {
      frames.push({
        timestampMs: Math.round(ts),
        landmarks: buildPushupLandmarks({ elbowAngleDeg: 172, bodyLineAngleDeg: 176 }),
      })
      ts += FRAME_INTERVAL_MS
    }

    // 5 standard pushups: min elbow 75-88 deg, body line 172-179 deg, eccentric ~900 ms (27 frames)
    const standardConfigs = [
      { minElbowDeg: 75, bodyLineAngleDeg: 176, descendFrames: 27 },
      { minElbowDeg: 80, bodyLineAngleDeg: 174, descendFrames: 27 },
      { minElbowDeg: 82, bodyLineAngleDeg: 178, descendFrames: 27 },
      { minElbowDeg: 85, bodyLineAngleDeg: 172, descendFrames: 27 },
      { minElbowDeg: 88, bodyLineAngleDeg: 179, descendFrames: 27 },
    ]
    for (const cfg of standardConfigs) {
      ts = appendPushupRepCycle(frames, ts, cfg)
    }

    // Rep #6: insufficient depth (min elbow 118 deg)
    ts = appendPushupRepCycle(frames, ts, {
      minElbowDeg: 118,
      bodyLineAngleDeg: 176,
      descendFrames: 27,
    })

    // Rep #7: hip sag / pike (body line 145 deg for 6 frames)
    ts = appendPushupRepCycle(frames, ts, {
      minElbowDeg: 82,
      bodyLineAngleDeg: 176,
      valleyBodyLineDeg: 145,
      valleyBodyLineFrames: 6,
      descendFrames: 27,
    })

    // Rep #8: fast eccentric (250 ms -> 8 frames down, 18 frames / 600 ms up)
    ts = appendPushupRepCycle(frames, ts, {
      minElbowDeg: 82,
      bodyLineAngleDeg: 176,
      descendFrames: 8,
      holdBottomFrames: 3,
      ascendFrames: 18,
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
    // Exact rep count: 5 standard + 3 anomalous = 8 (0 error)
    expect(sm.repCount).toBe(8)
    expect(reps).toHaveLength(8)

    expect(observedTransitions).toContain('DESCENDING')
    expect(observedTransitions).toContain('BOTTOM')
    expect(observedTransitions).toContain('ASCENDING')
    expect(observedTransitions).toContain('REP_COMPLETE')

    // 5 standard pushups: 0% false positive, qualityScore >= 85
    for (let i = 0; i < 5; i += 1) {
      const rep = reps[i]!
      expect(rep.repIndex).toBe(i + 1)
      expect(rep.errorCodes).toEqual([])
      expect(rep.isAnomalous).toBe(false)
      expect(rep.qualityScore).toBeGreaterThanOrEqual(85)
      expect(rep.shouldCaptureSnapshot).toBe(false)
    }

    // Rep #6: PUSHUP_INSUFFICIENT_DEPTH (min elbow ~ 118 deg -> score ~ 70.6)
    const shallowRep = reps[5]!
    expect(shallowRep.errorCodes).toEqual(['PUSHUP_INSUFFICIENT_DEPTH'])
    expect(shallowRep.minPrimaryAngleDeg).toBeCloseTo(118, 0)
    expect(shallowRep.qualityScore).toBeLessThan(85)
    expect(shallowRep.shouldCaptureSnapshot).toBe(true)

    // Rep #7: PUSHUP_HIP_SAG_OR_PIKE (min body line ~ 145 deg -> score ~ 74.0)
    const sagRep = reps[6]!
    expect(sagRep.errorCodes).toEqual(['PUSHUP_HIP_SAG_OR_PIKE'])
    expect(sagRep.minBodyLineAngleDeg).toBeCloseTo(145, 0)
    expect(sagRep.qualityScore).toBeLessThan(85)
    expect(sagRep.shouldCaptureSnapshot).toBe(true)

    // Rep #8: PUSHUP_FAST_ECCENTRIC (eccentricMs < 400 ms, ~233-267 ms)
    const fastRep = reps[7]!
    expect(fastRep.errorCodes).toEqual(['PUSHUP_FAST_ECCENTRIC'])
    expect(fastRep.eccentricMs).toBeLessThan(400)
    expect(fastRep.eccentricMs).toBeGreaterThan(100)
    expect(fastRep.qualityScore).toBeLessThan(90)
    expect(fastRep.shouldCaptureSnapshot).toBe(true)

    expect(snapshotActions.filter((s) => s.action === 'commit_rep_snapshot')).toHaveLength(3)
  })

  it('ignores_plank_jitter_aborted_bends_and_2_frame_core_glitches', () => {
    const sm = new PushupStateMachine()
    let ts = 0

    // 2 seconds of plank jitter in [164, 178] deg -> 0 counts
    for (let i = 0; i < 60; i += 1) {
      const elbow = 171 + 7 * Math.sin(i * 0.7)
      sm.processFrame(
        buildPushupLandmarks({ elbowAngleDeg: elbow, bodyLineAngleDeg: 175 }),
        Math.round(ts),
      )
      ts += FRAME_INTERVAL_MS
    }
    expect(sm.repCount).toBe(0)
    expect(sm.currentPhase).toBe('IDLE')

    // Aborted micro-bend (enters DESCENDING at 140 deg, never <= 130, returns >= 158) -> 0 counts
    for (const elbow of [146, 144, 142, 140, 140, 160, 164, 168, 172]) {
      sm.processFrame(
        buildPushupLandmarks({ elbowAngleDeg: elbow, bodyLineAngleDeg: 175 }),
        Math.round(ts),
      )
      ts += FRAME_INTERVAL_MS
    }
    expect(sm.repCount).toBe(0)
    expect(sm.currentPhase).toBe('IDLE')

    // Standard pushup with only 2-frame transient body-line glitch (145 deg) -> 0 errors
    const frames: SyntheticFrame[] = []
    ts = appendPushupRepCycle(frames, ts, {
      minElbowDeg: 82,
      bodyLineAngleDeg: 176,
      valleyBodyLineDeg: 145,
      valleyBodyLineFrames: 2,
      descendFrames: 27,
    })
    for (const f of frames) {
      sm.processFrame(f.landmarks, f.timestampMs)
    }

    expect(sm.repCount).toBe(1)
    expect(sm.getCompletedReps()[0]!.errorCodes).toEqual([])
  })

  it('resets_phase_after_1500ms_tracking_loss_and_caps_snapshots_at_5', () => {
    const sm = new PushupStateMachine()
    const frames: SyntheticFrame[] = []
    let ts = 0

    // 6 shallow pushups -> all 6 counted, only first 5 flagged for snapshot capture
    for (let i = 0; i < 6; i += 1) {
      ts = appendPushupRepCycle(frames, ts, {
        minElbowDeg: 115,
        bodyLineAngleDeg: 176,
        descendFrames: 27,
      })
    }
    for (const f of frames) {
      sm.processFrame(f.landmarks, f.timestampMs)
    }

    expect(sm.repCount).toBe(6)
    expect(sm.getCompletedReps().filter((r) => r.shouldCaptureSnapshot)).toHaveLength(
      MAX_SNAPSHOTS_PER_SESSION,
    )

    // Enter DESCENDING (4 frames < 150 deg -> 3 filtered frames after median3),
    // verify brief loss (< 1500 ms) preserves DESCENDING, then > 1500 ms resets to IDLE preserving repCount
    for (const elbow of [172, 172, 145, 142, 138, 136]) {
      sm.processFrame(buildPushupLandmarks({ elbowAngleDeg: elbow }), Math.round(ts))
      ts += FRAME_INTERVAL_MS
    }
    expect(sm.currentPhase).toBe('DESCENDING')

    const lostLm = buildPushupLandmarks({ elbowAngleDeg: 136, visibility: 0.1 })
    const lostStart = Math.round(ts)
    const briefLoss = sm.processFrame(lostLm, lostStart)
    expect(briefLoss.trackingLost).toBe(true)
    expect(briefLoss.phase).toBe('DESCENDING')

    const stillBriefLoss = sm.processFrame(lostLm, lostStart + 500)
    expect(stillBriefLoss.trackingLost).toBe(true)
    expect(stillBriefLoss.phase).toBe('DESCENDING')

    const afterTimeout = sm.processFrame(lostLm, lostStart + 1600)
    expect(afterTimeout.trackingLost).toBe(true)
    expect(afterTimeout.phase).toBe('IDLE')
    expect(afterTimeout.repCount).toBe(6)
  })
})
