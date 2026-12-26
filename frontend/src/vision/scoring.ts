// Pure TypeScript deterministic rep scoring and angle deviation builders.
// Strictly aligned with docs/04-core-implementation.md §1.4 and docs/contracts/api-schema.yaml.

import { clamp, roundTo } from './geometry'
import type { AngleDeviation, FormErrorCode } from './types'

export interface SquatScoringInput {
  minKneeAngleDeg: number
  maxTrunkLeanDeg: number
  minKneeAnkleRatio: number | null
  errorCodes: readonly FormErrorCode[]
}

export interface PushupScoringInput {
  minElbowAngleDeg: number
  minBodyLineAngleDeg: number
  eccentricMs: number
  errorCodes: readonly FormErrorCode[]
}

export function computeSquatRepScore(input: SquatScoringInput): number {
  const { minKneeAngleDeg, maxTrunkLeanDeg, minKneeAnkleRatio, errorCodes } = input

  let depthPenalty = 0
  if (minKneeAngleDeg > 105) {
    depthPenalty = Math.min(35, 15 + 0.8 * (minKneeAngleDeg - 105))
  } else if (minKneeAngleDeg > 95) {
    depthPenalty = 0.3 * (minKneeAngleDeg - 95)
  }

  let leanPenalty = 0
  if (maxTrunkLeanDeg > 45) {
    leanPenalty = Math.min(30, 12 + 0.9 * (maxTrunkLeanDeg - 45))
  } else if (maxTrunkLeanDeg > 35) {
    leanPenalty = 0.2 * (maxTrunkLeanDeg - 35)
  }

  let valgusPenalty = 0
  if (errorCodes.includes('SQUAT_KNEE_VALGUS') && minKneeAnkleRatio !== null) {
    valgusPenalty = Math.min(25, 12 + 80 * Math.max(0, 0.78 - minKneeAnkleRatio))
  }

  return roundTo(clamp(100 - depthPenalty - leanPenalty - valgusPenalty, 0, 100), 1)
}

export function computePushupRepScore(input: PushupScoringInput): number {
  const { minElbowAngleDeg, minBodyLineAngleDeg, eccentricMs, errorCodes } = input

  let depthPenalty = 0
  if (minElbowAngleDeg > 100) {
    depthPenalty = Math.min(35, 15 + 0.8 * (minElbowAngleDeg - 100))
  } else if (minElbowAngleDeg > 90) {
    depthPenalty = 0.3 * (minElbowAngleDeg - 90)
  }

  let corePenalty = 0
  if (minBodyLineAngleDeg < 160) {
    corePenalty = Math.min(30, 14 + 0.8 * (160 - minBodyLineAngleDeg))
  } else if (minBodyLineAngleDeg < 168) {
    corePenalty = 0.25 * (168 - minBodyLineAngleDeg)
  }

  let eccentricPenalty = 0
  if (eccentricMs < 400 || errorCodes.includes('PUSHUP_FAST_ECCENTRIC')) {
    eccentricPenalty = Math.min(20, 10 + 0.04 * Math.max(0, 400 - eccentricMs))
  }

  return roundTo(clamp(100 - depthPenalty - corePenalty - eccentricPenalty, 0, 100), 1)
}

export function buildSquatAngleDeviations(input: SquatScoringInput): AngleDeviation[] {
  const { minKneeAngleDeg, maxTrunkLeanDeg, minKneeAnkleRatio, errorCodes } = input
  const depthErr = errorCodes.includes('SQUAT_INSUFFICIENT_DEPTH')
  const leanErr = errorCodes.includes('SQUAT_EXCESSIVE_LEAN')
  const valgusErr = errorCodes.includes('SQUAT_KNEE_VALGUS')

  const deviations: AngleDeviation[] = [
    {
      metric_key: 'min_knee_angle',
      joint_name: '最小膝关节角',
      measured_deg: roundTo(minKneeAngleDeg, 1),
      target_range: '<= 105°',
      delta_deg: depthErr ? roundTo(Math.max(0, minKneeAngleDeg - 105), 1) : 0,
      unit: 'deg',
      is_error: depthErr,
    },
    {
      metric_key: 'max_trunk_lean',
      joint_name: '最大躯干前倾角',
      measured_deg: roundTo(maxTrunkLeanDeg, 1),
      target_range: '<= 45°',
      delta_deg: leanErr ? roundTo(Math.max(0, maxTrunkLeanDeg - 45), 1) : 0,
      unit: 'deg',
      is_error: leanErr,
    },
  ]

  if (minKneeAnkleRatio !== null) {
    deviations.push({
      metric_key: 'min_knee_ankle_ratio',
      joint_name: '膝踝水平间距比',
      measured_deg: roundTo(minKneeAnkleRatio, 2),
      target_range: '>= 0.78',
      delta_deg: valgusErr ? roundTo(Math.min(0, minKneeAnkleRatio - 0.78), 2) : 0,
      unit: 'ratio',
      is_error: valgusErr,
    })
  }

  return deviations
}

export function buildPushupAngleDeviations(input: PushupScoringInput): AngleDeviation[] {
  const { minElbowAngleDeg, minBodyLineAngleDeg, eccentricMs, errorCodes } = input
  const depthErr = errorCodes.includes('PUSHUP_INSUFFICIENT_DEPTH')
  const coreErr = errorCodes.includes('PUSHUP_HIP_SAG_OR_PIKE')
  const fastErr = errorCodes.includes('PUSHUP_FAST_ECCENTRIC')

  return [
    {
      metric_key: 'min_elbow_angle',
      joint_name: '最小肘关节角',
      measured_deg: roundTo(minElbowAngleDeg, 1),
      target_range: '<= 100°',
      delta_deg: depthErr ? roundTo(Math.max(0, minElbowAngleDeg - 100), 1) : 0,
      unit: 'deg',
      is_error: depthErr,
    },
    {
      metric_key: 'min_body_line_angle',
      joint_name: '身体直线角',
      measured_deg: roundTo(minBodyLineAngleDeg, 1),
      target_range: '>= 160°',
      delta_deg: coreErr ? roundTo(Math.min(0, minBodyLineAngleDeg - 160), 1) : 0,
      unit: 'deg',
      is_error: coreErr,
    },
    {
      metric_key: 'eccentric_ms',
      joint_name: '离心下放耗时',
      measured_deg: Math.round(eccentricMs),
      target_range: '>= 400 ms',
      delta_deg: fastErr ? Math.round(Math.min(0, eccentricMs - 400)) : 0,
      unit: 'ms',
      is_error: fastErr,
    },
  ]
}
