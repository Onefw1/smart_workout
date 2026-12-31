import { describe, expect, it } from 'vitest'
import { DEFAULT_COUNT_UP_DURATION_MS, countUpValue } from '@/composables/useCountUp'

describe('countUpValue pure interpolation', () => {
  it('starts at from and ends at exact to with clamped elapsed boundaries', () => {
    expect(countUpValue(20, 80, 0, 600)).toBe(20)
    expect(countUpValue(20, 80, -50, 600)).toBe(20)
    expect(countUpValue(20, 80, 600, 600)).toBe(80)
    expect(countUpValue(20, 80, 900, 600)).toBe(80)
  })

  it('applies easeOutCubic progression and stays monotonic for ascending and descending ranges', () => {
    // easeOutCubic(0.5) = 1 - 0.5^3 = 0.875
    expect(countUpValue(0, 100, 300, 600)).toBeCloseTo(87.5, 10)
    expect(countUpValue(100, 0, 300, 600)).toBeCloseTo(12.5, 10)

    const ascending = [0, 75, 150, 300, 450, 600].map((t) => countUpValue(10, 90, t, 600))
    for (let i = 1; i < ascending.length; i += 1) {
      expect(ascending[i]!).toBeGreaterThanOrEqual(ascending[i - 1]!)
    }

    const descending = [0, 75, 150, 300, 450, 600].map((t) => countUpValue(90, 10, t, 600))
    for (let i = 1; i < descending.length; i += 1) {
      expect(descending[i]!).toBeLessThanOrEqual(descending[i - 1]!)
    }
  })

  it('supports negative targets and continuous mid-flight retargeting', () => {
    const current = countUpValue(0, -11.9, 200, 600)
    expect(current).toBeLessThan(0)
    expect(current).toBeGreaterThan(-11.9)

    const retargeted = countUpValue(current, 3, 120, 600)
    expect(retargeted).toBeGreaterThan(current)
    expect(retargeted).toBeLessThan(3)
  })

  it('returns target immediately for zero, negative or non-finite durations', () => {
    expect(countUpValue(5, 42, 0, 0)).toBe(42)
    expect(countUpValue(5, 42, 100, -100)).toBe(42)
    expect(countUpValue(5, 42, 10, Number.POSITIVE_INFINITY)).toBe(42)
    expect(countUpValue(5, 42, 10, Number.NaN)).toBe(42)
  })

  it('handles non-finite inputs deterministically without propagating NaN', () => {
    expect(countUpValue(Number.NaN, 50, 0, 600)).toBe(0)
    expect(countUpValue(Number.NaN, 50, 600, 600)).toBe(50)
    expect(countUpValue(30, Number.NaN, 300, 600)).toBe(30)
    expect(countUpValue(30, 60, Number.NaN, 600)).toBe(30)
  })

  it('keeps a sensible default duration and exact endpoint precision', () => {
    expect(DEFAULT_COUNT_UP_DURATION_MS).toBeGreaterThan(0)
    expect(DEFAULT_COUNT_UP_DURATION_MS).toBeLessThanOrEqual(1000)
    expect(countUpValue(0.1, 0.3, DEFAULT_COUNT_UP_DURATION_MS, DEFAULT_COUNT_UP_DURATION_MS)).toBe(0.3)
  })
})
