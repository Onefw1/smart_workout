// Pure TypeScript Exercise Strategy Registry unifying all 6 vision-supported exercises.
// Eliminates scattered if/else branching across runners, renderers, and UI views.
// Zero DOM/BOM/Vue/MediaPipe runtime dependencies (AGENTS.md §3.1).

import { BicepCurlStateMachine } from './bicepCurlStateMachine'
import { GluteBridgeStateMachine } from './gluteBridgeStateMachine'
import { LungeStateMachine } from './lungeStateMachine'
import { PushupStateMachine } from './pushupStateMachine'
import { ShoulderPressStateMachine } from './shoulderPressStateMachine'
import { SquatStateMachine } from './squatStateMachine'
import {
  POSE_LANDMARK_INDEX,
  VISION_EXERCISE_CODES,
  type ExerciseStateMachine,
  type ExerciseStateMachineOptions,
  type ExerciseStrategyDefinition,
  type VisionExerciseCode,
} from './types'

const LEFT_KNEE_TRIPLET = [
  POSE_LANDMARK_INDEX.LEFT_HIP,
  POSE_LANDMARK_INDEX.LEFT_KNEE,
  POSE_LANDMARK_INDEX.LEFT_ANKLE,
] as const

const RIGHT_KNEE_TRIPLET = [
  POSE_LANDMARK_INDEX.RIGHT_HIP,
  POSE_LANDMARK_INDEX.RIGHT_KNEE,
  POSE_LANDMARK_INDEX.RIGHT_ANKLE,
] as const

const LEFT_HIP_TRIPLET = [
  POSE_LANDMARK_INDEX.LEFT_SHOULDER,
  POSE_LANDMARK_INDEX.LEFT_HIP,
  POSE_LANDMARK_INDEX.LEFT_KNEE,
] as const

const RIGHT_HIP_TRIPLET = [
  POSE_LANDMARK_INDEX.RIGHT_SHOULDER,
  POSE_LANDMARK_INDEX.RIGHT_HIP,
  POSE_LANDMARK_INDEX.RIGHT_KNEE,
] as const

const LEFT_ELBOW_TRIPLET = [
  POSE_LANDMARK_INDEX.LEFT_SHOULDER,
  POSE_LANDMARK_INDEX.LEFT_ELBOW,
  POSE_LANDMARK_INDEX.LEFT_WRIST,
] as const

const RIGHT_ELBOW_TRIPLET = [
  POSE_LANDMARK_INDEX.RIGHT_SHOULDER,
  POSE_LANDMARK_INDEX.RIGHT_ELBOW,
  POSE_LANDMARK_INDEX.RIGHT_WRIST,
] as const

const LEFT_BODY_LINE_TRIPLET = [
  POSE_LANDMARK_INDEX.LEFT_SHOULDER,
  POSE_LANDMARK_INDEX.LEFT_HIP,
  POSE_LANDMARK_INDEX.LEFT_ANKLE,
] as const

const RIGHT_BODY_LINE_TRIPLET = [
  POSE_LANDMARK_INDEX.RIGHT_SHOULDER,
  POSE_LANDMARK_INDEX.RIGHT_HIP,
  POSE_LANDMARK_INDEX.RIGHT_ANKLE,
] as const

export const EXERCISE_REGISTRY: Readonly<Record<VisionExerciseCode, ExerciseStrategyDefinition>> = {
  squat: {
    code: 'squat',
    name: '自重深蹲',
    englishName: 'Squat',
    shortName: '深蹲',
    targetMuscleTags: ['股四头肌', '臀大肌', '核心'],
    recommendedView: 'front_or_45deg',
    recommendedViewLabel: '正面 / 45° 斜侧面',
    cameraHint: '建议全身入镜，正面或 45° 斜侧面便于同步监测下蹲深度、躯干倾角与膝盖内扣。',
    defaultTargetReps: 8,
    sandboxVideoPath: '/sandbox/squat-demo.mp4',
    sandboxScriptDurationMs: 12_000,
    phaseSteps: [
      { key: 'IDLE', label: 'IDLE', subLabel: '直立待机' },
      { key: 'DESCENDING', label: 'DESCENDING', subLabel: '离心下蹲' },
      { key: 'BOTTOM', label: 'BOTTOM', subLabel: '波谷极值' },
      { key: 'ASCENDING', label: 'ASCENDING', subLabel: '向心站起' },
    ],
    metricsDisplay: {
      primaryLabel: '实时膝关节角',
      primaryTarget: '波谷 ≤ 105°',
      primaryShortBadge: '膝角',
      secondaryLabel: '躯干前倾角',
      secondaryTarget: '标准 ≤ 45°',
      secondaryShortBadge: '前倾',
      tertiaryLabel: '膝踝水平间距比',
      tertiaryTarget: '正面 ≥ 0.78',
      tertiaryMode: 'ratio',
      reviewPrimaryMetricLabel: '最小膝关节角',
    },
    angleSectors: [
      {
        id: 'knee',
        labelPrefix: '膝',
        leftTriplet: LEFT_KNEE_TRIPLET,
        rightTriplet: RIGHT_KNEE_TRIPLET,
        radiusScale: 1.0,
        drawRightWhenBoth: true,
        errorCodes: ['SQUAT_INSUFFICIENT_DEPTH', 'SQUAT_KNEE_VALGUS'],
      },
      {
        id: 'hip',
        labelPrefix: '髋',
        leftTriplet: LEFT_HIP_TRIPLET,
        rightTriplet: RIGHT_HIP_TRIPLET,
        radiusScale: 0.9,
        drawRightWhenBoth: false,
        errorCodes: ['SQUAT_EXCESSIVE_LEAN'],
      },
    ],
    errorCodes: ['SQUAT_INSUFFICIENT_DEPTH', 'SQUAT_EXCESSIVE_LEAN', 'SQUAT_KNEE_VALGUS'],
    createStateMachine: (options) => new SquatStateMachine(options),
  },

  pushup: {
    code: 'pushup',
    name: '标准俯卧撑',
    englishName: 'Pushup',
    shortName: '俯卧撑',
    targetMuscleTags: ['胸大肌', '肱三头肌', '核心'],
    recommendedView: 'side',
    recommendedViewLabel: '侧面 90°',
    cameraHint: '建议将镜头置于身体正侧面，完整收入肩-肘-腕及肩-髋-踝直线。',
    defaultTargetReps: 8,
    sandboxVideoPath: '/sandbox/pushup-demo.mp4',
    sandboxScriptDurationMs: 11_000,
    phaseSteps: [
      { key: 'IDLE', label: 'IDLE', subLabel: '平板撑起' },
      { key: 'DESCENDING', label: 'DESCENDING', subLabel: '离心下放' },
      { key: 'BOTTOM', label: 'BOTTOM', subLabel: '波谷极值' },
      { key: 'ASCENDING', label: 'ASCENDING', subLabel: '向心推起' },
    ],
    metricsDisplay: {
      primaryLabel: '实时肘关节角',
      primaryTarget: '波谷 ≤ 100°',
      primaryShortBadge: '肘角',
      secondaryLabel: '身体直线角',
      secondaryTarget: '标准 ≥ 160°',
      secondaryShortBadge: '身体角',
      tertiaryLabel: '本组实时均分',
      tertiaryTarget: '满分 100',
      tertiaryMode: 'session_score',
      reviewPrimaryMetricLabel: '最小肘关节角',
    },
    angleSectors: [
      {
        id: 'elbow',
        labelPrefix: '肘',
        leftTriplet: LEFT_ELBOW_TRIPLET,
        rightTriplet: RIGHT_ELBOW_TRIPLET,
        radiusScale: 1.0,
        drawRightWhenBoth: true,
        errorCodes: ['PUSHUP_INSUFFICIENT_DEPTH', 'PUSHUP_FAST_ECCENTRIC'],
      },
      {
        id: 'body_line',
        labelPrefix: '髋',
        leftTriplet: LEFT_BODY_LINE_TRIPLET,
        rightTriplet: RIGHT_BODY_LINE_TRIPLET,
        radiusScale: 0.95,
        drawRightWhenBoth: false,
        errorCodes: ['PUSHUP_HIP_SAG_OR_PIKE'],
      },
    ],
    errorCodes: [
      'PUSHUP_INSUFFICIENT_DEPTH',
      'PUSHUP_HIP_SAG_OR_PIKE',
      'PUSHUP_FAST_ECCENTRIC',
    ],
    createStateMachine: (options) => new PushupStateMachine(options),
  },

  bicep_curl: {
    code: 'bicep_curl',
    name: '哑铃弯举',
    englishName: 'Bicep Curl',
    shortName: '哑铃弯举',
    targetMuscleTags: ['肱二头肌', '前臂', '三角肌前束'],
    recommendedView: 'front_or_45deg',
    recommendedViewLabel: '正面 / 45° 斜侧面',
    cameraHint: '建议 45° 斜侧面或正面入镜，清晰展示肩-肘-腕屈伸幅度与大臂固定度。',
    defaultTargetReps: 10,
    sandboxVideoPath: '/sandbox/bicep-curl-demo.mp4',
    sandboxScriptDurationMs: 8_800,
    phaseSteps: [
      { key: 'IDLE', label: 'IDLE', subLabel: '垂臂待机' },
      { key: 'DESCENDING', label: 'DESCENDING', subLabel: '向心上举' },
      { key: 'BOTTOM', label: 'BOTTOM', subLabel: '顶峰收缩' },
      { key: 'ASCENDING', label: 'ASCENDING', subLabel: '离心下放' },
    ],
    metricsDisplay: {
      primaryLabel: '实时肘关节角',
      primaryTarget: '顶峰 ≤ 60°',
      primaryShortBadge: '肘角',
      secondaryLabel: '上臂前移偏移角',
      secondaryTarget: '标准 ≤ 30°',
      secondaryShortBadge: '肘偏移',
      tertiaryLabel: '躯干摆动倾角',
      tertiaryTarget: '标准 ≤ 20°',
      tertiaryMode: 'angle',
      reviewPrimaryMetricLabel: '顶峰最小肘角',
    },
    angleSectors: [
      {
        id: 'elbow',
        labelPrefix: '肘',
        leftTriplet: LEFT_ELBOW_TRIPLET,
        rightTriplet: RIGHT_ELBOW_TRIPLET,
        radiusScale: 1.0,
        drawRightWhenBoth: true,
        errorCodes: ['BICEP_CURL_INSUFFICIENT_RANGE', 'BICEP_CURL_ELBOW_SWING'],
      },
    ],
    errorCodes: ['BICEP_CURL_INSUFFICIENT_RANGE', 'BICEP_CURL_ELBOW_SWING'],
    createStateMachine: (options) => new BicepCurlStateMachine(options),
  },

  shoulder_press: {
    code: 'shoulder_press',
    name: '过头推举',
    englishName: 'Shoulder Press',
    shortName: '过头推举',
    targetMuscleTags: ['三角肌', '肱三头肌', '核心稳定'],
    recommendedView: 'front_or_45deg',
    recommendedViewLabel: '正面 / 45° 斜侧面',
    cameraHint: '建议留足头顶画面空间，正面或 45° 斜侧面便于监测顶部推直与躯干后仰/侧倾。',
    defaultTargetReps: 10,
    sandboxVideoPath: '/sandbox/shoulder-press-demo.mp4',
    sandboxScriptDurationMs: 9_200,
    phaseSteps: [
      { key: 'IDLE', label: 'IDLE', subLabel: '肩上架位' },
      { key: 'ASCENDING', label: 'ASCENDING', subLabel: '向心上推' },
      { key: 'PEAK', label: 'PEAK', subLabel: '顶峰锁定' },
      { key: 'DESCENDING', label: 'DESCENDING', subLabel: '离心回落' },
    ],
    metricsDisplay: {
      primaryLabel: '实时肘关节角',
      primaryTarget: '顶峰 ≥ 160°',
      primaryShortBadge: '肘角',
      secondaryLabel: '躯干垂直倾角',
      secondaryTarget: '标准 ≤ 20°',
      secondaryShortBadge: '躯干倾角',
      tertiaryLabel: '本组实时均分',
      tertiaryTarget: '满分 100',
      tertiaryMode: 'session_score',
      reviewPrimaryMetricLabel: '顶峰锁定肘角',
    },
    angleSectors: [
      {
        id: 'elbow',
        labelPrefix: '肘',
        leftTriplet: LEFT_ELBOW_TRIPLET,
        rightTriplet: RIGHT_ELBOW_TRIPLET,
        radiusScale: 1.0,
        drawRightWhenBoth: true,
        errorCodes: ['SHOULDER_PRESS_INCOMPLETE_LOCKOUT'],
      },
      {
        id: 'hip_torso',
        labelPrefix: '躯干',
        leftTriplet: LEFT_HIP_TRIPLET,
        rightTriplet: RIGHT_HIP_TRIPLET,
        radiusScale: 0.85,
        drawRightWhenBoth: false,
        errorCodes: ['SHOULDER_PRESS_TRUNK_LEAN'],
      },
    ],
    errorCodes: ['SHOULDER_PRESS_INCOMPLETE_LOCKOUT', 'SHOULDER_PRESS_TRUNK_LEAN'],
    createStateMachine: (options) => new ShoulderPressStateMachine(options),
  },

  lunge: {
    code: 'lunge',
    name: '弓箭步蹲',
    englishName: 'Lunge',
    shortName: '弓箭步蹲',
    targetMuscleTags: ['股四头肌', '臀大肌', '腘绳肌'],
    recommendedView: 'side',
    recommendedViewLabel: '侧面 90°',
    cameraHint: '建议侧面全身入镜，清晰捕捉前侧髋-膝-踝弯曲深度与躯干挺直度。',
    defaultTargetReps: 10,
    sandboxVideoPath: '/sandbox/lunge-demo.mp4',
    sandboxScriptDurationMs: 9_600,
    phaseSteps: [
      { key: 'IDLE', label: 'IDLE', subLabel: '分腿待机' },
      { key: 'DESCENDING', label: 'DESCENDING', subLabel: '离心下蹲' },
      { key: 'BOTTOM', label: 'BOTTOM', subLabel: '波谷极值' },
      { key: 'ASCENDING', label: 'ASCENDING', subLabel: '向心蹬起' },
    ],
    metricsDisplay: {
      primaryLabel: '前侧膝关节角',
      primaryTarget: '波谷 ≤ 105°',
      primaryShortBadge: '前膝角',
      secondaryLabel: '躯干前倾角',
      secondaryTarget: '标准 ≤ 30°',
      secondaryShortBadge: '前倾',
      tertiaryLabel: '实时髋关节角',
      tertiaryTarget: '动态参考',
      tertiaryMode: 'angle',
      reviewPrimaryMetricLabel: '前侧最小膝角',
    },
    angleSectors: [
      {
        id: 'lead_knee',
        labelPrefix: '膝',
        leftTriplet: LEFT_KNEE_TRIPLET,
        rightTriplet: RIGHT_KNEE_TRIPLET,
        radiusScale: 1.0,
        drawRightWhenBoth: true,
        errorCodes: ['LUNGE_INSUFFICIENT_DEPTH'],
      },
      {
        id: 'hip',
        labelPrefix: '髋',
        leftTriplet: LEFT_HIP_TRIPLET,
        rightTriplet: RIGHT_HIP_TRIPLET,
        radiusScale: 0.9,
        drawRightWhenBoth: false,
        errorCodes: ['LUNGE_EXCESSIVE_LEAN'],
      },
    ],
    errorCodes: ['LUNGE_INSUFFICIENT_DEPTH', 'LUNGE_EXCESSIVE_LEAN'],
    createStateMachine: (options) => new LungeStateMachine(options),
  },

  glute_bridge: {
    code: 'glute_bridge',
    name: '仰卧臀桥',
    englishName: 'Glute Bridge',
    shortName: '仰卧臀桥',
    targetMuscleTags: ['臀大肌', '腘绳肌', '核心稳定'],
    recommendedView: 'side',
    recommendedViewLabel: '侧面 90°',
    cameraHint: '建议垫上侧面 90° 拍摄，确保肩-髋-膝三点连线完整入镜以精确评估伸髋与复位。',
    defaultTargetReps: 12,
    sandboxVideoPath: '/sandbox/glute-bridge-demo.mp4',
    sandboxScriptDurationMs: 8_800,
    phaseSteps: [
      { key: 'IDLE', label: 'IDLE', subLabel: '仰卧起始' },
      { key: 'ASCENDING', label: 'ASCENDING', subLabel: '顶髋上抬' },
      { key: 'PEAK', label: 'PEAK', subLabel: '顶峰伸髋' },
      { key: 'DESCENDING', label: 'DESCENDING', subLabel: '离心回落' },
    ],
    metricsDisplay: {
      primaryLabel: '实时髋关节角',
      primaryTarget: '顶峰 ≥ 165°',
      primaryShortBadge: '髋角',
      secondaryLabel: '实时膝关节角',
      secondaryTarget: '复位髋角 ≤ 132°',
      secondaryShortBadge: '膝角',
      tertiaryLabel: '本组实时均分',
      tertiaryTarget: '满分 100',
      tertiaryMode: 'session_score',
      reviewPrimaryMetricLabel: '顶峰伸髋最大角',
    },
    angleSectors: [
      {
        id: 'hip_extension',
        labelPrefix: '髋',
        leftTriplet: LEFT_HIP_TRIPLET,
        rightTriplet: RIGHT_HIP_TRIPLET,
        radiusScale: 1.05,
        drawRightWhenBoth: false,
        errorCodes: ['GLUTE_BRIDGE_INCOMPLETE_EXTENSION', 'GLUTE_BRIDGE_INCOMPLETE_RESET'],
      },
    ],
    errorCodes: ['GLUTE_BRIDGE_INCOMPLETE_EXTENSION', 'GLUTE_BRIDGE_INCOMPLETE_RESET'],
    createStateMachine: (options) => new GluteBridgeStateMachine(options),
  },
}

export const EXERCISE_STRATEGY_LIST: readonly ExerciseStrategyDefinition[] =
  VISION_EXERCISE_CODES.map((code) => EXERCISE_REGISTRY[code])

export function getExerciseStrategy(code: VisionExerciseCode): ExerciseStrategyDefinition {
  return EXERCISE_REGISTRY[code]
}

export function createExerciseStateMachine(
  code: VisionExerciseCode,
  options?: ExerciseStateMachineOptions,
): ExerciseStateMachine {
  return EXERCISE_REGISTRY[code].createStateMachine(options)
}

export function listExerciseStrategies(): readonly ExerciseStrategyDefinition[] {
  return EXERCISE_STRATEGY_LIST
}

export function isVisionExerciseCode(value: unknown): value is VisionExerciseCode {
  return (
    typeof value === 'string' &&
    (VISION_EXERCISE_CODES as readonly string[]).includes(value)
  )
}
