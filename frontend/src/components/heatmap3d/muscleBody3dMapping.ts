import { getMuscleVisualTokens } from '@/components/dashboardFormatters'
import type { MuscleMeshSide } from '@/components/heatmap3d/muscleBody3dLayout'
import {
  MUSCLE_GROUP_KEYS,
  type FatigueLevel,
  type MuscleGroupKey,
  type MuscleViewSide,
} from '@/services/types'

export interface ParsedMuscleMeshName {
  muscleKey: MuscleGroupKey
  side: MuscleMeshSide
}

export interface MuscleInteractionState {
  hovered: boolean
  selected: boolean
}

export interface MuscleMaterialStyle {
  colorHex: string
  emissiveHex: string
  emissiveIntensity: number
  opacity: number
  scale: number
}

const VALID_MUSCLE_KEY_SET = new Set<string>(MUSCLE_GROUP_KEYS)
const MESH_NAME_PATTERN = /^muscle__([a-z_]+)__([LRC])$/

const RED_PULSE_PERIOD_MS = 1600
const RED_PULSE_AMPLITUDE = 0.15
const AZIMUTH_SNAP_EPSILON = 1e-3

export function buildMuscleMeshName(key: MuscleGroupKey, side: MuscleMeshSide): string {
  return `muscle__${key}__${side}`
}

export function parseMuscleMeshName(name: string): ParsedMuscleMeshName | null {
  if (!name) {
    return null
  }
  const match = MESH_NAME_PATTERN.exec(name)
  if (!match) {
    return null
  }
  const rawKey = match[1]
  const rawSide = match[2]
  if (!rawKey || !rawSide || !VALID_MUSCLE_KEY_SET.has(rawKey)) {
    return null
  }
  return {
    muscleKey: rawKey as MuscleGroupKey,
    side: rawSide as MuscleMeshSide,
  }
}

export function findMissingMuscleKeys(meshNames: readonly string[]): MuscleGroupKey[] {
  const present = new Set<MuscleGroupKey>()
  for (const name of meshNames) {
    const parsed = parseMuscleMeshName(name)
    if (parsed) {
      present.add(parsed.muscleKey)
    }
  }
  return MUSCLE_GROUP_KEYS.filter((key) => !present.has(key))
}

export function resolveMuscleMaterialStyle(
  level: FatigueLevel,
  state: MuscleInteractionState,
): MuscleMaterialStyle {
  const tokens = getMuscleVisualTokens(level)
  if (state.selected) {
    return {
      colorHex: tokens.activeFillHex,
      emissiveHex: tokens.activeFillHex,
      emissiveIntensity: 0.78,
      opacity: 0.96,
      scale: 1.06,
    }
  }
  if (state.hovered) {
    return {
      colorHex: tokens.activeFillHex,
      emissiveHex: tokens.activeFillHex,
      emissiveIntensity: 0.46,
      opacity: 0.9,
      scale: 1.03,
    }
  }
  return {
    colorHex: tokens.fillHex,
    emissiveHex: tokens.fillHex,
    emissiveIntensity: 0.2,
    opacity: 0.72,
    scale: 1,
  }
}

export function resolveRedPulseIntensity(
  baseIntensity: number,
  timestampMs: number,
  reducedMotion: boolean,
): number {
  if (reducedMotion) {
    return baseIntensity
  }
  const phase = (2 * Math.PI * timestampMs) / RED_PULSE_PERIOD_MS
  return baseIntensity + RED_PULSE_AMPLITUDE * Math.sin(phase)
}

export function normalizeAzimuth(angle: number): number {
  const twoPi = 2 * Math.PI
  let wrapped = (((angle + Math.PI) % twoPi) + twoPi) % twoPi - Math.PI
  if (wrapped <= -Math.PI) {
    wrapped += twoPi
  }
  return wrapped === 0 ? 0 : wrapped
}

export function resolveTargetAzimuth(viewSide: MuscleViewSide): number {
  return viewSide === 'back' ? Math.PI : 0
}

export function stepAzimuthTowards(
  current: number,
  target: number,
  dtMs: number,
  durationMs = 450,
): number {
  const normalizedCurrent = normalizeAzimuth(current)
  const normalizedTarget = normalizeAzimuth(target)
  const delta = normalizeAzimuth(normalizedTarget - normalizedCurrent)

  if (Math.abs(delta) < AZIMUTH_SNAP_EPSILON) {
    return normalizedTarget
  }
  if (dtMs <= 0) {
    return normalizedCurrent
  }

  const safeDuration = Math.max(1, durationMs)
  const alpha = 1 - Math.exp((-6 * dtMs) / safeDuration)
  const next = normalizeAzimuth(normalizedCurrent + delta * alpha)
  const remaining = normalizeAzimuth(normalizedTarget - next)
  if (Math.abs(remaining) < AZIMUTH_SNAP_EPSILON) {
    return normalizedTarget
  }
  return next
}
