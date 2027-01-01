import { describe, expect, it } from 'vitest'
import {
  computeSessionComparisonSummary,
  computeSliceBoundsSec,
  findRepIndexAtTimeMs,
  formatOffsetClock,
  resolveRepTimeWindows,
  type ComparisonSessionLike,
  type RepTimeWindow,
  type RepTimingLike,
} from '@/components/reviewVideoSync'

function makeTimingRep(
  repIndex: number,
  durationMs: number,
  startOffsetMs: number | null = null,
  endOffsetMs: number | null = null,
): RepTimingLike {
  return {
    rep_index: repIndex,
    duration_ms: durationMs,
    start_offset_ms: startOffsetMs,
    end_offset_ms: endOffsetMs,
  }
}

function makeComparisonSession(
  overallScore: number,
  inflectionRepIndex: number | null,
  reps: Array<{ durationMs: number; isAnomalous: boolean }>,
): ComparisonSessionLike {
  return {
    overall_score: overallScore,
    valid_reps: reps.length,
    inflection_rep_index: inflectionRepIndex,
    reps: reps.map((rep, idx) => ({
      rep_index: idx + 1,
      duration_ms: rep.durationMs,
      is_anomalous: rep.isAnomalous,
    })),
  }
}

describe('reviewVideoSync (FR-18)', () => {
  it('uses real persisted offsets when both start and end are valid', () => {
    const windows = resolveRepTimeWindows(
      [
        makeTimingRep(1, 2100, 400, 2500),
        makeTimingRep(2, 2600, 2600, 5200),
        makeTimingRep(3, 2400, 5400, 7800),
      ],
      8000,
    )

    expect(windows).toEqual([
      { repIndex: 1, startMs: 400, endMs: 2500, isEstimated: false },
      { repIndex: 2, startMs: 2600, endMs: 5200, isEstimated: false },
      { repIndex: 3, startMs: 5400, endMs: 7800, isEstimated: false },
    ])
    expect(windows.every((w) => !w.isEstimated)).toBe(true)
  })

  it('falls back deterministically to cumulative duration proportions for legacy null offsets', () => {
    const windows = resolveRepTimeWindows(
      [
        makeTimingRep(1, 2000),
        makeTimingRep(2, 3000),
        makeTimingRep(3, 1000),
      ],
      12000,
    )

    expect(windows).toEqual([
      { repIndex: 1, startMs: 0, endMs: 4000, isEstimated: true },
      { repIndex: 2, startMs: 4000, endMs: 10000, isEstimated: true },
      { repIndex: 3, startMs: 10000, endMs: 12000, isEstimated: true },
    ])
    expect(windows.every((w) => w.isEstimated)).toBe(true)

    // Mixed real + legacy: legacy rep is still estimated via duration share, real rep keeps offsets.
    const mixed = resolveRepTimeWindows(
      [makeTimingRep(1, 2000, 100, 2100), makeTimingRep(2, 1000)],
      6000,
    )
    expect(mixed[0]).toEqual({ repIndex: 1, startMs: 100, endMs: 2100, isEstimated: false })
    expect(mixed[1]).toEqual({ repIndex: 2, startMs: 4000, endMs: 6000, isEstimated: true })

    // Missing total duration gracefully falls back to summed rep durations, never NaN.
    const fallbackTotal = resolveRepTimeWindows(
      [makeTimingRep(1, 1000), makeTimingRep(2, 1000)],
      Number.NaN,
    )
    expect(fallbackTotal).toEqual([
      { repIndex: 1, startMs: 0, endMs: 1000, isEstimated: true },
      { repIndex: 2, startMs: 1000, endMs: 2000, isEstimated: true },
    ])
    expect(resolveRepTimeWindows([], 5000)).toEqual([])
  })

  it('reversely maps playback time to rep index and returns null outside windows', () => {
    const windows: RepTimeWindow[] = [
      { repIndex: 1, startMs: 0, endMs: 2100, isEstimated: false },
      { repIndex: 2, startMs: 2600, endMs: 5200, isEstimated: false },
      { repIndex: 3, startMs: 5200, endMs: 7800, isEstimated: false },
    ]

    expect(findRepIndexAtTimeMs(windows, 0)).toBe(1)
    expect(findRepIndexAtTimeMs(windows, 2100)).toBe(1)
    expect(findRepIndexAtTimeMs(windows, 2200)).toBeNull()
    expect(findRepIndexAtTimeMs(windows, 3000)).toBe(2)
    // Shared boundary picks the rep whose window starts at that boundary.
    expect(findRepIndexAtTimeMs(windows, 5200)).toBe(3)
    expect(findRepIndexAtTimeMs(windows, 9000)).toBeNull()
    expect(findRepIndexAtTimeMs([], 1000)).toBeNull()
    expect(findRepIndexAtTimeMs(windows, Number.NaN)).toBeNull()
  })

  it('computes clamped slow-motion slice bounds with lead-in and tail-out padding', () => {
    const window: RepTimeWindow = {
      repIndex: 8,
      startMs: 18200,
      endMs: 21400,
      isEstimated: false,
    }
    expect(computeSliceBoundsSec(window)).toEqual({ startSec: 17.7, endSec: 21.7 })
    expect(computeSliceBoundsSec(window, 500, 300, 22)).toEqual({ startSec: 17.7, endSec: 21.7 })
    // Tail clamped to max duration (30s).
    expect(
      computeSliceBoundsSec(
        { repIndex: 9, startMs: 29600, endMs: 29800, isEstimated: false },
        500,
        300,
        30,
      ),
    ).toEqual({ startSec: 29.1, endSec: 30 })
    // Lead-in clamped at 0.
    expect(
      computeSliceBoundsSec(
        { repIndex: 1, startMs: 200, endMs: 1800, isEstimated: true },
        500,
        300,
      ),
    ).toEqual({ startSec: 0, endSec: 2.1 })
    // Window starting beyond max duration collapses safely at max boundary.
    expect(
      computeSliceBoundsSec(
        { repIndex: 10, startMs: 30500, endMs: 31200, isEstimated: false },
        500,
        300,
        30,
      ),
    ).toEqual({ startSec: 30, endSec: 30 })
  })

  it('summarizes cross-session progress with deterministic numeric deltas and Chinese labels', () => {
    const current = makeComparisonSession(88, 8, [
      { durationMs: 2200, isAnomalous: false },
      { durationMs: 2000, isAnomalous: false },
      { durationMs: 2400, isAnomalous: true },
    ])
    const baseline = makeComparisonSession(84.5, 6, [
      { durationMs: 2600, isAnomalous: true },
      { durationMs: 2500, isAnomalous: true },
      { durationMs: 2700, isAnomalous: true },
    ])

    const summary = computeSessionComparisonSummary(current, baseline)
    expect(summary.scoreDelta).toBe(3.5)
    expect(summary.scoreDeltaLabel).toContain('+3.5')
    expect(summary.inflectionDelta).toBe(2)
    expect(summary.inflectionChangeLabel).toBe('拐点推迟 +2 次')
    expect(summary.anomalyDelta).toBe(-2)
    expect(summary.anomalyChangeLabel).toBe('异常 -2 次')
    expect(summary.avgDurationDeltaMs).toBe(-400)
    expect(summary.avgDurationChangeLabel).toContain('-400')

    const stable = computeSessionComparisonSummary(
      makeComparisonSession(90, null, [
        { durationMs: 2000, isAnomalous: false },
        { durationMs: 2000, isAnomalous: false },
      ]),
      makeComparisonSession(90, 4, [
        { durationMs: 2000, isAnomalous: false },
        { durationMs: 2000, isAnomalous: false },
      ]),
    )
    expect(stable.scoreDelta).toBe(0)
    expect(stable.scoreDeltaLabel).toBe('综合分持平')
    expect(stable.inflectionDelta).toBeNull()
    expect(stable.inflectionChangeLabel).toBe('本次全程稳定')
    expect(stable.anomalyDelta).toBe(0)
    expect(stable.anomalyChangeLabel).toBe('异常持平')
    expect(stable.avgDurationDeltaMs).toBe(0)
  })

  it('handles inflection regression, early shift, and formatting playback clock', () => {
    const newInflection = computeSessionComparisonSummary(
      makeComparisonSession(78, 5, [{ durationMs: 2300, isAnomalous: true }]),
      makeComparisonSession(82, null, [{ durationMs: 2000, isAnomalous: false }]),
    )
    expect(newInflection.inflectionDelta).toBeNull()
    expect(newInflection.inflectionChangeLabel).toBe('本次出现拐点 第 5 次')

    const earlyInflection = computeSessionComparisonSummary(
      makeComparisonSession(80, 4, [{ durationMs: 2000, isAnomalous: false }]),
      makeComparisonSession(86, 6, [{ durationMs: 2000, isAnomalous: false }]),
    )
    expect(earlyInflection.inflectionDelta).toBe(-2)
    expect(earlyInflection.inflectionChangeLabel).toBe('拐点提前 2 次')

    expect(formatOffsetClock(0)).toBe('00:00.0')
    expect(formatOffsetClock(18200)).toBe('00:18.2')
    expect(formatOffsetClock(21400)).toBe('00:21.4')
    expect(formatOffsetClock(61234)).toBe('01:01.2')
    expect(formatOffsetClock(-500)).toBe('00:00.0')
  })
})
