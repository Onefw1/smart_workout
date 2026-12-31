// Browser-only A4 report renderer for FR-15.
// Paints the pure report view models onto white, A4-ratio off-screen canvases
// (1240 x 1754, ~150 DPI) using explicit light colors so the exported PDF is
// always white-background / dark-text regardless of the app theme, then packs
// each page as a JPEG into a minimal PDF 1.4 byte stream for direct download.

import {
  PRINT_CHART_DIMENSIONS,
  renderChartToPrintDataUrl,
} from '@/components/report/printChartRenderer'
import {
  buildA4ImagePdf,
  dataUrlToBytes,
  type PdfImagePage,
} from '@/components/report/pdfWriter'
import type {
  AnalyticsAlertItem,
  AnalyticsReportModel,
  AuditSummaryRow,
  ReportKeyValueRow,
  ReportTone,
  SessionAnomalyItem,
  SessionReportModel,
  WeeklyPlanRow,
} from '@/components/report/reportBuilder'

const PAGE_WIDTH = 1240
const PAGE_HEIGHT = 1754
const MARGIN_X = 72
const MARGIN_TOP = 70
const MARGIN_BOTTOM = 88
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2
const JPEG_QUALITY = 0.92
const FONT_STACK =
  '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", "Segoe UI", sans-serif'

const C = {
  ink: '#17181c',
  body: '#1f2430',
  muted: '#4b5260',
  subtle: '#5b6270',
  border: '#c7ccd6',
  borderLight: '#dfe3ea',
  headerBg: '#eef1f6',
  headerText: '#1d2740',
  kvBg: '#f4f6fa',
  panel: '#f8f9fb',
  white: '#ffffff',
  accent: '#4651be',
  ok: '#065f46',
  warn: '#92400e',
  danger: '#9f1239',
  dangerBg: '#fdf3f5',
  warnBg: '#fdf8ec',
} as const

interface TonePalette {
  bg: string
  border: string
  text: string
}

const TONE_PALETTE: Record<ReportTone, TonePalette> = {
  neutral: { bg: '#f1f3f7', border: '#c7ccd6', text: '#2b3240' },
  ok: { bg: '#eef9f2', border: '#93d2ad', text: '#065f46' },
  warn: { bg: '#fdf6e7', border: '#e9c27a', text: '#92400e' },
  danger: { bg: '#fdf0f3', border: '#e6a3b4', text: '#9f1239' },
}

const TONE_TEXT_COLOR: Record<ReportTone, string> = {
  neutral: C.ink,
  ok: C.ok,
  warn: C.warn,
  danger: C.danger,
}

interface TableCell {
  text?: string
  sub?: string
  color?: string
  weight?: number
  badge?: { label: string; tone: ReportTone }
  align?: 'left' | 'right'
}

interface TableColumn {
  label: string
  width: number
  align?: 'left' | 'right'
}

interface TableRow {
  cells: TableCell[]
}

interface ExerciseLine {
  left: string
  right?: string
}

interface ChipItem {
  label: string
  tone: ReportTone
}

interface PlacedChip extends ChipItem {
  x: number
  row: number
  width: number
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2))
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + width, y, x + width, y + height, r)
  ctx.arcTo(x + width, y + height, x, y + height, r)
  ctx.arcTo(x, y + height, x, y, r)
  ctx.arcTo(x, y, x + width, y, r)
  ctx.closePath()
}

function normalizeWidths(columns: ReadonlyArray<{ width: number }>): number[] {
  const total = columns.reduce((sum, col) => sum + col.width, 0) || 1
  const widths = columns.map((col) => Math.round((col.width / total) * CONTENT_WIDTH))
  const diff = CONTENT_WIDTH - widths.reduce((sum, value) => sum + value, 0)
  if (widths.length > 0) {
    widths[widths.length - 1] = (widths[widths.length - 1] ?? 0) + diff
  }
  return widths
}

class PdfLayout {
  private readonly pages: HTMLCanvasElement[] = []
  private ctx!: CanvasRenderingContext2D
  y = MARGIN_TOP

  constructor() {
    this.addPage()
  }

  private addPage(): void {
    const canvas = document.createElement('canvas')
    canvas.width = PAGE_WIDTH
    canvas.height = PAGE_HEIGHT
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      throw new Error('当前浏览器不支持 Canvas 2D，无法生成 PDF 报告')
    }
    ctx.fillStyle = C.white
    ctx.fillRect(0, 0, PAGE_WIDTH, PAGE_HEIGHT)
    ctx.textBaseline = 'middle'
    this.pages.push(canvas)
    this.ctx = ctx
    this.y = MARGIN_TOP
  }

  private get bottom(): number {
    return PAGE_HEIGHT - MARGIN_BOTTOM
  }

  private ensureSpace(height: number): void {
    if (this.y + height > this.bottom) {
      this.addPage()
    }
  }

  private setFont(size: number, weight: number): void {
    this.ctx.font = `${weight} ${size}px ${FONT_STACK}`
  }

  private paintText(
    text: string,
    x: number,
    centerY: number,
    size: number,
    weight: number,
    color: string,
    align: CanvasTextAlign = 'left',
  ): void {
    this.setFont(size, weight)
    this.ctx.fillStyle = color
    this.ctx.textAlign = align
    this.ctx.fillText(text, x, centerY)
  }

  private measureWidth(text: string, size: number, weight: number): number {
    this.setFont(size, weight)
    return this.ctx.measureText(text).width
  }

  private wrapLines(text: string, width: number, size: number, weight: number): string[] {
    this.setFont(size, weight)
    const lines: string[] = []
    const paragraphs = text.split(/\r?\n/)
    for (const paragraph of paragraphs) {
      if (paragraph === '') {
        lines.push('')
        continue
      }
      let current = ''
      for (const ch of Array.from(paragraph)) {
        const candidate = current + ch
        if (current !== '' && this.ctx.measureText(candidate).width > width) {
          lines.push(current)
          current = ch
        } else {
          current = candidate
        }
      }
      if (current !== '') {
        lines.push(current)
      }
    }
    return lines.length > 0 ? lines : ['']
  }

  private measureBadge(label: string, size: number): number {
    return Math.ceil(this.measureWidth(label, size, 600)) + 18
  }

  private drawBadge(
    x: number,
    centerY: number,
    label: string,
    tone: ReportTone,
    size = 15,
  ): number {
    const width = this.measureBadge(label, size)
    const height = size + 12
    const palette = TONE_PALETTE[tone]
    roundRectPath(this.ctx, x, centerY - height / 2, width, height, 4)
    this.ctx.fillStyle = palette.bg
    this.ctx.fill()
    this.ctx.strokeStyle = palette.border
    this.ctx.lineWidth = 1
    this.ctx.stroke()
    this.paintText(label, x + width / 2, centerY, size, 600, palette.text, 'center')
    return width
  }

  private layoutChipRows(
    items: ReadonlyArray<ChipItem>,
    maxWidth: number,
    size: number,
  ): { rowCount: number; items: PlacedChip[] } {
    const gap = 8
    const placed: PlacedChip[] = []
    let x = 0
    let row = 0
    for (const item of items) {
      const width = this.measureBadge(item.label, size)
      if (x > 0 && x + width > maxWidth) {
        x = 0
        row += 1
      }
      placed.push({ ...item, x, row, width })
      x += width + gap
    }
    return { rowCount: placed.length === 0 ? 0 : row + 1, items: placed }
  }

  // -------------------------------------------------------------------------
  // Shared building blocks
  // -------------------------------------------------------------------------

  drawReportHeader(title: string, metaPairs: ReadonlyArray<readonly [string, string]>): void {
    const top = MARGIN_TOP
    this.paintText(title, MARGIN_X, top + 20, 32, 700, C.ink)
    this.y = top + 52
    if (metaPairs.length > 0) {
      const metaText = metaPairs.map(([label, value]) => `${label}：${value}`).join('  ')
      this.drawParagraph(metaText, { size: 16, weight: 500, color: C.muted, lineHeight: 26 })
    }
    this.y += 8
    this.ctx.fillStyle = C.ink
    this.ctx.fillRect(MARGIN_X, this.y, CONTENT_WIDTH, 2.5)
    this.y += 2.5 + 16
  }

  drawSectionTitle(title: string): void {
    const titleHeight = 30
    this.ensureSpace(titleHeight + 16)
    const top = this.y
    this.ctx.fillStyle = C.accent
    this.ctx.fillRect(MARGIN_X, top + 2, 5, titleHeight - 4)
    this.paintText(title, MARGIN_X + 16, top + titleHeight / 2, 22, 700, C.ink)
    this.y += titleHeight + 8
  }

  drawSubTitle(title: string): void {
    this.ensureSpace(28 + 16)
    this.paintText(title, MARGIN_X, this.y + 13, 18, 700, C.muted)
    this.y += 28
  }

  drawParagraph(
    text: string,
    options: {
      x?: number
      width?: number
      size?: number
      weight?: number
      color?: string
      lineHeight?: number
      gapAfter?: number
    } = {},
  ): void {
    const x = options.x ?? MARGIN_X
    const width = options.width ?? CONTENT_WIDTH
    const size = options.size ?? 17
    const weight = options.weight ?? 400
    const color = options.color ?? C.ink
    const lineHeight = options.lineHeight ?? Math.round(size * 1.6)
    const lines = this.wrapLines(text, width, size, weight)
    for (const line of lines) {
      this.ensureSpace(lineHeight)
      this.paintText(line, x, this.y + lineHeight / 2, size, weight, color)
      this.y += lineHeight
    }
    if (options.gapAfter) {
      this.y += options.gapAfter
    }
  }

  drawCallout(text: string, tone: ReportTone = 'ok', size = 16): void {
    const palette = TONE_PALETTE[tone]
    const padX = 14
    const padY = 10
    const lineHeight = Math.round(size * 1.6)
    const lines = this.wrapLines(text, CONTENT_WIDTH - padX * 2, size, 500)
    const height = lines.length * lineHeight + padY * 2
    this.ensureSpace(height)
    const top = this.y
    roundRectPath(this.ctx, MARGIN_X, top, CONTENT_WIDTH, height, 5)
    this.ctx.fillStyle = palette.bg
    this.ctx.fill()
    this.ctx.strokeStyle = palette.border
    this.ctx.lineWidth = 1
    this.ctx.stroke()
    lines.forEach((line, idx) => {
      this.paintText(
        line,
        MARGIN_X + padX,
        top + padY + idx * lineHeight + lineHeight / 2,
        size,
        500,
        palette.text,
      )
    })
    this.y = top + height
  }

  drawChipFlow(items: ReadonlyArray<ChipItem>, size = 15): void {
    if (items.length === 0) {
      return
    }
    const gapY = 8
    const chipHeight = size + 12
    const layout = this.layoutChipRows(items, CONTENT_WIDTH, size)
    const totalHeight = layout.rowCount * chipHeight + (layout.rowCount - 1) * gapY
    this.ensureSpace(totalHeight)
    const top = this.y
    for (const chip of layout.items) {
      this.drawBadge(
        MARGIN_X + chip.x,
        top + chip.row * (chipHeight + gapY) + chipHeight / 2,
        chip.label,
        chip.tone,
        size,
      )
    }
    this.y = top + totalHeight
  }

  drawImageBlock(image: HTMLImageElement | null, caption: string): void {
    const imgHeight =
      image && image.naturalWidth > 0
        ? Math.round((CONTENT_WIDTH * image.naturalHeight) / image.naturalWidth)
        : 260
    const captionLineHeight = 20
    const captionLines = this.wrapLines(caption, CONTENT_WIDTH, 14, 400)
    const totalHeight = imgHeight + 8 + captionLines.length * captionLineHeight
    this.ensureSpace(totalHeight + 8)
    const top = this.y
    if (image && image.naturalWidth > 0) {
      this.ctx.drawImage(image, MARGIN_X, top, CONTENT_WIDTH, imgHeight)
      this.ctx.strokeStyle = '#d5d9e2'
      this.ctx.lineWidth = 1
      this.ctx.strokeRect(MARGIN_X, top, CONTENT_WIDTH, imgHeight)
    } else {
      this.ctx.fillStyle = C.kvBg
      this.ctx.fillRect(MARGIN_X, top, CONTENT_WIDTH, imgHeight)
      this.ctx.strokeStyle = C.border
      this.ctx.lineWidth = 1
      this.ctx.strokeRect(MARGIN_X, top, CONTENT_WIDTH, imgHeight)
      this.paintText(
        '图表图片生成失败',
        MARGIN_X + CONTENT_WIDTH / 2,
        top + imgHeight / 2,
        16,
        500,
        C.subtle,
        'center',
      )
    }
    this.y = top + imgHeight + 8
    for (const line of captionLines) {
      this.paintText(line, MARGIN_X, this.y + captionLineHeight / 2, 14, 400, C.subtle)
      this.y += captionLineHeight
    }
    this.y += 12
  }

  drawKeyValueTable(rows: ReadonlyArray<ReportKeyValueRow>, labelRatio = 0.27): void {
    const labelWidth = Math.round(CONTENT_WIDTH * labelRatio)
    const valueWidth = CONTENT_WIDTH - labelWidth
    const size = 17
    const lineHeight = 27
    const padX = 14
    const padY = 9
    for (const row of rows) {
      const valueLines = this.wrapLines(row.value, valueWidth - padX * 2, size, 500)
      const rowHeight = Math.max(lineHeight, valueLines.length * lineHeight) + padY * 2
      this.ensureSpace(rowHeight)
      const top = this.y
      this.ctx.fillStyle = C.kvBg
      this.ctx.fillRect(MARGIN_X, top, labelWidth, rowHeight)
      this.ctx.strokeStyle = C.border
      this.ctx.lineWidth = 1
      this.ctx.strokeRect(MARGIN_X, top, labelWidth, rowHeight)
      this.ctx.strokeRect(MARGIN_X + labelWidth, top, valueWidth, rowHeight)
      this.paintText(row.label, MARGIN_X + padX, top + rowHeight / 2, size, 600, C.muted)
      const valueColor = TONE_TEXT_COLOR[row.tone ?? 'neutral']
      const startTop = top + (rowHeight - valueLines.length * lineHeight) / 2
      valueLines.forEach((line, idx) => {
        this.paintText(
          line,
          MARGIN_X + labelWidth + padX,
          startTop + idx * lineHeight + lineHeight / 2,
          size,
          500,
          valueColor,
        )
      })
      this.y = top + rowHeight
    }
  }

  private paintTableHeader(labels: readonly string[], widths: readonly number[]): void {
    const headerHeight = 40
    const top = this.y
    this.ctx.fillStyle = C.headerBg
    this.ctx.fillRect(MARGIN_X, top, CONTENT_WIDTH, headerHeight)
    let x = MARGIN_X
    labels.forEach((label, idx) => {
      const width = widths[idx] ?? 0
      this.ctx.strokeStyle = C.border
      this.ctx.lineWidth = 1
      this.ctx.strokeRect(x, top, width, headerHeight)
      this.paintText(label, x + 10, top + headerHeight / 2, 15, 600, C.headerText)
      x += width
    })
    this.y = top + headerHeight
  }

  private measureTableCell(cell: TableCell, width: number): number {
    const padX = 10
    const padY = 8
    if (cell.badge) {
      return 26 + padY * 2
    }
    const lineHeight = 25
    const subLineHeight = 20
    const innerWidth = width - padX * 2
    let contentHeight = 0
    if (cell.text) {
      contentHeight += this.wrapLines(cell.text, innerWidth, 16, cell.weight ?? 500).length * lineHeight
    }
    if (cell.sub) {
      contentHeight += this.wrapLines(cell.sub, innerWidth, 13, 400).length * subLineHeight
    }
    return Math.max(lineHeight, contentHeight) + padY * 2
  }

  drawTable(columns: ReadonlyArray<TableColumn>, rows: ReadonlyArray<TableRow>): void {
    const headerHeight = 40
    const padX = 10
    const padY = 8
    const size = 16
    const subSize = 13
    const lineHeight = 25
    const subLineHeight = 20
    const widths = normalizeWidths(columns)

    this.ensureSpace(headerHeight + 60)
    this.paintTableHeader(
      columns.map((col) => col.label),
      widths,
    )

    for (const row of rows) {
      const rowHeight = Math.max(
        ...row.cells.map((cell, idx) => this.measureTableCell(cell, widths[idx] ?? 0)),
        lineHeight + padY * 2,
      )
      if (this.y + rowHeight > this.bottom) {
        this.addPage()
        this.paintTableHeader(
          columns.map((col) => col.label),
          widths,
        )
      }
      const top = this.y
      let x = MARGIN_X
      row.cells.forEach((cell, idx) => {
        const width = widths[idx] ?? 0
        this.ctx.strokeStyle = C.border
        this.ctx.lineWidth = 1
        this.ctx.strokeRect(x, top, width, rowHeight)
        const centerY = top + rowHeight / 2
        const align = cell.align ?? columns[idx]?.align ?? 'left'
        if (cell.badge) {
          const badgeWidth = this.measureBadge(cell.badge.label, 14)
          const badgeX = align === 'right' ? x + width - padX - badgeWidth : x + padX
          this.drawBadge(badgeX, centerY, cell.badge.label, cell.badge.tone, 14)
        } else {
          const color = cell.color ?? C.ink
          const weight = cell.weight ?? 500
          const textLines = cell.text
            ? this.wrapLines(cell.text, width - padX * 2, size, weight)
            : []
          const subLines = cell.sub ? this.wrapLines(cell.sub, width - padX * 2, subSize, 400) : []
          const contentHeight = textLines.length * lineHeight + subLines.length * subLineHeight
          let cursorTop = top + (rowHeight - contentHeight) / 2
          const textX = align === 'right' ? x + width - padX : x + padX
          for (const line of textLines) {
            this.paintText(line, textX, cursorTop + lineHeight / 2, size, weight, color, align)
            cursorTop += lineHeight
          }
          for (const line of subLines) {
            this.paintText(
              line,
              textX,
              cursorTop + subLineHeight / 2,
              subSize,
              400,
              C.subtle,
              align,
            )
            cursorTop += subLineHeight
          }
        }
        x += width
      })
      this.y = top + rowHeight
    }
  }

  private buildExerciseLines(row: WeeklyPlanRow, innerWidth: number): ExerciseLine[] {
    const result: ExerciseLine[] = []
    const doseWidth = (prescription: string): number => Math.ceil(this.measureWidth(prescription, 13, 500))
    for (const ex of row.exercises) {
      const dWidth = doseWidth(ex.prescription)
      const nameWidth = Math.max(80, innerWidth - dWidth - 16)
      const nameLines = this.wrapLines(ex.name, nameWidth, 15, 500)
      nameLines.forEach((line, idx) => {
        if (idx === nameLines.length - 1) {
          result.push({ left: line, right: ex.prescription })
        } else {
          result.push({ left: line })
        }
      })
    }
    return result
  }

  drawWeeklyTable(rows: ReadonlyArray<WeeklyPlanRow>): void {
    const columns = [
      { label: '日期', width: 150 },
      { label: '状态', width: 150 },
      { label: '训练焦点', width: 240 },
      { label: '动作与组次安排', width: 380 },
      { label: '预计时长', width: 176 },
    ]
    const headerHeight = 40
    const padX = 10
    const padY = 9
    const lineHeight = 25
    const subLineHeight = 20
    const widths = normalizeWidths(columns)
    const labels = columns.map((col) => col.label)

    const measureRow = (row: WeeklyPlanRow): number => {
      const dateHeight = lineHeight + subLineHeight
      const focusInner = (widths[2] ?? 0) - padX * 2
      const titleLines = this.wrapLines(row.title, focusInner, 16, 600)
      const focusLines = this.wrapLines(row.focusText, focusInner, 13, 400)
      const focusHeight = titleLines.length * lineHeight + focusLines.length * subLineHeight
      const exerciseLines = this.buildExerciseLines(row, (widths[3] ?? 0) - padX * 2)
      const exerciseHeight = exerciseLines.length > 0 ? exerciseLines.length * lineHeight : subLineHeight
      return Math.max(dateHeight, 26, focusHeight, exerciseHeight, lineHeight) + padY * 2
    }

    this.ensureSpace(headerHeight + 80)
    this.paintTableHeader(labels, widths)

    for (const row of rows) {
      const rowHeight = measureRow(row)
      if (this.y + rowHeight > this.bottom) {
        this.addPage()
        this.paintTableHeader(labels, widths)
      }
      const top = this.y
      let borderX = MARGIN_X
      widths.forEach((width) => {
        this.ctx.strokeStyle = C.border
        this.ctx.lineWidth = 1
        this.ctx.strokeRect(borderX, top, width, rowHeight)
        borderX += width
      })

      // Date column
      {
        const cx = MARGIN_X + padX
        let ty = top + (rowHeight - (lineHeight + subLineHeight)) / 2
        this.paintText(row.dayLabel, cx, ty + lineHeight / 2, 16, 700, C.ink)
        ty += lineHeight
        this.paintText(row.planDate, cx, ty + subLineHeight / 2, 13, 400, C.subtle)
      }

      // Status column
      {
        const columnX = MARGIN_X + (widths[0] ?? 0)
        this.drawBadge(columnX + padX, top + rowHeight / 2, row.statusLabel, row.statusTone, 14)
      }

      // Focus column
      {
        const columnX = MARGIN_X + (widths[0] ?? 0) + (widths[1] ?? 0)
        const innerWidth = (widths[2] ?? 0) - padX * 2
        const titleLines = this.wrapLines(row.title, innerWidth, 16, 600)
        const focusLines = this.wrapLines(row.focusText, innerWidth, 13, 400)
        const contentHeight = titleLines.length * lineHeight + focusLines.length * subLineHeight
        let ty = top + (rowHeight - contentHeight) / 2
        for (const line of titleLines) {
          this.paintText(line, columnX + padX, ty + lineHeight / 2, 16, 600, C.ink)
          ty += lineHeight
        }
        for (const line of focusLines) {
          this.paintText(line, columnX + padX, ty + subLineHeight / 2, 13, 400, C.subtle)
          ty += subLineHeight
        }
      }

      // Exercises column
      {
        const columnX = MARGIN_X + (widths[0] ?? 0) + (widths[1] ?? 0) + (widths[2] ?? 0)
        const columnWidth = widths[3] ?? 0
        const exerciseLines = this.buildExerciseLines(row, columnWidth - padX * 2)
        if (exerciseLines.length > 0) {
          let ty = top + (rowHeight - exerciseLines.length * lineHeight) / 2
          for (const line of exerciseLines) {
            this.paintText(line.left, columnX + padX, ty + lineHeight / 2, 15, 500, C.ink)
            if (line.right) {
              this.paintText(
                line.right,
                columnX + columnWidth - padX,
                ty + lineHeight / 2,
                13,
                500,
                C.accent,
                'right',
              )
            }
            ty += lineHeight
          }
        } else {
          this.paintText(
            '完全休息，促进肌群恢复',
            columnX + padX,
            top + rowHeight / 2,
            13,
            400,
            C.subtle,
          )
        }
      }

      // Duration column
      {
        const columnX =
          MARGIN_X + (widths[0] ?? 0) + (widths[1] ?? 0) + (widths[2] ?? 0) + (widths[3] ?? 0)
        this.paintText(row.durationText, columnX + padX, top + rowHeight / 2, 15, 500, C.ink)
      }

      this.y = top + rowHeight
    }
  }

  // -------------------------------------------------------------------------
  // Session report blocks
  // -------------------------------------------------------------------------

  drawSessionAnomalyItem(item: SessionAnomalyItem, image: HTMLImageElement | null): void {
    const leftWidth = Math.round(CONTENT_WIDTH * 0.42)
    const rightX = MARGIN_X + leftWidth + 20
    const rightWidth = CONTENT_WIDTH - leftWidth - 20
    const imageHeight =
      image && image.naturalWidth > 0
        ? Math.round((leftWidth * image.naturalHeight) / image.naturalWidth)
        : 200

    const chipSize = 14
    const chipHeight = chipSize + 12
    const chipGap = 8
    const chipLayout = this.layoutChipRows(
      item.errorLabels.map((label) => ({ label, tone: 'danger' as const })),
      rightWidth,
      chipSize,
    )
    const chipsHeight =
      chipLayout.rowCount > 0
        ? chipLayout.rowCount * chipHeight + (chipLayout.rowCount - 1) * chipGap + 10
        : 0

    const explainBlocks = item.explanations.map((exp) => ({
      firstLines: this.wrapLines(`${exp.label}：${exp.cause}`, rightWidth, 14, 500),
      cueLines: this.wrapLines(`纠偏提示：${exp.cue}`, rightWidth, 14, 500),
    }))
    const lineHeight = 22
    const explainHeight = explainBlocks.reduce(
      (sum, block) => sum + (block.firstLines.length + block.cueLines.length) * lineHeight + 10,
      0,
    )
    const rightHeight = chipsHeight + explainHeight
    const bodyHeight = Math.max(imageHeight, rightHeight)

    const headerHeight = 40
    const needHeight = headerHeight + bodyHeight + 16
    this.ensureSpace(needHeight)

    const headerTop = this.y
    const headerCenterY = headerTop + 16
    this.paintText(`${item.repLabel}异常关键帧`, MARGIN_X, headerCenterY, 19, 700, C.ink)

    const metaText = `质量分 ${item.qualityScoreText}  发力耗时 ${item.durationText}`
    const metaWidth = this.measureWidth(metaText, 15, 500)
    const metaRight = MARGIN_X + CONTENT_WIDTH
    this.paintText(metaText, metaRight, headerCenterY, 15, 500, C.muted, 'right')
    if (item.isInflectionPoint) {
      const badgeWidth = this.measureBadge('力竭拐点', 14)
      this.drawBadge(
        metaRight - metaWidth - 14 - badgeWidth,
        headerCenterY,
        '力竭拐点',
        'danger',
        14,
      )
    }
    this.ctx.strokeStyle = '#e1e4ea'
    this.ctx.lineWidth = 1
    this.ctx.beginPath()
    this.ctx.moveTo(MARGIN_X, headerTop + 33.5)
    this.ctx.lineTo(MARGIN_X + CONTENT_WIDTH, headerTop + 33.5)
    this.ctx.stroke()
    this.y = headerTop + headerHeight

    const bodyTop = this.y

    // Left snapshot image (or graceful placeholder)
    if (image && image.naturalWidth > 0) {
      this.ctx.drawImage(image, MARGIN_X, bodyTop, leftWidth, imageHeight)
      this.ctx.strokeStyle = '#d5d9e2'
      this.ctx.lineWidth = 1
      this.ctx.strokeRect(MARGIN_X, bodyTop, leftWidth, imageHeight)
    } else {
      this.ctx.fillStyle = C.kvBg
      this.ctx.fillRect(MARGIN_X, bodyTop, leftWidth, imageHeight)
      this.ctx.strokeStyle = C.border
      this.ctx.lineWidth = 1
      this.ctx.strokeRect(MARGIN_X, bodyTop, leftWidth, imageHeight)
      this.paintText(
        '抓拍图暂不可用',
        MARGIN_X + leftWidth / 2,
        bodyTop + imageHeight / 2,
        15,
        500,
        C.subtle,
        'center',
      )
    }

    // Right column: error chips + explanations
    let rightY = bodyTop
    if (chipLayout.rowCount > 0) {
      for (const chip of chipLayout.items) {
        this.drawBadge(
          rightX + chip.x,
          rightY + chip.row * (chipHeight + chipGap) + chipHeight / 2,
          chip.label,
          'danger',
          chipSize,
        )
      }
      rightY += chipsHeight
    }
    for (const block of explainBlocks) {
      for (const line of block.firstLines) {
        this.paintText(line, rightX, rightY + lineHeight / 2, 14, 500, C.muted)
        rightY += lineHeight
      }
      for (const line of block.cueLines) {
        this.paintText(line, rightX, rightY + lineHeight / 2, 14, 500, C.ok)
        rightY += lineHeight
      }
      rightY += 10
    }
    this.y = bodyTop + bodyHeight + 16

    if (item.deviations.length > 0) {
      const columns: TableColumn[] = [
        { label: '关节指标', width: 329 },
        { label: '实测角度', width: 241 },
        { label: '标准范围', width: 285 },
        { label: '偏差值', width: 241 },
      ]
      const rows: TableRow[] = item.deviations.map((dev) => ({
        cells: [
          { text: dev.jointName },
          { text: dev.measured, weight: 500 },
          { text: dev.targetRange, color: C.accent, weight: 600 },
          { text: dev.deviation, color: dev.isError ? C.danger : C.ok, weight: 600 },
        ],
      }))
      this.drawTable(columns, rows)
    } else {
      this.drawParagraph('本次动作未附加细粒度角度偏差条目。', {
        size: 15,
        color: C.subtle,
        lineHeight: 24,
      })
    }
    this.y += 20
  }

  // -------------------------------------------------------------------------
  // Analytics report blocks
  // -------------------------------------------------------------------------

  drawKpiGrid(
    cards: ReadonlyArray<{ label: string; value: string; sub: string; tone: ReportTone }>,
  ): void {
    const gap = 12
    const cardWidth = Math.floor((CONTENT_WIDTH - gap * (cards.length - 1)) / cards.length)
    const padX = 12
    const labelSize = 14
    const labelLineHeight = 21
    const prepared = cards.map((card) => ({
      ...card,
      labelLines: this.wrapLines(card.label, cardWidth - padX * 2, labelSize, 500),
    }))
    const maxLabelLines = Math.max(...prepared.map((card) => card.labelLines.length), 1)
    const cardHeight = 14 + maxLabelLines * labelLineHeight + 8 + 40 + 6 + 22 + 12
    this.ensureSpace(cardHeight)
    const top = this.y
    prepared.forEach((card, idx) => {
      const x = MARGIN_X + idx * (cardWidth + gap)
      this.ctx.fillStyle = C.panel
      this.ctx.fillRect(x, top, cardWidth, cardHeight)
      this.ctx.strokeStyle = C.border
      this.ctx.lineWidth = 1
      this.ctx.strokeRect(x, top, cardWidth, cardHeight)
      let ty = top + 14
      for (const line of card.labelLines) {
        this.paintText(line, x + padX, ty + labelLineHeight / 2, labelSize, 500, C.muted)
        ty += labelLineHeight
      }
      ty += 8
      this.paintText(card.value, x + padX, ty + 20, 30, 700, TONE_TEXT_COLOR[card.tone])
      ty += 40 + 6
      this.paintText(card.sub, x + padX, ty + 11, 14, 500, C.muted)
    })
    this.y = top + cardHeight
  }

  drawAlertCard(alert: AnalyticsAlertItem): void {
    const palette = TONE_PALETTE[alert.tone]
    const padX = 18
    const padY = 12
    const innerWidth = CONTENT_WIDTH - padX * 2 - 6
    const headHeight = 30
    const lineHeight = 24
    const messageLines = this.wrapLines(alert.message, innerWidth, 15, 500)
    const recoLines = this.wrapLines(`处方建议：${alert.recommendation}`, innerWidth, 15, 500)
    const height =
      padY + headHeight + 4 + messageLines.length * lineHeight + 4 + recoLines.length * lineHeight + padY
    this.ensureSpace(height)
    const top = this.y
    const background = alert.tone === 'danger' ? C.dangerBg : C.warnBg
    this.ctx.fillStyle = background
    this.ctx.fillRect(MARGIN_X, top, CONTENT_WIDTH, height)
    this.ctx.strokeStyle = palette.border
    this.ctx.lineWidth = 1
    this.ctx.strokeRect(MARGIN_X, top, CONTENT_WIDTH, height)
    this.ctx.fillStyle = palette.text
    this.ctx.fillRect(MARGIN_X, top, 5, height)

    const headCenterY = top + padY + headHeight / 2
    const badgeWidth = this.drawBadge(MARGIN_X + padX, headCenterY, alert.badgeLabel, alert.tone, 14)
    this.paintText(
      alert.title,
      MARGIN_X + padX + badgeWidth + 10,
      headCenterY,
      17,
      700,
      TONE_TEXT_COLOR[alert.tone],
    )
    this.paintText(alert.acwrText, MARGIN_X + CONTENT_WIDTH - padX, headCenterY, 14, 500, C.muted, 'right')

    let ty = top + padY + headHeight + 4
    for (const line of messageLines) {
      this.paintText(line, MARGIN_X + padX, ty + lineHeight / 2, 15, 500, C.body)
      ty += lineHeight
    }
    ty += 4
    for (const line of recoLines) {
      this.paintText(line, MARGIN_X + padX, ty + lineHeight / 2, 15, 500, C.body)
      ty += lineHeight
    }
    this.y = top + height + 10
  }

  drawAuditItem(row: AuditSummaryRow): void {
    const padX = 16
    const padY = 11
    const innerWidth = CONTENT_WIDTH - padX * 2
    const lineHeight = 22
    const headHeight = 28
    const constraintLines = this.wrapLines(
      `触发约束：${row.constraintsText} · ${row.deltaText}`,
      innerWidth,
      15,
      500,
    )
    const explanationLines = this.wrapLines(row.explanation, innerWidth, 15, 500)
    const height =
      padY +
      headHeight +
      4 +
      constraintLines.length * lineHeight +
      2 +
      explanationLines.length * lineHeight +
      padY
    this.ensureSpace(height)
    const top = this.y
    roundRectPath(this.ctx, MARGIN_X, top, CONTENT_WIDTH, height, 6)
    this.ctx.fillStyle = '#fbfbfc'
    this.ctx.fill()
    this.ctx.strokeStyle = C.borderLight
    this.ctx.lineWidth = 1
    this.ctx.stroke()

    const headCenterY = top + padY + headHeight / 2
    let headX = MARGIN_X + padX
    this.paintText(row.revisionIdLabel, headX, headCenterY, 16, 700, C.ink)
    headX += Math.ceil(this.measureWidth(row.revisionIdLabel, 16, 700)) + 12
    this.paintText(row.adoptedAtLabel, headX, headCenterY, 14, 500, C.muted)
    headX += Math.ceil(this.measureWidth(row.adoptedAtLabel, 14, 500)) + 12
    const planLabel = `课表日 ${row.planDate}`
    this.paintText(planLabel, headX, headCenterY, 14, 500, C.muted)
    headX += Math.ceil(this.measureWidth(planLabel, 14, 500)) + 10
    this.drawBadge(headX, headCenterY, row.sourceLabel, 'neutral', 13)

    let ty = top + padY + headHeight + 4
    for (const line of constraintLines) {
      this.paintText(line, MARGIN_X + padX, ty + lineHeight / 2, 15, 500, '#2b3240')
      ty += lineHeight
    }
    ty += 2
    for (const line of explanationLines) {
      this.paintText(line, MARGIN_X + padX, ty + lineHeight / 2, 15, 500, '#2b3240')
      ty += lineHeight
    }
    this.y = top + height + 10
  }

  drawDisclaimer(disclaimer: string): void {
    this.ensureSpace(90)
    this.y += 6
    this.ctx.strokeStyle = C.border
    this.ctx.lineWidth = 1
    this.ctx.beginPath()
    this.ctx.moveTo(MARGIN_X, this.y + 0.5)
    this.ctx.lineTo(MARGIN_X + CONTENT_WIDTH, this.y + 0.5)
    this.ctx.stroke()
    this.y += 12
    this.drawParagraph(`运动安全免责声明：${disclaimer}`, {
      size: 14,
      color: C.muted,
      lineHeight: 22,
    })
  }

  finalize(documentTitle: string): HTMLCanvasElement[] {
    const total = this.pages.length
    this.pages.forEach((canvas, idx) => {
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        return
      }
      ctx.textBaseline = 'middle'
      ctx.font = `500 12px ${FONT_STACK}`
      ctx.fillStyle = C.subtle
      ctx.textAlign = 'left'
      ctx.fillText(documentTitle, MARGIN_X, PAGE_HEIGHT - 44)
      ctx.textAlign = 'right'
      ctx.fillText(`第 ${idx + 1} 页 / 共 ${total} 页`, PAGE_WIDTH - MARGIN_X, PAGE_HEIGHT - 44)
    })
    return this.pages
  }
}

// ---------------------------------------------------------------------------
// Image loading, JPEG page extraction and download helpers
// ---------------------------------------------------------------------------

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '')
    reader.onerror = () => reject(new Error('读取图片资源失败'))
    reader.readAsDataURL(blob)
  })
}

async function loadDrawableImage(src: string): Promise<HTMLImageElement | null> {
  if (!src) {
    return null
  }
  let url = src
  if (!src.startsWith('data:')) {
    try {
      const response = await fetch(src)
      if (!response.ok) {
        return null
      }
      url = await blobToDataUrl(await response.blob())
    } catch {
      return null
    }
  }
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = url
  })
}

function canvasToPdfPage(canvas: HTMLCanvasElement): PdfImagePage {
  const dataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY)
  return {
    jpegBytes: dataUrlToBytes(dataUrl),
    pixelWidth: canvas.width,
    pixelHeight: canvas.height,
  }
}

function canvasesToPdfPages(canvases: readonly HTMLCanvasElement[]): PdfImagePage[] {
  return canvases.map((canvas) => canvasToPdfPage(canvas))
}

export async function renderSessionReportPages(
  model: SessionReportModel,
  chartImageUrl: string,
): Promise<PdfImagePage[]> {
  const [chartImage, snapshotEntries] = await Promise.all([
    loadDrawableImage(chartImageUrl),
    Promise.all(
      model.anomalyItems.map(async (item) => {
        const image = await loadDrawableImage(item.snapshotSrc)
        return [item.repIndex, image] as const
      }),
    ),
  ])
  const snapshotMap = new Map<number, HTMLImageElement | null>(snapshotEntries)

  const layout = new PdfLayout()
  layout.drawReportHeader(model.documentTitle, [
    ['角色', model.personaLabel],
    ['生成时间', model.generatedAtLabel],
    ['会话编号', model.sessionIdLabel],
    ['输入源', model.inputSourceLabel],
  ])

  layout.drawSectionTitle('核心指标摘要')
  layout.drawKeyValueTable(model.summaryRows)
  layout.y += 16

  layout.drawSectionTitle('逐次动作质量分与发力时长时间轴')
  layout.drawImageBlock(chartImage, model.chartCaption)

  layout.drawSectionTitle('短板诊断与下组建议')
  layout.drawParagraph(model.weaknessSummary, {
    size: 17,
    lineHeight: 28,
    color: C.body,
  })
  layout.y += 8
  layout.drawCallout(`下组改进建议：${model.nextSetAdvice}`, 'ok')
  layout.y += 12
  layout.drawSubTitle('错误频次明细')
  layout.drawChipFlow(
    model.hasErrors
      ? model.errorItems.map((item) => ({
          label: `${item.label} × ${item.count}`,
          tone: 'danger' as const,
        }))
      : [{ label: '零代偿错误', tone: 'ok' as const }],
  )
  layout.y += 16

  layout.drawSectionTitle('异常关键帧与角度偏差对照')
  if (model.cleanSession) {
    layout.drawCallout(model.anomalyNote, 'ok')
  } else {
    if (model.anomalyNote) {
      layout.drawParagraph(model.anomalyNote, {
        size: 15,
        color: C.subtle,
        lineHeight: 24,
        gapAfter: 8,
      })
    }
    for (const item of model.anomalyItems) {
      layout.drawSessionAnomalyItem(item, snapshotMap.get(item.repIndex) ?? null)
    }
  }
  layout.y += 6
  layout.drawDisclaimer(model.disclaimer)

  return canvasesToPdfPages(layout.finalize(model.documentTitle))
}

export async function renderAnalyticsReportPages(
  model: AnalyticsReportModel,
  chartImageUrl: string,
): Promise<PdfImagePage[]> {
  const chartImage = await loadDrawableImage(chartImageUrl)
  const layout = new PdfLayout()
  layout.drawReportHeader(model.documentTitle, [
    ['角色', model.personaLabel],
    ['生成时间', model.generatedAtLabel],
  ])

  layout.drawSectionTitle('个人画像基础信息')
  layout.drawKeyValueTable(model.profileRows)
  if (model.profileMissing) {
    layout.y += 6
    layout.drawParagraph(model.profileMissingNote, { size: 15, color: C.subtle, lineHeight: 24 })
  } else if (model.customGoalNote) {
    layout.y += 6
    layout.drawParagraph(`自定义训练目标补充：${model.customGoalNote}`, {
      size: 15,
      color: C.subtle,
      lineHeight: 24,
    })
  }
  layout.y += 18

  layout.drawSectionTitle('当前状态总览')
  layout.drawKpiGrid([
    {
      label: '综合准备度',
      value: model.readinessScoreText,
      sub: model.readinessLabel,
      tone: model.readinessTone,
    },
    {
      label: '急慢性负荷比（ACWR）',
      value: model.acwrText,
      sub: model.acwrStatusLabel,
      tone: model.acwrTone,
    },
    {
      label: '近 2 周质量分变化',
      value: model.qualityDeltaText,
      sub: model.qualityDeltaLabel,
      tone: model.qualityDeltaTone,
    },
    {
      label: '连续低准备度天数（< 50 分）',
      value: model.lowReadinessText,
      sub: '预警线 ≥ 3 天',
      tone: model.lowReadinessTone,
    },
  ])
  layout.y += 12
  if (model.alerts.length > 0) {
    for (const alert of model.alerts) {
      layout.drawAlertCard(alert)
    }
  } else {
    layout.drawCallout(model.healthyBannerText, 'ok')
  }
  layout.y += 14

  layout.drawSectionTitle('近 72 小时 10 肌群疲劳分布')
  const muscleColumns: TableColumn[] = [
    { label: '肌群', width: 176 },
    { label: '残余疲劳值', width: 154 },
    { label: '疲劳分级', width: 262 },
    { label: '预计恢复至绿区', width: 220 },
    { label: '主要刺激来源', width: 284 },
  ]
  const muscleRows: TableRow[] = model.muscleRows.map((row) => ({
    cells: [
      { text: row.displayName },
      { text: row.fatigueText, color: TONE_TEXT_COLOR[row.tone], weight: 700 },
      { badge: { label: row.levelLabel, tone: row.tone } },
      { text: row.hoursToGreenText },
      { text: row.stimulusSource },
    ],
  }))
  layout.drawTable(muscleColumns, muscleRows)
  layout.y += 16

  layout.drawSectionTitle('近 4 周实测与未来 2 周趋势预测')
  layout.drawImageBlock(chartImage, model.chartCaption)

  layout.drawSectionTitle('本周 7 天训练处方')
  layout.drawWeeklyTable(model.weeklyRows)
  layout.y += 16

  layout.drawSectionTitle('最近 5 条智能调优审计摘要')
  if (model.auditRows.length === 0) {
    layout.drawParagraph(model.auditEmptyText, { size: 15, color: C.subtle, lineHeight: 24 })
  } else {
    for (const row of model.auditRows) {
      layout.drawAuditItem(row)
    }
  }
  layout.y += 6
  layout.drawDisclaimer(model.disclaimer)

  return canvasesToPdfPages(layout.finalize(model.documentTitle))
}

export async function generateSessionReportPdf(model: SessionReportModel): Promise<Uint8Array> {
  const chartImageUrl = renderChartToPrintDataUrl(
    model.chartOption,
    PRINT_CHART_DIMENSIONS.session,
  )
  const pages = await renderSessionReportPages(model, chartImageUrl)
  return buildA4ImagePdf(pages)
}

export async function generateAnalyticsReportPdf(
  model: AnalyticsReportModel,
): Promise<Uint8Array> {
  const chartImageUrl = renderChartToPrintDataUrl(
    model.chartOption,
    PRINT_CHART_DIMENSIONS.analytics,
  )
  const pages = await renderAnalyticsReportPages(model, chartImageUrl)
  return buildA4ImagePdf(pages)
}

export function downloadPdfBytes(bytes: Uint8Array, fileName: string): void {
  const buffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer
  const blob = new Blob([buffer], { type: 'application/pdf' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  anchor.rel = 'noopener'
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 4000)
}
