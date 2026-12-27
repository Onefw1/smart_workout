// Pure TypeScript deterministic rep scoring and angle deviation builders for all 6 exercises.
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

export interface BicepCurlScoringInput {
  minElbowAngleDeg: number
  maxElbowDriftDeg: number
  maxTrunkLeanDeg: number
  errorCodes: readonly FormErrorCode[]
}

export interface ShoulderPressScoringInput {
  maxElbowAngleDeg: number
  maxTrunkLeanDeg: number
  errorCodes: readonly FormErrorCode[]
}

export interface LungeScoringInput {
  minKneeAngleDeg: number
  maxTrunkLeanDeg: number
  errorCodes: readonly FormErrorCode[]
}

export interface GluteBridgeScoringInput {
  maxHipAngleDeg: number
  minResetHipAngleDeg: number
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

export function computeBicepCurlRepScore(input: BicepCurlScoringInput): number {
  const { minElbowAngleDeg, maxElbowDriftDeg, maxTrunkLeanDeg, errorCodes } = input

  let rangePenalty = 0
  if (minElbowAngleDeg > 60) {
    rangePenalty = Math.min(35, 15 + 0.8 * (minElbowAngleDeg - 60))
  } else if (minElbowAngleDeg > 50) {
    rangePenalty = 0.3 * (minElbowAngleDeg - 50)
  }

  const swingOvershoot = Math.max(maxElbowDriftDeg - 30, maxTrunkLeanDeg - 20, 0)
  let swingPenalty = 0
  if (errorCodes.includes('BICEP_CURL_ELBOW_SWING') || swingOvershoot > 0) {
    swingPenalty = Math.min(30, 14 + 0.9 * swingOvershoot)
  } else if (maxElbowDriftDeg > 22) {
    swingPenalty = 0.25 * (maxElbowDriftDeg - 22)
  }

  return roundTo(clamp(100 - rangePenalty - swingPenalty, 0, 100), 1)
}

export function computeShoulderPressRepScore(input: ShoulderPressScoringInput): number {
  const { maxElbowAngleDeg, maxTrunkLeanDeg } = input

  let lockoutPenalty = 0
  if (maxElbowAngleDeg < 160) {
    lockoutPenalty = Math.min(35, 15 + 0.8 * (160 - maxElbowAngleDeg))
  } else if (maxElbowAngleDeg < 166) {
    lockoutPenalty = 0.3 * (166 - maxElbowAngleDeg)
  }

  let leanPenalty = 0
  if (maxTrunkLeanDeg > 20) {
    leanPenalty = Math.min(30, 12 + 0.9 * (maxTrunkLeanDeg - 20))
  } else if (maxTrunkLeanDeg > 14) {
    leanPenalty = 0.25 * (maxTrunkLeanDeg - 14)
  }

  return roundTo(clamp(100 - lockoutPenalty - leanPenalty, 0, 100), 1)
}

export function computeLungeRepScore(input: LungeScoringInput): number {
  const { minKneeAngleDeg, maxTrunkLeanDeg } = input

  let depthPenalty = 0
  if (minKneeAngleDeg > 105) {
    depthPenalty = Math.min(35, 15 + 0.8 * (minKneeAngleDeg - 105))
  } else if (minKneeAngleDeg > 95) {
    depthPenalty = 0.3 * (minKneeAngleDeg - 95)
  }

  let leanPenalty = 0
  if (maxTrunkLeanDeg > 30) {
    leanPenalty = Math.min(30, 12 + 0.9 * (maxTrunkLeanDeg - 30))
  } else if (maxTrunkLeanDeg > 22) {
    leanPenalty = 0.25 * (maxTrunkLeanDeg - 22)
  }

  return roundTo(clamp(100 - depthPenalty - leanPenalty, 0, 100), 1)
}

export function computeGluteBridgeRepScore(input: GluteBridgeScoringInput): number {
  const { maxHipAngleDeg, minResetHipAngleDeg, errorCodes } = input

  let extensionPenalty = 0
  if (maxHipAngleDeg < 165) {
    extensionPenalty = Math.min(35, 15 + 0.8 * (165 - maxHipAngleDeg))
  } else if (maxHipAngleDeg < 170) {
    extensionPenalty = 0.3 * (170 - maxHipAngleDeg)
  }

  let resetPenalty = 0
  if (errorCodes.includes('GLUTE_BRIDGE_INCOMPLETE_RESET')) {
    resetPenalty = Math.min(25, 12 + 0.8 * Math.max(0, minResetHipAngleDeg - 132))
  }

  return roundTo(clamp(100 - extensionPenalty - resetPenalty, 0, 100), 1)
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

export function buildBicepCurlAngleDeviations(input: BicepCurlScoringInput): AngleDeviation[] {
  const { minElbowAngleDeg, maxElbowDriftDeg, maxTrunkLeanDeg, errorCodes } = input
  const rangeErr = errorCodes.includes('BICEP_CURL_INSUFFICIENT_RANGE')
  const swingErr = errorCodes.includes('BICEP_CURL_ELBOW_SWING')
  const driftExceeded = swingErr && maxElbowDriftDeg > 30
  const trunkExceeded = swingErr && maxTrunkLeanDeg > 20

  return [
    {
      metric_key: 'min_elbow_angle',
      joint_name: '弯举顶峰最小肘角',
      measured_deg: roundTo(minElbowAngleDeg, 1),
      target_range: '<= 60°',
      delta_deg: rangeErr ? roundTo(Math.max(0, minElbowAngleDeg - 60), 1) : 0,
      unit: 'deg',
      is_error: rangeErr,
    },
    {
      metric_key: 'max_elbow_drift',
      joint_name: '上臂前移偏移角',
      measured_deg: roundTo(maxElbowDriftDeg, 1),
      target_range: '<= 30°',
      delta_deg: driftExceeded ? roundTo(Math.max(0, maxElbowDriftDeg - 30), 1) : 0,
      unit: 'deg',
      is_error: driftExceeded,
    },
    {
      metric_key: 'max_trunk_sway',
      joint_name: '躯干借力摆动角',
      measured_deg: roundTo(maxTrunkLeanDeg, 1),
      target_range: '<= 20°',
      delta_deg: trunkExceeded ? roundTo(Math.max(0, maxTrunkLeanDeg - 20), 1) : 0,
      unit: 'deg',
      is_error: trunkExceeded,
    },
  ]
}

export function buildShoulderPressAngleDeviations(
  input: ShoulderPressScoringInput,
): AngleDeviation[] {
  const { maxElbowAngleDeg, maxTrunkLeanDeg, errorCodes } = input
  const lockoutErr = errorCodes.includes('SHOULDER_PRESS_INCOMPLETE_LOCKOUT')
  const leanErr = errorCodes.includes('SHOULDER_PRESS_TRUNK_LEAN')

  return [
    {
      metric_key: 'max_elbow_lockout_angle',
      joint_name: '顶峰锁定肘关节角',
      measured_deg: roundTo(maxElbowAngleDeg, 1),
      target_range: '>= 160°',
      delta_deg: lockoutErr ? roundTo(Math.min(0, maxElbowAngleDeg - 160), 1) : 0,
      unit: 'deg',
      is_error: lockoutErr,
    },
    {
      metric_key: 'max_trunk_lean',
      joint_name: '最大躯干后仰/侧倾角',
      measured_deg: roundTo(maxTrunkLeanDeg, 1),
      target_range: '<= 20°',
      delta_deg: leanErr ? roundTo(Math.max(0, maxTrunkLeanDeg - 20), 1) : 0,
      unit: 'deg',
      is_error: leanErr,
    },
  ]
}

export function buildLungeAngleDeviations(input: LungeScoringInput): AngleDeviation[] {
  const { minKneeAngleDeg, maxTrunkLeanDeg, errorCodes } = input
  const depthErr = errorCodes.includes('LUNGE_INSUFFICIENT_DEPTH')
  const leanErr = errorCodes.includes('LUNGE_EXCESSIVE_LEAN')

  return [
    {
      metric_key: 'min_knee_angle',
      joint_name: '前侧最小膝关节角',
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
      target_range: '<= 30°',
      delta_deg: leanErr ? roundTo(Math.max(0, maxTrunkLeanDeg - 30), 1) : 0,
      unit: 'deg',
      is_error: leanErr,
    },
  ]
}

export function buildGluteBridgeAngleDeviations(input: GluteBridgeScoringInput): AngleDeviation[] {
  const { maxHipAngleDeg, minResetHipAngleDeg, errorCodes } = input
  const extErr = errorCodes.includes('GLUTE_BRIDGE_INCOMPLETE_EXTENSION')
  const resetErr = errorCodes.includes('GLUTE_BRIDGE_INCOMPLETE_RESET')

  return [
    {
      metric_key: 'max_hip_extension_angle',
      joint_name: '顶峰伸髋最大角',
      measured_deg: roundTo(maxHipAngleDeg, 1),
      target_range: '>= 165°',
      delta_deg: extErr ? roundTo(Math.min(0, maxHipAngleDeg - 165), 1) : 0,
      unit: 'deg',
      is_error: extErr,
    },
    {
      metric_key: 'min_hip_reset_angle',
      joint_name: '下放复位最小髋角',
      measured_deg: roundTo(minResetHipAngleDeg, 1),
      target_range: '<= 132°',
      delta_deg: resetErr ? roundTo(Math.max(0, minResetHipAngleDeg - 132), 1) : 0,
      unit: 'deg',
      is_error: resetErr,
    },
  ]
}
