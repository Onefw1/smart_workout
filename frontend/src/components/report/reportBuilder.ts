// Pure TypeScript view-model builders for the FR-15 A4 printable reports.
// Zero DOM / BOM / Vue / Pinia dependencies: every function here runs in the
// Vitest pure Node environment and only transforms API DTOs into printable,
// already-formatted Chinese view models.

import type { EChartsOption } from 'echarts'
import {
  buildDualTrackTrendChartOption,
  formatAuditTimestamp,
} from '@/components/analyticsFormatters'
import {
  MUSCLE_NAME_MAP,
  formatConstraintLabel,
  formatExercisePrescription,
  formatSignedDelta,
  getPlanStatusLabel,
} from '@/components/dashboardFormatters'
import {
  PRIMARY_GOAL_LABELS,
  formatLongTermConstraintLabel,
} from '@/components/profileFormatters'
import {
  buildRepTimelineChartOption,
  formatAngleUnit,
  formatDurationMs,
  formatErrorCodeLabel,
  formatInflectionReasonLabel,
  formatRpeCalibrationSummary,
  formatSignedDeviation,
  getRpeTierLabel,
} from '@/components/reviewFormatters'
import {
  MUSCLE_GROUP_KEYS,
  type AnalyticsTrendsResponse,
  type AuditLogItem,
  type BmiCategory,
  type DashboardOverviewResponse,
  type FatigueHeatmapResponse,
  type FatigueLevel,
  type InputSource,
  type MuscleFatigueItem,
  type MuscleGroupKey,
  type PersonaKey,
  type PlanDayStatus,
  type ReadinessLevel,
  type RepMetricDetail,
  type RiskAlert,
  type RiskAlertType,
  type SessionReviewDetail,
  type UserProfileResponse,
  type WeeklyPlanResponse,
} from '@/services/types'

export type ReportTone = 'neutral' | 'ok' | 'warn' | 'danger'

export const REPORT_SAFETY_DISCLAIMER =
  '本报告基于端侧视觉姿态估计与主观自评数据自动生成，仅作动作质量与训练负荷参考，不构成医疗诊断或康复处方；如训练中出现疼痛、眩晕、胸闷等不适，请立即停止并咨询专业医师。'

const PERSONA_LABELS: Record<PersonaKey, string> = {
  normal_trainee: '正常训练者',
  overtrained_alert: '连续过劳预警者',
}

const INPUT_SOURCE_LABELS: Record<InputSource, string> = {
  camera: '实时摄像头',
  sandbox_video: '预录测试视频流',
}

const FATIGUE_LEVEL_LABELS: Record<FatigueLevel, string> = {
  green: '低疲劳 · 绿区',
  amber: '中疲劳 · 琥珀区',
  red: '高疲劳 · 红区',
}

const FATIGUE_LEVEL_TONES: Record<FatigueLevel, ReportTone> = {
  green: 'ok',
  amber: 'warn',
  red: 'danger',
}

const READINESS_LEVEL_LABELS: Record<ReadinessLevel, string> = {
  optimal: '状态极佳',
  moderate: '适度疲劳',
  overtrained: '过劳预警',
}

const READINESS_LEVEL_TONES: Record<ReadinessLevel, ReportTone> = {
  optimal: 'ok',
  moderate: 'warn',
  overtrained: 'danger',
}

const BMI_CATEGORY_TONES: Record<BmiCategory, ReportTone> = {
  偏瘦: 'warn',
  正常: 'ok',
  超重: 'warn',
  肥胖: 'danger',
}

const SESSION_CHART_CAPTION =
  '左轴为单次动作质量分（0–100），右轴为单次发力耗时（秒）；珊瑚红色数据点表示代偿异常或力竭拐点。'

const ANALYTICS_CHART_CAPTION =
  '实线为近 4 周历史实测，虚线为未来 2 周确定性外推预测；分界线左侧为实测区，右侧为预测区。'

const HEALTHY_CYCLE_BANNER_PREFIX =
  '近 4 周保持良性渐进超负荷节奏，未触发平台期或连续过劳风险预警'

const AUDIT_EMPTY_TEXT = '最近暂无已采纳的智能调优审计记录。'

const PROFILE_MISSING_NOTE =
  '当前角色尚未完善个人画像，基础体征、训练目标与长期保护约束暂缺。'

export function getPersonaLabel(key: PersonaKey): string {
  return PERSONA_LABELS[key] ?? key
}

export function formatReportTimestamp(input: Date | string): string {
  const date = typeof input === 'string' ? new Date(input) : input
  if (Number.isNaN(date.getTime())) {
    return typeof input === 'string' ? input : ''
  }
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

// ---------------------------------------------------------------------------
// Single-session biomechanical review report
// ---------------------------------------------------------------------------

export interface ReportKeyValueRow {
  label: string
  value: string
  tone?: ReportTone
}

export interface ReportErrorItem {
  code: string
  label: string
  count: number
}

export interface ReportDeviationRow {
  jointName: string
  measured: string
  targetRange: string
  deviation: string
  isError: boolean
}

export interface SessionAnomalyExplanation {
  label: string
  cause: string
  cue: string
}

export interface SessionAnomalyItem {
  repIndex: number
  repLabel: string
  qualityScoreText: string
  durationText: string
  isInflectionPoint: boolean
  snapshotSrc: string
  errorLabels: string[]
  explanations: SessionAnomalyExplanation[]
  deviations: ReportDeviationRow[]
}

export interface SessionReportModel {
  kind: 'session'
  documentTitle: string
  generatedAtLabel: string
  personaLabel: string
  sessionIdLabel: string
  inputSourceLabel: string
  summaryRows: ReportKeyValueRow[]
  chartOption: EChartsOption
  chartCaption: string
  weaknessSummary: string
  nextSetAdvice: string
  errorItems: ReportErrorItem[]
  hasErrors: boolean
  cleanSession: boolean
  anomalyCount: number
  anomalyItems: SessionAnomalyItem[]
  anomalyOverflowCount: number
  anomalyNote: string
  disclaimer: string
}

export interface BuildSessionReportOptions {
  personaKey?: PersonaKey
  generatedAt?: Date | string
}

function getScoreTone(score: number): ReportTone {
  if (score >= 85) {
    return 'ok'
  }
  if (score >= 70) {
    return 'warn'
  }
  return 'danger'
}

function buildSessionAnomalyItem(rep: RepMetricDetail): SessionAnomalyItem {
  const uniqueLabels = Array.from(new Set(rep.error_codes.map((code) => formatErrorCodeLabel(code))))
  const explanations: SessionAnomalyExplanation[] = rep.error_explanations.map((exp) => ({
    label: exp.label,
    cause: exp.biomechanics_cause,
    cue: exp.correction_cue,
  }))
  const errorLabels =
    uniqueLabels.length > 0
      ? uniqueLabels
      : explanations.map((exp) => exp.label)

  return {
    repIndex: rep.rep_index,
    repLabel: `第 ${rep.rep_index} 次动作`,
    qualityScoreText: `${rep.quality_score.toFixed(1)} 分`,
    durationText: `${rep.duration_sec.toFixed(2)}s`,
    isInflectionPoint: rep.is_inflection_point,
    snapshotSrc: rep.snapshot_data_url ?? rep.snapshot_path ?? '',
    errorLabels,
    explanations,
    deviations: rep.angle_deviations.map((dev) => ({
      jointName: dev.joint_name,
      measured: formatAngleUnit(dev.measured_deg, dev.unit),
      targetRange: dev.target_range,
      deviation: formatSignedDeviation(dev.delta_deg, dev.unit),
      isError: dev.is_error,
    })),
  }
}

export function buildSessionReportModel(
  detail: SessionReviewDetail,
  options: BuildSessionReportOptions = {},
): SessionReportModel {
  const personaKey = options.personaKey ?? detail.persona_key
  const generatedAt = options.generatedAt ?? new Date()

  const rpeSummary = formatRpeCalibrationSummary(
    detail.rpe_score,
    detail.rpe_calibration_factor,
  )
  const rpeValue =
    detail.rpe_score === null
      ? rpeSummary
      : `${rpeSummary}（${getRpeTierLabel(detail.rpe_score)}）`
  const rpeTone: ReportTone =
    detail.rpe_score !== null && detail.rpe_score >= 9 && detail.overall_score < 80
      ? 'danger'
      : 'neutral'

  const hasInflection = detail.inflection_rep_index !== null
  const inflectionValue = hasInflection
    ? `${detail.inflection_message}（${formatInflectionReasonLabel(detail.inflection_reason)}）`
    : detail.inflection_message

  const summaryRows: ReportKeyValueRow[] = [
    { label: '动作名称', value: detail.exercise_name, tone: 'neutral' },
    {
      label: '综合评分',
      value: `${detail.overall_score.toFixed(1)} 分 / 100（前 3 次基准 ${detail.baseline_score.toFixed(1)} 分）`,
      tone: getScoreTone(detail.overall_score),
    },
    { label: '有效次数', value: `${detail.valid_reps} 次`, tone: 'neutral' },
    { label: '总耗时', value: formatDurationMs(detail.total_duration_ms), tone: 'neutral' },
    { label: 'RPE 校准倍率', value: rpeValue, tone: rpeTone },
    {
      label: '力竭拐点结论',
      value: inflectionValue,
      tone: hasInflection ? 'danger' : 'ok',
    },
  ]

  const errorItems: ReportErrorItem[] = Object.entries(detail.error_summary)
    .map(([code, count]) => ({
      code,
      label: formatErrorCodeLabel(code),
      count,
    }))
    .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code))

  const anomalousReps = detail.reps.filter((rep) => rep.is_anomalous)
  const anomalousWithSnapshot = anomalousReps.filter((rep) =>
    Boolean(rep.snapshot_data_url || rep.snapshot_path),
  )
  const listedReps = anomalousWithSnapshot.slice(0, 5)
  const anomalyItems = listedReps.map(buildSessionAnomalyItem)
  const anomalyOverflowCount = Math.max(0, anomalousWithSnapshot.length - anomalyItems.length)
  const cleanSession = anomalousReps.length === 0

  let anomalyNote = ''
  if (cleanSession) {
    anomalyNote = '全程姿态达标：本组全部动作均符合生物力学标准，未检出代偿错误与异常抓拍。'
  } else if (anomalyItems.length === 0) {
    anomalyNote = `本组检出 ${anomalousReps.length} 次代偿异常，但这几次动作未保留静态抓拍图（超出单组抓拍配额或历史记录未存图），请结合错误频次明细与复盘页角度数据查看。`
  } else {
    const withoutSnapshot = anomalousReps.length - anomalousWithSnapshot.length
    const noteParts: string[] = []
    if (withoutSnapshot > 0) {
      noteParts.push(`另有 ${withoutSnapshot} 次异常动作未保留抓拍图。`)
    }
    if (anomalyOverflowCount > 0) {
      noteParts.push(`超出单组 5 张抓拍配额，仅展示前 ${anomalyItems.length} 张抓拍。`)
    }
    anomalyNote = noteParts.join('')
  }

  return {
    kind: 'session',
    documentTitle: '单次动作生物力学复盘报告',
    generatedAtLabel: formatReportTimestamp(generatedAt),
    personaLabel: getPersonaLabel(personaKey),
    sessionIdLabel: `#${detail.session_id}`,
    inputSourceLabel: INPUT_SOURCE_LABELS[detail.input_source] ?? detail.input_source,
    summaryRows,
    chartOption: buildRepTimelineChartOption(detail, null, 'light'),
    chartCaption: SESSION_CHART_CAPTION,
    weaknessSummary: detail.weakness_summary,
    nextSetAdvice: detail.next_set_advice,
    errorItems,
    hasErrors: errorItems.length > 0,
    cleanSession,
    anomalyCount: anomalousReps.length,
    anomalyItems,
    anomalyOverflowCount,
    anomalyNote,
    disclaimer: REPORT_SAFETY_DISCLAIMER,
  }
}

// ---------------------------------------------------------------------------
// Cycle training assessment & prescription report
// ---------------------------------------------------------------------------

export interface AnalyticsAlertItem {
  alertType: RiskAlertType
  badgeLabel: string
  title: string
  message: string
  recommendation: string
  tone: ReportTone
  acwrText: string
}

export interface MuscleFatigueRow {
  muscleKey: string
  displayName: string
  fatigueText: string
  levelLabel: string
  tone: ReportTone
  hoursToGreenText: string
  stimulusSource: string
}

export interface WeeklyPlanExerciseRow {
  name: string
  prescription: string
}

export interface WeeklyPlanRow {
  planDate: string
  dayLabel: string
  statusLabel: string
  statusTone: ReportTone
  title: string
  focusText: string
  exercises: WeeklyPlanExerciseRow[]
  durationText: string
  volumeText: string
}

export interface AuditSummaryRow {
  revisionIdLabel: string
  adoptedAtLabel: string
  planDate: string
  sourceLabel: string
  constraintsText: string
  deltaText: string
  explanation: string
}

export interface AnalyticsReportModel {
  kind: 'analytics'
  documentTitle: string
  generatedAtLabel: string
  personaLabel: string
  profileRows: ReportKeyValueRow[]
  profileMissing: boolean
  profileMissingNote: string
  customGoalNote: string | null
  readinessScoreText: string
  readinessLabel: string
  readinessTone: ReportTone
  acwrText: string
  acwrStatusLabel: string
  acwrTone: ReportTone
  qualityDeltaText: string
  qualityDeltaLabel: string
  qualityDeltaTone: ReportTone
  lowReadinessText: string
  lowReadinessTone: ReportTone
  alerts: AnalyticsAlertItem[]
  healthyBannerText: string
  muscleRows: MuscleFatigueRow[]
  redMuscleCount: number
  chartOption: EChartsOption
  chartCaption: string
  weeklyRows: WeeklyPlanRow[]
  auditRows: AuditSummaryRow[]
  auditEmptyText: string
  disclaimer: string
}

export interface AnalyticsReportInput {
  personaKey: PersonaKey
  profile: UserProfileResponse | null
  overview: DashboardOverviewResponse
  heatmap: FatigueHeatmapResponse
  trends: AnalyticsTrendsResponse
  weeklyPlan: WeeklyPlanResponse
  auditLogs: readonly AuditLogItem[]
  generatedAt?: Date | string
}

export type PrintableReportModel = SessionReportModel | AnalyticsReportModel

export function buildReportFileName(model: PrintableReportModel): string {
  const stamp = model.generatedAtLabel.replace(/[^0-9]/g, '').slice(0, 12)
  return `${model.documentTitle}_${stamp || 'report'}.pdf`
}

function getPlanDayTone(status: PlanDayStatus): ReportTone {
  if (status === 'completed') {
    return 'ok'
  }
  if (status === 'adjusted' || status === 'scheduled_today') {
    return 'neutral'
  }
  return 'neutral'
}

function buildProfileRows(profile: UserProfileResponse | null): ReportKeyValueRow[] {
  if (!profile) {
    return [
      { label: '身高', value: '未填写', tone: 'neutral' },
      { label: '体重', value: '未填写', tone: 'neutral' },
      { label: 'BMI', value: '未填写', tone: 'neutral' },
      { label: '训练目标', value: '未设置', tone: 'neutral' },
      { label: '长期保护约束', value: '未设置', tone: 'neutral' },
    ]
  }

  const constraintText =
    profile.derived_constraints.length > 0
      ? profile.derived_constraints.map((key) => formatLongTermConstraintLabel(key)).join('、')
      : '无额外长期约束'

  return [
    { label: '身高', value: `${profile.height_cm} cm`, tone: 'neutral' },
    { label: '体重', value: `${profile.weight_kg} kg`, tone: 'neutral' },
    {
      label: 'BMI',
      value: `${profile.bmi.toFixed(1)}（${profile.bmi_category}）`,
      tone: BMI_CATEGORY_TONES[profile.bmi_category] ?? 'neutral',
    },
    {
      label: '训练目标',
      value: PRIMARY_GOAL_LABELS[profile.primary_goal] ?? profile.primary_goal,
      tone: 'neutral',
    },
    { label: '长期保护约束', value: constraintText, tone: 'neutral' },
  ]
}

function mergeRiskAlerts(
  overview: DashboardOverviewResponse,
  trends: AnalyticsTrendsResponse,
): RiskAlert[] {
  const seen = new Set<RiskAlertType>()
  const merged: RiskAlert[] = []
  for (const alert of [...overview.active_risk_alerts, ...trends.risk_alerts]) {
    if (!seen.has(alert.alert_type)) {
      seen.add(alert.alert_type)
      merged.push(alert)
    }
  }
  const rank = (alert: RiskAlert): number =>
    alert.alert_type === 'overtraining' || alert.severity === 'critical' ? 0 : 1
  return merged.sort((a, b) => rank(a) - rank(b))
}

function orderMuscles(muscles: readonly MuscleFatigueItem[]): MuscleFatigueItem[] {
  const byKey = new Map<MuscleGroupKey, MuscleFatigueItem>()
  for (const item of muscles) {
    byKey.set(item.muscle_key, item)
  }
  const knownKeys = new Set<MuscleGroupKey>(MUSCLE_GROUP_KEYS)
  const ordered: MuscleFatigueItem[] = []
  for (const key of MUSCLE_GROUP_KEYS) {
    const item = byKey.get(key)
    if (item) {
      ordered.push(item)
    }
  }
  for (const item of muscles) {
    if (!knownKeys.has(item.muscle_key)) {
      ordered.push(item)
    }
  }
  return ordered
}

export function buildAnalyticsReportModel(input: AnalyticsReportInput): AnalyticsReportModel {
  const { profile, overview, heatmap, trends, weeklyPlan, personaKey } = input
  const generatedAt = input.generatedAt ?? new Date()
  const profileMissing = profile === null
  const customGoalNote = profile?.custom_goal_note?.trim() || null

  const readinessTone = READINESS_LEVEL_TONES[overview.readiness_level] ?? 'neutral'
  const readinessLabel =
    overview.readiness_label?.trim() ||
    READINESS_LEVEL_LABELS[overview.readiness_level] ||
    overview.readiness_label

  const acwr = trends.acwr_7d_28d
  const acwrHigh = acwr > 1.35
  const acwrStatusLabel = acwrHigh ? '高于 1.35 阈值' : '安全区间'
  const acwrTone: ReportTone = acwrHigh ? 'danger' : 'ok'

  const qualityDelta = trends.quality_score_2w_delta
  const qualityDeltaTone: ReportTone =
    qualityDelta <= -8 ? 'danger' : qualityDelta >= 0 ? 'ok' : 'warn'
  const qualityDeltaLabel =
    qualityDelta <= -8 ? '显著下滑' : qualityDelta >= 0 ? '稳步提升' : '轻度波动'
  const qualityDeltaText = `${qualityDelta >= 0 ? '+' : ''}${qualityDelta.toFixed(1)} 分`

  const lowReadinessDays = trends.consecutive_low_readiness_days
  const lowReadinessTone: ReportTone = lowReadinessDays >= 3 ? 'danger' : 'neutral'

  const alerts: AnalyticsAlertItem[] = mergeRiskAlerts(overview, trends).map((alert) => {
    const isOvertraining = alert.alert_type === 'overtraining'
    const tone: ReportTone =
      isOvertraining || alert.severity === 'critical' ? 'danger' : 'warn'
    return {
      alertType: alert.alert_type,
      badgeLabel: isOvertraining ? '过劳高危预警' : '平台期提示',
      title: alert.title,
      message: alert.message,
      recommendation: alert.recommendation,
      tone,
      acwrText: `ACWR ${acwr.toFixed(2)}`,
    }
  })

  const healthyBannerText = `${HEALTHY_CYCLE_BANNER_PREFIX}（ACWR ${acwr.toFixed(2)}）。`

  const muscleRows: MuscleFatigueRow[] = orderMuscles(heatmap.muscles).map((item) => ({
    muscleKey: item.muscle_key,
    displayName: item.display_name || MUSCLE_NAME_MAP[item.muscle_key] || item.muscle_key,
    fatigueText: item.fatigue_score.toFixed(1),
    levelLabel: FATIGUE_LEVEL_LABELS[item.level] ?? item.level_label,
    tone: FATIGUE_LEVEL_TONES[item.level] ?? 'neutral',
    hoursToGreenText:
      item.hours_to_green > 0
        ? `${item.hours_to_green.toFixed(1)} 小时`
        : '已恢复（0 小时）',
    stimulusSource: item.last_stimulus_source ?? '近 72 小时内暂无直接训练刺激记录',
  }))
  const redMuscleCount = heatmap.muscles.filter((item) => item.level === 'red').length

  const weeklyRows: WeeklyPlanRow[] = weeklyPlan.days.map((day) => ({
    planDate: day.plan_date,
    dayLabel: day.day_label,
    statusLabel: getPlanStatusLabel(day.status),
    statusTone: getPlanDayTone(day.status),
    title: day.title,
    focusText:
      day.status === 'rest' || day.target_muscles.length === 0
        ? '完全休息'
        : day.target_muscles.map((muscle) => MUSCLE_NAME_MAP[muscle] ?? muscle).join('、'),
    exercises: day.exercises.map((ex) => ({
      name: ex.name,
      prescription: formatExercisePrescription(ex),
    })),
    durationText: `${day.estimated_duration_min} 分钟`,
    volumeText: `负荷 ${day.total_volume_score.toFixed(1)}`,
  }))

  const auditRows: AuditSummaryRow[] = [...input.auditLogs]
    .sort((a, b) => b.adopted_at.localeCompare(a.adopted_at))
    .slice(0, 5)
    .map((item) => ({
      revisionIdLabel: `#${item.revision_id}`,
      adoptedAtLabel: formatAuditTimestamp(item.adopted_at),
      planDate: item.plan_date,
      sourceLabel: `${item.orchestration_source === 'llm' ? '大模型编排' : '规则引擎兜底'}${
        item.guardrail_triggered ? ' · 安全护栏介入' : ''
      }`,
      constraintsText:
        item.constraints.length > 0
          ? item.constraints.map((key) => formatConstraintLabel(key)).join('、')
          : '无临时状态约束',
      deltaText: `时长 ${formatSignedDelta(item.duration_delta_min, ' 分钟')} · 容量 ${formatSignedDelta(item.volume_delta_pct, '%')}`,
      explanation: item.explanation,
    }))

  const personaLabel =
    profile?.display_name?.trim() || getPersonaLabel(personaKey)

  return {
    kind: 'analytics',
    documentTitle: '周期训练评估与处方报告',
    generatedAtLabel: formatReportTimestamp(generatedAt),
    personaLabel,
    profileRows: buildProfileRows(profile),
    profileMissing,
    profileMissingNote: profileMissing ? PROFILE_MISSING_NOTE : '',
    customGoalNote,
    readinessScoreText: overview.readiness_score.toFixed(1),
    readinessLabel,
    readinessTone,
    acwrText: acwr.toFixed(2),
    acwrStatusLabel,
    acwrTone,
    qualityDeltaText,
    qualityDeltaLabel,
    qualityDeltaTone,
    lowReadinessText: `${lowReadinessDays} 天`,
    lowReadinessTone,
    alerts,
    healthyBannerText,
    muscleRows,
    redMuscleCount,
    chartOption: buildDualTrackTrendChartOption(trends, 'combined', 'light'),
    chartCaption: ANALYTICS_CHART_CAPTION,
    weeklyRows,
    auditRows,
    auditEmptyText: AUDIT_EMPTY_TEXT,
    disclaimer: REPORT_SAFETY_DISCLAIMER,
  }
}
