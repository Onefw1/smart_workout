import { describe, expect, it } from 'vitest'
import {
  buildDualTrackTrendChartOption,
  formatAuditTimestamp,
  getPlanDayStatusBadgeClass,
  getRiskAlertBannerClass,
} from '@/components/analyticsFormatters'
import { getAnalyticsTrends, getPlanAuditLogs } from '@/services/analyticsApi'
import type { AnalyticsTrendsResponse } from '@/services/types'

function makeSampleTrends(alertType: 'none' | 'overtraining' | 'plateau'): AnalyticsTrendsResponse {
  return {
    persona_key: alertType === 'overtraining' ? 'overtrained_alert' : 'normal_trainee',
    calculated_at: '2026-12-26T12:00:00Z',
    history_weeks: [
      {
        week_label: 'W-3',
        week_start_date: '2026-11-29',
        week_end_date: '2026-12-05',
        is_forecast: false,
        weekly_load: 180,
        avg_quality_score: 84,
        avg_readiness_score: 82,
        sessions_count: 3,
      },
      {
        week_label: 'W-2',
        week_start_date: '2026-12-06',
        week_end_date: '2026-12-12',
        is_forecast: false,
        weekly_load: 192,
        avg_quality_score: 85.4,
        avg_readiness_score: 83,
        sessions_count: 3,
      },
      {
        week_label: 'W-1',
        week_start_date: '2026-12-13',
        week_end_date: '2026-12-19',
        is_forecast: false,
        weekly_load: 204,
        avg_quality_score: 86.5,
        avg_readiness_score: 84,
        sessions_count: 3,
      },
      {
        week_label: 'W0',
        week_start_date: '2026-12-20',
        week_end_date: '2026-12-26',
        is_forecast: false,
        weekly_load: alertType === 'overtraining' ? 738 : 215.2,
        avg_quality_score: alertType === 'overtraining' ? 73.6 : 88.8,
        avg_readiness_score: alertType === 'overtraining' ? 42 : 85,
        sessions_count: 3,
      },
    ],
    forecast_weeks: [
      {
        week_label: 'W+1',
        week_start_date: '2026-12-27',
        week_end_date: '2027-01-02',
        is_forecast: true,
        weekly_load: 224.8,
        avg_quality_score: 89.2,
        avg_readiness_score: 85.4,
        sessions_count: 0,
      },
      {
        week_label: 'W+2',
        week_start_date: '2027-01-03',
        week_end_date: '2027-01-09',
        is_forecast: true,
        weekly_load: 230.1,
        avg_quality_score: 90.0,
        avg_readiness_score: 85.8,
        sessions_count: 0,
      },
    ],
    acwr_7d_28d: alertType === 'overtraining' ? 1.87 : 1.09,
    consecutive_low_readiness_days: alertType === 'overtraining' ? 3 : 0,
    quality_score_2w_delta: alertType === 'overtraining' ? -11.9 : 3.0,
    risk_alerts:
      alertType === 'none'
        ? []
        : [
            {
              alert_type: alertType,
              severity: alertType === 'overtraining' ? 'critical' : 'warning',
              title: alertType === 'overtraining' ? '连续过劳风险预警' : '训练平台期预警',
              message: '测试预警说明',
              recommendation: '测试处置建议',
              trigger_metrics: { acwr_7d_28d: 1.87 },
            },
          ],
  }
}

describe('Analytics & Plan dual-track chart and API client (FR-11 / FR-12)', () => {
  it('builds 6-week ECharts option with solid history (W-3..W0) and dashed forecast (W+1..W+2)', () => {
    const option = buildDualTrackTrendChartOption(makeSampleTrends('overtraining'), 'combined')
    const xAxis = option.xAxis as { data: string[] }
    expect(xAxis.data).toEqual(['W-3', 'W-2', 'W-1', 'W0', 'W+1', 'W+2'])

    const series = option.series as Array<{
      name: string
      lineStyle: { type: string }
      data: Array<number | null>
      markPoint?: { data: Array<{ name: string }> }
    }>

    const loadHistory = series.find((s) => s.name === '周负荷 (实测)')
    const loadForecast = series.find((s) => s.name === '周负荷 (预测)')
    expect(loadHistory?.lineStyle.type).toBe('solid')
    expect(loadHistory?.data.slice(0, 4).every((v) => typeof v === 'number')).toBe(true)
    expect(loadHistory?.data.slice(4)).toEqual([null, null])

    expect(loadForecast?.lineStyle.type).toBe('dashed')
    expect(loadForecast?.data.slice(0, 3)).toEqual([null, null, null])
    expect(loadForecast?.data.slice(3).every((v) => typeof v === 'number')).toBe(true)
    expect(loadHistory?.markPoint?.data[0]?.name).toBe('过劳风险')

    // Single-metric mode produces 2 series (solid + dashed)
    const qualityOnly = buildDualTrackTrendChartOption(makeSampleTrends('plateau'), 'avg_quality_score')
    expect((qualityOnly.series as unknown[]).length).toBe(2)
  })

  it('calls /api/v1/analytics/trends and /api/v1/analytics/audit-logs with persona_key', async () => {
    const requestedUrls: string[] = []
    const mockFetch = (async (input: string | URL | Request) => {
      const url = String(input)
      requestedUrls.push(url)
      if (url.includes('/trends')) {
        return new Response(JSON.stringify(makeSampleTrends('none')), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(
        JSON.stringify({
          persona_key: 'normal_trainee',
          total: 0,
          items: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }) as typeof fetch

    const trendsRes = await getAnalyticsTrends('normal_trainee', {
      baseUrl: 'http://localhost:8000',
      fetchImpl: mockFetch,
    })
    const logsRes = await getPlanAuditLogs('normal_trainee', 15, {
      baseUrl: 'http://localhost:8000',
      fetchImpl: mockFetch,
    })

    expect(trendsRes.history_weeks).toHaveLength(4)
    expect(trendsRes.forecast_weeks).toHaveLength(2)
    expect(logsRes.total).toBe(0)
    expect(requestedUrls[0]).toBe('http://localhost:8000/api/v1/analytics/trends?persona_key=normal_trainee')
    expect(requestedUrls[1]).toBe(
      'http://localhost:8000/api/v1/analytics/audit-logs?persona_key=normal_trainee&limit=15',
    )
  })

  it('formats status badges, risk alert banners, and audit timestamps cleanly', () => {
    expect(getPlanDayStatusBadgeClass('adjusted')).toContain('athletic-cyan')
    expect(getPlanDayStatusBadgeClass('completed')).toContain('athletic-emerald')
    expect(
      getRiskAlertBannerClass({
        alert_type: 'overtraining',
        severity: 'critical',
        title: 't',
        message: 'm',
        recommendation: 'r',
        trigger_metrics: {},
      }).container,
    ).toContain('athletic-crimson')
    expect(formatAuditTimestamp('2026-12-26T12:00:00Z')).toContain('2026')
  })
})
