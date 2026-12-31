import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { THEME_TOKENS, contrastRatio, type ThemeMode } from '@/components/themeTokens'
import {
  ANGLE_SCOPE_CAPACITY,
  ANGLE_SCOPE_WINDOW_MS,
  AngleScopeBuffer,
  computeAngleRange,
  type AngleScopeSample,
} from '@/components/trainer/angleScopeBuffer'
import {
  ANGLE_SCOPE_SPECS,
  ANGLE_STRAIGHT_DEG,
  ANGLE_ZERO_DEG,
  buildAngleScopeInfoTip,
  classifyAngleStatus,
  getAngleScopePalette,
  getAngleScopeSpec,
  resolvePhaseLabel,
} from '@/components/trainer/angleScopeModel'
import {
  BICEP_CURL_THRESHOLDS,
  GLUTE_BRIDGE_THRESHOLDS,
  LUNGE_THRESHOLDS,
  PUSHUP_THRESHOLDS,
  SHOULDER_PRESS_THRESHOLDS,
  SQUAT_THRESHOLDS,
  VISION_EXERCISE_CODES,
  getExerciseStrategy,
  type VisionExerciseCode,
} from '@/vision'

function sample(
  timestampMs: number,
  primary: number | null,
  secondary: number | null = null,
): AngleScopeSample {
  return { timestampMs, primary, secondary }
}

describe('AngleScopeBuffer fixed-capacity ring buffer', () => {
  it('rejects invalid capacity / window configuration', () => {
    expect(() => new AngleScopeBuffer(0, 1000)).toThrow(RangeError)
    expect(() => new AngleScopeBuffer(1.5, 1000)).toThrow(RangeError)
    expect(() => new AngleScopeBuffer(4, 0)).toThrow(RangeError)
    expect(() => new AngleScopeBuffer(4, Number.NaN)).toThrow(RangeError)
  })

  it('defaults to the scope window/capacity and overwrites the oldest entry when full', () => {
    const buffer = new AngleScopeBuffer()
    expect(buffer.capacity).toBe(ANGLE_SCOPE_CAPACITY)
    expect(buffer.windowMs).toBe(ANGLE_SCOPE_WINDOW_MS)

    const small = new AngleScopeBuffer(3, 6000)
    small.push(sample(1000, 100, 10))
    small.push(sample(1100, 101, 11))
    small.push(sample(1200, 102, 12))
    small.push(sample(1300, 103, 13))

    expect(small.size).toBe(3)
    expect(small.latestTimestampMs).toBe(1300)
    expect(small.readWindow().map((item) => item.timestampMs)).toEqual([1100, 1200, 1300])
    expect(small.readWindow()[2]).toEqual({ timestampMs: 1300, primary: 103, secondary: 13 })
  })

  it('trims samples older than the rolling window on every push (inclusive boundary)', () => {
    const buffer = new AngleScopeBuffer(16, 1000)
    buffer.push(sample(0, 10, 20))
    buffer.push(sample(500, 11, 21))
    buffer.push(sample(999, 12, 22))
    expect(buffer.readWindow().map((item) => item.timestampMs)).toEqual([0, 500, 999])

    buffer.push(sample(1000, 13, 23))
    expect(buffer.readWindow().map((item) => item.timestampMs)).toEqual([0, 500, 999, 1000])

    buffer.push(sample(1500, 14, 24))
    expect(buffer.size).toBe(4)
    expect(buffer.readWindow().map((item) => item.timestampMs)).toEqual([500, 999, 1000, 1500])
  })

  it('keeps chronological order after wraparound combined with window trimming', () => {
    const buffer = new AngleScopeBuffer(3, 25)
    buffer.push(sample(0, 1))
    buffer.push(sample(10, 2))
    buffer.push(sample(20, 3))
    buffer.push(sample(30, 4))
    expect(buffer.readWindow().map((item) => item.timestampMs)).toEqual([10, 20, 30])

    buffer.push(sample(40, 5))
    // cutoff = 15 -> 0/10 are dropped; 20/30/40 remain in order.
    const window = buffer.readWindow()
    expect(window.map((item) => item.timestampMs)).toEqual([20, 30, 40])
    expect(window.map((item) => item.primary)).toEqual([3, 4, 5])

    buffer.push(sample(70, 6))
    // cutoff = 45 -> only 70 remains, then 80/90 fill the ring again.
    expect(buffer.readWindow().map((item) => item.timestampMs)).toEqual([70])
    buffer.push(sample(80, 7))
    buffer.push(sample(90, 8))
    expect(buffer.readWindow().map((item) => item.timestampMs)).toEqual([70, 80, 90])
  })

  it('supports an explicit window end so a paused feed keeps a frozen window', () => {
    const buffer = new AngleScopeBuffer(8, 2000)
    buffer.push(sample(1000, 1))
    buffer.push(sample(2000, 2))
    buffer.push(sample(2500, 3))

    expect(buffer.readWindow(2500).map((item) => item.timestampMs)).toEqual([1000, 2000, 2500])
    expect(buffer.readWindow(2000).map((item) => item.timestampMs)).toEqual([1000, 2000])
    expect(buffer.readWindow(900)).toEqual([])
  })

  it('restarts the timeline when timestamps rewind (seek / replay)', () => {
    const buffer = new AngleScopeBuffer(8, 6000)
    buffer.push(sample(2000, 100, 20))
    buffer.push(sample(2100, 101, 21))
    buffer.push(sample(500, 50, 5))

    expect(buffer.size).toBe(1)
    expect(buffer.latestTimestampMs).toBe(500)
    expect(buffer.readWindow()).toEqual([{ timestampMs: 500, primary: 50, secondary: 5 }])
  })

  it('preserves null channels, ignores non-finite timestamps and clears cleanly', () => {
    const buffer = new AngleScopeBuffer(4, 6000)
    buffer.push(sample(Number.NaN, 100, 20))
    buffer.push(sample(Number.POSITIVE_INFINITY, 100, 20))
    expect(buffer.size).toBe(0)
    expect(buffer.latestTimestampMs).toBeNull()
    expect(buffer.readWindow()).toEqual([])

    buffer.push(sample(100, null, 42))
    buffer.push(sample(200, 90, null))
    expect(buffer.readWindow()).toEqual([
      { timestampMs: 100, primary: null, secondary: 42 },
      { timestampMs: 200, primary: 90, secondary: null },
    ])

    buffer.clear()
    expect(buffer.size).toBe(0)
    expect(buffer.latestTimestampMs).toBeNull()
    expect(buffer.readWindow()).toEqual([])
  })
})

describe('computeAngleRange y-axis scaling', () => {
  it('falls back to the full geometric range when there is nothing to plot', () => {
    expect(computeAngleRange([], [])).toEqual({ minDeg: 0, maxDeg: 180 })
  })

  it('includes interior band edges but never lets 0°/180° band edges drag the scale', () => {
    const samples = [sample(0, 150, 20), sample(16, 140, 25)]
    const bands = [
      { minDeg: 0, maxDeg: 105 },
      { minDeg: 0, maxDeg: 45 },
    ]
    // Candidates: 140, 150, 20, 25, 105 (band max), 45 (band max); padding ±8.
    expect(computeAngleRange(samples, bands)).toEqual({ minDeg: 12, maxDeg: 158 })
  })

  it('includes lower-bound band edges (e.g. body line ≥ 160°)', () => {
    const bands = [{ minDeg: 160, maxDeg: 180 }]
    expect(computeAngleRange([], bands)).toEqual({ minDeg: 145, maxDeg: 175 })
  })

  it('enforces the minimum span for a flat trace and rounds outward to integers', () => {
    expect(computeAngleRange([sample(0, 100)], [])).toEqual({ minDeg: 85, maxDeg: 115 })
  })

  it('clamps the padded range to [0°, 180°]', () => {
    expect(computeAngleRange([sample(0, 178)], [])).toEqual({ minDeg: 150, maxDeg: 180 })
    expect(computeAngleRange([sample(0, 4)], [])).toEqual({ minDeg: 0, maxDeg: 30 })
  })
})

describe('angle scope specs derived from existing state-machine thresholds', () => {
  const expected: Record<
    VisionExerciseCode,
    { primary: [number, number]; secondary: [number, number] | null }
  > = {
    squat: {
      primary: [ANGLE_ZERO_DEG, SQUAT_THRESHOLDS.DEPTH_ERROR_DEG],
      secondary: [ANGLE_ZERO_DEG, SQUAT_THRESHOLDS.TRUNK_LEAN_ERROR_DEG],
    },
    pushup: {
      primary: [ANGLE_ZERO_DEG, PUSHUP_THRESHOLDS.DEPTH_ERROR_DEG],
      secondary: [PUSHUP_THRESHOLDS.BODY_LINE_ERROR_DEG, ANGLE_STRAIGHT_DEG],
    },
    bicep_curl: {
      primary: [ANGLE_ZERO_DEG, BICEP_CURL_THRESHOLDS.RANGE_ERROR_DEG],
      secondary: [ANGLE_ZERO_DEG, BICEP_CURL_THRESHOLDS.ELBOW_DRIFT_ERROR_DEG],
    },
    shoulder_press: {
      primary: [SHOULDER_PRESS_THRESHOLDS.LOCKOUT_ERROR_DEG, ANGLE_STRAIGHT_DEG],
      secondary: [ANGLE_ZERO_DEG, SHOULDER_PRESS_THRESHOLDS.TRUNK_LEAN_ERROR_DEG],
    },
    lunge: {
      primary: [ANGLE_ZERO_DEG, LUNGE_THRESHOLDS.DEPTH_ERROR_DEG],
      secondary: [ANGLE_ZERO_DEG, LUNGE_THRESHOLDS.TRUNK_LEAN_ERROR_DEG],
    },
    glute_bridge: {
      primary: [GLUTE_BRIDGE_THRESHOLDS.EXTENSION_ERROR_DEG, ANGLE_STRAIGHT_DEG],
      secondary: null,
    },
  }

  it('defines 1~2 series for every exercise with bands equal to the state-machine thresholds', () => {
    expect(Object.keys(ANGLE_SCOPE_SPECS).sort()).toEqual([...VISION_EXERCISE_CODES].sort())

    for (const code of VISION_EXERCISE_CODES) {
      const spec = getAngleScopeSpec(code)
      const want = expected[code]
      expect(spec.exerciseCode).toBe(code)
      expect(spec.series.length).toBeGreaterThanOrEqual(1)
      expect(spec.series.length).toBeLessThanOrEqual(2)

      const primary = spec.series[0]
      expect(primary?.key).toBe('primary')
      expect([primary?.band.minDeg, primary?.band.maxDeg]).toEqual(want.primary)

      if (want.secondary === null) {
        expect(spec.series).toHaveLength(1)
      } else {
        const secondary = spec.series[1]
        expect(secondary?.key).toBe('secondary')
        expect([secondary?.band.minDeg, secondary?.band.maxDeg]).toEqual(want.secondary)
      }
    }
  })

  it('reuses strategy labels for series names and phase sub-labels', () => {
    for (const code of VISION_EXERCISE_CODES) {
      const spec = getAngleScopeSpec(code)
      const metrics = getExerciseStrategy(code).metricsDisplay
      expect(spec.series[0]?.label).toBe(metrics.primaryShortBadge)
      expect(spec.series[0]?.fullLabel).toBe(metrics.primaryLabel)
      if (spec.series[1]) {
        expect(spec.series[1].label).toBe(metrics.secondaryShortBadge)
        expect(spec.series[1].fullLabel).toBe(metrics.secondaryLabel)
      }
      expect(spec.shortName.length).toBeGreaterThan(0)
    }

    expect(resolvePhaseLabel('squat', 'DESCENDING')).toBe('离心下蹲')
    expect(resolvePhaseLabel('pushup', 'BOTTOM')).toBe('波谷极值')
    expect(resolvePhaseLabel('glute_bridge', 'PEAK')).toBe('顶峰伸髋')
    // PEAK is not part of the squat phase steps -> graceful fallback label.
    expect(resolvePhaseLabel('squat', 'PEAK')).toBe('准备中')
  })

  it('classifies in-range / out-of-range inclusively on band boundaries', () => {
    const band = { minDeg: 0, maxDeg: 105, targetLabel: '≤ 105°' }
    expect(classifyAngleStatus(105, band)).toBe('in-range')
    expect(classifyAngleStatus(0, band)).toBe('in-range')
    expect(classifyAngleStatus(105.01, band)).toBe('out-of-range')
    expect(classifyAngleStatus(-0.1, band)).toBe('out-of-range')
    expect(classifyAngleStatus(null, band)).toBe('unknown')
    expect(classifyAngleStatus(Number.NaN, band)).toBe('unknown')

    const lowerBand = { minDeg: 160, maxDeg: 180, targetLabel: '≥ 160°' }
    expect(classifyAngleStatus(160, lowerBand)).toBe('in-range')
    expect(classifyAngleStatus(159.9, lowerBand)).toBe('out-of-range')
  })

  it('builds pure Chinese calibration copy with the threshold numbers and rolling window', () => {
    const tip = buildAngleScopeInfoTip(getAngleScopeSpec('squat'))
    expect(tip).toContain('达标区间')
    expect(tip).toContain(`≤ ${SQUAT_THRESHOLDS.DEPTH_ERROR_DEG}°`)
    expect(tip).toContain(`≤ ${SQUAT_THRESHOLDS.TRUNK_LEAN_ERROR_DEG}°`)
    expect(tip).toContain('6 秒')
    expect(tip).not.toMatch(/[A-Za-z]{3,}/)

    const bridgeTip = buildAngleScopeInfoTip(getAngleScopeSpec('glute_bridge'))
    expect(bridgeTip).toContain(`≥ ${GLUTE_BRIDGE_THRESHOLDS.EXTENSION_ERROR_DEG}°`)
  })

  it('exposes theme-aware canvas colors that meet WCAG AA (≥ 4.5:1) on panel surfaces', () => {
    for (const theme of ['light', 'dark'] as const) {
      const palette = getAngleScopePalette(theme)
      const panel = THEME_TOKENS[theme].panel
      expect(contrastRatio(palette.normal, panel)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(palette.warning, panel)).toBeGreaterThanOrEqual(4.5)
      expect(palette.normal).not.toBe(palette.warning)
      expect(palette.bandFillPrimary).toMatch(/^rgba\(\d+, \d+, \d+, 0\.\d+\)$/)
    }
    const themes: ThemeMode[] = ['light', 'dark']
    const [first, second] = themes.map((theme) => getAngleScopePalette(theme))
    expect(first?.normal).not.toBe(second?.normal)
    expect(first?.warning).not.toBe(second?.warning)
  })
})

describe('angle scope architectural guards', () => {
  const trainerDir = resolve(__dirname, '../../src/components/trainer')

  it('keeps the pure buffer/model modules free of DOM, framework and timing globals', () => {
    for (const file of ['angleScopeBuffer.ts', 'angleScopeModel.ts']) {
      const source = readFileSync(resolve(trainerDir, file), 'utf-8')
      const forbidden = [
        /\bwindow\b/,
        /\bdocument\b/,
        /\brequestAnimationFrame\b/,
        /performance\.now/,
        /from\s+['"]vue['"]/,
        /from\s+['"]pinia['"]/,
      ]
      for (const pattern of forbidden) {
        expect(source, `${file} must not match ${pattern}`).not.toMatch(pattern)
      }
    }
  })

  it('draws with canvas + rAF (no chart library) and is embedded in the telemetry rail', () => {
    const component = readFileSync(resolve(trainerDir, 'TrainerAngleScope.vue'), 'utf-8')
    expect(component).toContain('<canvas')
    expect(component).toContain('requestAnimationFrame')
    expect(component).toContain('cancelAnimationFrame')
    expect(component).toContain('devicePixelRatio')
    expect(component).toContain('prefers-reduced-motion')
    expect(component).not.toMatch(/from\s+['"]echarts['"]/)
    expect(component).toContain('InfoTip')

    const rail = readFileSync(resolve(trainerDir, 'TrainerTelemetryRail.vue'), 'utf-8')
    expect(rail).toContain("import TrainerAngleScope from '@/components/trainer/TrainerAngleScope.vue'")
    expect(rail).toContain('<TrainerAngleScope :telemetry="telemetry" />')
  })
})
