import { describe, expect, it } from 'vitest'
import { nextMonotonicTimestamp } from '../../src/vision/monotonicTimestamp'

describe('nextMonotonicTimestamp', () => {
  it('uses an advancing candidate timestamp', () => {
    expect(nextMonotonicTimestamp(1000, 1016.7)).toBe(1016)
  })

  it('never rewinds or duplicates when the candidate falls behind', () => {
    // e.g. seek back to 0 / reset set / switch video source
    expect(nextMonotonicTimestamp(5200, 0)).toBe(5201)
    expect(nextMonotonicTimestamp(5200, 5200)).toBe(5201)
    expect(nextMonotonicTimestamp(5200, 16)).toBe(5201)
  })

  it('stays strictly increasing across repeated resets', () => {
    let prev = 0
    const emitted: number[] = []
    for (let i = 0; i < 5; i += 1) {
      prev = nextMonotonicTimestamp(prev, 0)
      emitted.push(prev)
    }
    for (let i = 1; i < emitted.length; i += 1) {
      expect(emitted[i]).toBeGreaterThan(emitted[i - 1]!)
    }
    expect(emitted[0]).toBe(1)
  })

  it('tolerates non-finite inputs', () => {
    expect(nextMonotonicTimestamp(Number.NaN, 250)).toBe(250)
    expect(nextMonotonicTimestamp(100, Number.NaN)).toBe(101)
  })
})
