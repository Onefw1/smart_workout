import {
  BMI_CATEGORIES,
  CHRONIC_INJURY_KEYS,
  EQUIPMENT_KEYS,
  FITNESS_LEVELS,
  GUIDE_SOURCE_TYPES,
  PIPELINE_STAGE_STATUSES,
  PRIMARY_GOALS,
  PROFILE_GENDERS,
  WEEKLY_DAY_ACTIONS,
  type BmiCategory,
  type ChronicInjuryKey,
  type EquipmentKey,
  type FitnessLevel,
  type GuideSourceType,
  type PipelineStageKey,
  type PipelineStageStatus,
  type PlanDayStatus,
  type PrimaryGoal,
  type ProfileGender,
  type StateConstraintKey,
  type WeeklyDayAction,
} from '@/services/types'

// ---------------------------------------------------------------------------
// Built-in dark athletic SVG avatars (6 presets; tokens match backend allowlist)
// ---------------------------------------------------------------------------

export interface AvatarPresetDefinition {
  key: string
  id: string
  label: string
  tagline: string
  accentHex: string
  secondaryHex: string
  svg: string
}

type GlyphBuilder = (accent: string, secondary: string) => string

function buildPresetSvg(
  key: string,
  accent: string,
  secondary: string,
  buildGlyph: GlyphBuilder,
): string {
  const glyph = buildGlyph(accent, secondary)
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width="96" height="96" role="img" aria-label="preset avatar ${key}">`,
    '<defs>',
    `<linearGradient id="bg-${key}" x1="0" y1="0" x2="1" y2="1">`,
    '<stop offset="0%" stop-color="#181A1F"/>',
    '<stop offset="100%" stop-color="#090A0B"/>',
    '</linearGradient>',
    '</defs>',
    `<rect width="96" height="96" rx="22" fill="url(#bg-${key})"/>`,
    `<rect x="3" y="3" width="90" height="90" rx="20" fill="none" stroke="${accent}" stroke-opacity="0.35" stroke-width="1.5"/>`,
    `<circle cx="48" cy="48" r="34" fill="${accent}" fill-opacity="0.09"/>`,
    `<circle cx="48" cy="48" r="27" fill="none" stroke="${secondary}" stroke-opacity="0.22" stroke-width="1" stroke-dasharray="3 4"/>`,
    glyph,
    '</svg>',
  ].join('')
}

const PRESET_DEFINITIONS: ReadonlyArray<{
  key: string
  label: string
  tagline: string
  accentHex: string
  secondaryHex: string
  glyph: GlyphBuilder
}> = [
  {
    key: 'emerald_bolt',
    label: '翡翠闪电',
    tagline: '爆发启动 · 高效燃脂',
    accentHex: '#22C55E',
    secondaryHex: '#A3E635',
    glyph: (accent, secondary) =>
      `<path d="M55 17 30 53h14l-4 26 25-37H50z" fill="${accent}" stroke="${secondary}" stroke-width="1.5" stroke-linejoin="round"/>` +
      `<path d="M22 30h8M66 66h8M24 69h6" stroke="${secondary}" stroke-width="3" stroke-linecap="round" opacity="0.8"/>`,
  },
  {
    key: 'indigo_pulse',
    label: '靛蓝脉冲',
    tagline: '力量输出 · 稳定节奏',
    accentHex: '#828FFF',
    secondaryHex: '#5E6AD2',
    glyph: (accent, secondary) =>
      `<path d="M16 49h13l6-15 10 30 8-20 5 5h22" fill="none" stroke="${accent}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>` +
      `<circle cx="70" cy="49" r="4.5" fill="${secondary}"/><circle cx="26" cy="49" r="3" fill="${secondary}"/>`,
  },
  {
    key: 'amber_flame',
    label: '琥珀烈焰',
    tagline: '心肺提升 · 持续燃动',
    accentHex: '#F59E0B',
    secondaryHex: '#FCD34D',
    glyph: (accent, secondary) =>
      `<path d="M48 16c7 12 17 17 17 31a17 17 0 0 1-34 0c0-7 4-11 7-16 2 6 5 8 8 9-1-9 0-16 2-24z" fill="${accent}" stroke="${secondary}" stroke-width="1.5" stroke-linejoin="round"/>` +
      `<path d="M48 49c4 4 7 7 7 11a7 7 0 0 1-14 0c0-4 3-7 7-11z" fill="${secondary}" opacity="0.85"/>`,
  },
  {
    key: 'crimson_core',
    label: '赤红核心',
    tagline: '核心控制 · 极限突破',
    accentHex: '#F43F5E',
    secondaryHex: '#FB7185',
    glyph: (accent, secondary) =>
      `<circle cx="48" cy="48" r="17" fill="none" stroke="${accent}" stroke-width="5"/>` +
      `<circle cx="48" cy="48" r="7" fill="${accent}"/>` +
      `<path d="M14 48h12M70 48h12M48 14v10M48 72v10" stroke="${secondary}" stroke-width="4" stroke-linecap="round"/>`,
  },
  {
    key: 'cyan_stride',
    label: '青岚疾步',
    tagline: '下肢敏捷 · 动态平衡',
    accentHex: '#06B6D4',
    secondaryHex: '#67E8F9',
    glyph: (accent, secondary) =>
      `<path d="M26 28 42 48 26 68M46 28 62 48 46 68M64 28 78 48 64 68" fill="none" stroke="${accent}" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/>` +
      `<path d="M18 74h60" stroke="${secondary}" stroke-width="3" stroke-linecap="round" opacity="0.8"/>`,
  },
  {
    key: 'violet_zen',
    label: '紫韵禅定',
    tagline: '恢复拉伸 · 身心专注',
    accentHex: '#A78BFA',
    secondaryHex: '#C4B5FD',
    glyph: (accent, secondary) =>
      `<path d="M48 24c9 8 14 17 14 27a14 14 0 0 1-28 0c0-10 5-19 14-27z" fill="none" stroke="${accent}" stroke-width="4.5" stroke-linejoin="round"/>` +
      `<path d="M26 44c8 2 14 7 22 17 8-10 14-15 22-17M32 68c10-4 22-4 32 0" fill="none" stroke="${secondary}" stroke-width="4" stroke-linecap="round" opacity="0.85"/>`,
  },
]

export const AVATAR_PRESETS: ReadonlyArray<AvatarPresetDefinition> = PRESET_DEFINITIONS.map(
  (item) => ({
    key: item.key,
    id: `preset:${item.key}`,
    label: item.label,
    tagline: item.tagline,
    accentHex: item.accentHex,
    secondaryHex: item.secondaryHex,
    svg: buildPresetSvg(item.key, item.accentHex, item.secondaryHex, item.glyph),
  }),
)

export const DEFAULT_AVATAR_PRESET_ID = 'preset:emerald_bolt'

export function buildAvatarPresetDataUrl(presetIdentifier: string): string {
  const normalized = presetIdentifier.startsWith('preset:')
    ? presetIdentifier
    : `preset:${presetIdentifier}`
  const preset = AVATAR_PRESETS.find((item) => item.id === normalized)
  const target = preset ?? AVATAR_PRESETS[0]
  if (!target) {
    return ''
  }
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(target.svg)}`
}

export function getAvatarPreset(avatarData: string | null | undefined): AvatarPresetDefinition | null {
  if (!avatarData) {
    return null
  }
  const trimmed = avatarData.trim()
  return AVATAR_PRESETS.find((item) => item.id === trimmed) ?? null
}

export function isUploadedAvatarDataUrl(avatarData: string | null | undefined): boolean {
  if (!avatarData) {
    return false
  }
  return /^data:image\/(jpeg|webp|png);base64,/.test(avatarData.trim())
}

/**
 * Resolve any persisted avatar value into a renderable <img src>.
 * - preset:<key> -> built-in SVG data URL
 * - data:image/(jpeg|webp|png);base64,... -> pass through
 * - null / invalid -> default preset fallback
 */
export function resolveAvatarImageSrc(avatarData: string | null | undefined): string {
  if (isUploadedAvatarDataUrl(avatarData)) {
    return (avatarData as string).trim()
  }
  const preset = getAvatarPreset(avatarData)
  if (preset) {
    return buildAvatarPresetDataUrl(preset.id)
  }
  return buildAvatarPresetDataUrl(DEFAULT_AVATAR_PRESET_ID)
}

// ---------------------------------------------------------------------------
// Enum labels (Chinese) & style metadata
// ---------------------------------------------------------------------------

export const GENDER_LABELS: Record<ProfileGender, string> = {
  male: '男',
  female: '女',
  other: '其他',
  prefer_not_to_say: '不愿透露',
}

export const FITNESS_LEVEL_LABELS: Record<FitnessLevel, string> = {
  beginner: '新手入门',
  intermediate: '规律训练',
  advanced: '进阶高阶',
}

export const PRIMARY_GOAL_LABELS: Record<PrimaryGoal, string> = {
  fat_loss: '减脂塑形',
  muscle_gain: '居家增肌',
  posture_correction: '体态改善',
  core_strength: '核心强化',
  recovery_wellness: '恢复减压',
}

export const PRIMARY_GOAL_HINTS: Record<PrimaryGoal, string> = {
  fat_loss: '以全身代谢循环与核心稳定为主，控制组间休息',
  muscle_gain: '渐进超负荷为主，覆盖推拉蹲与臀部链',
  posture_correction: '强化背部与臀肌、拉伸胸肩，改善圆肩驼背',
  core_strength: '核心抗伸展/抗旋转与呼吸控制优先',
  recovery_wellness: '低强度活动度与拉伸恢复，避免力竭',
}

export const EQUIPMENT_LABELS: Record<EquipmentKey, string> = {
  bodyweight: '徒手自重',
  dumbbells: '哑铃',
  resistance_band: '弹力带',
  yoga_mat: '瑜伽垫',
}

export const CHRONIC_INJURY_LABELS: Record<ChronicInjuryKey, string> = {
  knee: '膝部旧伤 / 敏感',
  shoulder: '肩部旧伤 / 敏感',
  lower_back: '下背 / 腰部敏感',
}

export interface LongTermConstraintMeta {
  label: string
  shortLabel: string
  description: string
  badgeClass: string
}

export const LONG_TERM_CONSTRAINT_META: Record<StateConstraintKey, LongTermConstraintMeta> = {
  time_15min: {
    label: '15 分钟压缩',
    shortLabel: '15 分钟',
    description: '压缩总时长至 15 分钟内的高效率编排',
    badgeClass: 'border-linear-accent/45 bg-linear-accent/[0.12] text-indigo-200',
  },
  knee_discomfort: {
    label: '膝盖微痛保护',
    shortLabel: '护膝',
    description: '自动过滤深蹲、箭步蹲等高膝压动作并替换为低膝压方案',
    badgeClass: 'border-athletic-amber/35 bg-athletic-amber/[0.09] text-amber-200',
  },
  poor_sleep: {
    label: '睡眠不足降载',
    shortLabel: '恢复降载',
    description: '主动下调训练容量 20%–40% 避免过度疲劳',
    badgeClass: 'border-athletic-amber/35 bg-athletic-amber/[0.09] text-amber-200',
  },
  shoulder_discomfort: {
    label: '肩部不适保护',
    shortLabel: '护肩',
    description: '过滤推举、俯卧撑等高肩压动作，切换低肩压替代动作',
    badgeClass: 'border-athletic-cyan/35 bg-athletic-cyan/[0.08] text-cyan-200',
  },
  lower_back_tight: {
    label: '下背僵硬保护',
    shortLabel: '护腰背',
    description: '屏蔽高下背负荷动作，优先温和稳定与上肢动作',
    badgeClass: 'border-athletic-cyan/35 bg-athletic-cyan/[0.08] text-cyan-200',
  },
  no_equipment: {
    label: '纯徒手无器械',
    shortLabel: '纯徒手',
    description: '仅从纯自重动作中编排，过滤哑铃与弹力带动作',
    badgeClass: 'border-athletic-emerald/35 bg-athletic-emerald/[0.08] text-emerald-200',
  },
}

export function getLongTermConstraintMeta(key: StateConstraintKey): LongTermConstraintMeta {
  return LONG_TERM_CONSTRAINT_META[key]
}

export function formatLongTermConstraintLabel(key: StateConstraintKey): string {
  return LONG_TERM_CONSTRAINT_META[key].label
}

export interface GuideSourceMeta {
  label: string
  shortLabel: string
  description: string
  badgeClass: string
}

export const GUIDE_SOURCE_META: Record<GuideSourceType, GuideSourceMeta> = {
  xhs_ssr_live: {
    label: '实时 SSR 原文',
    shortLabel: 'SSR 实采',
    description: '标准 HTTP GET 解析公开笔记页 SSR 正文',
    badgeClass: 'border-athletic-emerald/35 bg-athletic-emerald/[0.08] text-emerald-200',
  },
  search_snippet: {
    label: '搜索摘要',
    shortLabel: '搜索摘要',
    description: '合规搜索 API 返回的公开摘要片段',
    badgeClass: 'border-athletic-cyan/35 bg-athletic-cyan/[0.08] text-cyan-200',
  },
  user_pasted: {
    label: '用户粘贴正文',
    shortLabel: '用户粘贴',
    description: '用户主动提供的小红书笔记链接或正文',
    badgeClass: 'border-linear-accent/45 bg-linear-accent/[0.12] text-indigo-200',
  },
  curated_fallback: {
    label: '精选攻略库兜底',
    shortLabel: '精选兜底',
    description: '内置结构化小红书风格精选攻略库（≥ 10 篇）',
    badgeClass: 'border-athletic-amber/35 bg-athletic-amber/[0.09] text-amber-200',
  },
}

export function getGuideSourceMeta(sourceType: GuideSourceType): GuideSourceMeta {
  return GUIDE_SOURCE_META[sourceType]
}

export interface PipelineStageStatusMeta {
  label: string
  badgeClass: string
  dotClass: string
}

export const PIPELINE_STAGE_STATUS_META: Record<PipelineStageStatus, PipelineStageStatusMeta> = {
  ok: {
    label: '成功',
    badgeClass: 'border-athletic-emerald/35 bg-athletic-emerald/[0.09] text-emerald-200',
    dotClass: 'bg-athletic-emerald',
  },
  degraded: {
    label: '降级兜底',
    badgeClass: 'border-athletic-amber/35 bg-athletic-amber/[0.09] text-amber-200',
    dotClass: 'bg-athletic-amber',
  },
  skipped: {
    label: '已跳过',
    badgeClass: 'border-tint/[0.09] bg-tint/[0.03] text-linear-muted',
    dotClass: 'bg-linear-subtle',
  },
}

export function getPipelineStageStatusMeta(status: PipelineStageStatus): PipelineStageStatusMeta {
  return PIPELINE_STAGE_STATUS_META[status]
}

export const PIPELINE_STAGE_INDEX_LABELS: Record<PipelineStageKey, string> = {
  discover: '阶段 1 · 攻略发现',
  ssr_parse: '阶段 2 · 公开页面解析',
  llm_synthesize: '阶段 3 · 大模型结构化提纯',
  align_guardrail: '阶段 4 · 动作对齐与安全护栏',
}

export function getPipelineStageStepLabel(stageKey: PipelineStageKey, fallbackLabel: string): string {
  return PIPELINE_STAGE_INDEX_LABELS[stageKey] ?? fallbackLabel
}

export function formatPipelineDuration(durationMs: number): string {
  if (!Number.isFinite(durationMs) || durationMs < 0) {
    return '0 ms'
  }
  if (durationMs < 1000) {
    return `${Math.round(durationMs)} ms`
  }
  return `${(durationMs / 1000).toFixed(2)} s`
}

export interface WeeklyDayActionMeta {
  label: string
  shortLabel: string
  description: string
  badgeClass: string
  cardClass: string
}

export const WEEKLY_DAY_ACTION_META: Record<WeeklyDayAction, WeeklyDayActionMeta> = {
  preserved_completed: {
    label: '已完成（自动保留）',
    shortLabel: '自动保留',
    description: '历史已完成训练日保持不变，采纳时不会覆盖',
    badgeClass: 'border-athletic-emerald/35 bg-athletic-emerald/[0.09] text-emerald-200',
    cardClass: 'border-athletic-emerald/25 bg-athletic-emerald/[0.04]',
  },
  updated: {
    label: '待更新',
    shortLabel: '待更新',
    description: '采纳后将按新方案覆盖该日课表',
    badgeClass: 'border-linear-accent/45 bg-linear-accent/[0.12] text-indigo-200',
    cardClass: 'border-linear-accent/35 bg-linear-accent/[0.05]',
  },
  unchanged: {
    label: '保持不变',
    shortLabel: '不变',
    description: '该日课表与新方案一致',
    badgeClass: 'border-tint/[0.09] bg-tint/[0.03] text-linear-muted',
    cardClass: 'border-tint/[0.06] bg-tint/[0.015]',
  },
}

export function getWeeklyDayActionMeta(action: WeeklyDayAction): WeeklyDayActionMeta {
  return WEEKLY_DAY_ACTION_META[action]
}

export interface GuardrailNoteBreakdown {
  historicalNotes: string[]
  structureNotes: string[]
  safetyNotes: string[]
}

const HISTORICAL_GUARDRAIL_MARKERS = ['已完成历史训练', '护栏已阻止改写并原样保留'] as const
const STRUCTURE_GUARDRAIL_MARKERS = ['可编辑训练日数', '单日时长已由护栏钳位', '含未收录动作'] as const

export function isHistoricalPreservationNote(note: string): boolean {
  return HISTORICAL_GUARDRAIL_MARKERS.some((marker) => note.includes(marker))
}

export function isStructureCalibrationNote(note: string): boolean {
  return STRUCTURE_GUARDRAIL_MARKERS.some((marker) => note.includes(marker))
}

/**
 * Separate informational completed-history preservation notes and structural
 * plan calibration from actual safety guardrail corrections (red-zone overload /
 * injury / equipment bans), so only real safety violations use warning-red UI.
 */
export function classifyGuardrailNotes(notes: readonly string[]): GuardrailNoteBreakdown {
  const historicalNotes: string[] = []
  const structureNotes: string[] = []
  const safetyNotes: string[] = []
  for (const note of notes) {
    if (isHistoricalPreservationNote(note)) {
      historicalNotes.push(note)
    } else if (isStructureCalibrationNote(note)) {
      structureNotes.push(note)
    } else {
      safetyNotes.push(note)
    }
  }
  return { historicalNotes, structureNotes, safetyNotes }
}

export interface WeeklyPlanSummary {
  totalDays: number
  trainingDays: number
  restDays: number
  totalDurationMin: number
  totalVolumeScore: number
  preservedDays: number
  updatedDays: number
  unchangedDays: number
  exerciseCount: number
}

export interface WeeklyPlanSummaryInput {
  after_week: ReadonlyArray<{
    status: PlanDayStatus
    exercises: ReadonlyArray<unknown>
    estimated_duration_min: number
    total_volume_score: number
  }>
  day_diffs: ReadonlyArray<{ day_action: WeeklyDayAction }>
  preserved_completed_days: number
}

/**
 * Derive weekly summary metrics from the generated after_week snapshot and
 * day diffs (pure frontend aggregation, no extra API contract fields).
 */
export function summarizeWeeklyPlanProposal(plan: WeeklyPlanSummaryInput): WeeklyPlanSummary {
  let trainingDays = 0
  let restDays = 0
  let totalDurationMin = 0
  let totalVolumeScore = 0
  let exerciseCount = 0

  for (const day of plan.after_week) {
    const isRest = day.status === 'rest' || day.exercises.length === 0
    if (isRest) {
      restDays += 1
    } else {
      trainingDays += 1
    }
    totalDurationMin += Number.isFinite(day.estimated_duration_min) ? day.estimated_duration_min : 0
    totalVolumeScore += Number.isFinite(day.total_volume_score) ? day.total_volume_score : 0
    exerciseCount += day.exercises.length
  }

  let updatedDays = 0
  let unchangedDays = 0
  for (const diff of plan.day_diffs) {
    if (diff.day_action === 'updated') {
      updatedDays += 1
    } else if (diff.day_action === 'unchanged') {
      unchangedDays += 1
    }
  }

  return {
    totalDays: plan.after_week.length,
    trainingDays,
    restDays,
    totalDurationMin: Math.round(totalDurationMin),
    totalVolumeScore: Math.round(totalVolumeScore * 10) / 10,
    preservedDays: plan.preserved_completed_days,
    updatedDays,
    unchangedDays,
    exerciseCount,
  }
}

// ---------------------------------------------------------------------------
// BMI computation & long-term protection constraint derivation
// ---------------------------------------------------------------------------

export function classifyBmiCategory(bmi: number): BmiCategory {
  if (bmi < 18.5) {
    return '偏瘦'
  }
  if (bmi < 24.0) {
    return '正常'
  }
  if (bmi < 28.0) {
    return '超重'
  }
  return '肥胖'
}

export interface BmiResult {
  value: number
  category: BmiCategory
}

export function computeBmi(heightCm: number, weightKg: number): BmiResult {
  if (!Number.isFinite(heightCm) || !Number.isFinite(weightKg) || heightCm <= 0 || weightKg <= 0) {
    return { value: 0, category: '偏瘦' }
  }
  const heightM = heightCm / 100
  const raw = weightKg / (heightM * heightM)
  const value = Math.round((raw + Number.EPSILON) * 10) / 10
  return { value, category: classifyBmiCategory(value) }
}

export function formatBmiValue(value: number): string {
  return Number.isFinite(value) ? value.toFixed(1) : '0.0'
}

export interface BmiCategoryStyle {
  badgeClass: string
  barClass: string
  textClass: string
  rangeLabel: string
  advice: string
}

export const BMI_CATEGORY_STYLES: Record<BmiCategory, BmiCategoryStyle> = {
  偏瘦: {
    badgeClass: 'border-athletic-cyan/35 bg-athletic-cyan/[0.08] text-cyan-200',
    barClass: 'bg-athletic-cyan',
    textClass: 'text-cyan-300',
    rangeLabel: '< 18.5',
    advice: '建议保证优质蛋白与总热量摄入，配合渐进力量训练增肌',
  },
  正常: {
    badgeClass: 'border-athletic-emerald/35 bg-athletic-emerald/[0.08] text-emerald-200',
    barClass: 'bg-athletic-emerald',
    textClass: 'text-emerald-300',
    rangeLabel: '18.5 – 23.9',
    advice: '体态区间健康，保持规律训练与均衡饮食即可',
  },
  超重: {
    badgeClass: 'border-athletic-amber/35 bg-athletic-amber/[0.09] text-amber-200',
    barClass: 'bg-athletic-amber',
    textClass: 'text-amber-300',
    rangeLabel: '24.0 – 27.9',
    advice: '建议提高日常活动量并控制精制碳水，采用中低强度循环训练',
  },
  肥胖: {
    badgeClass: 'border-athletic-crimson/35 bg-athletic-crimson/[0.09] text-rose-200',
    barClass: 'bg-athletic-crimson',
    textClass: 'text-rose-300',
    rangeLabel: '≥ 28.0',
    advice: '优先低冲击有氧与关节友好力量动作，循序渐进控制负荷',
  },
}

export function getBmiCategoryStyle(category: BmiCategory): BmiCategoryStyle {
  return BMI_CATEGORY_STYLES[category]
}

export function computeBmiMarkerPercent(bmi: number): number {
  // Visual scale spans BMI 14 .. 36 so the marker never hits extreme edges.
  const clamped = Math.max(14, Math.min(36, Number.isFinite(bmi) ? bmi : 14))
  return Math.round(((clamped - 14) / 22) * 100)
}

/**
 * Derive persistent long-term protection constraints from chronic injuries and
 * available equipment. Mirrors backend `derive_profile_constraints` ordering.
 */
export function deriveLongTermConstraints(
  chronicInjuries: readonly ChronicInjuryKey[],
  availableEquipment: readonly EquipmentKey[],
): StateConstraintKey[] {
  const injurySet = new Set(chronicInjuries)
  const equipmentSet = new Set(availableEquipment)
  const constraints: StateConstraintKey[] = []
  if (injurySet.has('knee')) {
    constraints.push('knee_discomfort')
  }
  if (injurySet.has('shoulder')) {
    constraints.push('shoulder_discomfort')
  }
  if (injurySet.has('lower_back')) {
    constraints.push('lower_back_tight')
  }
  if (!equipmentSet.has('dumbbells') && !equipmentSet.has('resistance_band')) {
    constraints.push('no_equipment')
  }
  return constraints
}

export const WEEKLY_CUSTOM_GOAL_MAX_LENGTH = 300

export interface ProfileEditableSnapshot {
  display_name: string
  avatar_data: string | null
  gender: ProfileGender
  age: number
  height_cm: number
  weight_kg: number
  fitness_level: FitnessLevel
  primary_goal: PrimaryGoal
  custom_goal_note: string | null
  weekly_training_days: number
  session_duration_min: number
  available_equipment: readonly EquipmentKey[]
  chronic_injuries: readonly ChronicInjuryKey[]
}

function sameOrderedStringArray(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item, idx) => item === b[idx])
}

/**
 * Compare the editable profile form snapshot against the persisted profile so
 * the /plan page can warn before generating a weekly plan with unsaved edits.
 */
export function isProfileDirty(
  persisted: ProfileEditableSnapshot,
  draft: ProfileEditableSnapshot,
): boolean {
  return (
    draft.display_name !== persisted.display_name ||
    (draft.avatar_data ?? null) !== (persisted.avatar_data ?? null) ||
    draft.gender !== persisted.gender ||
    draft.age !== persisted.age ||
    draft.height_cm !== persisted.height_cm ||
    draft.weight_kg !== persisted.weight_kg ||
    draft.fitness_level !== persisted.fitness_level ||
    draft.primary_goal !== persisted.primary_goal ||
    (draft.custom_goal_note ?? '') !== (persisted.custom_goal_note ?? '') ||
    draft.weekly_training_days !== persisted.weekly_training_days ||
    draft.session_duration_min !== persisted.session_duration_min ||
    !sameOrderedStringArray(draft.available_equipment, persisted.available_equipment) ||
    !sameOrderedStringArray(draft.chronic_injuries, persisted.chronic_injuries)
  )
}

/**
 * Weekly plan generator "temporary preference" input semantics:
 * - blank input -> null so backend auto-inherits the saved profile goal note;
 * - non-blank input -> merge with saved profile custom goal note as an add-on.
 */
export function buildWeeklyCustomGoalPayload(
  profileGoalNote: string | null | undefined,
  temporaryPreference: string,
): string | null {
  const extra = temporaryPreference.trim()
  if (!extra) {
    return null
  }
  const base = (profileGoalNote ?? '').trim()
  if (!base) {
    return extra
  }
  return `${base}；补充偏好：${extra}`
}

export function toggleEquipmentSelection(
  current: readonly EquipmentKey[],
  key: EquipmentKey,
): EquipmentKey[] {
  const nextSet = new Set(current)
  if (nextSet.has(key)) {
    if (nextSet.size > 1) {
      nextSet.delete(key)
    }
  } else {
    nextSet.add(key)
  }
  return EQUIPMENT_KEYS.filter((item) => nextSet.has(item))
}

export function toggleInjurySelection(
  current: readonly ChronicInjuryKey[],
  key: ChronicInjuryKey,
): ChronicInjuryKey[] {
  const nextSet = new Set(current)
  if (nextSet.has(key)) {
    nextSet.delete(key)
  } else {
    nextSet.add(key)
  }
  return CHRONIC_INJURY_KEYS.filter((item) => nextSet.has(item))
}

export function normalizeCustomGoalNote(raw: string): string | null {
  const trimmed = raw.trim()
  return trimmed.length > 0 ? trimmed : null
}

const PASTED_URL_EXTRACT_RE = /https?:\/\/[^\s\u0080-\uffff<>"']+/i

export function extractFirstHttpUrl(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) {
    return null
  }
  const match = PASTED_URL_EXTRACT_RE.exec(trimmed)
  if (!match) {
    return null
  }
  const url = match[0].replace(/[),.;!\]}]+$/, '')
  return url.length >= 10 ? url : null
}

/**
 * Normalize a pasted Xiaohongshu share text / URL input to a pure http(s) URL.
 * Empty input returns null; non-URL text is returned trimmed so validation can
 * surface a helpful error instead of silently dropping user input.
 */
export function normalizePastedNoteUrl(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) {
    return null
  }
  return extractFirstHttpUrl(trimmed) ?? trimmed
}

export function parsePastedNoteUrls(raw: string): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  const globalRegex = /https?:\/\/[^\s\u0080-\uffff<>"']+/gi
  let match: RegExpExecArray | null = globalRegex.exec(raw)
  while (match !== null) {
    const candidate = match[0].replace(/[),.;!\]}]+$/, '')
    if (candidate.length >= 10 && candidate.length <= 500 && !seen.has(candidate)) {
      seen.add(candidate)
      result.push(candidate)
      if (result.length >= 3) {
        break
      }
    }
    match = globalRegex.exec(raw)
  }
  return result
}

export function formatAvatarSizeKb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0.0 KB'
  }
  return `${(bytes / 1024).toFixed(1)} KB`
}

// Expose enumeration arrays for callers that render option lists in contract order.
export const PROFILE_GENDER_OPTIONS = PROFILE_GENDERS
export const FITNESS_LEVEL_OPTIONS = FITNESS_LEVELS
export const PRIMARY_GOAL_OPTIONS = PRIMARY_GOALS
export const EQUIPMENT_OPTIONS = EQUIPMENT_KEYS
export const CHRONIC_INJURY_OPTIONS = CHRONIC_INJURY_KEYS
export const BMI_CATEGORY_OPTIONS = BMI_CATEGORIES
export const GUIDE_SOURCE_OPTIONS = GUIDE_SOURCE_TYPES
export const PIPELINE_STAGE_STATUS_OPTIONS = PIPELINE_STAGE_STATUSES
export const WEEKLY_DAY_ACTION_OPTIONS = WEEKLY_DAY_ACTIONS
