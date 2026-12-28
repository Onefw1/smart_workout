import type { EChartsOption } from 'echarts'
import { DEFAULT_THEME, getChartPalette, type ThemeMode } from '@/components/themeTokens'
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
      return 'border-tint/[0.06] bg-tint/[0.025] text-linear-subtle'
    case 'upcoming':
    default:
      return 'border-tint/[0.08] bg-tint/[0.03] text-linear-muted'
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
  theme: ThemeMode = DEFAULT_THEME,
): EChartsOption {
  const p = getChartPalette(theme)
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
          color: p.markLineColor,
          type: 'dashed',
          width: 1,
        },
        label: {
          show: true,
          position: 'insideEndTop',
          formatter: '实测区 ← W0 → 预测区',
          color: p.markLineLabelText,
          backgroundColor: p.markLineLabelBg,
          borderColor: p.markLineLabelBorder,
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
      color: p.forecastAreaFill,
    },
    label: {
      show: true,
      position: 'insideTopRight',
      color: p.accentSoft,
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
      itemStyle: { color: p.riskOvertrainingItem },
      label: { color: p.riskOvertrainingLabel, fontSize: 10, fontWeight: 700 },
    })
  } else if (hasPlateau) {
    riskMarkPoints.push({
      name: '平台期',
      coord: ['W0', allWeeks[3]?.weekly_load ?? 0],
      value: '平台期',
      itemStyle: { color: p.riskPlateauItem },
      label: { color: p.riskPlateauLabel, fontSize: 10, fontWeight: 700 },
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
        lineStyle: { color: p.accentLine, width: 2.2, type: 'solid' },
        itemStyle: { color: p.accentLine, borderColor: p.accentDotRing, borderWidth: 1.5 },
        areaStyle: {
          color: {
            type: 'linear',
            x: 0,
            y: 0,
            x2: 0,
            y2: 1,
            colorStops: [
              { offset: 0, color: p.accentAreaTop },
              { offset: 1, color: p.accentAreaBottom },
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
        lineStyle: { color: p.accentLine, width: 2.2, type: 'dashed' },
        itemStyle: { color: p.accentLine },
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
        lineStyle: { color: p.qualityLine, width: 2.5, type: 'solid' },
        itemStyle: { color: p.qualityLine, borderColor: p.qualityDotRing, borderWidth: 1.5 },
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
        lineStyle: { color: p.qualityLine, width: 2.5, type: 'dashed' },
        itemStyle: { color: p.qualityLine },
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
        lineStyle: { color: p.amberLine, width: 2.2, type: 'solid' },
        itemStyle: { color: p.amberLine, borderColor: p.readinessDotRing, borderWidth: 1.5 },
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
        lineStyle: { color: p.amberLine, width: 2.2, type: 'dashed' },
        itemStyle: { color: p.amberLine },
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
            nameTextStyle: { color: p.axisName, fontSize: 11 },
            axisLabel: { color: p.axisText, fontSize: 11 },
            splitLine: { lineStyle: { color: p.splitLine, type: 'dashed' } },
          },
          {
            type: 'value',
            name: '质量分 / 准备度',
            min: 0,
            max: 100,
            interval: 20,
            nameTextStyle: { color: p.axisName, fontSize: 11 },
            axisLabel: { color: p.axisText, fontSize: 11 },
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
              nameTextStyle: { color: p.axisName, fontSize: 11 },
              axisLabel: { color: p.axisText, fontSize: 11 },
              splitLine: { lineStyle: { color: p.splitLine, type: 'dashed' } },
            },
          ]
        : [
            {
              type: 'value',
              name: mode === 'avg_quality_score' ? '周均动作质量分' : '周均综合准备度',
              min: 0,
              max: 100,
              interval: 20,
              nameTextStyle: { color: p.axisName, fontSize: 11 },
              axisLabel: { color: p.axisText, fontSize: 11 },
              splitLine: { lineStyle: { color: p.splitLine, type: 'dashed' } },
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
      backgroundColor: p.tooltipBg,
      borderColor: p.tooltipBorder,
      borderWidth: 1,
      textStyle: { color: p.tooltipText, fontSize: 12 },
      formatter: (params: unknown) => {
        const list = Array.isArray(params) ? params : [params]
        const first = list[0] as { dataIndex?: number } | undefined
        const week = typeof first?.dataIndex === 'number' ? allWeeks[first.dataIndex] : undefined
        if (!week) {
          return ''
        }
        const tag = week.is_forecast
          ? `<span style="color:${p.tooltipTagForecast};font-weight:600;">[未来预测 · 虚线]</span>`
          : `<span style="color:${p.tooltipTagHistory};font-weight:600;">[历史实测 · 实线]</span>`
        return [
          `<div style="font-weight:600;margin-bottom:4px;">${week.week_label} (${week.week_start_date} ~ ${week.week_end_date}) ${tag}</div>`,
          `<div>周训练负荷：<b style="color:${p.tooltipValueAccent};">${week.weekly_load.toFixed(1)}</b></div>`,
          `<div>周均动作质量分：<b style="color:${p.tooltipValueQuality};">${week.avg_quality_score.toFixed(1)}</b> / 100</div>`,
          `<div>周均综合准备度：<b style="color:${p.tooltipValueReadiness};">${week.avg_readiness_score.toFixed(1)}</b> / 100</div>`,
          !week.is_forecast ? `<div>记录会话数：<b>${week.sessions_count}</b> 次</div>` : '',
        ].join('')
      },
    },
    legend: {
      top: 4,
      left: 'center',
      textStyle: { color: p.legendText, fontSize: 11 },
      itemWidth: 20,
    },
    xAxis: {
      type: 'category',
      boundaryGap: false,
      data: xLabels,
      axisLine: { lineStyle: { color: p.axisLine } },
      axisLabel: {
        color: p.axisText,
        fontSize: 11,
        fontWeight: 500,
      },
    },
    yAxis: yAxis as EChartsOption['yAxis'],
    series: series as EChartsOption['series'],
  }
}
