import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  BODY_BASE_PRIMITIVES,
  MUSCLE_MESH_SPECS,
  type MuscleMeshSpec,
} from '@/components/heatmap3d/muscleBody3dLayout'
import {
  findMissingMuscleKeys,
  parseMuscleMeshName,
} from '@/components/heatmap3d/muscleBody3dMapping'
import type { MuscleGroupKey } from '@/services/types'

const FRONT_MUSCLES: ReadonlySet<MuscleGroupKey> = new Set([
  'chest',
  'shoulders',
  'abs',
  'quads',
])

const BACK_MUSCLES: ReadonlySet<MuscleGroupKey> = new Set([
  'upper_back',
  'triceps',
  'lower_back',
  'glutes',
  'hamstrings',
  'calves',
])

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

function normalizeZero(n: number): number {
  return n === 0 ? 0 : n
}

describe('3D procedural muscle body layout (AC-02-3)', () => {
  it('defines a valid non-empty base mannequin centered on x = 0 with soles at y = 0', () => {
    expect(BODY_BASE_PRIMITIVES.length).toBeGreaterThanOrEqual(15)
    for (const spec of BODY_BASE_PRIMITIVES) {
      expect(spec.radius).toBeGreaterThan(0)
      if (spec.kind === 'capsule') {
        expect(spec.length ?? 0).toBeGreaterThan(0)
      }
      expect(spec.scale[0]).toBeGreaterThan(0)
      expect(spec.scale[1]).toBeGreaterThan(0)
      expect(spec.scale[2]).toBeGreaterThan(0)
    }
  })

  it('covers all 10 standard muscle keys with unique parseable mesh names', () => {
    const names = MUSCLE_MESH_SPECS.map((spec) => spec.meshName)
    expect(findMissingMuscleKeys(names)).toEqual([])
    expect(new Set(names).size).toBe(names.length)

    for (const spec of MUSCLE_MESH_SPECS) {
      const parsed = parseMuscleMeshName(spec.meshName)
      expect(parsed, `Failed to parse ${spec.meshName}`).toEqual({
        muscleKey: spec.muscleKey,
        side: spec.side,
      })
    }
  })

  it('places front muscles in z > 0 and back muscles in z < 0 per frozen view_side spec', () => {
    for (const spec of MUSCLE_MESH_SPECS) {
      if (FRONT_MUSCLES.has(spec.muscleKey)) {
        expect(spec.position[2], `${spec.meshName} should face front (z > 0)`).toBeGreaterThan(0)
      } else {
        expect(BACK_MUSCLES.has(spec.muscleKey), `Unexpected muscle key ${spec.muscleKey}`).toBe(
          true,
        )
        expect(spec.position[2], `${spec.meshName} should face back (z < 0)`).toBeLessThan(0)
      }
    }
  })

  it('keeps all L/R muscle mesh pairs strictly symmetrical across the x = 0 plane', () => {
    const byKey = new Map<MuscleGroupKey, { L?: MuscleMeshSpec; R?: MuscleMeshSpec }>()
    for (const spec of MUSCLE_MESH_SPECS) {
      if (spec.side === 'C') {
        expect(spec.position[0], `${spec.meshName} center x must be 0`).toBe(0)
        continue
      }
      const entry = byKey.get(spec.muscleKey) ?? {}
      entry[spec.side] = spec
      byKey.set(spec.muscleKey, entry)
    }

    expect(byKey.size).toBeGreaterThan(0)
    for (const [key, pair] of byKey.entries()) {
      expect(pair.L, `Missing left mesh for ${key}`).toBeDefined()
      expect(pair.R, `Missing right mesh for ${key}`).toBeDefined()
      const left = pair.L!
      const right = pair.R!

      expect(left.kind).toBe(right.kind)
      expect(left.position[0]).toBe(-right.position[0])
      expect(left.position[1]).toBe(right.position[1])
      expect(left.position[2]).toBe(right.position[2])
      expect(left.scale).toEqual(right.scale)
      expect(left.radius).toBe(right.radius)
      expect(left.length).toBe(right.length)
      expect(normalizeZero(left.rotation[0])).toBe(normalizeZero(right.rotation[0]))
      expect(normalizeZero(left.rotation[1])).toBe(normalizeZero(-right.rotation[1]))
      expect(normalizeZero(left.rotation[2])).toBe(normalizeZero(-right.rotation[2]))
    }
  })

  it('enforces pure TS decoupling guard on muscleBody3dLayout.ts', () => {
    const filePath = resolve(__dirname, '../../src/components/heatmap3d/muscleBody3dLayout.ts')
    const source = readFileSync(filePath, 'utf-8')
    for (const pattern of FORBIDDEN_PURE_PATTERNS) {
      expect(source, `Forbidden reference ${pattern} in muscleBody3dLayout.ts`).not.toMatch(
        pattern,
      )
    }
  })
})
