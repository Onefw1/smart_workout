import type { EChartsOption } from 'echarts'
import type {
  AnalyticsTrendsResponse,
  PlanDayStatus,
  RiskAlert,
  WeeklyTrendPoint,
} from '@/services/types'

export type TrendMetricMode = 'combined' | 'weekly_load' | 'avg_quality_score' | 'avg_readiness_score'

export interface TrendModeDefinition {
  key: TrendMetricMode
  label: string
}

export const TREND_MODE_DEFINITIONS: ReadonlyArray<TrendModeDefinition> = [
  { key: 'combined', label: '双轨全景' },
  { key: 'weekly_load', label: '周训练负荷' },
  { key: 'avg_quality_score', label: '动作质量分' },
  { key: 'avg_readiness_score', label: '综合准备度' },
]

export function formatAuditTimestamp(iso: string): string {
  const dt = new Date(iso)
  if (Number.isNaN(dt.getTime())) {
    return iso
  }
  return dt.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

export function getPlanDayStatusBadgeClass(status: PlanDayStatus): string {
  switch (status) {
    case 'completed':
      return 'border-athletic-emerald/35 bg-athletic-emerald/[0.08] text-emerald-200'
    case 'adjusted':
      return 'border-athletic-cyan/40 bg-athletic-cyan/[0.1] text-cyan-200'
    case 'scheduled_today':
      return 'border-linear-accent/45 bg-linear-accent/[0.14] text-indigo-200'
    case 'rest':
      return 'border-white/[0.06] bg-white/[0.025] text-linear-subtle'
    case 'upcoming':
    default:
      return 'border-white/[0.08] bg-white/[0.03] text-linear-muted'
  }
}

export function getRiskAlertBannerClass(alert: RiskAlert): {
  container: string
  badge: string
  title: string
} {
  if (alert.severity === 'critical' || alert.alert_type === 'overtraining') {
    return {
      container: 'border-athletic-crimson/35 bg-athletic-crimson/[0.07]',
      badge: 'border-athletic-crimson/40 bg-athletic-crimson/[0.12] text-rose-200',
      title: 'text-rose-200',
    }
  }
  return {
    container: 'border-athletic-amber/35 bg-athletic-amber/[0.07]',
    badge: 'border-athletic-amber/40 bg-athletic-amber/[0.12] text-amber-200',
    title: 'text-amber-200',
  }
}

function splitHistoryAndForecast(
  allWeeks: WeeklyTrendPoint[],
  selector: (w: WeeklyTrendPoint) => number,
): {
  historyValues: Array<number | null>
  forecastValues: Array<number | null>
} {
  // Indices 0..3 are W-3..W0 (history), 4..5 are W+1..W+2 (forecast).
  // Forecast dashed line anchors at index 3 (W0) so the curve connects seamlessly.
  const historyValues: Array<number | null> = allWeeks.map((w, idx) =>
    idx <= 3 ? selector(w) : null,
  )
  const forecastValues: Array<number | null> = allWeeks.map((w, idx) =>
    idx >= 3 ? selector(w) : null,
  )
  return { historyValues, forecastValues }
}

export function buildDualTrackTrendChartOption(
  trends: AnalyticsTrendsResponse,
  mode: TrendMetricMode = 'combined',
): EChartsOption {
  const allWeeks: WeeklyTrendPoint[] = [...trends.history_weeks, ...trends.forecast_weeks]
  const xLabels = allWeeks.map((w) => w.week_label)
  const maxLoad = Math.max(
    100,
    Math.ceil(Math.max(...allWeeks.map((w) => w.weekly_load), 200) * 1.18),
  )

  const hasOvertraining = trends.risk_alerts.some((a) => a.alert_type === 'overtraining')
  const hasPlateau = trends.risk_alerts.some((a) => a.alert_type === 'plateau')

  const loadSplit = splitHistoryAndForecast(allWeeks, (w) => w.weekly_load)
  const qualitySplit = splitHistoryAndForecast(allWeeks, (w) => w.avg_quality_score)
  const readinessSplit = splitHistoryAndForecast(allWeeks, (w) => w.avg_readiness_score)

  const splitMarkLine = {
    symbol: ['none', 'none'],
    silent: true,
    data: [
      {
        xAxis: 'W0',
        lineStyle: {
          color: '#62666D',
          type: 'dashed',
          width: 1,
        },
        label: {
          show: true,
          position: 'insideEndTop',
          formatter: '实测区 ← W0 → 预测区',
          color: '#D0D6E0',
          backgroundColor: 'rgba(15, 16, 18, 0.94)',
          borderColor: 'rgba(255, 255, 255, 0.12)',
          borderWidth: 1,
          borderRadius: 5,
          padding: [3, 8],
          fontSize: 11,
        },
      },
    ],
  }

  const forecastArea = {
    silent: true,
    itemStyle: {
      color: 'rgba(94, 106, 210, 0.06)',
    },
    label: {
      show: true,
      position: 'insideTopRight',
      color: '#828FFF',
      fontSize: 11,
      padding: [6, 10, 0, 0],
    },
    data: [[{ name: '未来 2 周确定性预测', xAxis: 'W0' }, { xAxis: 'W+2' }]],
  }

  const riskMarkPoints: Array<Record<string, unknown>> = []
  if (hasOvertraining) {
    riskMarkPoints.push({
      name: '过劳风险',
      coord: ['W0', allWeeks[3]?.weekly_load ?? 0],
      value: `ACWR ${trends.acwr_7d_28d.toFixed(2)}`,
      itemStyle: { color: '#F43F5E' },
      label: { color: '#FFF1F2', fontSize: 10, fontWeight: 700 },
    })
  } else if (hasPlateau) {
    riskMarkPoints.push({
      name: '平台期',
      coord: ['W0', allWeeks[3]?.weekly_load ?? 0],
      value: '平台期',
      itemStyle: { color: '#F59E0B' },
      label: { color: '#0F172A', fontSize: 10, fontWeight: 700 },
    })
  }

  const series: Array<Record<string, unknown>> = []
  const showLoad = mode === 'combined' || mode === 'weekly_load'
  const showQuality = mode === 'combined' || mode === 'avg_quality_score'
  const showReadiness = mode === 'combined' || mode === 'avg_readiness_score'

  const loadAxisIndex = 0
  const scoreAxisIndex = mode === 'combined' ? 1 : 0

  if (showLoad) {
    series.push(
      {
        name: '周负荷 (实测)',
        type: 'line',
        yAxisIndex: loadAxisIndex,
        smooth: 0.25,
        symbol: 'circle',
        symbolSize: 7,
        lineStyle: { color: '#7481EC', width: 2.2, type: 'solid' },
        itemStyle: { color: '#7481EC', borderColor: '#0F1012', borderWidth: 1.5 },
        areaStyle: {
          color: {
            type: 'linear',
            x: 0,
            y: 0,
            x2: 0,
            y2: 1,
            colorStops: [
              { offset: 0, color: 'rgba(94, 106, 210, 0.22)' },
              { offset: 1, color: 'rgba(94, 106, 210, 0.0)' },
            ],
          },
        },
        data: loadSplit.historyValues,
        markLine: splitMarkLine,
        markArea: forecastArea,
        markPoint:
          riskMarkPoints.length > 0
            ? {
                symbolSize: 54,
                data: riskMarkPoints,
              }
            : undefined,
      },
      {
        name: '周负荷 (预测)',
        type: 'line',
        yAxisIndex: loadAxisIndex,
        smooth: 0.25,
        symbol: 'emptyCircle',
        symbolSize: 7,
        lineStyle: { color: '#7481EC', width: 2.2, type: 'dashed' },
        itemStyle: { color: '#7481EC' },
        data: loadSplit.forecastValues,
      },
    )
  }

  if (showQuality) {
    series.push(
      {
        name: '质量分 (实测)',
        type: 'line',
        yAxisIndex: scoreAxisIndex,
        smooth: 0.25,
        symbol: 'circle',
        symbolSize: 7,
        lineStyle: { color: '#22C55E', width: 2.5, type: 'solid' },
        itemStyle: { color: '#22C55E', borderColor: '#0F172A', borderWidth: 1.5 },
        data: qualitySplit.historyValues,
        markLine: !showLoad ? splitMarkLine : undefined,
        markArea: !showLoad ? forecastArea : undefined,
      },
      {
        name: '质量分 (预测)',
        type: 'line',
        yAxisIndex: scoreAxisIndex,
        smooth: 0.25,
        symbol: 'emptyCircle',
        symbolSize: 7,
        lineStyle: { color: '#22C55E', width: 2.5, type: 'dashed' },
        itemStyle: { color: '#22C55E' },
        data: qualitySplit.forecastValues,
      },
    )
  }

  if (showReadiness) {
    series.push(
      {
        name: '准备度 (实测)',
        type: 'line',
        yAxisIndex: scoreAxisIndex,
        smooth: 0.25,
        symbol: 'diamond',
        symbolSize: 7,
        lineStyle: { color: '#F59E0B', width: 2.2, type: 'solid' },
        itemStyle: { color: '#F59E0B', borderColor: '#0F172A', borderWidth: 1.5 },
        data: readinessSplit.historyValues,
        markLine: !showLoad && !showQuality ? splitMarkLine : undefined,
        markArea: !showLoad && !showQuality ? forecastArea : undefined,
      },
      {
        name: '准备度 (预测)',
        type: 'line',
        yAxisIndex: scoreAxisIndex,
        smooth: 0.25,
        symbol: 'emptyDiamond',
        symbolSize: 7,
        lineStyle: { color: '#F59E0B', width: 2.2, type: 'dashed' },
        itemStyle: { color: '#F59E0B' },
        data: readinessSplit.forecastValues,
      },
    )
  }

  const yAxis =
    mode === 'combined'
      ? [
          {
            type: 'value',
            name: '周负荷',
            min: 0,
            max: maxLoad,
            nameTextStyle: { color: '#62666D', fontSize: 11 },
            axisLabel: { color: '#62666D', fontSize: 11 },
            splitLine: { lineStyle: { color: 'rgba(255, 255, 255, 0.05)', type: 'dashed' } },
          },
          {
            type: 'value',
            name: '质量分 / 准备度',
            min: 0,
            max: 100,
            interval: 20,
            nameTextStyle: { color: '#62666D', fontSize: 11 },
            axisLabel: { color: '#62666D', fontSize: 11 },
            splitLine: { show: false },
          },
        ]
      : mode === 'weekly_load'
        ? [
            {
              type: 'value',
              name: '周训练总负荷',
              min: 0,
              max: maxLoad,
              nameTextStyle: { color: '#62666D', fontSize: 11 },
              axisLabel: { color: '#62666D', fontSize: 11 },
              splitLine: { lineStyle: { color: 'rgba(255, 255, 255, 0.05)', type: 'dashed' } },
            },
          ]
        : [
            {
              type: 'value',
              name: mode === 'avg_quality_score' ? '周均动作质量分' : '周均综合准备度',
              min: 0,
              max: 100,
              interval: 20,
              nameTextStyle: { color: '#62666D', fontSize: 11 },
              axisLabel: { color: '#62666D', fontSize: 11 },
              splitLine: { lineStyle: { color: 'rgba(255, 255, 255, 0.05)', type: 'dashed' } },
            },
          ]

  return {
    backgroundColor: 'transparent',
    animationDuration: 320,
    grid: {
      top: 56,
      left: 56,
      right: mode === 'combined' ? 56 : 28,
      bottom: 36,
    },
    tooltip: {
      trigger: 'axis',
      backgroundColor: '#111215',
      borderColor: 'rgba(255, 255, 255, 0.12)',
      borderWidth: 1,
      textStyle: { color: '#F7F8F8', fontSize: 12 },
      formatter: (params: unknown) => {
        const list = Array.isArray(params) ? params : [params]
        const first = list[0] as { dataIndex?: number } | undefined
        const week = typeof first?.dataIndex === 'number' ? allWeeks[first.dataIndex] : undefined
        if (!week) {
          return ''
        }
        const tag = week.is_forecast
          ? '<span style="color:#828FFF;font-weight:600;">[未来预测 · 虚线]</span>'
          : '<span style="color:#4ADE80;font-weight:600;">[历史实测 · 实线]</span>'
        return [
          `<div style="font-weight:600;margin-bottom:4px;">${week.week_label} (${week.week_start_date} ~ ${week.week_end_date}) ${tag}</div>`,
          `<div>周训练负荷：<b style="color:#828FFF;">${week.weekly_load.toFixed(1)}</b></div>`,
          `<div>周均动作质量分：<b style="color:#4ADE80;">${week.avg_quality_score.toFixed(1)}</b> / 100</div>`,
          `<div>周均综合准备度：<b style="color:#FBBF24;">${week.avg_readiness_score.toFixed(1)}</b> / 100</div>`,
          !week.is_forecast ? `<div>记录会话数：<b>${week.sessions_count}</b> 次</div>` : '',
        ].join('')
      },
    },
    legend: {
      top: 4,
      left: 'center',
      textStyle: { color: '#8A8F98', fontSize: 11 },
      itemWidth: 20,
    },
    xAxis: {
      type: 'category',
      boundaryGap: false,
      data: xLabels,
      axisLine: { lineStyle: { color: 'rgba(255, 255, 255, 0.1)' } },
      axisLabel: {
        color: '#8A8F98',
        fontSize: 11,
        fontWeight: 500,
      },
    },
    yAxis: yAxis as EChartsOption['yAxis'],
    series: series as EChartsOption['series'],
  }
}
