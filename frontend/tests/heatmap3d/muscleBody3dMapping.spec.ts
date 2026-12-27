import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { getMuscleVisualTokens } from '@/components/dashboardFormatters'
import {
  buildMuscleMeshName,
  findMissingMuscleKeys,
  normalizeAzimuth,
  parseMuscleMeshName,
  resolveMuscleMaterialStyle,
  resolveRedPulseIntensity,
  resolveTargetAzimuth,
  stepAzimuthTowards,
} from '@/components/heatmap3d/muscleBody3dMapping'
import { FATIGUE_LEVELS, MUSCLE_GROUP_KEYS } from '@/services/types'

const FORBIDDEN_PURE_PATTERNS = [
  /from\s+['"]three['"]/,
  /from\s+['"]three\//,
  /from\s+['"]vue['"]/,
  /from\s+['"]pinia['"]/,
  /\bwindow\b/,
  /\bdocument\b/,
  /performance\.now/,
  /\brequestAnimationFrame\b/,
  /\bmatchMedia\b/,
]

describe('3D muscle mapping, material tokens, pulse and camera azimuth rules (AC-02-3)', () => {
  it('builds and parses valid muscle mesh names and rejects invalid inputs', () => {
    for (const key of MUSCLE_GROUP_KEYS) {
      const nameL = buildMuscleMeshName(key, 'L')
      expect(parseMuscleMeshName(nameL)).toEqual({ muscleKey: key, side: 'L' })
      const nameR = buildMuscleMeshName(key, 'R')
      expect(parseMuscleMeshName(nameR)).toEqual({ muscleKey: key, side: 'R' })
      const nameC = buildMuscleMeshName(key, 'C')
      expect(parseMuscleMeshName(nameC)).toEqual({ muscleKey: key, side: 'C' })
    }

    const invalidNames = [
      '',
      'muscle__biceps__L',
      'mesh__chest__L',
      'muscle__chest__X',
      'muscle__chest__C1',
      'muscle__CHEST__L',
      'muscle__chest',
      'muscle__chest__L__extra',
      'body__base',
    ]
    for (const bad of invalidNames) {
      expect(parseMuscleMeshName(bad), `Expected null for ${JSON.stringify(bad)}`).toBeNull()
    }

    const partial = MUSCLE_GROUP_KEYS.slice(0, 8).map((key) => buildMuscleMeshName(key, 'L'))
    expect(findMissingMuscleKeys(partial)).toEqual(MUSCLE_GROUP_KEYS.slice(8))
  })

  it('resolves all 9 level × state material styles consistently with getMuscleVisualTokens', () => {
    for (const level of FATIGUE_LEVELS) {
      const tokens = getMuscleVisualTokens(level)
      const idle = resolveMuscleMaterialStyle(level, { hovered: false, selected: false })
      const hovered = resolveMuscleMaterialStyle(level, { hovered: true, selected: false })
      const selected = resolveMuscleMaterialStyle(level, { hovered: false, selected: true })
      const both = resolveMuscleMaterialStyle(level, { hovered: true, selected: true })

      expect(idle.colorHex).toBe(tokens.fillHex)
      expect(idle.emissiveHex).toBe(tokens.fillHex)
      expect(hovered.colorHex).toBe(tokens.activeFillHex)
      expect(hovered.emissiveHex).toBe(tokens.activeFillHex)
      expect(selected.colorHex).toBe(tokens.activeFillHex)
      expect(selected.emissiveHex).toBe(tokens.activeFillHex)
      expect(both).toEqual(selected)

      expect(idle.opacity).toBe(0.72)
      expect(hovered.opacity).toBe(0.9)
      expect(selected.opacity).toBe(0.96)
      expect(idle.scale).toBe(1)
      expect(hovered.scale).toBe(1.03)
      expect(selected.scale).toBe(1.06)

      expect(idle.opacity).toBeLessThan(hovered.opacity)
      expect(hovered.opacity).toBeLessThan(selected.opacity)
      expect(idle.scale).toBeLessThan(hovered.scale)
      expect(hovered.scale).toBeLessThan(selected.scale)
      expect(idle.emissiveIntensity).toBeLessThan(hovered.emissiveIntensity)
      expect(hovered.emissiveIntensity).toBeLessThan(selected.emissiveIntensity)
    }
  })

  it('computes periodic red-zone pulse bounded within [base - 0.15, base + 0.15] and respects reducedMotion', () => {
    const base = 0.46
    for (const t of [0, 200, 400, 800, 1200, 1600, 2400]) {
      expect(resolveRedPulseIntensity(base, t, true)).toBe(base)
      const val = resolveRedPulseIntensity(base, t, false)
      expect(val).toBeGreaterThanOrEqual(base - 0.15 - 1e-12)
      expect(val).toBeLessThanOrEqual(base + 0.15 + 1e-12)
    }

    const p0 = resolveRedPulseIntensity(base, 0, false)
    const pQuarter = resolveRedPulseIntensity(base, 400, false)
    const pThreeQuarter = resolveRedPulseIntensity(base, 1200, false)
    const pPeriod = resolveRedPulseIntensity(base, 1600, false)

    expect(pQuarter).toBeCloseTo(base + 0.15, 6)
    expect(pThreeQuarter).toBeCloseTo(base - 0.15, 6)
    expect(pPeriod).toBeCloseTo(p0, 6)
  })

  it('interpolates camera azimuth along the shortest path across ±π and converges cleanly', () => {
    expect(resolveTargetAzimuth('front')).toBe(0)
    expect(resolveTargetAzimuth('back')).toBe(Math.PI)

    // dt = 0 leaves angle unchanged
    expect(stepAzimuthTowards(1.2, -1.5, 0, 450)).toBeCloseTo(1.2, 9)

    // Shortest path from +3.0 to -3.0 moves forward across +π -> -π
    const step1 = stepAzimuthTowards(3.0, -3.0, 50, 450)
    expect(step1).toBeGreaterThan(3.0)
    expect(step1).toBeLessThanOrEqual(Math.PI)

    let angle = 3.0
    for (let i = 0; i < 80; i += 1) {
      angle = stepAzimuthTowards(angle, -3.0, 16, 450)
      expect(angle).toBeGreaterThan(-Math.PI)
      expect(angle).toBeLessThanOrEqual(Math.PI)
    }
    expect(angle).toBe(-3.0)

    // Normalization boundary check
    expect(normalizeAzimuth(-Math.PI)).toBe(Math.PI)
    expect(normalizeAzimuth(Math.PI)).toBe(Math.PI)
    expect(normalizeAzimuth(0)).toBe(0)
  })

  it('enforces pure TS decoupling guard on muscleBody3dMapping.ts', () => {
    const filePath = resolve(__dirname, '../../src/components/heatmap3d/muscleBody3dMapping.ts')
    const source = readFileSync(filePath, 'utf-8')
    for (const pattern of FORBIDDEN_PURE_PATTERNS) {
      expect(source, `Forbidden reference ${pattern} in muscleBody3dMapping.ts`).not.toMatch(
        pattern,
      )
    }
  })

  it('verifies lazy-loading in MuscleHeatmapSvg.vue and zero static three imports in pages', () => {
    const heatmapPath = resolve(__dirname, '../../src/components/MuscleHeatmapSvg.vue')
    const heatmapSource = readFileSync(heatmapPath, 'utf-8')
    expect(heatmapSource).toContain('defineAsyncComponent')
    expect(heatmapSource).toContain("import('./heatmap3d/MuscleBody3dStage.vue')")
    expect(heatmapSource).not.toMatch(/from\s+['"]three['"]/)

    const pagesDir = resolve(__dirname, '../../src/pages')
    const pageFiles = readdirSync(pagesDir).filter((file) => file.endsWith('.vue') || file.endsWith('.ts'))
    expect(pageFiles).toContain('DashboardPage.vue')
    for (const file of pageFiles) {
      const source = readFileSync(resolve(pagesDir, file), 'utf-8')
      expect(source, `Page ${file} must not import three`).not.toMatch(/from\s+['"]three/)
    }
  })
})
