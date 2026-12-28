import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  buildRepTimelineChartOption,
  computeRpeCalibrationFactor,
  formatAngleUnit,
  formatErrorCodeLabel,
  formatInflectionReasonLabel,
  formatRpeCalibrationSummary,
  formatSignedDeviation,
  getRpeTierLabel,
  selectInitialRepIndex,
} from '@/components/reviewFormatters'
import type { SessionReviewDetail } from '@/services/types'

function makeSampleDetail(withInflection: boolean): SessionReviewDetail {
  return {
    session_id: 10,
    persona_key: 'overtrained_alert',
    workout_plan_id: 2,
    exercise_code: 'squat',
    exercise_name: '自重深蹲',
    input_source: 'sandbox_video',
    started_at: '2026-12-26T08:00:00Z',
    ended_at: '2026-12-26T08:01:00Z',
    total_duration_ms: 20000,
    valid_reps: 3,
    overall_score: withInflection ? 76.0 : 90.0,
    baseline_score: 90.0,
    baseline_duration_ms: 2000,
    inflection_rep_index: withInflection ? 2 : null,
    inflection_reason: withInflection ? 'consecutive_score_drop' : null,
    inflection_message: withInflection ? '力竭拐点 Rep #2' : '全程动作稳定，未出现明显力竭拐点',
    session_load_score: 25.0,
    rpe_score: withInflection ? 9 : null,
    rpe_calibration_factor: withInflection ? 1.18 : 1.0,
    error_summary: withInflection ? { SQUAT_INSUFFICIENT_DEPTH: 2 } : {},
    weakness_summary: '摘要',
    next_set_advice: '建议',
    has_recording: false,
    recording_mime_type: null,
    recording_size_bytes: null,
    recording_duration_ms: null,
    reps: [
      {
        rep_index: 1,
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
      },
      {
        rep_index: 2,
        quality_score: withInflection ? 70 : 90,
        duration_ms: withInflection ? 2900 : 2050,
        duration_sec: withInflection ? 2.9 : 2.05,
        eccentric_ms: 1100,
        min_primary_angle_deg: withInflection ? 118 : 90,
        max_trunk_lean_deg: withInflection ? 52 : 26,
        min_body_line_angle_deg: null,
        min_knee_ankle_ratio: 0.85,
        error_codes: withInflection ? ['SQUAT_INSUFFICIENT_DEPTH'] : [],
        error_explanations: [],
        angle_deviations: [],
        is_anomalous: withInflection,
        is_inflection_point: withInflection,
        has_snapshot: withInflection,
        snapshot_data_url: withInflection ? 'data:image/jpeg;base64,AAAA' : null,
        snapshot_path: null,
        snapshot_size_bytes: withInflection ? 1024 : null,
      },
      {
        rep_index: 3,
        quality_score: withInflection ? 67 : 89,
        duration_ms: 3000,
        duration_sec: 3.0,
        eccentric_ms: 1150,
        min_primary_angle_deg: withInflection ? 122 : 91,
        max_trunk_lean_deg: 48,
        min_body_line_angle_deg: null,
        min_knee_ankle_ratio: 0.82,
        error_codes: withInflection ? ['SQUAT_INSUFFICIENT_DEPTH'] : [],
        error_explanations: [],
        angle_deviations: [],
        is_anomalous: withInflection,
        is_inflection_point: false,
        has_snapshot: false,
        snapshot_data_url: null,
        snapshot_path: null,
        snapshot_size_bytes: null,
      },
    ],
  }
}

describe('Session Review timeline & formatters (FR-09 / FR-10)', () => {
  it('selects inflection rep first when present and rep 1 for clean sessions', () => {
    expect(selectInitialRepIndex(makeSampleDetail(true))).toBe(2)
    expect(selectInitialRepIndex(makeSampleDetail(false))).toBe(1)
  })

  it('builds dual-axis ECharts option with coral-red inflection markLine and red anomalous dots', () => {
    const withInflection = buildRepTimelineChartOption(makeSampleDetail(true), 2)
    expect(Array.isArray(withInflection.yAxis)).toBe(true)
    expect((withInflection.yAxis as unknown[]).length).toBe(2)

    const series = withInflection.series as Array<{
      name: string
      data: Array<{ value: number; itemStyle: { color: string } }>
      markLine?: { data: Array<{ xAxis?: string; yAxis?: number }> }
    }>
    const scoreSeries = series.find((s) => s.name === '动作质量分')
    expect(scoreSeries).toBeDefined()
    // Default theme is light: deeper green / rose shades for readable contrast on light surfaces.
    expect(scoreSeries!.data[0]!.itemStyle.color).toBe('#16A34A')
    expect(scoreSeries!.data[1]!.itemStyle.color).toBe('#E11D48')
    expect(scoreSeries!.markLine?.data.some((m) => m.xAxis === '第 2 次')).toBe(true)

    const darkOption = buildRepTimelineChartOption(makeSampleDetail(true), 2, 'dark')
    const darkSeries = darkOption.series as typeof series
    const darkScoreSeries = darkSeries.find((s) => s.name === '动作质量分')
    expect(darkScoreSeries!.data[0]!.itemStyle.color).toBe('#22C55E')
    expect(darkScoreSeries!.data[1]!.itemStyle.color).toBe('#F43F5E')

    const stableOption = buildRepTimelineChartOption(makeSampleDetail(false), 1)
    const stableScoreSeries = (stableOption.series as typeof series).find(
      (s) => s.name === '动作质量分',
    )
    expect(stableScoreSeries!.markLine?.data.some((m) => Boolean(m.xAxis))).toBe(false)
  })

  it('formats error codes, inflection reasons, and signed angle deviations clearly', () => {
    expect(formatErrorCodeLabel('SQUAT_KNEE_VALGUS')).toBe('膝盖内扣代偿')
    expect(formatInflectionReasonLabel('duration_spike_low_score')).toContain('35%')
    expect(formatAngleUnit(118, 'deg')).toBe('118.0°')
    expect(formatAngleUnit(0.71, 'ratio')).toBe('0.71')
    expect(formatSignedDeviation(13, 'deg')).toBe('+13.0°')
    expect(formatSignedDeviation(-0.07, 'ratio')).toBe('-0.07')
    expect(formatSignedDeviation(0, 'deg')).toBe('达标 (0)')
  })

  it('computes RPE calibration factors, semantic tier labels, and review display text (AC-08-3 / AC-08-4)', () => {
    expect(computeRpeCalibrationFactor(null)).toBe(1.0)
    expect(computeRpeCalibrationFactor(1)).toBe(0.7)
    expect(computeRpeCalibrationFactor(6)).toBe(1.0)
    expect(computeRpeCalibrationFactor(9)).toBe(1.18)
    expect(computeRpeCalibrationFactor(10)).toBe(1.24)

    expect(getRpeTierLabel(null)).toBe('未记录')
    expect(getRpeTierLabel(2)).toBe('1-3 轻松')
    expect(getRpeTierLabel(6)).toBe('4-6 适中')
    expect(getRpeTierLabel(8)).toBe('7-8 吃力')
    expect(getRpeTierLabel(10)).toBe('9-10 极限力竭')

    expect(formatRpeCalibrationSummary(9, 1.18)).toBe('RPE 9 · 疲劳校准 ×1.18')
    expect(formatRpeCalibrationSummary(null, 1.0)).toBe('未记录 (×1.00)')

    const trainerSource = readFileSync(resolve(__dirname, '../src/pages/TrainerPage.vue'), 'utf-8')
    expect(trainerSource).toContain('trainer-rpe-stepper')
    expect(trainerSource).toContain('NumericStepperInput')
    expect(trainerSource).toContain('记录本次 RPE')

    const reviewSource = readFileSync(
      resolve(__dirname, '../src/pages/SessionReviewPage.vue'),
      'utf-8',
    )
    expect(reviewSource).toContain('主观 RPE')
    expect(reviewSource).toContain('formatRpeCalibrationSummary')
  })
})
