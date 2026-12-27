import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  STATE_CAPSULE_DEFINITIONS,
  computeReadinessRingOffset,
  computeWeeklyVolumeSummary,
  formatConstraintLabel,
  formatExercisePrescription,
  formatFallbackReason,
  formatRelativeStimulusTime,
  formatSignedDelta,
  getDiffChangeMeta,
  getMuscleActionGuidance,
  getMuscleVisualTokens,
  getPlanStatusLabel,
  getReadinessVisualMeta,
  selectDefaultMuscleKey,
  toggleConstraintSelection,
} from '@/components/dashboardFormatters'
import {
  DIFF_CHANGE_TYPES,
  FALLBACK_REASONS,
  MUSCLE_GROUP_KEYS,
  PLAN_DAY_STATUSES,
  STATE_CONSTRAINT_KEYS,
  type Load72hSummary,
  type MuscleFatigueItem,
  type PlanExerciseItem,
  type WeeklyPlanResponse,
  type WorkoutPlanDay,
} from '@/services/types'

function makeMuscle(overrides: Partial<MuscleFatigueItem> = {}): MuscleFatigueItem {
  return {
    muscle_key: 'quads',
    display_name: '股四头肌',
    view_side: 'front',
    fatigue_score: 25.5,
    level: 'green',
    level_label: '低疲劳/已恢复',
    hours_to_green: 0,
    effective_load_72h: 18.0,
    last_stimulus_source: '自重深蹲 10 次',
    last_stimulus_at: '2026-12-26T06:00:00Z',
    ...overrides,
  }
}

function makeExercise(overrides: Partial<PlanExerciseItem> = {}): PlanExerciseItem {
  return {
    exercise_code: 'squat',
    name: '自重深蹲',
    sets: 4,
    reps: 12,
    duration_sec: 0,
    estimated_min: 10,
    volume_score: 120,
    knee_load: 'high',
    vision_supported: true,
    primary_muscles: ['quads', 'glutes'],
    secondary_muscles: ['hamstrings', 'abs'],
    ...overrides,
  }
}

describe('Dashboard formatters and pure interaction helpers', () => {
  it('computes clamped SVG readiness ring offset and visual meta', () => {
    const full = computeReadinessRingOffset(100, 44)
    expect(full.clampedScore).toBe(100)
    expect(full.dashOffset).toBeCloseTo(0, 5)

    const zero = computeReadinessRingOffset(-15, 44)
    expect(zero.clampedScore).toBe(0)
    expect(zero.dashOffset).toBeCloseTo(zero.circumference, 5)

    const mid = computeReadinessRingOffset(50, 50)
    expect(mid.dashOffset).toBeCloseTo(mid.circumference / 2, 5)

    expect(getReadinessVisualMeta('optimal').strokeColor).toBe('#22C55E')
    expect(getReadinessVisualMeta('moderate').strokeColor).toBe('#F59E0B')
    expect(getReadinessVisualMeta('overtrained').strokeColor).toBe('#F43F5E')
  })

  it('aggregates weekly effective volume summary accurately alongside 72h load', () => {
    const load72h: Load72hSummary = {
      total_effective_load: 142.34,
      sessions_count_72h: 3,
      green_muscle_count: 7,
      amber_muscle_count: 3,
      red_muscle_count: 0,
    }

    const baseDay: WorkoutPlanDay = {
      plan_id: 1,
      plan_date: '2026-12-21',
      day_of_week: 1,
      day_label: '周一',
      title: '下肢与核心',
      status: 'completed',
      estimated_duration_min: 30,
      total_volume_score: 200,
      target_muscles: ['quads', 'glutes'],
      exercises: [makeExercise()],
      can_launch_trainer: true,
      default_vision_exercise: 'squat',
    }

    const weekly: WeeklyPlanResponse = {
      persona_key: 'normal_trainee',
      week_start_date: '2026-12-21',
      week_end_date: '2026-12-27',
      days: [
        baseDay,
        { ...baseDay, plan_id: 2, day_of_week: 2, status: 'completed', total_volume_score: 150 },
        { ...baseDay, plan_id: 3, day_of_week: 3, status: 'rest', total_volume_score: 0 },
        {
          ...baseDay,
          plan_id: 4,
          day_of_week: 4,
          status: 'scheduled_today',
          total_volume_score: 180,
        },
        { ...baseDay, plan_id: 5, day_of_week: 5, status: 'upcoming', total_volume_score: 170 },
        { ...baseDay, plan_id: 6, day_of_week: 6, status: 'rest', total_volume_score: 0 },
        { ...baseDay, plan_id: 7, day_of_week: 7, status: 'upcoming', total_volume_score: 100 },
      ],
    }

    const summary = computeWeeklyVolumeSummary(weekly, load72h)
    expect(summary.weeklyTotalVolume).toBe(800)
    expect(summary.completedVolume).toBe(350)
    expect(summary.completedDays).toBe(2)
    expect(summary.plannedTrainingDays).toBe(5)
    expect(summary.completionPct).toBe(44)
    expect(summary.load72hTotal).toBe(142.3)
    expect(summary.sessionsCount72h).toBe(3)

    const fallbackSummary = computeWeeklyVolumeSummary(null, load72h)
    expect(fallbackSummary.weeklyTotalVolume).toBe(0)
    expect(fallbackSummary.completionPct).toBe(0)
    expect(fallbackSummary.load72hTotal).toBe(142.3)
  })

  it('maps 3-color fatigue tokens, auto-selects highest fatigue muscle, and builds red-zone guidance', () => {
    expect(getMuscleVisualTokens('green').fillHex).toBe('#22C55E')
    expect(getMuscleVisualTokens('amber').fillHex).toBe('#F59E0B')
    expect(getMuscleVisualTokens('red').fillHex).toBe('#F43F5E')

    const muscles: MuscleFatigueItem[] = [
      makeMuscle({ muscle_key: 'chest', fatigue_score: 18, level: 'green' }),
      makeMuscle({
        muscle_key: 'quads',
        fatigue_score: 84.5,
        level: 'red',
        level_label: '高疲劳/禁止超载',
        hours_to_green: 38.5,
      }),
      makeMuscle({
        muscle_key: 'glutes',
        fatigue_score: 72.0,
        level: 'red',
        level_label: '高疲劳/禁止超载',
        hours_to_green: 29.0,
      }),
    ]
    expect(selectDefaultMuscleKey(muscles)).toBe('quads')

    const todayPlan: WorkoutPlanDay = {
      plan_id: 10,
      plan_date: '2026-12-26',
      day_of_week: 6,
      day_label: '周六',
      title: '下肢强化',
      status: 'scheduled_today',
      estimated_duration_min: 35,
      total_volume_score: 260,
      target_muscles: ['quads', 'glutes'],
      exercises: [makeExercise()],
      can_launch_trainer: true,
      default_vision_exercise: 'squat',
    }

    const redGuidance = getMuscleActionGuidance(muscles[1]!, todayPlan)
    expect(redGuidance.tone).toBe('danger')
    expect(redGuidance.headline).toContain('高疲劳红区预警')
    expect(redGuidance.detail).toContain('38.5')
    expect(redGuidance.matchedTodayExercises).toContain('自重深蹲')
    expect(redGuidance.recommendedExercises.length).toBeGreaterThan(0)

    const amberGuidance = getMuscleActionGuidance(
      makeMuscle({ fatigue_score: 52, level: 'amber', hours_to_green: 14 }),
      todayPlan,
    )
    expect(amberGuidance.tone).toBe('caution')

    const greenGuidance = getMuscleActionGuidance(muscles[0]!, todayPlan)
    expect(greenGuidance.tone).toBe('safe')
  })

  it('toggles constraint capsules cleanly with canonical order and covers all contract enums', () => {
    expect(STATE_CAPSULE_DEFINITIONS.map((item) => item.key)).toEqual([...STATE_CONSTRAINT_KEYS])

    const step1 = toggleConstraintSelection([], 'poor_sleep')
    expect(step1).toEqual(['poor_sleep'])

    const step2 = toggleConstraintSelection(step1, 'time_15min')
    expect(step2).toEqual(['time_15min', 'poor_sleep'])

    const step3 = toggleConstraintSelection(step2, 'knee_discomfort')
    expect(step3).toEqual(['time_15min', 'knee_discomfort', 'poor_sleep'])

    const step4 = toggleConstraintSelection(step3, 'knee_discomfort')
    expect(step4).toEqual(['time_15min', 'poor_sleep'])

    for (const key of STATE_CONSTRAINT_KEYS) {
      expect(formatConstraintLabel(key).length).toBeGreaterThan(0)
    }
    for (const reason of FALLBACK_REASONS) {
      expect(formatFallbackReason(reason)).toContain('规则引擎')
    }
    for (const changeType of DIFF_CHANGE_TYPES) {
      expect(getDiffChangeMeta(changeType).label.length).toBeGreaterThan(0)
    }
    for (const status of PLAN_DAY_STATUSES) {
      expect(getPlanStatusLabel(status).length).toBeGreaterThan(0)
    }
  })

  it('formats exercise prescriptions, signed deltas, and relative stimulus timestamps deterministically', () => {
    expect(formatExercisePrescription(makeExercise({ sets: 4, reps: 12, duration_sec: 0 }))).toBe(
      '4 组 × 12 次',
    )
    expect(
      formatExercisePrescription(
        makeExercise({ exercise_code: 'plank', name: '平板支撑', sets: 3, reps: 0, duration_sec: 45 }),
      ),
    ).toBe('3 组 × 45 秒')

    expect(formatSignedDelta(-15, ' 分钟')).toBe('-15 分钟')
    expect(formatSignedDelta(2, ' 分钟')).toBe('+2 分钟')
    expect(formatSignedDelta(0, '%')).toBe('0%')

    expect(formatRelativeStimulusTime(null, '2026-12-26T12:00:00Z')).toBe('近 72h 无直接刺激')
    expect(formatRelativeStimulusTime('2026-12-26T11:30:00Z', '2026-12-26T12:00:00Z')).toBe(
      '1 小时内',
    )
    expect(formatRelativeStimulusTime('2026-12-26T05:30:00Z', '2026-12-26T12:00:00Z')).toBe(
      '6.5 小时前',
    )
    expect(formatRelativeStimulusTime('2026-12-24T12:00:00Z', '2026-12-26T12:00:00Z')).toBe(
      '2 天前',
    )
  })

  it('renders all 10 standard muscle zones in MuscleHeatmapSvg.vue (AC-02-2)', () => {
    const svgComponentPath = resolve(__dirname, '../src/components/MuscleHeatmapSvg.vue')
    const source = readFileSync(svgComponentPath, 'utf-8')
    for (const muscleKey of MUSCLE_GROUP_KEYS) {
      expect(source, `Missing SVG zone for muscle: ${muscleKey}`).toContain(
        `data-muscle-key="${muscleKey}"`,
      )
    }
  })
})
