<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useId } from 'vue'
import InfoTip from '@/components/InfoTip.vue'
import { useThemeStore } from '@/stores/themeStore'
import type { LiveTelemetrySnapshot } from '@/vision/poseRunner'
import {
  ANGLE_SCOPE_CAPACITY,
  ANGLE_SCOPE_WINDOW_MS,
  AngleScopeBuffer,
  computeAngleRange,
  type AngleRange,
  type AngleScopeSample,
} from './angleScopeBuffer'
import {
  buildAngleScopeInfoTip,
  classifyAngleStatus,
  getAngleScopePalette,
  getAngleScopeSpec,
  resolvePhaseLabel,
  type AngleScopePalette,
  type AngleScopeSeriesSpec,
  type AngleScopeStatus,
} from './angleScopeModel'

const props = defineProps<{
  telemetry: LiveTelemetrySnapshot
}>()

const PAD_LEFT = 30
const PAD_RIGHT = 8
const PAD_TOP = 8
const PAD_BOTTOM = 16
/** A larger gap between samples (pause / seek) breaks the polyline instead of bridging it. */
const MAX_SAMPLE_GAP_MS = 500
/** A jump in playback elapsed time (seek / reset) starts a fresh trace. */
const ELAPSED_JUMP_TOLERANCE_MS = 750
const READOUT_INTERVAL_MS = 120
const NARROW_SCREEN_QUERY = '(max-width: 767px)'
const MONO_FONT = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'

const themeStore = useThemeStore()
const bodyId = `angle-scope-body-${useId()}`

const containerRef = ref<HTMLDivElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)
const collapsed = ref(detectNarrowScreen())
const readoutPrimary = ref<number | null>(null)
const readoutSecondary = ref<number | null>(null)

const buffer = new AngleScopeBuffer(ANGLE_SCOPE_CAPACITY, ANGLE_SCOPE_WINDOW_MS)

let rafId: number | null = null
let resizeObserver: ResizeObserver | null = null
let narrowMql: MediaQueryList | null = null
let disposed = false
let dirty = true
let userToggledCollapse = false
let lastTelemetryRef: LiveTelemetrySnapshot | null = null
let lastExerciseCode: string | null = null
let lastElapsedMs = -1
let lastDrawnTheme: string | null = null
let lastReadoutAtMs = -1

const spec = computed(() => getAngleScopeSpec(props.telemetry.exerciseCode))
const infoTipText = computed(() => buildAngleScopeInfoTip(spec.value))
const phaseLabel = computed(() =>
  resolvePhaseLabel(props.telemetry.exerciseCode, props.telemetry.phase),
)
const chartAriaLabel = computed(() => {
  const names = spec.value.series.map((series) => series.fullLabel).join('、')
  const seconds = Math.round(ANGLE_SCOPE_WINDOW_MS / 1000)
  return `${spec.value.shortName}关节角度实时曲线：${names}，展示最近 ${seconds} 秒`
})
const legendItems = computed(() =>
  spec.value.series.map((series) => {
    const value = series.key === 'primary' ? readoutPrimary.value : readoutSecondary.value
    const status = classifyAngleStatus(value, series.band)
    return {
      key: series.key,
      label: series.label,
      dashed: series.key === 'secondary',
      valueText: value === null ? '--' : `${Math.round(value)}°`,
      statusClass:
        status === 'in-range'
          ? 'text-emerald-300'
          : status === 'out-of-range'
            ? 'text-amber-300'
            : 'text-linear-subtle',
    }
  }),
)

function detectNarrowScreen(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia(NARROW_SCREEN_QUERY).matches
  )
}

function resetTrace(): void {
  buffer.clear()
  lastTelemetryRef = null
  lastExerciseCode = null
  lastElapsedMs = -1
  lastReadoutAtMs = -1
  readoutPrimary.value = null
  readoutSecondary.value = null
  dirty = true
}

function toggleCollapsed(): void {
  userToggledCollapse = true
  collapsed.value = !collapsed.value
  if (collapsed.value) {
    resetTrace()
  } else {
    dirty = true
  }
}

function handleNarrowChange(event: MediaQueryListEvent): void {
  if (userToggledCollapse) {
    return
  }
  collapsed.value = event.matches
  if (collapsed.value) {
    resetTrace()
  } else {
    dirty = true
  }
}

function ingestTelemetry(nowMs: number): void {
  const snapshot = props.telemetry
  if (snapshot === lastTelemetryRef) {
    return
  }
  lastTelemetryRef = snapshot

  if (snapshot.exerciseCode !== lastExerciseCode) {
    lastExerciseCode = snapshot.exerciseCode
    buffer.clear()
    lastElapsedMs = -1
    dirty = true
  }

  // Frozen transport re-emits the last snapshot: keep the drawn window stable.
  if (snapshot.playbackStatus === 'paused' || snapshot.playbackStatus === 'ended') {
    return
  }

  if (lastElapsedMs >= 0 && Math.abs(snapshot.elapsedMs - lastElapsedMs) > ELAPSED_JUMP_TOLERANCE_MS) {
    buffer.clear()
  }
  lastElapsedMs = snapshot.elapsedMs

  buffer.push({
    timestampMs: nowMs,
    primary: snapshot.primaryAngleDeg,
    secondary: snapshot.secondaryAngleDeg,
  })
  dirty = true
}

/** Throttled DOM readout so the legend never re-renders on every frame. */
function updateReadout(nowMs: number): void {
  if (lastReadoutAtMs >= 0 && nowMs - lastReadoutAtMs < READOUT_INTERVAL_MS) {
    return
  }
  lastReadoutAtMs = nowMs
  const nextPrimary = props.telemetry.primaryAngleDeg
  const nextSecondary = props.telemetry.secondaryAngleDeg
  if (readoutPrimary.value !== nextPrimary) {
    readoutPrimary.value = nextPrimary
  }
  if (readoutSecondary.value !== nextSecondary) {
    readoutSecondary.value = nextSecondary
  }
}

function drawSeries(
  ctx: CanvasRenderingContext2D,
  samples: readonly AngleScopeSample[],
  series: AngleScopeSeriesSpec,
  palette: AngleScopePalette,
  xOf: (timestampMs: number) => number,
  yOf: (deg: number) => number,
  windowStartMs: number,
  dash: number[],
  lineWidth: number,
): void {
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.lineWidth = lineWidth
  ctx.setLineDash(dash)

  let open = false
  let currentStatus: AngleScopeStatus | null = null
  let prevX = 0
  let prevY = 0
  let prevTs = 0
  let hasPrev = false
  let lastX = Number.NaN
  let lastY = Number.NaN
  let lastStatus: AngleScopeStatus = 'unknown'

  const colorFor = (status: AngleScopeStatus): string =>
    status === 'in-range' ? palette.normal : palette.warning

  const finishPath = (): void => {
    if (open) {
      ctx.stroke()
      open = false
    }
    currentStatus = null
  }

  for (const sample of samples) {
    const value = series.key === 'primary' ? sample.primary : sample.secondary
    const ts = sample.timestampMs
    if (value === null || ts < windowStartMs) {
      finishPath()
      hasPrev = false
      continue
    }
    const x = xOf(ts)
    const y = yOf(value)
    const status = classifyAngleStatus(value, series.band)
    const continuous = hasPrev && ts - prevTs <= MAX_SAMPLE_GAP_MS

    if (continuous && open && status === currentStatus) {
      ctx.lineTo(x, y)
    } else {
      finishPath()
      ctx.beginPath()
      ctx.strokeStyle = colorFor(status)
      currentStatus = status
      open = true
      if (continuous) {
        ctx.moveTo(prevX, prevY)
        ctx.lineTo(x, y)
      } else {
        ctx.moveTo(x, y)
      }
    }

    prevX = x
    prevY = y
    prevTs = ts
    hasPrev = true
    lastX = x
    lastY = y
    lastStatus = status
  }
  finishPath()

  if (Number.isFinite(lastX) && Number.isFinite(lastY)) {
    ctx.setLineDash([])
    ctx.beginPath()
    ctx.arc(lastX, lastY, 3, 0, Math.PI * 2)
    ctx.fillStyle = colorFor(lastStatus)
    ctx.fill()
    ctx.lineWidth = 1.5
    ctx.strokeStyle = palette.surface
    ctx.stroke()
  }
  ctx.restore()
}

function drawScope(canvas: HTMLCanvasElement, container: HTMLDivElement): boolean {
  const cssW = container.clientWidth
  const cssH = canvas.clientHeight
  if (cssW < 48 || cssH < 48) {
    return false
  }

  const dpr = Math.min(Math.max(1, window.devicePixelRatio || 1), 2)
  const pixelW = Math.max(1, Math.round(cssW * dpr))
  const pixelH = Math.max(1, Math.round(cssH * dpr))
  if (canvas.width !== pixelW || canvas.height !== pixelH) {
    canvas.width = pixelW
    canvas.height = pixelH
  }

  const ctx = canvas.getContext('2d')
  if (!ctx) {
    return true
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, cssW, cssH)

  const activeSpec = spec.value
  const palette = getAngleScopePalette(themeStore.theme)
  const bands: readonly AngleRange[] = activeSpec.series.map((series) => series.band)
  const samples = buffer.readWindow()
  const range = computeAngleRange(samples, bands)

  const plotLeft = PAD_LEFT
  const plotTop = PAD_TOP
  const plotW = Math.max(1, cssW - PAD_LEFT - PAD_RIGHT)
  const plotH = Math.max(1, cssH - PAD_TOP - PAD_BOTTOM)
  const plotBottom = plotTop + plotH
  const spanDeg = Math.max(1, range.maxDeg - range.minDeg)
  const yOf = (deg: number): number => plotTop + (1 - (deg - range.minDeg) / spanDeg) * plotH
  const latestTs = buffer.latestTimestampMs
  const windowStartMs = (latestTs ?? 0) - ANGLE_SCOPE_WINDOW_MS
  const xOf = (timestampMs: number): number =>
    plotLeft + ((timestampMs - windowStartMs) / ANGLE_SCOPE_WINDOW_MS) * plotW

  const yTopTick = yOf(range.maxDeg)
  const yBottomTick = yOf(range.minDeg)
  const yMidTick = (yTopTick + yBottomTick) / 2

  // Grid lines: 3 horizontal ticks + 1-second vertical divisions.
  ctx.save()
  ctx.lineWidth = 1
  ctx.strokeStyle = palette.grid
  ctx.beginPath()
  ctx.moveTo(plotLeft, yTopTick)
  ctx.lineTo(plotLeft + plotW, yTopTick)
  ctx.moveTo(plotLeft, yMidTick)
  ctx.lineTo(plotLeft + plotW, yMidTick)
  ctx.moveTo(plotLeft, yBottomTick)
  ctx.lineTo(plotLeft + plotW, yBottomTick)
  for (let step = 1; step <= 6; step += 1) {
    const x = plotLeft + (step / 6) * plotW
    ctx.moveTo(x, plotTop)
    ctx.lineTo(x, plotBottom)
  }
  ctx.stroke()
  ctx.restore()

  // Qualified bands + curves clipped to the plot area. The extra right slack
  // keeps the latest-value marker fully visible at the window's right edge.
  ctx.save()
  ctx.beginPath()
  ctx.rect(plotLeft, plotTop, plotW + 4, plotH)
  ctx.clip()

  activeSpec.series.forEach((series, index) => {
    const rawTop = yOf(series.band.maxDeg)
    const rawBottom = yOf(series.band.minDeg)
    const top = Math.max(plotTop, Math.min(plotBottom, rawTop))
    const bottom = Math.max(plotTop, Math.min(plotBottom, rawBottom))
    if (bottom - top < 1) {
      return
    }
    ctx.fillStyle = index === 0 ? palette.bandFillPrimary : palette.bandFillSecondary
    ctx.fillRect(plotLeft, top, plotW, bottom - top)
    ctx.strokeStyle = palette.bandEdge
    ctx.lineWidth = 1
    ctx.beginPath()
    if (rawTop > plotTop && rawTop < plotBottom) {
      ctx.moveTo(plotLeft, top)
      ctx.lineTo(plotLeft + plotW, top)
    }
    if (rawBottom > plotTop && rawBottom < plotBottom) {
      ctx.moveTo(plotLeft, bottom)
      ctx.lineTo(plotLeft + plotW, bottom)
    }
    ctx.stroke()
  })

  if (samples.length > 0) {
    activeSpec.series.forEach((series, index) => {
      drawSeries(
        ctx,
        samples,
        series,
        palette,
        xOf,
        yOf,
        windowStartMs,
        index === 0 ? [] : [5, 4],
        index === 0 ? 2 : 1.5,
      )
    })
  }
  ctx.restore()

  // Axis labels and empty state live outside the plot clip.
  ctx.save()
  ctx.font = MONO_FONT
  ctx.fillStyle = palette.axisText
  ctx.textAlign = 'right'
  ctx.textBaseline = 'middle'
  ctx.fillText(`${range.maxDeg}°`, plotLeft - 5, yTopTick)
  ctx.fillText(`${range.minDeg}°`, plotLeft - 5, yBottomTick)
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'
  ctx.fillText('-6s', plotLeft, cssH - 4)
  ctx.textAlign = 'right'
  ctx.fillText('现在', plotLeft + plotW, cssH - 4)

  if (samples.length === 0) {
    ctx.fillStyle = palette.muted
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('等待端侧姿态引擎输出关节角度…', plotLeft + plotW / 2, plotTop + plotH / 2)
  }
  ctx.restore()

  return true
}

function frame(nowMs: number): void {
  if (disposed) {
    return
  }
  rafId = window.requestAnimationFrame(frame)
  if (collapsed.value) {
    return
  }
  const canvas = canvasRef.value
  const container = containerRef.value
  if (!canvas || !container) {
    return
  }

  ingestTelemetry(nowMs)
  updateReadout(nowMs)

  const theme = themeStore.theme
  if (theme !== lastDrawnTheme) {
    lastDrawnTheme = theme
    dirty = true
  }

  if (!dirty) {
    return
  }
  if (drawScope(canvas, container)) {
    dirty = false
  }
}

onMounted(() => {
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    narrowMql = window.matchMedia(NARROW_SCREEN_QUERY)
    narrowMql.addEventListener('change', handleNarrowChange)
  }
  if (containerRef.value && typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => {
      dirty = true
    })
    resizeObserver.observe(containerRef.value)
  }
  disposed = false
  rafId = window.requestAnimationFrame(frame)
})

onBeforeUnmount(() => {
  disposed = true
  if (rafId !== null) {
    window.cancelAnimationFrame(rafId)
    rafId = null
  }
  resizeObserver?.disconnect()
  resizeObserver = null
  if (narrowMql) {
    narrowMql.removeEventListener('change', handleNarrowChange)
    narrowMql = null
  }
  buffer.clear()
  lastTelemetryRef = null
  lastDrawnTheme = null
})
</script>

<template>
  <section data-tour="trainer-angle-scope" class="linear-card rounded-xl p-4">
    <div class="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
      <div class="flex min-w-0 items-center gap-1.5">
        <h3 class="whitespace-nowrap text-[13px] font-semibold tracking-[-0.01em] text-linear-ink">
          关节角度
        </h3>
        <InfoTip :text="infoTipText" label="查看关节角度口径说明" />
      </div>
      <div class="flex items-center justify-end gap-1.5">
        <span class="whitespace-nowrap font-mono text-[10px] tabular-nums text-linear-subtle">
          相位 {{ phaseLabel }} · FPS {{ telemetry.currentFps }}
        </span>
        <button
          type="button"
          class="angle-scope-toggle inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-tint/[0.08] text-linear-muted transition-colors hover:bg-tint/[0.04] hover:text-linear-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-linear-accent/50"
          :aria-expanded="!collapsed"
          :aria-controls="bodyId"
          :aria-label="collapsed ? '展开关节角度曲线' : '收起关节角度曲线'"
          :title="collapsed ? '展开' : '收起'"
          @click="toggleCollapsed"
        >
          <svg
            class="angle-scope-chevron h-3.5 w-3.5"
            :class="collapsed ? '' : 'rotate-180'"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M5 8l5 5 5-5" />
          </svg>
        </button>
      </div>
    </div>

    <div v-show="!collapsed" :id="bodyId">
      <div ref="containerRef" class="relative mt-3">
        <canvas
          ref="canvasRef"
          class="block h-[132px] w-full"
          role="img"
          :aria-label="chartAriaLabel"
        ></canvas>
      </div>

      <div class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
        <span
          v-for="item in legendItems"
          :key="item.key"
          class="inline-flex items-center gap-1.5"
        >
          <span
            class="inline-block w-4 border-t-2 border-current"
            :class="[item.statusClass, item.dashed ? 'border-dashed' : '']"
            aria-hidden="true"
          />
          <span class="text-linear-muted">{{ item.label }}</span>
          <span class="font-mono font-medium tabular-nums" :class="item.statusClass">
            {{ item.valueText }}
          </span>
        </span>
      </div>
    </div>
  </section>
</template>

<style scoped>
.angle-scope-chevron {
  transition: transform 0.15s ease;
}

.angle-scope-toggle {
  transition:
    color 0.15s ease,
    background-color 0.15s ease;
}

@media (prefers-reduced-motion: reduce) {
  .angle-scope-chevron,
  .angle-scope-toggle {
    transition: none;
  }
}
</style>
