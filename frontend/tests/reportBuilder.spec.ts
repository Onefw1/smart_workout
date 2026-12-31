import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  REPORT_SAFETY_DISCLAIMER,
  buildAnalyticsReportModel,
  buildReportFileName,
  buildSessionReportModel,
  formatReportTimestamp,
  getPersonaLabel,
  type AnalyticsReportInput,
} from '@/components/report/reportBuilder'
import {
  MUSCLE_GROUP_KEYS,
  type AnalyticsTrendsResponse,
  type AuditLogItem,
  type DashboardOverviewResponse,
  type FatigueHeatmapResponse,
  type FatigueLevel,
  type MuscleFatigueItem,
  type MuscleGroupKey,
  type PersonaProfile,
  type PlanExerciseItem,
  type RepMetricDetail,
  type SessionReviewDetail,
  type UserProfileResponse,
  type WeeklyPlanResponse,
  type WorkoutPlanDay,
} from '@/services/types'

// ---------------------------------------------------------------------------
// Session report fixtures
// ---------------------------------------------------------------------------

function makeRep(rep_index: number, overrides: Partial<RepMetricDetail> = {}): RepMetricDetail {
  return {
    rep_index,
    quality_score: 91,
    duration_ms: 2000,
    duration_sec: 2.0,
    eccentric_ms: 920,
    min_primary_angle_deg: 89,
    max_trunk_lean_deg: 25,
    min_body_line_angle_deg: null,
    min_knee_ankle_ratio: 0.94,
    error_codes: [],
    error_explanations: [],
    angle_deviations: [],
    is_anomalous: false,
    is_inflection_point: false,
    has_snapshot: false,
    snapshot_data_url: null,
    snapshot_path: null,
    snapshot_size_bytes: null,
    ...overrides,
  }
}

function makeAnomalousRep(rep_index: number, withSnapshot: boolean): RepMetricDetail {
  return makeRep(rep_index, {
    quality_score: 70,
    duration_ms: 2900,
    duration_sec: 2.9,
    min_primary_angle_deg: 118,
    error_codes: ['SQUAT_INSUFFICIENT_DEPTH'],
    is_anomalous: true,
    has_snapshot: withSnapshot,
    snapshot_data_url: withSnapshot ? `data:image/jpeg;base64,REP${rep_index}` : null,
    snapshot_path: null,
    snapshot_size_bytes: withSnapshot ? 1024 : null,
  })
}

function makeSessionDetail(overrides: Partial<SessionReviewDetail> = {}): SessionReviewDetail {
  const reps = overrides.reps ?? [makeRep(1), makeRep(2), makeRep(3)]
  return {
    session_id: 10,
    persona_key: 'normal_trainee',
    workout_plan_id: 1,
    exercise_code: 'squat',
    exercise_name: '自重深蹲',
    input_source: 'sandbox_video',
    started_at: '2026-12-30T09:00:00',
    ended_at: '2026-12-30T09:01:00',
    total_duration_ms: 20000,
    valid_reps: reps.length,
    overall_score: 88,
    baseline_score: 90,
    baseline_duration_ms: 2000,
    inflection_rep_index: null,
    inflection_reason: null,
    inflection_message: '全程动作稳定，未出现明显力竭拐点',
    session_load_score: 25,
    rpe_score: null,
    rpe_calibration_factor: 1.0,
    error_summary: {},
    weakness_summary: '整体动作结构稳定。',
    next_set_advice: '保持核心收紧并控制离心节奏。',
    reps,
    has_recording: false,
    recording_mime_type: null,
    recording_size_bytes: null,
    recording_duration_ms: null,
    ...overrides,
  }
}

function makeInflectionDetail(): SessionReviewDetail {
  const anomalousRep = makeRep(2, {
    quality_score: 70,
    duration_ms: 2900,
    duration_sec: 2.9,
    min_primary_angle_deg: 118,
    min_knee_ankle_ratio: 0.85,
    error_codes: ['SQUAT_INSUFFICIENT_DEPTH'],
    error_explanations: [
      {
        error_code: 'SQUAT_INSUFFICIENT_DEPTH',
        label: '下蹲深度不足',
        biomechanics_cause: '下蹲最低点膝关节未达到目标屈曲深度。',
        correction_cue: '下蹲再深一点，让大腿接近平行地面。',
      },
    ],
    angle_deviations: [
      {
        metric_key: 'min_knee_angle',
        joint_name: '最小膝角',
        measured_deg: 118,
        target_range: '≤ 105°',
        delta_deg: 13,
        unit: 'deg',
        is_error: true,
      },
    ],
    is_anomalous: true,
    is_inflection_point: true,
    has_snapshot: true,
    snapshot_data_url: 'data:image/jpeg;base64,AAAA',
    snapshot_size_bytes: 1024,
  })
  const trailingAnomalous = makeRep(3, {
    quality_score: 67,
    duration_ms: 3000,
    duration_sec: 3.0,
    min_primary_angle_deg: 122,
    error_codes: ['SQUAT_INSUFFICIENT_DEPTH'],
    is_anomalous: true,
    has_snapshot: false,
  })
  return makeSessionDetail({
    persona_key: 'overtrained_alert',
    overall_score: 76,
    baseline_score: 90,
    inflection_rep_index: 2,
    inflection_reason: 'consecutive_score_drop',
    inflection_message: '力竭拐点 Rep #2',
    rpe_score: 9,
    rpe_calibration_factor: 1.18,
    error_summary: { SQUAT_INSUFFICIENT_DEPTH: 2 },
    reps: [makeRep(1), anomalousRep, trailingAnomalous],
  })
}

// ---------------------------------------------------------------------------
// Analytics report fixtures
// ---------------------------------------------------------------------------

const MUSCLE_DISPLAY: Record<MuscleGroupKey, string> = {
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

const FRONT_MUSCLES: ReadonlyArray<MuscleGroupKey> = ['chest', 'shoulders', 'abs', 'quads']

function makeMuscle(
  muscle_key: MuscleGroupKey,
  fatigue_score: number,
  level: FatigueLevel,
  overrides: Partial<MuscleFatigueItem> = {},
): MuscleFatigueItem {
  return {
    muscle_key,
    display_name: MUSCLE_DISPLAY[muscle_key],
    view_side: FRONT_MUSCLES.includes(muscle_key) ? 'front' : 'back',
    fatigue_score,
    fatigue_delta: 0,
    level,
    level_label: level === 'green' ? '低疲劳' : level === 'amber' ? '中疲劳' : '高疲劳',
    hours_to_green: level === 'green' ? 0 : level === 'amber' ? 8.5 : 12.5,
    effective_load_72h: fatigue_score > 0 ? fatigue_score + 5 : 0,
    last_stimulus_source: fatigue_score > 0 ? '自重深蹲' : null,
    last_stimulus_at: fatigue_score > 0 ? '2026-12-30T06:00:00Z' : null,
    ...overrides,
  }
}

function makeHeatmap(alert: boolean): FatigueHeatmapResponse {
  const muscles: MuscleFatigueItem[] = alert
    ? [
        makeMuscle('chest', 28, 'green'),
        makeMuscle('shoulders', 46, 'amber'),
        makeMuscle('abs', 58, 'amber'),
        makeMuscle('quads', 82, 'red'),
        makeMuscle('upper_back', 22, 'green'),
        makeMuscle('triceps', 18, 'green'),
        makeMuscle('lower_back', 74, 'red'),
        makeMuscle('glutes', 78, 'red'),
        makeMuscle('hamstrings', 52, 'amber'),
        makeMuscle('calves', 30, 'green'),
      ]
    : [
        makeMuscle('chest', 20, 'green'),
        makeMuscle('shoulders', 18, 'green'),
        makeMuscle('abs', 45, 'amber', { last_stimulus_source: null, last_stimulus_at: null }),
        makeMuscle('quads', 22, 'green'),
        makeMuscle('upper_back', 15, 'green'),
        makeMuscle('triceps', 12, 'green'),
        makeMuscle('lower_back', 35, 'green'),
        makeMuscle('glutes', 30, 'green'),
        makeMuscle('hamstrings', 28, 'green'),
        makeMuscle('calves', 25, 'green'),
      ]

  return {
    persona_key: alert ? 'overtrained_alert' : 'normal_trainee',
    calculated_at: '2026-12-30T10:00:00Z',
    window_hours: 72,
    readiness_score: alert ? 42 : 85,
    readiness_level: alert ? 'overtrained' : 'optimal',
    offset_hours: 0,
    preview_today_plan: false,
    preview_applied: false,
    simulated_readiness_score: alert ? 42 : 85,
    simulated_readiness_level: alert ? 'overtrained' : 'optimal',
    simulated_readiness_label: alert ? '过劳预警' : '状态极佳',
    readiness_delta: 0,
    muscles,
  }
}

function makePlanExercise(
  exercise_code: PlanExerciseItem['exercise_code'],
  name: string,
  sets: number,
  reps: number,
): PlanExerciseItem {
  return {
    exercise_code,
    name,
    sets,
    reps,
    duration_sec: 0,
    estimated_min: 4,
    volume_score: 18,
    knee_load: 'moderate',
    vision_supported: true,
    primary_muscles: ['quads'],
    secondary_muscles: ['glutes'],
  }
}

function makePlanDay(
  plan_id: number,
  plan_date: string,
  day_of_week: number,
  day_label: string,
  status: WorkoutPlanDay['status'],
  title: string,
  exercises: PlanExerciseItem[],
): WorkoutPlanDay {
  return {
    plan_id,
    plan_date,
    day_of_week,
    day_label,
    title,
    status,
    estimated_duration_min: exercises.length > 0 ? 20 : 0,
    total_volume_score: exercises.length > 0 ? 42.5 : 0,
    target_muscles: exercises.length > 0 ? ['quads', 'glutes'] : [],
    exercises,
    can_launch_trainer: status === 'scheduled_today',
    default_vision_exercise: status === 'scheduled_today' ? 'squat' : null,
  }
}

function makeOverview(alert: boolean): DashboardOverviewResponse {
  const persona: PersonaProfile = {
    persona_key: alert ? 'overtrained_alert' : 'normal_trainee',
    display_name: alert ? '连续过劳预警者' : '正常训练者',
    description: '演示沙盒测试角色',
    fitness_level: alert ? 'intermediate' : 'beginner',
    is_active: true,
    readiness_score: alert ? 42 : 85,
    readiness_level: alert ? 'overtrained' : 'optimal',
    red_muscle_count: alert ? 3 : 0,
  }
  return {
    persona,
    calculated_at: '2026-12-30T10:00:00Z',
    readiness_score: alert ? 42 : 85,
    readiness_level: alert ? 'overtrained' : 'optimal',
    readiness_label: alert ? '过劳预警' : '状态极佳',
    recommended_focus: alert ? '低负荷恢复与动态拉伸' : '下肢力量与核心稳定',
    load_72h_summary: {
      total_effective_load: alert ? 320 : 140,
      sessions_count_72h: 3,
      green_muscle_count: alert ? 4 : 9,
      amber_muscle_count: alert ? 2 : 1,
      red_muscle_count: alert ? 3 : 0,
    },
    today_plan: makePlanDay(4, '2026-12-30', 3, '周三', 'scheduled_today', '下肢力量与核心稳定', [
      makePlanExercise('squat', '自重深蹲', 3, 12),
      makePlanExercise('glute_bridge', '仰卧臀桥', 3, 15),
    ]),
    active_risk_alerts: alert
      ? [
          {
            alert_type: 'overtraining',
            severity: 'critical',
            title: '连续过劳风险预警',
            message: '近 7 天急性负荷急升，且连续 3 天综合准备度低于 50 分。',
            recommendation: '未来 72 小时强制减载并暂停下肢高负荷动作。',
            trigger_metrics: { acwr_7d_28d: 1.87 },
          },
        ]
      : [],
    safety_disclaimer: '基础运动安全提示。',
  }
}

function makeTrends(alert: boolean): AnalyticsTrendsResponse {
  return {
    persona_key: alert ? 'overtrained_alert' : 'normal_trainee',
    calculated_at: '2026-12-30T10:00:00Z',
    history_weeks: [
      {
        week_label: 'W-3',
        week_start_date: '2026-12-07',
        week_end_date: '2026-12-13',
        is_forecast: false,
        weekly_load: 180,
        avg_quality_score: 84,
        avg_readiness_score: 82,
        sessions_count: 3,
      },
      {
        week_label: 'W-2',
        week_start_date: '2026-12-14',
        week_end_date: '2026-12-20',
        is_forecast: false,
        weekly_load: 192,
        avg_quality_score: 85.4,
        avg_readiness_score: 83,
        sessions_count: 3,
      },
      {
        week_label: 'W-1',
        week_start_date: '2026-12-21',
        week_end_date: '2026-12-27',
        is_forecast: false,
        weekly_load: 204,
        avg_quality_score: 86.5,
        avg_readiness_score: 84,
        sessions_count: 3,
      },
      {
        week_label: 'W0',
        week_start_date: '2026-12-28',
        week_end_date: '2027-01-03',
        is_forecast: false,
        weekly_load: alert ? 738 : 215.2,
        avg_quality_score: alert ? 73.6 : 88.8,
        avg_readiness_score: alert ? 42 : 85,
        sessions_count: 3,
      },
    ],
    forecast_weeks: [
      {
        week_label: 'W+1',
        week_start_date: '2027-01-04',
        week_end_date: '2027-01-10',
        is_forecast: true,
        weekly_load: 224.8,
        avg_quality_score: 89.2,
        avg_readiness_score: 85.4,
        sessions_count: 0,
      },
      {
        week_label: 'W+2',
        week_start_date: '2027-01-11',
        week_end_date: '2027-01-17',
        is_forecast: true,
        weekly_load: 230.1,
        avg_quality_score: 90.0,
        avg_readiness_score: 85.8,
        sessions_count: 0,
      },
    ],
    acwr_7d_28d: alert ? 1.87 : 1.09,
    consecutive_low_readiness_days: alert ? 3 : 0,
    quality_score_2w_delta: alert ? -11.9 : 3.0,
    risk_alerts: alert
      ? [
          {
            alert_type: 'overtraining',
            severity: 'critical',
            title: '连续过劳风险预警',
            message: '近 7 天急性负荷急升，且连续 3 天综合准备度低于 50 分。',
            recommendation: '未来 72 小时强制减载并暂停下肢高负荷动作。',
            trigger_metrics: { acwr_7d_28d: 1.87 },
          },
          {
            alert_type: 'plateau',
            severity: 'warning',
            title: '训练平台期提示',
            message: '连续 2 周负荷与动作质量分环比变化均落在 ±3% 区间内。',
            recommendation: '调整训练焦点并引入渐进超负荷刺激以打破平台期。',
            trigger_metrics: { load_change_pct: 1.2, quality_change_pct: -1.8 },
          },
        ]
      : [],
  }
}

function makeWeeklyPlan(): WeeklyPlanResponse {
  const days: WorkoutPlanDay[] = [
    makePlanDay(1, '2026-12-28', 1, '周一', 'completed', '下肢推链训练', [
      makePlanExercise('squat', '自重深蹲', 3, 12),
    ]),
    makePlanDay(2, '2026-12-29', 2, '周二', 'rest', '主动恢复与拉伸', []),
    makePlanDay(3, '2026-12-30', 3, '周三', 'adjusted', '15 分钟高效上肢与核心', [
      makePlanExercise('pushup', '标准俯卧撑', 3, 10),
      makePlanExercise('plank', '平板支撑', 3, 0),
    ]),
    makePlanDay(4, '2026-12-31', 4, '周四', 'rest', '完全休息', []),
    makePlanDay(5, '2027-01-01', 5, '周五', 'upcoming', '上肢推拉与核心', [
      makePlanExercise('pushup', '标准俯卧撑', 4, 10),
      makePlanExercise('bicep_curl', '哑铃弯举', 3, 12),
    ]),
    makePlanDay(6, '2027-01-02', 6, '周六', 'upcoming', '臀腿后链激活', [
      makePlanExercise('glute_bridge', '仰卧臀桥', 4, 15),
      makePlanExercise('lunge', '弓箭步蹲', 3, 10),
    ]),
    makePlanDay(7, '2027-01-03', 7, '周日', 'rest', '恢复日', []),
  ]
  return {
    persona_key: 'normal_trainee',
    week_start_date: '2026-12-28',
    week_end_date: '2027-01-03',
    days,
  }
}

function makeProfile(overrides: Partial<UserProfileResponse> = {}): UserProfileResponse {
  return {
    persona_key: 'normal_trainee',
    display_name: '正常训练者',
    avatar_data: 'preset:emerald_bolt',
    gender: 'male',
    age: 28,
    height_cm: 175,
    weight_kg: 70,
    bmi: 22.9,
    bmi_category: '正常',
    fitness_level: 'intermediate',
    primary_goal: 'fat_loss',
    custom_goal_note: '希望改善久坐肩颈',
    weekly_training_days: 4,
    session_duration_min: 40,
    available_equipment: ['bodyweight', 'yoga_mat'],
    chronic_injuries: ['knee'],
    derived_constraints: ['knee_discomfort', 'no_equipment'],
    search_provider_configured: false,
    updated_at: '2026-12-29T12:00:00Z',
    ...overrides,
  }
}

function makeAuditLogs(count: number): AuditLogItem[] {
  return Array.from({ length: count }, (_, idx) => {
    const revisionId = idx + 1
    const day = String(10 + idx).padStart(2, '0')
    const source: AuditLogItem['orchestration_source'] =
      revisionId % 2 === 0 ? 'llm' : 'rule_fallback'
    return {
      revision_id: revisionId,
      plan_date: '2026-12-30',
      adopted_at: `2026-12-${day}T10:00:00Z`,
      status: 'adopted',
      constraints: ['time_15min', 'knee_discomfort'],
      custom_note: null,
      orchestration_source: source,
      fallback_reason: source === 'rule_fallback' ? 'api_key_missing' : null,
      is_fallback: source === 'rule_fallback',
      guardrail_triggered: revisionId % 2 === 0,
      guardrail_notes: [],
      reasoning_tags: ['[15分钟压缩]'],
      explanation: `第 ${revisionId} 次调优：压缩时长并保护膝部。`,
      physiological_snapshot: {
        calculated_at: '2026-12-30T09:00:00Z',
        readiness_score: 82,
        readiness_level: 'optimal',
        red_muscles: [],
        amber_muscles: [],
      },
      before_plan: {
        title: '原计划',
        estimated_duration_min: 35,
        total_volume_score: 100,
        target_muscles: ['quads'],
        exercises: [],
      },
      after_plan: {
        title: '调整后计划',
        estimated_duration_min: 15,
        total_volume_score: 72,
        target_muscles: ['chest'],
        exercises: [],
      },
      diff_items: [],
      duration_delta_min: -20,
      volume_delta_pct: -28,
    }
  })
}

function makeAnalyticsInput(alert: boolean, overrides: Partial<AnalyticsReportInput> = {}): AnalyticsReportInput {
  return {
    personaKey: alert ? 'overtrained_alert' : 'normal_trainee',
    generatedAt: '2026-12-30T18:05:00',
    profile: alert
      ? makeProfile({
          persona_key: 'overtrained_alert',
          display_name: '连续过劳预警者',
          primary_goal: 'recovery_wellness',
          custom_goal_note: null,
          derived_constraints: [
            'knee_discomfort',
            'shoulder_discomfort',
            'lower_back_tight',
            'no_equipment',
          ],
        })
      : makeProfile(),
    overview: makeOverview(alert),
    heatmap: makeHeatmap(alert),
    trends: makeTrends(alert),
    weeklyPlan: makeWeeklyPlan(),
    auditLogs: makeAuditLogs(alert ? 2 : 6),
    ...overrides,
  }
}

interface ChartSeriesLike {
  name: string
  data?: Array<{ itemStyle?: { color?: string } }>
  markPoint?: { data?: Array<{ name?: string }> }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('Session biomechanical review report model (FR-15 / AC-15-1)', () => {
  it('assembles a full session report with inflection, snapshot, deviations and RPE calibration', () => {
    const model = buildSessionReportModel(makeInflectionDetail(), {
      personaKey: 'overtrained_alert',
      generatedAt: '2026-12-30T09:30:00',
    })

    expect(model.kind).toBe('session')
    expect(model.documentTitle).toBe('单次动作生物力学复盘报告')
    expect(model.generatedAtLabel).toBe('2026-12-30 09:30')
    expect(model.personaLabel).toBe('连续过劳预警者')
    expect(model.sessionIdLabel).toBe('#10')
    expect(model.inputSourceLabel).toBe('预录测试视频流')

    const row = (label: string) => model.summaryRows.find((item) => item.label === label)
    expect(model.summaryRows).toHaveLength(6)
    expect(row('动作名称')?.value).toBe('自重深蹲')
    expect(row('综合评分')?.value).toContain('76.0')
    expect(row('综合评分')?.tone).toBe('warn')
    expect(row('有效次数')?.value).toBe('3 次')
    expect(row('总耗时')?.value).toBe('20.0s')
    expect(row('RPE 校准倍率')?.value).toContain('RPE 9')
    expect(row('RPE 校准倍率')?.value).toContain('×1.18')
    expect(row('RPE 校准倍率')?.value).toContain('极限力竭')
    expect(row('RPE 校准倍率')?.tone).toBe('danger')
    expect(row('力竭拐点结论')?.value).toContain('力竭拐点 Rep #2')
    expect(row('力竭拐点结论')?.value).toContain('连续 2 次质量分较基准下降 ≥ 15 分')
    expect(row('力竭拐点结论')?.tone).toBe('danger')

    const series = model.chartOption.series as unknown as ChartSeriesLike[]
    const scoreSeries = series.find((item) => item.name === '动作质量分')
    expect(scoreSeries?.data?.[0]?.itemStyle?.color).toBe('#16A34A')
    expect(scoreSeries?.data?.[1]?.itemStyle?.color).toBe('#E11D48')

    expect(model.cleanSession).toBe(false)
    expect(model.anomalyCount).toBe(2)
    expect(model.anomalyItems).toHaveLength(1)
    const anomaly = model.anomalyItems[0]!
    expect(anomaly.repIndex).toBe(2)
    expect(anomaly.repLabel).toBe('第 2 次动作')
    expect(anomaly.snapshotSrc).toBe('data:image/jpeg;base64,AAAA')
    expect(anomaly.isInflectionPoint).toBe(true)
    expect(anomaly.errorLabels).toEqual(['下蹲深度不足'])
    expect(anomaly.explanations[0]?.cause).toContain('膝关节')
    expect(anomaly.explanations[0]?.cue).toContain('下蹲再深一点')
    expect(anomaly.deviations).toEqual([
      {
        jointName: '最小膝角',
        measured: '118.0°',
        targetRange: '≤ 105°',
        deviation: '+13.0°',
        isError: true,
      },
    ])

    expect(model.anomalyNote).toContain('另有 1 次异常动作未保留抓拍图')
    expect(model.errorItems).toEqual([
      { code: 'SQUAT_INSUFFICIENT_DEPTH', label: '下蹲深度不足', count: 2 },
    ])
    expect(model.hasErrors).toBe(true)
    expect(model.weaknessSummary).toBe('整体动作结构稳定。')
    expect(model.nextSetAdvice).toBe('保持核心收紧并控制离心节奏。')
    expect(model.disclaimer).toBe(REPORT_SAFETY_DISCLAIMER)
    expect(REPORT_SAFETY_DISCLAIMER).toContain('不构成医疗诊断')
  })

  it('handles clean all-green sessions without RPE or inflection gracefully', () => {
    const model = buildSessionReportModel(makeSessionDetail(), {
      personaKey: 'normal_trainee',
      generatedAt: new Date('2026-12-30T10:15:00'),
    })

    expect(model.cleanSession).toBe(true)
    expect(model.anomalyCount).toBe(0)
    expect(model.anomalyItems).toEqual([])
    expect(model.anomalyOverflowCount).toBe(0)
    expect(model.anomalyNote).toContain('全程姿态达标')
    expect(model.hasErrors).toBe(false)
    expect(model.errorItems).toEqual([])

    const row = (label: string) => model.summaryRows.find((item) => item.label === label)
    expect(row('RPE 校准倍率')?.value).toBe('未记录 (×1.00)')
    expect(row('RPE 校准倍率')?.tone).toBe('neutral')
    expect(row('力竭拐点结论')?.value).toBe('全程动作稳定，未出现明显力竭拐点')
    expect(row('力竭拐点结论')?.tone).toBe('ok')
    expect(model.generatedAtLabel).toBe('2026-12-30 10:15')
    expect(model.personaLabel).toBe('正常训练者')
    expect(model.inputSourceLabel).toBe('预录测试视频流')
  })

  it('caps anomaly snapshots at 5 and degrades gracefully when no snapshot exists', () => {
    const cappedReps = Array.from({ length: 7 }, (_, idx) => makeAnomalousRep(idx + 1, idx < 6))
    const capped = buildSessionReportModel(
      makeSessionDetail({
        reps: cappedReps,
        error_summary: { SQUAT_INSUFFICIENT_DEPTH: 7 },
      }),
      { generatedAt: '2026-12-30T11:00:00' },
    )
    expect(capped.cleanSession).toBe(false)
    expect(capped.anomalyCount).toBe(7)
    expect(capped.anomalyItems).toHaveLength(5)
    expect(capped.anomalyItems.map((item) => item.repIndex)).toEqual([1, 2, 3, 4, 5])
    expect(capped.anomalyOverflowCount).toBe(1)
    expect(capped.anomalyNote).toContain('另有 1 次异常动作未保留抓拍图')
    expect(capped.anomalyNote).toContain('超出单组 5 张抓拍配额')

    const bare = buildSessionReportModel(
      makeSessionDetail({
        reps: [makeRep(1), makeAnomalousRep(2, false)],
        error_summary: { SQUAT_INSUFFICIENT_DEPTH: 1 },
      }),
      { generatedAt: '2026-12-30T11:05:00' },
    )
    expect(bare.cleanSession).toBe(false)
    expect(bare.anomalyItems).toEqual([])
    expect(bare.anomalyNote).toContain('未保留静态抓拍图')
  })
})

describe('Cycle training assessment report model (FR-15 / AC-15-2)', () => {
  it('assembles a healthy normal trainee cycle report with 10 muscles, 7 days and recent 5 audit logs', () => {
    const model = buildAnalyticsReportModel(makeAnalyticsInput(false))

    expect(model.kind).toBe('analytics')
    expect(model.documentTitle).toBe('周期训练评估与处方报告')
    expect(model.generatedAtLabel).toBe('2026-12-30 18:05')
    expect(model.personaLabel).toBe('正常训练者')
    expect(model.profileMissing).toBe(false)
    expect(model.profileMissingNote).toBe('')
    expect(model.customGoalNote).toBe('希望改善久坐肩颈')

    const profileRow = (label: string) => model.profileRows.find((item) => item.label === label)
    expect(profileRow('身高')?.value).toBe('175 cm')
    expect(profileRow('体重')?.value).toBe('70 kg')
    expect(profileRow('BMI')?.value).toBe('22.9（正常）')
    expect(profileRow('BMI')?.tone).toBe('ok')
    expect(profileRow('训练目标')?.value).toBe('减脂塑形')
    expect(profileRow('长期保护约束')?.value).toBe('膝盖微痛保护、纯徒手无器械')

    expect(model.readinessScoreText).toBe('85.0')
    expect(model.readinessLabel).toBe('状态极佳')
    expect(model.readinessTone).toBe('ok')
    expect(model.acwrText).toBe('1.09')
    expect(model.acwrStatusLabel).toBe('安全区间')
    expect(model.acwrTone).toBe('ok')
    expect(model.qualityDeltaText).toBe('+3.0 分')
    expect(model.qualityDeltaLabel).toBe('稳步提升')
    expect(model.qualityDeltaTone).toBe('ok')
    expect(model.lowReadinessText).toBe('0 天')
    expect(model.lowReadinessTone).toBe('neutral')
    expect(model.alerts).toEqual([])
    expect(model.healthyBannerText).toContain('未触发平台期或连续过劳风险预警')
    expect(model.healthyBannerText).toContain('ACWR 1.09')

    expect(model.muscleRows).toHaveLength(10)
    expect(model.muscleRows.map((row) => row.muscleKey)).toEqual([...MUSCLE_GROUP_KEYS])
    expect(model.muscleRows[0]).toMatchObject({
      muscleKey: 'chest',
      displayName: '胸大肌',
      fatigueText: '20.0',
      levelLabel: '低疲劳 · 绿区',
      tone: 'ok',
      hoursToGreenText: '已恢复（0 小时）',
      stimulusSource: '自重深蹲',
    })
    const absRow = model.muscleRows.find((row) => row.muscleKey === 'abs')
    expect(absRow).toMatchObject({
      fatigueText: '45.0',
      levelLabel: '中疲劳 · 琥珀区',
      tone: 'warn',
      hoursToGreenText: '8.5 小时',
      stimulusSource: '近 72 小时内暂无直接训练刺激记录',
    })
    expect(model.redMuscleCount).toBe(0)

    const trendSeries = model.chartOption.series as unknown as ChartSeriesLike[]
    expect(trendSeries).toHaveLength(6)
    const xAxis = model.chartOption.xAxis as unknown as { data: string[] }
    expect(xAxis.data).toEqual(['W-3', 'W-2', 'W-1', 'W0', 'W+1', 'W+2'])

    expect(model.weeklyRows).toHaveLength(7)
    expect(model.weeklyRows[0]).toMatchObject({
      planDate: '2026-12-28',
      dayLabel: '周一',
      statusLabel: '已完成',
      statusTone: 'ok',
      focusText: '股四头肌、臀大肌',
      durationText: '20 分钟',
    })
    expect(model.weeklyRows[0]?.exercises[0]).toEqual({
      name: '自重深蹲',
      prescription: '3 组 × 12 次',
    })
    expect(model.weeklyRows[1]).toMatchObject({
      statusLabel: '休息恢复',
      focusText: '完全休息',
      exercises: [],
    })
    expect(model.weeklyRows[2]?.statusLabel).toBe('已智能调优')
    expect(model.weeklyRows[2]?.exercises[1]?.prescription).toBe('3 组 · 4 分钟')

    expect(model.auditRows).toHaveLength(5)
    expect(model.auditRows[0]).toMatchObject({
      revisionIdLabel: '#6',
      planDate: '2026-12-30',
      sourceLabel: '大模型编排 · 安全护栏介入',
      constraintsText: '仅有 15 分钟、膝盖微痛',
      deltaText: '时长 -20 分钟 · 容量 -28%',
    })
    expect(model.auditRows[0]?.adoptedAtLabel).toContain('2026')
    expect(model.auditRows[0]?.explanation).toContain('第 6 次调优')
    expect(model.auditRows[4]?.revisionIdLabel).toBe('#2')
    expect(model.disclaimer).toBe(REPORT_SAFETY_DISCLAIMER)
  })

  it('prioritizes deduplicated overtraining and plateau alerts for an overtrained trainee', () => {
    const model = buildAnalyticsReportModel(makeAnalyticsInput(true))

    expect(model.personaLabel).toBe('连续过劳预警者')
    expect(model.customGoalNote).toBeNull()
    expect(model.profileRows.find((row) => row.label === '训练目标')?.value).toBe('恢复减压')
    expect(model.profileRows.find((row) => row.label === '长期保护约束')?.value).toBe(
      '膝盖微痛保护、肩部不适保护、下背僵硬保护、纯徒手无器械',
    )

    expect(model.readinessScoreText).toBe('42.0')
    expect(model.readinessLabel).toBe('过劳预警')
    expect(model.readinessTone).toBe('danger')
    expect(model.acwrText).toBe('1.87')
    expect(model.acwrStatusLabel).toBe('高于 1.35 阈值')
    expect(model.acwrTone).toBe('danger')
    expect(model.qualityDeltaText).toBe('-11.9 分')
    expect(model.qualityDeltaLabel).toBe('显著下滑')
    expect(model.qualityDeltaTone).toBe('danger')
    expect(model.lowReadinessText).toBe('3 天')
    expect(model.lowReadinessTone).toBe('danger')

    expect(model.alerts).toHaveLength(2)
    expect(model.alerts[0]).toMatchObject({
      alertType: 'overtraining',
      badgeLabel: '过劳高危预警',
      title: '连续过劳风险预警',
      tone: 'danger',
      acwrText: 'ACWR 1.87',
    })
    expect(model.alerts[0]?.recommendation).toContain('强制减载')
    expect(model.alerts[1]).toMatchObject({
      alertType: 'plateau',
      badgeLabel: '平台期提示',
      title: '训练平台期提示',
      tone: 'warn',
    })
    expect(model.alerts[1]?.recommendation).toContain('渐进超负荷')

    expect(model.redMuscleCount).toBe(3)
    const quads = model.muscleRows.find((row) => row.muscleKey === 'quads')
    expect(quads).toMatchObject({
      fatigueText: '82.0',
      levelLabel: '高疲劳 · 红区',
      tone: 'danger',
      hoursToGreenText: '12.5 小时',
      stimulusSource: '自重深蹲',
    })
    expect(model.muscleRows.find((row) => row.muscleKey === 'glutes')?.tone).toBe('danger')
    expect(model.muscleRows.find((row) => row.muscleKey === 'lower_back')?.tone).toBe('danger')

    const trendSeries = model.chartOption.series as unknown as ChartSeriesLike[]
    const loadHistory = trendSeries.find((item) => item.name === '周负荷 (实测)')
    expect(loadHistory?.markPoint?.data?.[0]?.name).toBe('过劳风险')
    expect(model.auditRows).toHaveLength(2)
  })

  it('tolerates missing profile and empty audit logs without throwing', () => {
    const model = buildAnalyticsReportModel(
      makeAnalyticsInput(false, { profile: null, auditLogs: [] }),
    )

    expect(model.profileMissing).toBe(true)
    expect(model.profileMissingNote).toContain('尚未完善个人画像')
    expect(model.customGoalNote).toBeNull()
    expect(model.profileRows).toHaveLength(5)
    expect(model.profileRows.map((row) => row.value)).toEqual([
      '未填写',
      '未填写',
      '未填写',
      '未设置',
      '未设置',
    ])
    expect(model.auditRows).toEqual([])
    expect(model.auditEmptyText).toBe('最近暂无已采纳的智能调优审计记录。')
    expect(model.alerts).toEqual([])
    expect(model.muscleRows).toHaveLength(10)
    expect(model.weeklyRows).toHaveLength(7)
    expect(model.disclaimer).toBe(REPORT_SAFETY_DISCLAIMER)
  })

  it('formats timestamps, persona labels and downloadable PDF file names deterministically', () => {
    expect(formatReportTimestamp('2026-12-30T09:30:00')).toBe('2026-12-30 09:30')
    expect(formatReportTimestamp('not-a-date')).toBe('not-a-date')
    expect(getPersonaLabel('normal_trainee')).toBe('正常训练者')
    expect(getPersonaLabel('overtrained_alert')).toBe('连续过劳预警者')

    const sessionModel = buildSessionReportModel(makeSessionDetail(), {
      generatedAt: '2026-12-31T19:30:00',
    })
    expect(buildReportFileName(sessionModel)).toBe(
      '单次动作生物力学复盘报告_202612311930.pdf',
    )
    const analyticsModel = buildAnalyticsReportModel(makeAnalyticsInput(false))
    expect(buildReportFileName(analyticsModel)).toBe(
      '周期训练评估与处方报告_202612301805.pdf',
    )
  })
})

describe('Report modularity and PDF download wiring guard (FR-15)', () => {
  it('keeps pure report modules dependency-free and wires direct PDF download + page buttons', () => {
    const builderSource = readFileSync(
      resolve(__dirname, '../src/components/report/reportBuilder.ts'),
      'utf-8',
    )
    expect(builderSource).not.toMatch(/\bwindow\b/)
    expect(builderSource).not.toMatch(/\bdocument\b/)
    expect(builderSource).not.toMatch(/from\s+['"]vue['"]/)
    expect(builderSource).not.toMatch(/from\s+['"]pinia['"]/)

    const writerSource = readFileSync(
      resolve(__dirname, '../src/components/report/pdfWriter.ts'),
      'utf-8',
    )
    expect(writerSource).not.toMatch(/\bwindow\b/)
    expect(writerSource).not.toMatch(/\bdocument\b/)
    expect(writerSource).not.toMatch(/from\s+['"]vue['"]/)
    expect(writerSource).not.toMatch(/from\s+['"]pinia['"]/)
    expect(writerSource).toContain('%PDF-1.4')
    expect(writerSource).toContain('/DCTDecode')
    expect(writerSource).toContain('startxref')

    const chartRendererSource = readFileSync(
      resolve(__dirname, '../src/components/report/printChartRenderer.ts'),
      'utf-8',
    )
    expect(chartRendererSource).toContain('getDataURL')
    expect(chartRendererSource).toContain('pixelRatio')
    expect(chartRendererSource).toContain('backgroundColor')
    expect(chartRendererSource).toContain("type: 'png'")
    expect(chartRendererSource).toContain('dispose()')
    expect(chartRendererSource).toContain('animation: false')

    const canvasRendererSource = readFileSync(
      resolve(__dirname, '../src/components/report/reportCanvasRenderer.ts'),
      'utf-8',
    )
    expect(canvasRendererSource).toContain("document.createElement('canvas')")
    expect(canvasRendererSource).toContain("toDataURL('image/jpeg'")
    expect(canvasRendererSource).toContain('buildA4ImagePdf')
    expect(canvasRendererSource).toContain("type: 'application/pdf'")
    expect(canvasRendererSource).toContain('anchor.download')
    expect(canvasRendererSource).toContain('URL.revokeObjectURL')
    expect(canvasRendererSource).not.toContain('window.print')

    const reviewSource = readFileSync(
      resolve(__dirname, '../src/pages/SessionReviewPage.vue'),
      'utf-8',
    )
    expect(reviewSource).toContain('导出复盘报告')
    expect(reviewSource).toContain('buildSessionReportModel')
    expect(reviewSource).toContain('generateSessionReportPdf')
    expect(reviewSource).toContain('downloadPdfBytes')
    expect(reviewSource).not.toContain('window.print')

    const analyticsSource = readFileSync(
      resolve(__dirname, '../src/pages/AnalyticsPlanPage.vue'),
      'utf-8',
    )
    expect(analyticsSource).toContain('导出周期报告')
    expect(analyticsSource).toContain('buildAnalyticsReportModel')
    expect(analyticsSource).toContain('generateAnalyticsReportPdf')
    expect(analyticsSource).toContain('downloadPdfBytes')
    expect(analyticsSource).toContain('getDashboardOverview')
    expect(analyticsSource).toContain('getFatigueHeatmap')
    expect(analyticsSource).toContain('profileStore')
    expect(analyticsSource).not.toContain('window.print')

    const packageJson = readFileSync(resolve(__dirname, '../package.json'), 'utf-8')
    expect(packageJson).not.toMatch(/jspdf|html2canvas|html2pdf/i)
  })
})
