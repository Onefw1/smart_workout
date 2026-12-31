import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildA4ImagePdf } from '@/components/report/pdfWriter'
import { downloadPdfBytes, renderAnalyticsReportPages, renderSessionReportPages } from '@/components/report/reportCanvasRenderer'
import {
  REPORT_SAFETY_DISCLAIMER,
  type AnalyticsReportModel,
  type SessionReportModel,
  type WeeklyPlanRow,
} from '@/components/report/reportBuilder'
import { MUSCLE_GROUP_KEYS } from '@/services/types'

const TINY_IMAGE_DATA_URL = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString('base64')}`

const MUSCLE_NAMES = [
  '胸大肌',
  '三角肌',
  '核心腹肌',
  '股四头肌',
  '背阔肌/上背',
  '肱三头肌',
  '下背竖脊肌',
  '臀大肌',
  '腘绳肌',
  '小腿肌群',
]

function makeSessionModel(clean = false): SessionReportModel {
  return {
    kind: 'session',
    documentTitle: '单次动作生物力学复盘报告',
    generatedAtLabel: '2026-12-31 19:30',
    personaLabel: '连续过劳预警者',
    sessionIdLabel: '#10',
    inputSourceLabel: '预录测试视频流',
    summaryRows: [
      { label: '动作名称', value: '自重深蹲' },
      { label: '综合评分', value: '76.0 分 / 100（前 3 次基准 90.0 分）', tone: 'warn' },
      { label: '有效次数', value: '3 次' },
      { label: '总耗时', value: '20.0s' },
      { label: 'RPE 校准倍率', value: 'RPE 9 · 疲劳校准 ×1.18（9-10 极限力竭）', tone: 'danger' },
      { label: '力竭拐点结论', value: '力竭拐点 Rep #2', tone: 'danger' },
    ],
    chartOption: {},
    chartCaption: '左轴为单次动作质量分，右轴为单次发力耗时。',
    weaknessSummary: '下蹲深度不足是本次训练最主要的代偿短板，需要重点改善。',
    nextSetAdvice: '下组训练降低负荷并优先保证下蹲深度。',
    errorItems: clean
      ? []
      : [{ code: 'SQUAT_INSUFFICIENT_DEPTH', label: '下蹲深度不足', count: 2 }],
    hasErrors: !clean,
    cleanSession: clean,
    anomalyCount: clean ? 0 : 2,
    anomalyItems: clean
      ? []
      : [
          {
            repIndex: 2,
            repLabel: '第 2 次动作',
            qualityScoreText: '70.0 分',
            durationText: '2.90s',
            isInflectionPoint: true,
            snapshotSrc: TINY_IMAGE_DATA_URL,
            errorLabels: ['下蹲深度不足'],
            explanations: [
              {
                label: '下蹲深度不足',
                cause: '下蹲最低点膝关节未达到目标屈曲深度。',
                cue: '下蹲再深一点。',
              },
            ],
            deviations: [
              {
                jointName: '最小膝角',
                measured: '118.0°',
                targetRange: '≤ 105°',
                deviation: '+13.0°',
                isError: true,
              },
            ],
          },
        ],
    anomalyOverflowCount: 0,
    anomalyNote: clean ? '全程姿态达标：本组全部动作均符合生物力学标准。' : '另有 1 次异常动作未保留抓拍图。',
    disclaimer: REPORT_SAFETY_DISCLAIMER,
  }
}

function makeWeeklyRows(): WeeklyPlanRow[] {
  return Array.from({ length: 7 }, (_, idx) => {
    const isRest = idx === 1 || idx === 3 || idx === 6
    return {
      planDate: `2026-12-${String(28 + idx).padStart(2, '0')}`,
      dayLabel: ['周一', '周二', '周三', '周四', '周五', '周六', '周日'][idx] ?? '',
      statusLabel: idx === 0 ? '已完成' : isRest ? '休息恢复' : idx === 2 ? '已智能调优' : '计划中',
      statusTone: idx === 0 ? 'ok' : 'neutral',
      title: isRest ? '主动恢复' : '下肢力量与核心稳定训练',
      focusText: isRest ? '完全休息' : '股四头肌、臀大肌',
      exercises: isRest
        ? []
        : [
            { name: '自重深蹲', prescription: '3 组 × 12 次' },
            { name: '仰卧臀桥', prescription: '3 组 × 15 次' },
          ],
      durationText: isRest ? '0 分钟' : '20 分钟',
      volumeText: isRest ? '负荷 0.0' : '负荷 42.5',
    }
  })
}

function makeAnalyticsModel(alert: boolean): AnalyticsReportModel {
  const levels = alert
    ? (['green', 'amber', 'amber', 'red', 'green', 'green', 'red', 'red', 'amber', 'green'] as const)
    : (['green', 'green', 'amber', 'green', 'green', 'green', 'green', 'green', 'green', 'green'] as const)
  const toneByLevel = { green: 'ok', amber: 'warn', red: 'danger' } as const
  const labelByLevel = {
    green: '低疲劳 · 绿区',
    amber: '中疲劳 · 琥珀区',
    red: '高疲劳 · 红区',
  } as const
  return {
    kind: 'analytics',
    documentTitle: '周期训练评估与处方报告',
    generatedAtLabel: '2026-12-31 19:05',
    personaLabel: alert ? '连续过劳预警者' : '正常训练者',
    profileRows: [
      { label: '身高', value: '175 cm' },
      { label: '体重', value: '70 kg' },
      { label: 'BMI', value: '22.9（正常）', tone: 'ok' },
      { label: '训练目标', value: '减脂塑形' },
      { label: '长期保护约束', value: '膝盖微痛保护、纯徒手无器械' },
    ],
    profileMissing: false,
    profileMissingNote: '',
    customGoalNote: '希望改善久坐肩颈',
    readinessScoreText: alert ? '42.0' : '85.0',
    readinessLabel: alert ? '过劳预警' : '状态极佳',
    readinessTone: alert ? 'danger' : 'ok',
    acwrText: alert ? '1.87' : '1.09',
    acwrStatusLabel: alert ? '高于 1.35 阈值' : '安全区间',
    acwrTone: alert ? 'danger' : 'ok',
    qualityDeltaText: alert ? '-11.9 分' : '+3.0 分',
    qualityDeltaLabel: alert ? '显著下滑' : '稳步提升',
    qualityDeltaTone: alert ? 'danger' : 'ok',
    lowReadinessText: alert ? '3 天' : '0 天',
    lowReadinessTone: alert ? 'danger' : 'neutral',
    alerts: alert
      ? [
          {
            alertType: 'overtraining',
            badgeLabel: '过劳高危预警',
            title: '连续过劳风险预警',
            message: '近 7 天急性负荷急升，且连续 3 天综合准备度低于 50 分。',
            recommendation: '未来 72 小时强制减载并暂停下肢高负荷动作。',
            tone: 'danger',
            acwrText: 'ACWR 1.87',
          },
          {
            alertType: 'plateau',
            badgeLabel: '平台期提示',
            title: '训练平台期提示',
            message: '连续 2 周负荷与动作质量分环比变化均落在 ±3% 区间内。',
            recommendation: '调整训练焦点并引入渐进超负荷刺激以打破平台期。',
            tone: 'warn',
            acwrText: 'ACWR 1.87',
          },
        ]
      : [],
    healthyBannerText: '近 4 周保持良性渐进超负荷节奏，未触发平台期或连续过劳风险预警（ACWR 1.09）。',
    muscleRows: MUSCLE_GROUP_KEYS.map((key, idx) => {
      const level = levels[idx] ?? 'green'
      return {
        muscleKey: key,
        displayName: MUSCLE_NAMES[idx] ?? key,
        fatigueText: level === 'red' ? '82.0' : level === 'amber' ? '45.0' : '20.0',
        levelLabel: labelByLevel[level],
        tone: toneByLevel[level],
        hoursToGreenText: level === 'green' ? '已恢复（0 小时）' : '12.5 小时',
        stimulusSource: '自重深蹲',
      }
    }),
    redMuscleCount: alert ? 3 : 0,
    chartOption: {},
    chartCaption: '实线为近 4 周历史实测，虚线为未来 2 周确定性外推预测。',
    weeklyRows: makeWeeklyRows(),
    auditRows: [
      {
        revisionIdLabel: '#6',
        adoptedAtLabel: '2026/12/30 18:00',
        planDate: '2026-12-30',
        sourceLabel: '大模型编排 · 安全护栏介入',
        constraintsText: '仅有 15 分钟、膝盖微痛',
        deltaText: '时长 -20 分钟 · 容量 -28%',
        explanation: '第 6 次调优：压缩时长并保护膝部。',
      },
    ],
    auditEmptyText: '最近暂无已采纳的智能调优审计记录。',
    disclaimer: REPORT_SAFETY_DISCLAIMER,
  }
}

interface FakeCanvasHandle {
  width: number
  height: number
  getContext: (type: string) => unknown
  toDataURL: () => string
}

function createFakeContext(): unknown {
  return {
    font: '',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    textAlign: 'left',
    textBaseline: 'middle',
    measureText: (text: string) => ({ width: Array.from(String(text)).length * 14 }),
    fillRect: () => undefined,
    strokeRect: () => undefined,
    fillText: () => undefined,
    beginPath: () => undefined,
    closePath: () => undefined,
    moveTo: () => undefined,
    lineTo: () => undefined,
    arcTo: () => undefined,
    fill: () => undefined,
    stroke: () => undefined,
    drawImage: () => undefined,
  }
}

describe('A4 canvas report renderer (FR-15 / AC-15-3)', () => {
  let createdCanvases: FakeCanvasHandle[] = []
  let downloadClicks: string[] = []
  let createdBlobs: Blob[] = []

  beforeEach(() => {
    createdCanvases = []
    downloadClicks = []
    createdBlobs = []

    class FakeImage {
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      naturalWidth = 1040
      naturalHeight = 420
      private innerSrc = ''
      set src(value: string) {
        this.innerSrc = value
        setTimeout(() => {
          this.onload?.()
        }, 0)
      }
      get src(): string {
        return this.innerSrc
      }
    }

    vi.stubGlobal('Image', FakeImage)
    vi.stubGlobal('document', {
      createElement: (tag: string) => {
        if (tag === 'canvas') {
          const canvas: FakeCanvasHandle = {
            width: 0,
            height: 0,
            getContext: (type: string) => (type === '2d' ? createFakeContext() : null),
            toDataURL: () => TINY_IMAGE_DATA_URL,
          }
          createdCanvases.push(canvas)
          return canvas
        }
        const anchor = {
          href: '',
          download: '',
          rel: '',
          style: {} as Record<string, string>,
          click: () => {
            downloadClicks.push(anchor.download)
          },
          remove: () => undefined,
        }
        return anchor
      },
      body: { appendChild: () => undefined },
    })
    vi.stubGlobal('window', {
      setTimeout: (handler: () => void) => {
        handler()
        return 0
      },
    })
    vi.spyOn(URL, 'createObjectURL').mockImplementation((obj: Blob | MediaSource) => {
      createdBlobs.push(obj as Blob)
      return 'blob:mock-url'
    })
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('renders both report variants into white A4 JPEG pages without throwing', async () => {
    const sessionPages = await renderSessionReportPages(makeSessionModel(false), TINY_IMAGE_DATA_URL)
    expect(sessionPages.length).toBeGreaterThanOrEqual(1)
    expect(sessionPages[0]?.pixelWidth).toBe(1240)
    expect(sessionPages[0]?.pixelHeight).toBe(1754)
    expect(Array.from(sessionPages[0]?.jpegBytes ?? [])).toEqual([0xff, 0xd8, 0xff, 0xd9])

    const cleanPages = await renderSessionReportPages(makeSessionModel(true), TINY_IMAGE_DATA_URL)
    expect(cleanPages.length).toBeGreaterThanOrEqual(1)

    const healthyPages = await renderAnalyticsReportPages(
      makeAnalyticsModel(false),
      TINY_IMAGE_DATA_URL,
    )
    expect(healthyPages.length).toBeGreaterThanOrEqual(1)

    const alertPages = await renderAnalyticsReportPages(
      makeAnalyticsModel(true),
      TINY_IMAGE_DATA_URL,
    )
    expect(alertPages.length).toBeGreaterThanOrEqual(1)
    expect(createdCanvases.every((canvas) => canvas.width === 1240 && canvas.height === 1754)).toBe(
      true,
    )
    expect(createdCanvases.length).toBe(
      sessionPages.length + cleanPages.length + healthyPages.length + alertPages.length,
    )
  })

  it('assembles rendered pages into a PDF blob and triggers a direct .pdf download', async () => {
    const pages = await renderSessionReportPages(makeSessionModel(false), TINY_IMAGE_DATA_URL)
    const pdfBytes = buildA4ImagePdf(pages)
    downloadPdfBytes(pdfBytes, '单次动作生物力学复盘报告_202612311930.pdf')

    expect(downloadClicks).toEqual(['单次动作生物力学复盘报告_202612311930.pdf'])
    expect(createdBlobs).toHaveLength(1)
    expect(createdBlobs[0]?.type).toBe('application/pdf')
    expect(createdBlobs[0]?.size).toBe(pdfBytes.length)
    const header = new Uint8Array(await createdBlobs[0]!.slice(0, 8).arrayBuffer())
    expect(String.fromCharCode(...header)).toBe('%PDF-1.4')
  })
})
