import type { EChartsOption } from 'echarts'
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
    return 'border-white/[0.08] bg-white/[0.03] text-linear-muted'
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
): EChartsOption {
  const reps: RepMetricDetail[] = detail.reps
  const xLabels = reps.map((r) => `Rep ${r.rep_index}`)
  const maxDurationSec = Math.max(
    3,
    Math.ceil(Math.max(...reps.map((r) => r.duration_sec), 2.5) * 1.25),
  )

  const scoreData = reps.map((rep) => {
    const isSelected = rep.rep_index === selectedRepIndex
    const isRed = rep.is_anomalous || rep.is_inflection_point
    const baseColor = isRed ? '#F43F5E' : '#22C55E'
    return {
      value: rep.quality_score,
      repIndex: rep.rep_index,
      symbol: rep.is_inflection_point ? 'diamond' : 'circle',
      symbolSize: isSelected ? 15 : rep.is_inflection_point ? 13 : isRed ? 11 : 8,
      itemStyle: {
        color: baseColor,
        borderColor: isSelected ? '#F8FAFC' : isRed ? '#FDA4AF' : '#86EFAC',
        borderWidth: isSelected ? 3 : 2,
        shadowBlur: isSelected || isRed ? 12 : 0,
        shadowColor: isRed ? 'rgba(244, 63, 94, 0.65)' : 'rgba(34, 197, 94, 0.45)',
      },
    }
  })

  const durationData = reps.map((rep) => {
    const isSelected = rep.rep_index === selectedRepIndex
    const isRed = rep.is_anomalous || rep.is_inflection_point
    return {
      value: rep.duration_sec,
      repIndex: rep.rep_index,
      itemStyle: {
        color: isSelected
          ? 'rgba(94, 106, 210, 0.55)'
          : isRed
            ? 'rgba(244, 63, 94, 0.24)'
            : 'rgba(94, 106, 210, 0.22)',
        borderColor: isSelected ? '#828FFF' : isRed ? '#FB7185' : 'rgba(130, 143, 255, 0.55)',
        borderWidth: isSelected ? 1.5 : 1,
        borderRadius: [4, 4, 0, 0],
      },
    }
  })

  const markLineData: Array<Record<string, unknown>> = [
    {
      yAxis: detail.baseline_score,
      name: '基准质量分',
      lineStyle: {
        color: '#62666D',
        type: 'dashed',
        width: 1,
      },
      label: {
        show: true,
        position: 'insideEndTop',
        formatter: `基准 ${detail.baseline_score.toFixed(1)}`,
        color: '#8A8F98',
        fontSize: 11,
      },
    },
  ]

  if (detail.inflection_rep_index !== null) {
    const idx = reps.findIndex((r) => r.rep_index === detail.inflection_rep_index)
    if (idx >= 0) {
      markLineData.push({
        xAxis: xLabels[idx],
        name: `力竭拐点 Rep #${detail.inflection_rep_index}`,
        lineStyle: {
          color: '#F43F5E',
          type: 'dashed',
          width: 1.5,
        },
        label: {
          show: true,
          position: 'insideStartTop',
          formatter: `力竭拐点 Rep #${detail.inflection_rep_index}`,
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

  return {
    backgroundColor: 'transparent',
    animationDuration: 320,
    grid: {
      top: 50,
      left: 52,
      right: 54,
      bottom: 36,
    },
    tooltip: {
      trigger: 'axis',
      backgroundColor: '#111215',
      borderColor: 'rgba(255, 255, 255, 0.12)',
      borderWidth: 1,
      textStyle: {
        color: '#F7F8F8',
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
          ? '<span style="color:#FB7185;font-weight:600;">[力竭拐点]</span>'
          : rep.is_anomalous
            ? '<span style="color:#FDA4AF;font-weight:500;">[异常代偿 · 点击查看抓拍]</span>'
            : '<span style="color:#4ADE80;">[动作达标]</span>'
        const errList =
          rep.error_codes.length > 0
            ? `<div style="margin-top:4px;color:#FDA4AF;">错误：${rep.error_codes.map(formatErrorCodeLabel).join('、')}</div>`
            : ''
        return [
          `<div style="font-weight:600;margin-bottom:4px;">Rep #${rep.rep_index} ${statusTag}</div>`,
          `<div>动作质量分：<b style="color:#4ADE80;">${rep.quality_score.toFixed(1)}</b> / 100</div>`,
          `<div>发力耗时：<b style="color:#828FFF;">${rep.duration_sec.toFixed(2)} s</b>（离心 ${rep.eccentric_ms} ms）</div>`,
          `<div>关键极值角：<b>${rep.min_primary_angle_deg.toFixed(1)}°</b></div>`,
          errList,
        ].join('')
      },
    },
    legend: {
      top: 6,
      right: 12,
      textStyle: {
        color: '#8A8F98',
        fontSize: 11,
      },
      data: ['动作质量分', '单次耗时 (s)'],
    },
    xAxis: {
      type: 'category',
      data: xLabels,
      axisLine: { lineStyle: { color: 'rgba(255, 255, 255, 0.1)' } },
      axisLabel: {
        color: '#8A8F98',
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
        nameTextStyle: { color: '#62666D', fontSize: 11 },
        axisLabel: { color: '#62666D', fontSize: 11 },
        splitLine: { lineStyle: { color: 'rgba(255, 255, 255, 0.05)', type: 'dashed' } },
      },
      {
        type: 'value',
        name: '耗时 (s)',
        min: 0,
        max: maxDurationSec,
        nameTextStyle: { color: '#62666D', fontSize: 11 },
        axisLabel: { color: '#62666D', fontSize: 11, formatter: '{value}s' },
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
          color: '#22C55E',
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
              { offset: 0, color: 'rgba(34, 197, 94, 0.16)' },
              { offset: 1, color: 'rgba(34, 197, 94, 0.0)' },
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
    ],
  }
}
