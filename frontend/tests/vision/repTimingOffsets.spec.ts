import { describe, expect, it } from 'vitest'
import { RepMetricsAggregator, toRepMetricInputPayload } from '../../src/vision/repAggregator'
import type { RepCompletedEvent } from '../../src/vision/types'

describe('RepMetricsAggregator timing offsets (FR-18 / AC-18-1)', () => {
  it('records non-negative start/end offsets from injected effective timestamps and maps DTO fields', () => {
    const aggregator = new RepMetricsAggregator({ exerciseCode: 'squat' })
    aggregator.beginRep(1200)
    aggregator.recordPrimaryAngle(90, 1800, true)
    const { rep } = aggregator.completeRep(3200)

    expect(rep.startOffsetMs).toBe(1200)
    expect(rep.endOffsetMs).toBe(3200)
    expect(rep.endOffsetMs).toBeGreaterThanOrEqual(rep.startOffsetMs)
    expect(rep.durationMs).toBe(2000)

    const dto = toRepMetricInputPayload(rep, null)
    expect(dto.start_offset_ms).toBe(1200)
    expect(dto.end_offset_ms).toBe(3200)

    // Second rep starts after an injected pause gap (timestamps are effective-clock values only).
    aggregator.beginRep(9000)
    const second = aggregator.completeRep(11500).rep
    expect(second.startOffsetMs).toBe(9000)
    expect(second.endOffsetMs).toBe(11500)
  })

  it('supports explicit session origin injection without any wall-clock dependency', () => {
    const aggregator = new RepMetricsAggregator({
      exerciseCode: 'bicep_curl',
      sessionOriginMs: 5000,
    })
    aggregator.beginRep(5200)
    const first = aggregator.completeRep(7600).rep
    expect(first.startOffsetMs).toBe(200)
    expect(first.endOffsetMs).toBe(2600)

    aggregator.setSessionOriginMs(1000)
    aggregator.beginRep(1500)
    const second = aggregator.completeRep(3500).rep
    expect(second.startOffsetMs).toBe(500)
    expect(second.endOffsetMs).toBe(2500)
  })

  it('clamps negative offsets and guarantees endOffsetMs >= startOffsetMs', () => {
    const aggregator = new RepMetricsAggregator({
      exerciseCode: 'pushup',
      sessionOriginMs: 1000,
    })
    aggregator.beginRep(500)
    const rep = aggregator.completeRep(1500).rep
    expect(rep.startOffsetMs).toBe(0)
    expect(rep.endOffsetMs).toBe(500)
    expect(rep.endOffsetMs).toBeGreaterThanOrEqual(rep.startOffsetMs)

    aggregator.beginRep(4000)
    const reversed = aggregator.completeRep(3800).rep
    expect(reversed.startOffsetMs).toBe(3000)
    expect(reversed.endOffsetMs).toBe(3000)
    expect(reversed.endOffsetMs).toBeGreaterThanOrEqual(reversed.startOffsetMs)
  })

  it('toRepMetricInputPayload normalizes legacy event objects missing offset fields', () => {
    const legacyRep = {
      repIndex: 1,
      exerciseCode: 'squat',
      startTimestampMs: 0,
      bottomTimestampMs: 900,
      endTimestampMs: 2000,
      durationMs: 2000,
      eccentricMs: 900,
      minPrimaryAngleDeg: 90,
      maxTrunkLeanDeg: 22,
      minBodyLineAngleDeg: null,
      minKneeAnkleRatio: 0.95,
      errorCodes: [],
      angleDeviations: [],
      qualityScore: 100,
      isAnomalous: false,
      shouldCaptureSnapshot: false,
      snapshotErrorCode: null,
    } as unknown as RepCompletedEvent
    const dto = toRepMetricInputPayload(legacyRep, null)
    expect(dto.start_offset_ms).toBe(0)
    expect(dto.end_offset_ms).toBe(2000)
    expect(dto.end_offset_ms).toBeGreaterThanOrEqual(dto.start_offset_ms ?? 0)
  })
})
