// Browser-only adapter that rasterizes an ECharts option into a crisp,
// white-background PNG data URL for the A4 print report (FR-15).
// Always renders with the built-in light theme, animations disabled and an
// off-screen hidden container so the active app theme (including dark mode)
// is never disturbed. The chart instance and DOM node are disposed immediately
// after export to prevent memory leaks.

import * as echarts from 'echarts'
import type { EChartsOption } from 'echarts'

export interface PrintChartDimensions {
  width: number
  height: number
}

export const PRINT_CHART_DIMENSIONS = {
  session: { width: 1040, height: 380 },
  analytics: { width: 1040, height: 410 },
} as const satisfies Record<string, PrintChartDimensions>

export const PRINT_CHART_THEME = 'light'
export const PRINT_REPORT_BACKGROUND = '#ffffff'
export const PRINT_REPORT_PIXEL_RATIO = 2

export function renderChartToPrintDataUrl(
  option: EChartsOption,
  dimensions: PrintChartDimensions = PRINT_CHART_DIMENSIONS.analytics,
): string {
  const container = document.createElement('div')
  container.setAttribute('aria-hidden', 'true')
  container.style.position = 'fixed'
  container.style.left = '-10000px'
  container.style.top = '0'
  container.style.width = `${dimensions.width}px`
  container.style.height = `${dimensions.height}px`
  container.style.pointerEvents = 'none'
  container.style.background = PRINT_REPORT_BACKGROUND
  document.body.appendChild(container)

  let chart: echarts.ECharts | null = null
  try {
    chart = echarts.init(container, PRINT_CHART_THEME, {
      renderer: 'canvas',
      width: dimensions.width,
      height: dimensions.height,
    })
    chart.setOption(
      {
        ...option,
        backgroundColor: PRINT_REPORT_BACKGROUND,
        animation: false,
        animationDuration: 0,
        animationDurationUpdate: 0,
        animationEasing: 'linear',
        animationEasingUpdate: 'linear',
      },
      { notMerge: true },
    )
    return chart.getDataURL({
      type: 'png',
      pixelRatio: PRINT_REPORT_PIXEL_RATIO,
      backgroundColor: PRINT_REPORT_BACKGROUND,
    })
  } finally {
    chart?.dispose()
    container.remove()
  }
}
