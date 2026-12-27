import {
  STATE_CONSTRAINT_KEYS,
  type DiffChangeType,
  type FallbackReason,
  type FatigueLevel,
  type Load72hSummary,
  type MuscleFatigueItem,
  type MuscleGroupKey,
  type PlanDayStatus,
  type PlanExerciseItem,
  type ReadinessLevel,
  type StateConstraintKey,
  type WeeklyPlanResponse,
  type WorkoutPlanDay,
} from '@/services/types'

export interface ReadinessRingGeometry {
  circumference: number
  dashOffset: number
  clampedScore: number
}

export interface ReadinessVisualMeta {
  strokeColor: string
  trackColor: string
  badgeClass: string
  scoreTextClass: string
  glowClass: string
}

export interface WeeklyVolumeSummary {
  weeklyTotalVolume: number
  completedVolume: number
  completedDays: number
  plannedTrainingDays: number
  completionPct: number
  load72hTotal: number
  sessionsCount72h: number
}

export interface MuscleVisualTokens {
  fillHex: string
  strokeHex: string
  activeFillHex: string
  textClass: string
  badgeClass: string
  barClass: string
}

export interface MuscleActionGuidance {
  tone: 'safe' | 'caution' | 'danger'
  headline: string
  detail: string
  recommendedExercises: string[]
  matchedTodayExercises: string[]
}

export interface StateCapsuleDefinition {
  key: StateConstraintKey
  label: string
  shortHint: string
  badge: string
}

export interface DiffChangeMeta {
  label: string
  badgeClass: string
  borderClass: string
}

export const STATE_CAPSULE_DEFINITIONS: ReadonlyArray<StateCapsuleDefinition> = [
  {
    key: 'time_15min',
    label: '仅有 15 分钟',
    shortHint: '压缩总耗时至 ≤ 15 分钟高效完成',
    badge: '时长压缩',
  },
  {
    key: 'knee_discomfort',
    label: '膝盖微痛',
    shortHint: '移除/替换高膝压动作（如深蹲、箭步蹲）',
    badge: '关节保护',
  },
  {
    key: 'poor_sleep',
    label: '昨晚没睡好',
    shortHint: '主动降载 20%–40% 容量以防过度疲劳',
    badge: '恢复降载',
  },
  {
    key: 'shoulder_discomfort',
    label: '肩部不适',
    shortHint: '过滤高肩压动作（推举、俯卧撑），优先切换低肩压动作',
    badge: '肩部保护',
  },
  {
    key: 'lower_back_tight',
    label: '下背僵硬',
    shortHint: '屏蔽高下背负荷动作（深蹲、弓箭步、平板支撑）',
    badge: '腰背保护',
  },
  {
    key: 'no_equipment',
    label: '纯徒手无器械',
    shortHint: '仅保留纯自重动作，自动过滤哑铃与弹力带',
    badge: '无器械',
  },
]

const MUSCLE_RECOMMENDED_EXERCISES: Record<MuscleGroupKey, readonly string[]> = {
  chest: ['标准俯卧撑（支持 AI 实时纠偏）', '扶墙俯卧撑（轻负荷控制）'],
  shoulders: [
    '过头推举（支持 AI 实时纠偏）',
    '哑铃弯举（支持 AI 实时纠偏）',
    '标准俯卧撑（支持 AI 实时纠偏）',
  ],
  abs: ['平板支撑', '鸟狗式核心控制'],
  quads: ['自重深蹲（支持 AI 实时纠偏）', '弓箭步蹲（支持 AI 实时纠偏）'],
  upper_back: ['弹力带划船', '哑铃弯举（支持 AI 实时纠偏）', '鸟狗式核心控制'],
  triceps: [
    '标准俯卧撑（支持 AI 实时纠偏）',
    '过头推举（支持 AI 实时纠偏）',
    '扶墙俯卧撑',
  ],
  lower_back: ['鸟狗式核心控制', '仰卧臀桥（支持 AI 实时纠偏）'],
  glutes: [
    '仰卧臀桥（支持 AI 实时纠偏）',
    '自重深蹲（支持 AI 实时纠偏）',
    '弓箭步蹲（支持 AI 实时纠偏）',
  ],
  hamstrings: ['仰卧臀桥（支持 AI 实时纠偏）', '全身动态拉伸恢复'],
  calves: ['站姿提踵', '全身动态拉伸恢复'],
}

const MUSCLE_RECOVERY_ALTERNATIVES: Record<MuscleGroupKey, readonly string[]> = {
  chest: ['仰卧臀桥（下肢替代 · AI 纠偏）', '哑铃弯举（拉链替代 · AI 纠偏）', '全身动态拉伸恢复'],
  shoulders: ['仰卧臀桥（下肢替代 · AI 纠偏）', '平板支撑', '全身动态拉伸恢复'],
  abs: ['全身动态拉伸恢复', '站姿提踵'],
  quads: ['仰卧臀桥（低膝压替代 · AI 纠偏）', '过头推举（上肢替代 · AI 纠偏）', '哑铃弯举（上肢替代 · AI 纠偏）'],
  upper_back: ['仰卧臀桥（支持 AI 实时纠偏）', '平板支撑'],
  triceps: ['哑铃弯举（支持 AI 实时纠偏）', '弹力带划船', '鸟狗式核心控制'],
  lower_back: ['全身动态拉伸恢复', '扶墙俯卧撑'],
  glutes: ['标准俯卧撑（上肢替代 · AI 纠偏）', '过头推举（上肢替代 · AI 纠偏）', '哑铃弯举（上肢替代 · AI 纠偏）'],
  hamstrings: ['标准俯卧撑（上肢替代 · AI 纠偏）', '哑铃弯举（上肢替代 · AI 纠偏）', '平板支撑'],
  calves: ['平板支撑', '哑铃弯举（上肢替代 · AI 纠偏）', '弹力带划船'],
}

export const MUSCLE_NAME_MAP: Record<MuscleGroupKey, string> = {
  chest: '胸大肌',
  shoulders: '三角肌',
  abs: '核心腹肌',
  quads: '股四头肌',
  upper_back: '背阔肌/上背',
  triceps: '肱三头肌',
  lower_back: '下背竖脊肌',
  glutes: '臀大肌',
  hamstrings: '腘绳肌',
  calves: '小腿肌群',
}

export function computeReadinessRingOffset(score: number, radius = 44): ReadinessRingGeometry {
  const clampedScore = Math.max(0, Math.min(100, Number.isFinite(score) ? score : 0))
  const circumference = 2 * Math.PI * radius
  const dashOffset = circumference * (1 - clampedScore / 100)
  return {
    circumference,
    dashOffset,
    clampedScore,
  }
}

export function getReadinessVisualMeta(level: ReadinessLevel): ReadinessVisualMeta {
  if (level === 'overtrained') {
    return {
      strokeColor: '#F43F5E',
      trackColor: 'rgba(244, 63, 94, 0.14)',
      badgeClass: 'border-athletic-crimson/35 bg-athletic-crimson/[0.08] text-rose-200',
      scoreTextClass: 'text-rose-300',
      glowClass: 'border-athletic-crimson/25',
    }
  }
  if (level === 'moderate') {
    return {
      strokeColor: '#F59E0B',
      trackColor: 'rgba(245, 158, 11, 0.14)',
      badgeClass: 'border-athletic-amber/35 bg-athletic-amber/[0.08] text-amber-200',
      scoreTextClass: 'text-amber-300',
      glowClass: 'border-athletic-amber/25',
    }
  }
  return {
    strokeColor: '#22C55E',
    trackColor: 'rgba(34, 197, 94, 0.14)',
    badgeClass: 'border-athletic-emerald/35 bg-athletic-emerald/[0.08] text-emerald-200',
    scoreTextClass: 'text-emerald-300',
    glowClass: 'border-white/[0.07]',
  }
}

export function computeWeeklyVolumeSummary(
  weeklyPlan: WeeklyPlanResponse | null,
  load72h: Load72hSummary,
): WeeklyVolumeSummary {
  const days = weeklyPlan?.days ?? []
  let weeklyTotalVolume = 0
  let completedVolume = 0
  let completedDays = 0
  let plannedTrainingDays = 0

  for (const day of days) {
    weeklyTotalVolume += day.total_volume_score
    if (day.status !== 'rest') {
      plannedTrainingDays += 1
    }
    if (day.status === 'completed') {
      completedDays += 1
      completedVolume += day.total_volume_score
    }
  }

  const completionPct =
    weeklyTotalVolume > 0
      ? Math.min(100, Math.round((completedVolume / weeklyTotalVolume) * 100))
      : 0

  return {
    weeklyTotalVolume: Math.round(weeklyTotalVolume * 10) / 10,
    completedVolume: Math.round(completedVolume * 10) / 10,
    completedDays,
    plannedTrainingDays,
    completionPct,
    load72hTotal: Math.round(load72h.total_effective_load * 10) / 10,
    sessionsCount72h: load72h.sessions_count_72h,
  }
}

export function getMuscleVisualTokens(level: FatigueLevel): MuscleVisualTokens {
  if (level === 'red') {
    return {
      fillHex: '#F43F5E',
      strokeHex: '#FDA4AF',
      activeFillHex: '#FB7185',
      textClass: 'text-rose-300',
      badgeClass: 'border-athletic-crimson/35 bg-athletic-crimson/[0.08] text-rose-200',
      barClass: 'bg-athletic-crimson',
    }
  }
  if (level === 'amber') {
    return {
      fillHex: '#F59E0B',
      strokeHex: '#FCD34D',
      activeFillHex: '#FBBF24',
      textClass: 'text-amber-300',
      badgeClass: 'border-athletic-amber/35 bg-athletic-amber/[0.08] text-amber-200',
      barClass: 'bg-athletic-amber',
    }
  }
  return {
    fillHex: '#22C55E',
    strokeHex: '#86EFAC',
    activeFillHex: '#4ADE80',
    textClass: 'text-emerald-300',
    badgeClass: 'border-athletic-emerald/35 bg-athletic-emerald/[0.08] text-emerald-200',
    barClass: 'bg-athletic-emerald',
  }
}

export function selectDefaultMuscleKey(muscles: MuscleFatigueItem[]): MuscleGroupKey {
  if (muscles.length === 0) {
    return 'quads'
  }
  let top = muscles[0]!
  for (const item of muscles) {
    if (item.fatigue_score > top.fatigue_score) {
      top = item
    }
  }
  return top.muscle_key
}

export function getMuscleActionGuidance(
  muscle: MuscleFatigueItem,
  todayPlan: WorkoutPlanDay | null,
): MuscleActionGuidance {
  const matchedTodayExercises = (todayPlan?.exercises ?? [])
    .filter(
      (ex) =>
        ex.primary_muscles.includes(muscle.muscle_key) ||
        ex.secondary_muscles.includes(muscle.muscle_key),
    )
    .map((ex) => ex.name)

  if (muscle.level === 'red') {
    return {
      tone: 'danger',
      headline: `高疲劳红区预警（${muscle.fatigue_score.toFixed(1)}）· 禁止超载`,
      detail: `该部位已超过 70 红区红线，预计需 ${muscle.hours_to_green.toFixed(1)} 小时回落至绿区。安全护栏将自动拦截针对该肌群的高负荷动作，建议转向低负荷恢复或非冲突肌群训练。`,
      recommendedExercises: [...MUSCLE_RECOVERY_ALTERNATIVES[muscle.muscle_key]],
      matchedTodayExercises,
    }
  }

  if (muscle.level === 'amber') {
    return {
      tone: 'caution',
      headline: `中度残余疲劳（${muscle.fatigue_score.toFixed(1)}）· 谨慎加载`,
      detail: `当前处于 40–69 琥珀谨慎区，预计 ${muscle.hours_to_green.toFixed(1)} 小时后完全恢复至绿区。可保留中等容量技术练习，避免力竭组。`,
      recommendedExercises: [...MUSCLE_RECOMMENDED_EXERCISES[muscle.muscle_key]],
      matchedTodayExercises,
    }
  }

  return {
    tone: 'safe',
    headline: `恢复良好绿区（${muscle.fatigue_score.toFixed(1)}）· 可正常加载`,
    detail: '当前残余疲劳低于 40，具备充足恢复储备，可直接承接当日核心训练或视觉纠偏动作。',
    recommendedExercises: [...MUSCLE_RECOMMENDED_EXERCISES[muscle.muscle_key]],
    matchedTodayExercises,
  }
}

export function isProfileInheritedConstraint(
  key: StateConstraintKey,
  derivedConstraints: readonly StateConstraintKey[] | null | undefined,
): boolean {
  return Boolean(derivedConstraints && derivedConstraints.includes(key))
}

export function toggleConstraintSelection(
  current: readonly StateConstraintKey[],
  key: StateConstraintKey,
): StateConstraintKey[] {
  const nextSet = new Set(current)
  if (nextSet.has(key)) {
    nextSet.delete(key)
  } else {
    nextSet.add(key)
  }
  return STATE_CONSTRAINT_KEYS.filter((item) => nextSet.has(item))
}

export function formatFallbackReason(reason: FallbackReason | null, timeoutSeconds = 3.0): string {
  switch (reason) {
    case 'api_key_missing':
      return '当前处于本地无密钥模式（Rule Fallback），由确定性规则引擎瞬时生成安全课表'
    case 'timeout':
      return `上游大模型响应超时（> ${timeoutSeconds.toFixed(1)}s），已无缝切换至确定性规则引擎兜底`
    case 'http_error':
      return '上游大模型返回异常状态码，已无缝切换至确定性规则引擎兜底'
    case 'network_error':
      return '上游大模型网络不可达，已无缝切换至确定性规则引擎兜底'
    case 'invalid_json':
      return '上游大模型返回非标准 JSON，已自动切换至确定性规则引擎兜底'
    case 'schema_validation_failed':
      return '上游大模型输出未通过严格契约校验，已由确定性规则引擎兜底'
    case 'guardrail_violation_fallback':
      return '上游方案触发不可修复安全护栏冲突，已回退至确定性规则引擎安全方案'
    default:
      return '已由确定性规则引擎兜底生成安全课表方案'
  }
}

export function formatExercisePrescription(ex: PlanExerciseItem): string {
  if (ex.reps > 0) {
    return `${ex.sets} 组 × ${ex.reps} 次`
  }
  if (ex.duration_sec > 0) {
    return `${ex.sets} 组 × ${ex.duration_sec} 秒`
  }
  return `${ex.sets} 组 · ${ex.estimated_min} 分钟`
}

export function formatSignedDelta(value: number, unit: string): string {
  const rounded = Math.round(value * 10) / 10
  if (rounded > 0) {
    return `+${rounded}${unit}`
  }
  if (rounded < 0) {
    return `${rounded}${unit}`
  }
  return `0${unit}`
}

export function getDiffChangeMeta(changeType: DiffChangeType): DiffChangeMeta {
  switch (changeType) {
    case 'removed':
      return {
        label: '已移除',
        badgeClass: 'border-athletic-crimson/35 bg-athletic-crimson/[0.09] text-rose-200',
        borderClass: 'border-athletic-crimson/25 bg-athletic-crimson/[0.03]',
      }
    case 'replaced':
      return {
        label: '已替换',
        badgeClass: 'border-linear-accent/45 bg-linear-accent/[0.12] text-indigo-200',
        borderClass: 'border-linear-accent/30 bg-linear-accent/[0.04]',
      }
    case 'modified':
      return {
        label: '已调量',
        badgeClass: 'border-athletic-amber/35 bg-athletic-amber/[0.09] text-amber-200',
        borderClass: 'border-athletic-amber/25 bg-athletic-amber/[0.03]',
      }
    case 'added':
      return {
        label: '新增恢复',
        badgeClass: 'border-athletic-emerald/35 bg-athletic-emerald/[0.09] text-emerald-200',
        borderClass: 'border-athletic-emerald/25 bg-athletic-emerald/[0.03]',
      }
    case 'kept':
    default:
      return {
        label: '保留',
        badgeClass: 'border-white/[0.08] bg-white/[0.04] text-linear-muted',
        borderClass: 'border-white/[0.06] bg-white/[0.015]',
      }
  }
}

export function formatRelativeStimulusTime(
  isoString: string | null,
  referenceIso?: string | null,
): string {
  if (!isoString) {
    return '近 72h 无直接刺激'
  }
  const targetMs = Date.parse(isoString)
  if (Number.isNaN(targetMs)) {
    return '时间未知'
  }
  const refMs = referenceIso ? Date.parse(referenceIso) : targetMs
  if (Number.isNaN(refMs)) {
    return '时间未知'
  }
  const diffHours = Math.max(0, (refMs - targetMs) / 3_600_000)
  if (diffHours < 1) {
    return '1 小时内'
  }
  if (diffHours < 24) {
    return `${diffHours.toFixed(1)} 小时前`
  }
  const days = Math.floor(diffHours / 24)
  const remHours = Math.round(diffHours - days * 24)
  return remHours > 0 ? `${days} 天 ${remHours} 小时前` : `${days} 天前`
}

export function getPlanStatusLabel(status: PlanDayStatus): string {
  switch (status) {
    case 'completed':
      return '已完成'
    case 'scheduled_today':
      return '今日待练'
    case 'adjusted':
      return '已智能调优'
    case 'upcoming':
      return '计划中'
    case 'rest':
      return '休息恢复'
  }
}

export function formatConstraintLabel(key: StateConstraintKey): string {
  const found = STATE_CAPSULE_DEFINITIONS.find((item) => item.key === key)
  return found ? found.label : key
}

export const SIMULATION_TIMELINE_PRESETS = [0, 12, 24, 48, 72] as const
export type SimulationTimelinePreset = (typeof SIMULATION_TIMELINE_PRESETS)[number]

export interface PlanPreviewAvailability {
  enabled: boolean
  disabledReason: string | null
}

export function getPlanPreviewAvailability(
  todayPlan: WorkoutPlanDay | null,
): PlanPreviewAvailability {
  if (!todayPlan) {
    return { enabled: false, disabledReason: '暂无今日课表数据，无法预演负荷' }
  }
  if (todayPlan.status === 'rest') {
    return { enabled: false, disabledReason: '今日为休息日，无可预演的训练负荷' }
  }
  if (todayPlan.status === 'completed') {
    return { enabled: false, disabledReason: '今日课表已完成，负荷已计入 72h 实测数据' }
  }
  if (todayPlan.exercises.length === 0) {
    return { enabled: false, disabledReason: '今日课表暂无有效训练动作' }
  }
  return { enabled: true, disabledReason: null }
}

export function formatSimulationOffsetLabel(offsetHours: number): string {
  const clamped = Math.max(0, Math.min(72, Math.round(offsetHours)))
  return clamped === 0 ? '此刻' : `+${clamped}h`
}

export function formatSimulationStateText(
  offsetHours: number,
  previewTodayPlan: boolean,
  previewApplied: boolean,
): string {
  const clamped = Math.max(0, Math.min(72, Math.round(offsetHours)))
  if (clamped === 0 && !previewTodayPlan) {
    return '实时状态（此刻）'
  }
  if (previewTodayPlan && previewApplied) {
    return clamped > 0
      ? `推演态 · 预演今日课表 +${clamped}h 后`
      : '推演态 · 预演今日课表后此刻'
  }
  if (clamped > 0) {
    return `推演态 · +${clamped}h 后恢复预测`
  }
  return '推演态 · 今日课表无需叠加负荷'
}

export function formatSignedDecimal(value: number, decimals = 1): string {
  const factor = 10 ** decimals
  const rounded = Math.round(value * factor) / factor
  const normalized = Object.is(rounded, -0) ? 0 : rounded
  const fixed = Math.abs(normalized).toFixed(decimals)
  if (normalized > 0) {
    return `+${fixed}`
  }
  if (normalized < 0) {
    return `-${fixed}`
  }
  return (0).toFixed(decimals)
}

export function formatReadinessComparison(
  baselineScore: number,
  simulatedScore: number,
  delta: number,
): string {
  return `${baselineScore.toFixed(1)} → ${simulatedScore.toFixed(1)} (${formatSignedDecimal(delta, 1)})`
}

export function formatFatigueDeltaBadge(delta: number): string {
  return formatSignedDecimal(delta, 1)
}

export function getSimulationDeltaBadgeClass(delta: number, positiveIsGood: boolean): string {
  const rounded = Math.round(delta * 10) / 10
  if (rounded === 0) {
    return 'border-white/[0.1] bg-white/[0.04] text-linear-muted'
  }
  const isPositiveOutcome = positiveIsGood ? rounded > 0 : rounded < 0
  return isPositiveOutcome
    ? 'border-athletic-emerald/35 bg-athletic-emerald/[0.1] text-emerald-200'
    : 'border-athletic-crimson/35 bg-athletic-crimson/[0.1] text-rose-200'
}
