// Pure TypeScript metadata + presentation helpers for the live joint-angle
// oscilloscope. Every qualified band is derived from the existing exercise
// state-machine threshold constants — no new biomechanics thresholds are
// introduced here. Zero DOM / Vue dependencies.

import {
  THEME_TOKENS,
  getChartPalette,
  hexToRgb,
  type ThemeMode,
} from '@/components/themeTokens'
import {
  BICEP_CURL_THRESHOLDS,
  GLUTE_BRIDGE_THRESHOLDS,
  LUNGE_THRESHOLDS,
  PUSHUP_THRESHOLDS,
  SHOULDER_PRESS_THRESHOLDS,
  SQUAT_THRESHOLDS,
  getExerciseStrategy,
  type ExercisePhase,
  type VisionExerciseCode,
} from '@/vision'
import { ANGLE_SCOPE_WINDOW_MS } from './angleScopeBuffer'

/** Geometric angle bounds (not training thresholds). */
export const ANGLE_ZERO_DEG = 0
export const ANGLE_STRAIGHT_DEG = 180

export type AngleScopeSeriesKey = 'primary' | 'secondary'
export type AngleScopeStatus = 'in-range' | 'out-of-range' | 'unknown'

export interface AngleScopeBand {
  minDeg: number
  maxDeg: number
  /** Compact target label, e.g. "≤ 105°" or "≥ 160°". */
  targetLabel: string
}

export interface AngleScopeSeriesSpec {
  key: AngleScopeSeriesKey
  /** Short badge shared with the strategy metrics display, e.g. "膝角". */
  label: string
  /** Full metric name from the strategy metrics display, e.g. "实时膝关节角". */
  fullLabel: string
  band: AngleScopeBand
}

export interface AngleScopeSpec {
  exerciseCode: VisionExerciseCode
  shortName: string
  series: readonly AngleScopeSeriesSpec[]
  /** Non-numeric calibration note explaining how the band maps to a rep. */
  note: string
}

function upperBoundBand(maxDeg: number): AngleScopeBand {
  return {
    minDeg: ANGLE_ZERO_DEG,
    maxDeg,
    targetLabel: `≤ ${maxDeg}°`,
  }
}

function lowerBoundBand(minDeg: number): AngleScopeBand {
  return {
    minDeg,
    maxDeg: ANGLE_STRAIGHT_DEG,
    targetLabel: `≥ ${minDeg}°`,
  }
}

function buildSpec(
  exerciseCode: VisionExerciseCode,
  primaryBand: AngleScopeBand,
  secondaryBand: AngleScopeBand | null,
  note: string,
): AngleScopeSpec {
  const strategy = getExerciseStrategy(exerciseCode)
  const metrics = strategy.metricsDisplay
  const series: AngleScopeSeriesSpec[] = [
    {
      key: 'primary',
      label: metrics.primaryShortBadge,
      fullLabel: metrics.primaryLabel,
      band: primaryBand,
    },
  ]
  if (secondaryBand) {
    series.push({
      key: 'secondary',
      label: metrics.secondaryShortBadge,
      fullLabel: metrics.secondaryLabel,
      band: secondaryBand,
    })
  }
  return {
    exerciseCode,
    shortName: strategy.shortName,
    series,
    note,
  }
}

export const ANGLE_SCOPE_SPECS: Readonly<Record<VisionExerciseCode, AngleScopeSpec>> = {
  squat: buildSpec(
    'squat',
    upperBoundBand(SQUAT_THRESHOLDS.DEPTH_ERROR_DEG),
    upperBoundBand(SQUAT_THRESHOLDS.TRUNK_LEAN_ERROR_DEG),
    '膝角以下蹲波谷判定深度达标，站起阶段高于色带属正常过程；躯干前倾角越界提示过度前倾。',
  ),
  pushup: buildSpec(
    'pushup',
    upperBoundBand(PUSHUP_THRESHOLDS.DEPTH_ERROR_DEG),
    lowerBoundBand(PUSHUP_THRESHOLDS.BODY_LINE_ERROR_DEG),
    '肘角以下放波谷判定深度达标，身体直线角低于色带提示塌腰或翘臀。',
  ),
  bicep_curl: buildSpec(
    'bicep_curl',
    upperBoundBand(BICEP_CURL_THRESHOLDS.RANGE_ERROR_DEG),
    upperBoundBand(BICEP_CURL_THRESHOLDS.ELBOW_DRIFT_ERROR_DEG),
    '肘角以顶峰收缩最小值判定幅度达标，肘偏移越界提示肘部前移借力。',
  ),
  shoulder_press: buildSpec(
    'shoulder_press',
    lowerBoundBand(SHOULDER_PRESS_THRESHOLDS.LOCKOUT_ERROR_DEG),
    upperBoundBand(SHOULDER_PRESS_THRESHOLDS.TRUNK_LEAN_ERROR_DEG),
    '肘角以顶部锁定最大值判定达标，躯干倾角越界提示后仰或侧倾借力。',
  ),
  lunge: buildSpec(
    'lunge',
    upperBoundBand(LUNGE_THRESHOLDS.DEPTH_ERROR_DEG),
    upperBoundBand(LUNGE_THRESHOLDS.TRUNK_LEAN_ERROR_DEG),
    '前膝角以下蹲波谷判定深度达标，躯干前倾角越界提示上身过度前倾。',
  ),
  glute_bridge: buildSpec(
    'glute_bridge',
    lowerBoundBand(GLUTE_BRIDGE_THRESHOLDS.EXTENSION_ERROR_DEG),
    null,
    '髋角以顶峰伸髋最大值判定达标，回落复位阶段低于色带属正常过程。',
  ),
}

export function getAngleScopeSpec(exerciseCode: VisionExerciseCode): AngleScopeSpec {
  return ANGLE_SCOPE_SPECS[exerciseCode]
}

export function classifyAngleStatus(value: number | null, band: AngleScopeBand): AngleScopeStatus {
  if (value === null || !Number.isFinite(value)) {
    return 'unknown'
  }
  return value >= band.minDeg && value <= band.maxDeg ? 'in-range' : 'out-of-range'
}

/** Resolves the Chinese phase sub-label from the strategy phase steps. */
export function resolvePhaseLabel(exerciseCode: VisionExerciseCode, phase: ExercisePhase): string {
  const steps = getExerciseStrategy(exerciseCode).phaseSteps
  return steps.find((step) => step.key === phase)?.subLabel ?? '准备中'
}

/** Pure Chinese calibration copy rendered inside the InfoTip. */
export function buildAngleScopeInfoTip(spec: AngleScopeSpec): string {
  const targets = spec.series
    .map((series) => `${series.fullLabel} ${series.band.targetLabel}`)
    .join('；')
  const windowSeconds = Math.round(ANGLE_SCOPE_WINDOW_MS / 1000)
  return `色带为状态机判定阈值对应的达标区间：${targets}。${spec.note}曲线落在色带内显示正常色，越界显示警示色；仅展示状态机逐帧输出的滤波角度，最近 ${windowSeconds} 秒滚动。`
}

export interface AngleScopePalette {
  /** In-range curve color (WCAG AA tested against panel surfaces in both themes). */
  normal: string
  /** Out-of-range curve color (WCAG AA tested against panel surfaces in both themes). */
  warning: string
  bandFillPrimary: string
  bandFillSecondary: string
  bandEdge: string
  grid: string
  axisText: string
  surface: string
  ink: string
  muted: string
}

function withAlpha(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

export function getAngleScopePalette(theme: ThemeMode): AngleScopePalette {
  const tokens = THEME_TOKENS[theme]
  const chart = getChartPalette(theme)
  return {
    normal: tokens.emerald300,
    warning: tokens.amber300,
    bandFillPrimary: withAlpha(tokens.emerald300, 0.16),
    bandFillSecondary: withAlpha(tokens.emerald300, 0.08),
    bandEdge: withAlpha(tokens.emerald300, 0.42),
    grid: chart.splitLine,
    axisText: chart.axisText,
    surface: tokens.panel,
    ink: tokens.ink,
    muted: tokens.subtle,
  }
}
