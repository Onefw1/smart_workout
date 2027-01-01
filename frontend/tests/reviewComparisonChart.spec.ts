import { describe, expect, it } from 'vitest'
import { buildRepTimelineChartOption } from '@/components/reviewFormatters'
import type { RepMetricDetail, SessionReviewDetail } from '@/services/types'

function makeRep(
  repIndex: number,
  qualityScore: number,
  durationSec: number,
  overrides: Partial<RepMetricDetail> = {},
): RepMetricDetail {
  return {
    rep_index: repIndex,
    quality_score: qualityScore,
    duration_ms: Math.round(durationSec * 1000),
    duration_sec: durationSec,
    eccentric_ms: 1000,
    min_primary_angle_deg: 90,
    max_trunk_lean_deg: 25,
    min_body_line_angle_deg: null,
    min_knee_ankle_ratio: 0.95,
    error_codes: [],
    error_explanations: [],
    angle_deviations: [],
    is_anomalous: false,
    is_inflection_point: false,
    has_snapshot: false,
    snapshot_data_url: null,
    snapshot_path: null,
    snapshot_size_bytes: null,
    start_offset_ms: null,
    end_offset_ms: null,
    ...overrides,
  }
}

function makeDetail(
  sessionId: number,
  overallScore: number,
  inflectionRepIndex: number | null,
  reps: RepMetricDetail[],
): SessionReviewDetail {
  return {
    session_id: sessionId,
    persona_key: 'normal_trainee',
    workout_plan_id: null,
    exercise_code: 'squat',
    exercise_name: '自重深蹲',
    input_source: 'camera',
    started_at: '2026-12-31T10:00:00Z',
    ended_at: '2026-12-31T10:01:00Z',
    total_duration_ms: 20000,
    valid_reps: reps.length,
    overall_score: overallScore,
    baseline_score: 88,
    baseline_duration_ms: 2000,
    inflection_rep_index: inflectionRepIndex,
    inflection_reason: inflectionRepIndex ? 'consecutive_score_drop' : null,
    inflection_message: inflectionRepIndex
      ? `力竭拐点 Rep #${inflectionRepIndex}`
      : '全程动作稳定，未出现明显力竭拐点',
    session_load_score: 20,
    rpe_score: null,
    rpe_calibration_factor: 1,
    error_summary: {},
    weakness_summary: '摘要',
    next_set_advice: '建议',
    reps,
    has_recording: true,
    recording_mime_type: 'video/webm',
    recording_size_bytes: 1024,
    recording_duration_ms: 20000,
  }
}

describe('RepTimelineChart comparison overlay (FR-18 / AC-18-3)', () => {
  it('aligns x-axis to max rep count and overlays dashed comparison curve and inflection markLine', () => {
    const current = makeDetail(101, 88, 2, [
      makeRep(1, 91, 2.0),
      makeRep(2, 74, 2.6, { is_anomalous: true, is_inflection_point: true }),
      makeRep(3, 71, 2.8, { is_anomalous: true }),
    ])
    const baseline = makeDetail(99, 84, 4, [
      makeRep(1, 86, 2.2),
      makeRep(2, 85, 2.3),
      makeRep(3, 84, 2.4),
      makeRep(4, 70, 2.9, { is_anomalous: true, is_inflection_point: true }),
      makeRep(5, 69, 3.0, { is_anomalous: true }),
    ])

    const option = buildRepTimelineChartOption(current, 2, 'light', baseline, 1)
    const xAxis = option.xAxis as { data: string[] }
    expect(xAxis.data).toHaveLength(5)
    expect(xAxis.data[4]).toBe('第 5 次')

    const series = option.series as Array<{
      name: string
      type: string
      data: Array<number | { value?: number } | null>
      lineStyle?: { type?: string; color?: string }
      markLine?: { data: Array<{ xAxis?: string; name?: string }> }
    }>
    const comparisonSeries = series.find((s) => s.name === '对比会话质量分')
    expect(comparisonSeries).toBeDefined()
    expect(comparisonSeries?.type).toBe('line')
    expect(comparisonSeries?.lineStyle?.type).toBe('dashed')
    expect(comparisonSeries?.data).toHaveLength(5)
    expect(comparisonSeries?.data[3]).toBe(70)
    expect(comparisonSeries?.data[0]).toBe(86)

    const scoreSeries = series.find((s) => s.name === '动作质量分')
    expect(scoreSeries?.data[0]).not.toBeNull()
    expect(scoreSeries?.data[3]).toBeNull()
    expect(scoreSeries?.data[4]).toBeNull()
    expect(scoreSeries?.markLine?.data.some((m) => m.xAxis === '第 4 次')).toBe(true)
    expect(scoreSeries?.markLine?.data.some((m) => m.xAxis === '第 2 次')).toBe(true)

    const legend = option.legend as { data: string[] }
    expect(legend.data).toContain('对比会话质量分')

    // Dark theme produces a distinct readable comparison color.
    const darkOption = buildRepTimelineChartOption(current, 2, 'dark', baseline, 1)
    const darkSeries = darkOption.series as typeof series
    const darkComparison = darkSeries.find((s) => s.name === '对比会话质量分')
    expect(darkComparison?.lineStyle?.color).toBe('#A78BFA')
    expect(darkComparison?.lineStyle?.type).toBe('dashed')
  })

  it('highlights playing rep without affecting standalone rendering', () => {
    const current = makeDetail(101, 88, null, [makeRep(1, 91, 2.0), makeRep(2, 92, 2.1)])
    const option = buildRepTimelineChartOption(current, 1, 'light', null, 2)
    const series = option.series as Array<{
      name: string
      data: Array<{ itemStyle?: { borderColor?: string; borderWidth?: number } } | null>
      markLine?: { data: Array<{ xAxis?: string }> }
    }>
    const scoreSeries = series.find((s) => s.name === '动作质量分')
    expect(scoreSeries?.data[1]?.itemStyle?.borderColor).toBe('#5E6AD2')
    expect(scoreSeries?.data[1]?.itemStyle?.borderWidth).toBe(3)
    expect(scoreSeries?.markLine?.data.some((m) => Boolean(m.xAxis))).toBe(false)
    expect((option.xAxis as { data: string[] }).data).toEqual(['第 1 次', '第 2 次'])
  })
})
