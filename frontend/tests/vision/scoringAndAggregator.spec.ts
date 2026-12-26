import { describe, expect, it } from 'vitest'
import { RepMetricsAggregator } from '../../src/vision/repAggregator'
import {
  buildPushupAngleDeviations,
  buildSquatAngleDeviations,
  computePushupRepScore,
  computeSquatRepScore,
} from '../../src/vision/scoring'

describe('Rep scoring & aggregator worst-frame signaling', () => {
  it('computes_exact_squat_and_pushup_scores_per_spec_formulas', () => {
    // Squat spec verification (docs/04-core-implementation.md §1.4)
    expect(
      computeSquatRepScore({
        minKneeAngleDeg: 88,
        maxTrunkLeanDeg: 25,
        minKneeAnkleRatio: 0.95,
        errorCodes: [],
      }),
    ).toBe(100)

    // Mild non-error range: minKnee = 100 -> -1.5, maxTrunkLean = 40 -> -1.0 => 97.5
    expect(
      computeSquatRepScore({
        minKneeAngleDeg: 100,
        maxTrunkLeanDeg: 40,
        minKneeAnkleRatio: 0.9,
        errorCodes: [],
      }),
    ).toBe(97.5)

    // Shallow 120 deg: 100 - (15 + 0.8 * 15) = 73.0
    expect(
      computeSquatRepScore({
        minKneeAngleDeg: 120,
        maxTrunkLeanDeg: 25,
        minKneeAnkleRatio: 0.95,
        errorCodes: ['SQUAT_INSUFFICIENT_DEPTH'],
      }),
    ).toBe(73)

    // Valgus ratio 0.65: 100 - (12 + 80 * 0.13) = 77.6
    expect(
      computeSquatRepScore({
        minKneeAngleDeg: 90,
        maxTrunkLeanDeg: 25,
        minKneeAnkleRatio: 0.65,
        errorCodes: ['SQUAT_KNEE_VALGUS'],
      }),
    ).toBe(77.6)

    // Pushup spec verification
    expect(
      computePushupRepScore({
        minElbowAngleDeg: 82,
        minBodyLineAngleDeg: 176,
        eccentricMs: 900,
        errorCodes: [],
      }),
    ).toBe(100)

    // Shallow 118 deg: 100 - (15 + 0.8 * 18) = 70.6
    expect(
      computePushupRepScore({
        minElbowAngleDeg: 118,
        minBodyLineAngleDeg: 176,
        eccentricMs: 900,
        errorCodes: ['PUSHUP_INSUFFICIENT_DEPTH'],
      }),
    ).toBe(70.6)

    // Hip sag 145 deg: 100 - (14 + 0.8 * 15) = 74.0
    expect(
      computePushupRepScore({
        minElbowAngleDeg: 82,
        minBodyLineAngleDeg: 145,
        eccentricMs: 900,
        errorCodes: ['PUSHUP_HIP_SAG_OR_PIKE'],
      }),
    ).toBe(74)

    // Fast eccentric 250 ms: 100 - (10 + 0.04 * 150) = 84.0
    expect(
      computePushupRepScore({
        minElbowAngleDeg: 82,
        minBodyLineAngleDeg: 176,
        eccentricMs: 250,
        errorCodes: ['PUSHUP_FAST_ECCENTRIC'],
      }),
    ).toBe(84)

    // Angle deviation structures
    const sqDevs = buildSquatAngleDeviations({
      minKneeAngleDeg: 120,
      maxTrunkLeanDeg: 55,
      minKneeAnkleRatio: 0.65,
      errorCodes: ['SQUAT_INSUFFICIENT_DEPTH', 'SQUAT_EXCESSIVE_LEAN', 'SQUAT_KNEE_VALGUS'],
    })
    expect(sqDevs).toHaveLength(3)
    expect(sqDevs[0]).toMatchObject({ metric_key: 'min_knee_angle', delta_deg: 15, is_error: true })
    expect(sqDevs[1]).toMatchObject({ metric_key: 'max_trunk_lean', delta_deg: 10, is_error: true })
    expect(sqDevs[2]).toMatchObject({
      metric_key: 'min_knee_ankle_ratio',
      delta_deg: -0.13,
      unit: 'ratio',
      is_error: true,
    })

    const puDevs = buildPushupAngleDeviations({
      minElbowAngleDeg: 118,
      minBodyLineAngleDeg: 145,
      eccentricMs: 250,
      errorCodes: [
        'PUSHUP_INSUFFICIENT_DEPTH',
        'PUSHUP_HIP_SAG_OR_PIKE',
        'PUSHUP_FAST_ECCENTRIC',
      ],
    })
    expect(puDevs).toHaveLength(3)
    expect(puDevs[0]).toMatchObject({ metric_key: 'min_elbow_angle', delta_deg: 18, is_error: true })
    expect(puDevs[1]).toMatchObject({
      metric_key: 'min_body_line_angle',
      delta_deg: -15,
      is_error: true,
    })
    expect(puDevs[2]).toMatchObject({
      metric_key: 'eccentric_ms',
      delta_deg: -150,
      unit: 'ms',
      is_error: true,
    })
  })

  it('overwrites_pending_snapshot_only_when_realtime_error_severity_increases', () => {
    const agg = new RepMetricsAggregator({ exerciseCode: 'squat' })
    agg.beginRep(1000)
    agg.recordPrimaryAngle(90, 1800, true)

    // First realtime error: lean 50 deg (severity = 5) -> captures
    const first = agg.recordRealtimeError('SQUAT_EXCESSIVE_LEAN', 50, 5)
    expect(first.isNewError).toBe(true)
    expect(first.snapshotSignal.shouldCapture).toBe(true)
    expect(first.snapshotSignal.action).toBe('capture_error_worst_frame')

    // Worse frame: lean 58 deg (severity = 13) -> overwrites pending worst frame
    const worse = agg.recordRealtimeError('SQUAT_EXCESSIVE_LEAN', 58, 13)
    expect(worse.isNewError).toBe(false)
    expect(worse.snapshotSignal.shouldCapture).toBe(true)
    expect(worse.snapshotSignal.action).toBe('capture_error_worst_frame')

    // Milder frame: lean 52 deg (severity = 7 <= 13) -> does NOT overwrite
    const milder = agg.recordRealtimeError('SQUAT_EXCESSIVE_LEAN', 52, 7)
    expect(milder.snapshotSignal.shouldCapture).toBe(false)
    expect(milder.snapshotSignal.action).toBe('none')

    const { rep, snapshotSignal } = agg.completeRep(2600)
    expect(rep.maxTrunkLeanDeg).toBe(58)
    expect(rep.shouldCaptureSnapshot).toBe(true)
    expect(snapshotSignal.action).toBe('commit_rep_snapshot')
    expect(snapshotSignal.repIndex).toBe(1)
    expect(snapshotSignal.remainingQuota).toBe(4)
  })
})
