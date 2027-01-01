import type { EChartsOption } from 'echarts'
import { DEFAULT_THEME, getChartPalette, type ThemeMode } from '@/components/themeTokens'
import type {
  AngleDeviation,
  FormErrorCode,
  InflectionReason,
  RepMetricDetail,
  SessionReviewDetail,
} from '@/services/types'

export const FORM_ERROR_LABELS: Record<FormErrorCode, string> = {
  SQUAT_INSUFFICIENT_DEPTH: '下蹲深度不足',
  SQUAT_EXCESSIVE_LEAN: '躯干过度前倾',
  SQUAT_KNEE_VALGUS: '膝盖内扣代偿',
  PUSHUP_INSUFFICIENT_DEPTH: '下放深度不足',
  PUSHUP_HIP_SAG_OR_PIKE: '塌腰/翘臀失稳',
  PUSHUP_FAST_ECCENTRIC: '离心下放过快',
  BICEP_CURL_INSUFFICIENT_RANGE: '上举幅度不足',
  BICEP_CURL_ELBOW_SWING: '肘部前移/借力晃动',
  SHOULDER_PRESS_INCOMPLETE_LOCKOUT: '顶部未推直',
  SHOULDER_PRESS_TRUNK_LEAN: '躯干过度后仰/侧倾',
  LUNGE_INSUFFICIENT_DEPTH: '下蹲深度不足',
  LUNGE_EXCESSIVE_LEAN: '躯干过度前倾',
  GLUTE_BRIDGE_INCOMPLETE_EXTENSION: '顶峰髋部未充分伸直',
  GLUTE_BRIDGE_INCOMPLETE_RESET: '下放未复位',
}

export function formatErrorCodeLabel(code: string): string {
  return (FORM_ERROR_LABELS as Record<string, string>)[code] ?? code
}

export function formatInflectionReasonLabel(reason: InflectionReason | null): string {
  if (reason === 'consecutive_score_drop') {
    return '连续 2 次质量分较基准下降 ≥ 15 分'
  }
  if (reason === 'duration_spike_low_score') {
    return '单次耗时较基准延长 ≥ 35% 且得分 < 75 分'
  }
  return '全程稳定无力竭拐点'
}

export function formatDurationMs(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) {
    return '0.0s'
  }
  return `${(ms / 1000).toFixed(1)}s`
}

export function formatAngleUnit(value: number, unit: AngleDeviation['unit']): string {
  if (unit === 'deg') {
    return `${value.toFixed(1)}°`
  }
  if (unit === 'ms') {
    return `${Math.round(value)} ms`
  }
  return value.toFixed(2)
}

export function formatSignedDeviation(delta: number, unit: AngleDeviation['unit']): string {
  if (Math.abs(delta) < 1e-6) {
    return '达标 (0)'
  }
  const sign = delta > 0 ? '+' : ''
  if (unit === 'deg') {
    return `${sign}${delta.toFixed(1)}°`
  }
  if (unit === 'ms') {
    return `${sign}${Math.round(delta)} ms`
  }
  return `${sign}${delta.toFixed(2)}`
}

export function formatSnapshotSizeKb(bytes: number | null): string {
  if (!bytes || bytes <= 0) {
    return ''
  }
  return `${(bytes / 1024).toFixed(1)} KB`
}

export function getScoreColorClass(score: number): string {
  if (score >= 85) {
    return 'text-emerald-300'
  }
  if (score >= 70) {
    return 'text-amber-300'
  }
  return 'text-rose-300'
}

export function computeRpeCalibrationFactor(rpeScore: number | null): number {
  if (rpeScore === null || !Number.isFinite(rpeScore)) {
    return 1.0
  }
  const raw = 1.0 + (rpeScore - 6) * 0.06
  const clamped = Math.max(0.7, Math.min(1.25, raw))
  return Math.round(clamped * 100) / 100
}

export function getRpeTierLabel(rpeScore: number | null): string {
  if (rpeScore === null) {
    return '未记录'
  }
  if (rpeScore <= 3) {
    return '1-3 轻松'
  }
  if (rpeScore <= 6) {
    return '4-6 适中'
  }
  if (rpeScore <= 8) {
    return '7-8 吃力'
  }
  return '9-10 极限力竭'
}

export function getRpeBadgeClass(rpeScore: number | null): string {
  if (rpeScore === null) {
    return 'border-tint/[0.08] bg-tint/[0.03] text-linear-muted'
  }
  if (rpeScore <= 3) {
    return 'border-athletic-emerald/35 bg-athletic-emerald/[0.09] text-emerald-200'
  }
  if (rpeScore <= 6) {
    return 'border-linear-accent/40 bg-linear-accent/[0.12] text-indigo-200'
  }
  if (rpeScore <= 8) {
    return 'border-athletic-amber/35 bg-athletic-amber/[0.1] text-amber-200'
  }
  return 'border-athletic-crimson/40 bg-athletic-crimson/[0.12] text-rose-200'
}

export function formatRpeCalibrationSummary(
  rpeScore: number | null,
  calibrationFactor?: number | null,
): string {
  const factor =
    typeof calibrationFactor === 'number' && Number.isFinite(calibrationFactor)
      ? calibrationFactor
      : computeRpeCalibrationFactor(rpeScore)
  if (rpeScore === null) {
    return `未记录 (×${factor.toFixed(2)})`
  }
  return `RPE ${rpeScore} · 疲劳校准 ×${factor.toFixed(2)}`
}

export function selectInitialRepIndex(detail: SessionReviewDetail): number | null {
  if (detail.reps.length === 0) {
    return null
  }
  if (detail.inflection_rep_index !== null) {
    const inflectionRep = detail.reps.find((r) => r.rep_index === detail.inflection_rep_index)
    if (inflectionRep) {
      return inflectionRep.rep_index
    }
  }
  const firstAnomalousWithSnap = detail.reps.find((r) => r.is_anomalous && r.has_snapshot)
  if (firstAnomalousWithSnap) {
    return firstAnomalousWithSnap.rep_index
  }
  const firstAnomalous = detail.reps.find((r) => r.is_anomalous)
  if (firstAnomalous) {
    return firstAnomalous.rep_index
  }
  return detail.reps[0]!.rep_index
}

export function buildRepTimelineChartOption(
  detail: SessionReviewDetail,
  selectedRepIndex: number | null,
  theme: ThemeMode = DEFAULT_THEME,
  comparisonDetail: SessionReviewDetail | null = null,
  playingRepIndex: number | null = null,
): EChartsOption {
  const p = getChartPalette(theme)
  const reps: RepMetricDetail[] = detail.reps
  const maxRepCount = Math.max(reps.length, comparisonDetail?.reps.length ?? 0)
  const xLabels = Array.from({ length: maxRepCount }, (_, idx) => `第 ${idx + 1} 次`)
  const maxDurationSec = Math.max(
    3,
    Math.ceil(Math.max(...reps.map((r) => r.duration_sec), 2.5) * 1.25),
  )

  const scoreMapped = reps.map((rep) => {
    const isSelected = rep.rep_index === selectedRepIndex
    const isPlaying = rep.rep_index === playingRepIndex
    const isRed = rep.is_anomalous || rep.is_inflection_point
    const baseColor = isRed ? p.roseLine : p.qualityLine
    return {
      value: rep.quality_score,
      repIndex: rep.rep_index,
      symbol: rep.is_inflection_point ? 'diamond' : 'circle',
      symbolSize: isSelected ? 15 : rep.is_inflection_point ? 13 : isRed ? 11 : 8,
      itemStyle: {
        color: baseColor,
        borderColor: isSelected
          ? p.scorePointSelectedRing
          : isPlaying
            ? p.accentLine
            : isRed
              ? p.scorePointErrorRing
              : p.scorePointOkRing,
        borderWidth: isSelected || isPlaying ? 3 : 2,
        shadowBlur: isSelected || isPlaying || isRed ? 12 : 0,
        shadowColor: isRed
          ? 'rgba(244, 63, 94, 0.65)'
          : isPlaying
            ? 'rgba(94, 106, 210, 0.55)'
            : 'rgba(34, 197, 94, 0.45)',
      },
    }
  })
  const scoreData: Array<(typeof scoreMapped)[number] | null> = [...scoreMapped]
  while (scoreData.length < maxRepCount) {
    scoreData.push(null)
  }

  const durationMapped = reps.map((rep) => {
    const isSelected = rep.rep_index === selectedRepIndex
    const isRed = rep.is_anomalous || rep.is_inflection_point
    return {
      value: rep.duration_sec,
      repIndex: rep.rep_index,
      itemStyle: {
        color: isSelected ? p.barSelectedFill : isRed ? p.barErrorFill : p.barMutedFill,
        borderColor: isSelected
          ? p.barSelectedBorder
          : isRed
            ? p.barErrorBorder
            : p.barMutedBorder,
        borderWidth: isSelected ? 1.5 : 1,
        borderRadius: [4, 4, 0, 0],
      },
    }
  })
  const durationData: Array<(typeof durationMapped)[number] | null> = [...durationMapped]
  while (durationData.length < maxRepCount) {
    durationData.push(null)
  }

  const markLineData: Array<Record<string, unknown>> = [
    {
      yAxis: detail.baseline_score,
      name: '基准质量分',
      lineStyle: {
        color: p.markLineColor,
        type: 'dashed',
        width: 1,
      },
      label: {
        show: true,
        position: 'insideEndTop',
        formatter: `基准 ${detail.baseline_score.toFixed(1)}`,
        color: p.axisText,
        fontSize: 11,
      },
    },
  ]

  if (detail.inflection_rep_index !== null) {
    const idx = reps.findIndex((r) => r.rep_index === detail.inflection_rep_index)
    if (idx >= 0) {
      markLineData.push({
        xAxis: xLabels[idx],
        name: `力竭拐点 第 ${detail.inflection_rep_index} 次`,
        lineStyle: {
          color: p.roseLine,
          type: 'dashed',
          width: 1.5,
        },
        label: {
          show: true,
          position: 'insideStartTop',
          formatter: `力竭拐点 第 ${detail.inflection_rep_index} 次`,
          color: '#FFE4E6',
          backgroundColor: 'rgba(244, 63, 94, 0.8)',
          padding: [3, 7],
          borderRadius: 5,
          fontSize: 11,
          fontWeight: 500,
        },
      })
    }
  }

  if (
    comparisonDetail &&
    comparisonDetail.inflection_rep_index !== null
  ) {
    const comparisonIdx = comparisonDetail.reps.findIndex(
      (r) => r.rep_index === comparisonDetail.inflection_rep_index,
    )
    if (comparisonIdx >= 0 && comparisonIdx < xLabels.length) {
      markLineData.push({
        xAxis: xLabels[comparisonIdx],
        name: `对比拐点 第 ${comparisonDetail.inflection_rep_index} 次`,
        lineStyle: {
          color: p.comparisonLine,
          type: 'dashed',
          width: 1.5,
          opacity: 0.75,
        },
        label: {
          show: true,
          position: 'insideEndBottom',
          formatter: `对比拐点 第 ${comparisonDetail.inflection_rep_index} 次`,
          color: p.comparisonLabelText,
          backgroundColor: p.comparisonLine,
          padding: [3, 7],
          borderRadius: 5,
          fontSize: 10,
          fontWeight: 500,
        },
      })
    }
  }

  const legendData = ['动作质量分', '单次耗时 (s)']
  if (comparisonDetail) {
    legendData.push('对比会话质量分')
  }

  const comparisonScoreData: Array<number | null> | null = comparisonDetail
    ? Array.from({ length: maxRepCount }, (_, idx) => {
        const rep = comparisonDetail.reps[idx]
        return rep ? rep.quality_score : null
      })
    : null

  const comparisonSeries =
    comparisonDetail && comparisonScoreData
      ? [
          {
            name: '对比会话质量分',
            type: 'line' as const,
            yAxisIndex: 0,
            smooth: 0.25,
            symbol: 'emptyCircle',
            symbolSize: 7,
            z: 1,
            lineStyle: {
              color: p.comparisonLine,
              width: 1.8,
              type: 'dashed' as const,
              opacity: 0.65,
            },
            itemStyle: {
              color: p.comparisonLine,
              opacity: 0.75,
              borderColor: p.tooltipBg,
              borderWidth: 1,
            },
            data: comparisonScoreData,
          },
        ]
      : []

  return {
    backgroundColor: 'transparent',
    animationDuration: 320,
    grid: {
      top: 54,
      left: 52,
      right: 54,
      bottom: 36,
    },
    tooltip: {
      trigger: 'axis',
      backgroundColor: p.tooltipBg,
      borderColor: p.tooltipBorder,
      borderWidth: 1,
      textStyle: {
        color: p.tooltipText,
        fontSize: 12,
      },
      formatter: (params: unknown) => {
        const list = Array.isArray(params) ? params : [params]
        const first = list[0] as { dataIndex?: number } | undefined
        const rep = typeof first?.dataIndex === 'number' ? reps[first.dataIndex] : undefined
        if (!rep) {
          return ''
        }
        const statusTag = rep.is_inflection_point
          ? `<span style="color:${p.tooltipTagError};font-weight:600;">[力竭拐点]</span>`
          : rep.is_anomalous
            ? `<span style="color:${p.tooltipTagError};font-weight:500;">[异常代偿 · 点击查看抓拍]</span>`
            : `<span style="color:${p.tooltipTagOk};">[动作达标]</span>`
        const errList =
          rep.error_codes.length > 0
            ? `<div style="margin-top:4px;color:${p.tooltipErrorText};">错误：${rep.error_codes.map(formatErrorCodeLabel).join('、')}</div>`
            : ''
        const dataIndex = first?.dataIndex
        const comparisonRep =
          comparisonDetail && typeof dataIndex === 'number'
            ? comparisonDetail.reps[dataIndex]
            : undefined
        const comparisonLine = comparisonRep
          ? `<div style="margin-top:4px;color:${p.comparisonLine};">对比会话 #${comparisonDetail?.session_id}：<b>${comparisonRep.quality_score.toFixed(1)}</b> 分</div>`
          : ''
        return [
          `<div style="font-weight:600;margin-bottom:4px;">第 ${rep.rep_index} 次 ${statusTag}</div>`,
          `<div>动作质量分：<b style="color:${p.tooltipValueQuality};">${rep.quality_score.toFixed(1)}</b> / 100</div>`,
          `<div>发力耗时：<b style="color:${p.tooltipValueAccent};">${rep.duration_sec.toFixed(2)} s</b>（离心 ${rep.eccentric_ms} ms）</div>`,
          `<div>关键极值角：<b>${rep.min_primary_angle_deg.toFixed(1)}°</b></div>`,
          errList,
          comparisonLine,
        ].join('')
      },
    },
    legend: {
      top: 6,
      right: 12,
      textStyle: {
        color: p.legendText,
        fontSize: 11,
      },
      data: legendData,
    },
    xAxis: {
      type: 'category',
      data: xLabels,
      axisLine: { lineStyle: { color: p.axisLine } },
      axisLabel: {
        color: p.axisText,
        fontSize: 11,
      },
      axisTick: { alignWithLabel: true },
    },
    yAxis: [
      {
        type: 'value',
        name: '质量分',
        min: 0,
        max: 100,
        interval: 20,
        nameTextStyle: { color: p.axisName, fontSize: 11 },
        axisLabel: { color: p.axisText, fontSize: 11 },
        splitLine: { lineStyle: { color: p.splitLine, type: 'dashed' } },
      },
      {
        type: 'value',
        name: '耗时 (s)',
        min: 0,
        max: maxDurationSec,
        nameTextStyle: { color: p.axisName, fontSize: 11 },
        axisLabel: { color: p.axisText, fontSize: 11, formatter: '{value}s' },
        splitLine: { show: false },
      },
    ],
    series: [
      {
        name: '单次耗时 (s)',
        type: 'bar',
        yAxisIndex: 1,
        barMaxWidth: 24,
        data: durationData,
      },
      {
        name: '动作质量分',
        type: 'line',
        yAxisIndex: 0,
        smooth: 0.25,
        lineStyle: {
          color: p.qualityLine,
          width: 2,
        },
        areaStyle: {
          color: {
            type: 'linear',
            x: 0,
            y: 0,
            x2: 0,
            y2: 1,
            colorStops: [
              { offset: 0, color: p.qualityAreaTop },
              { offset: 1, color: p.qualityAreaBottom },
            ],
          },
        },
        data: scoreData,
        markLine: {
          symbol: ['none', 'none'],
          silent: true,
          data: markLineData as never,
        },
      },
      ...comparisonSeries,
    ],
  }
}
