<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  downloadPdfBytes,
  generateSessionReportPdf,
} from '@/components/report/reportCanvasRenderer'
import { buildReportFileName, buildSessionReportModel } from '@/components/report/reportBuilder'
import RepTimelineChart from '@/components/RepTimelineChart.vue'
import {
  computeSliceBoundsSec,
  findRepIndexAtTimeMs,
  formatOffsetClock,
  resolveRepTimeWindows,
  type RepTimeWindow,
} from '@/components/reviewVideoSync'
import {
  formatAngleUnit,
  formatDurationMs,
  formatErrorCodeLabel,
  formatInflectionReasonLabel,
  formatRpeCalibrationSummary,
  formatSignedDeviation,
  formatSnapshotSizeKb,
  getRpeBadgeClass,
  getRpeTierLabel,
  getScoreColorClass,
  selectInitialRepIndex,
} from '@/components/reviewFormatters'
import {
  getSessionRecordingUrl,
  getSessionReviewDetail,
  listTrainingSessions,
} from '@/services/sessionsApi'
import type { RepMetricDetail, SessionReviewDetail, SessionSummaryItem } from '@/services/types'
import { useSandboxStore } from '@/stores/sandboxStore'
import { useTrainerStore } from '@/stores/trainerStore'
import { getExerciseStrategy } from '@/vision'

const route = useRoute()
const router = useRouter()
const sandboxStore = useSandboxStore()
const trainerStore = useTrainerStore()

const sessions = ref<SessionSummaryItem[]>([])
const activeDetail = ref<SessionReviewDetail | null>(null)
const selectedRepIndex = ref<number | null>(null)
const isLoading = ref(false)
const errorMessage = ref<string | null>(null)

const isExportingReport = ref(false)
const reportError = ref<string | null>(null)

// ---------- 录像回放：倍速、单次切片循环与帧级联动 ----------
const reviewVideoEl = ref<HTMLVideoElement | null>(null)
const videoDurationMs = ref(0)
const playbackRate = ref(1)
const sliceLoopEnabled = ref(false)
const playingRepIndex = ref<number | null>(null)

const PLAYBACK_SPEED_OPTIONS = [
  { rate: 0.5, label: '0.5x 慢放' },
  { rate: 0.75, label: '0.75x' },
  { rate: 1.0, label: '1.0x 原速' },
] as const

const SLICE_LEAD_IN_MS = 500
const SLICE_TAIL_OUT_MS = 300

let programmaticSeekInFlight = false
let programmaticSeekTimer: ReturnType<typeof setTimeout> | null = null
let pendingFocusRepIndex: number | null = null

// ---------- 同动作跨会话进步对比 ----------
const comparisonSessionId = ref<number | null>(null)
const comparisonDetail = ref<SessionReviewDetail | null>(null)
const comparisonLoading = ref(false)
const comparisonError = ref<string | null>(null)
let comparisonSeq = 0

let loadSeq = 0

const comparisonCandidates = computed<SessionSummaryItem[]>(() => {
  const current = activeDetail.value
  if (!current) {
    return []
  }
  return sessions.value.filter(
    (item) =>
      item.session_id !== current.session_id && item.exercise_code === current.exercise_code,
  )
})

const selectedRep = computed<RepMetricDetail | null>(() => {
  if (!activeDetail.value || selectedRepIndex.value === null) {
    return null
  }
  return (
    activeDetail.value.reps.find((rep) => rep.rep_index === selectedRepIndex.value) ??
    activeDetail.value.reps[0] ??
    null
  )
})

const errorSummaryEntries = computed(() => {
  if (!activeDetail.value) {
    return []
  }
  return Object.entries(activeDetail.value.error_summary).map(([code, count]) => ({
    code,
    label: formatErrorCodeLabel(code),
    count,
  }))
})

const anomalousRepsCount = computed(
  () => activeDetail.value?.reps.filter((rep) => rep.is_anomalous).length ?? 0,
)

const snapshotCount = computed(
  () => activeDetail.value?.reps.filter((rep) => rep.has_snapshot).length ?? 0,
)

const recordingVideoUrl = computed<string | null>(() => {
  const detail = activeDetail.value
  if (!detail || !detail.has_recording) {
    return null
  }
  return getSessionRecordingUrl(detail.session_id, detail.persona_key)
})

const effectiveDurationMs = computed<number>(() => {
  if (videoDurationMs.value > 0) {
    return videoDurationMs.value
  }
  const detail = activeDetail.value
  if (!detail) {
    return 0
  }
  return detail.recording_duration_ms ?? detail.total_duration_ms
})

const repTimeWindows = computed<RepTimeWindow[]>(() => {
  const detail = activeDetail.value
  if (!detail) {
    return []
  }
  return resolveRepTimeWindows(detail.reps, effectiveDurationMs.value)
})

const selectedRepWindow = computed<RepTimeWindow | null>(() => {
  const rep = selectedRep.value
  if (!rep) {
    return null
  }
  return repTimeWindows.value.find((item) => item.repIndex === rep.rep_index) ?? null
})

const currentLocationLabel = computed<string>(() => {
  const rep = selectedRep.value
  const window = selectedRepWindow.value
  if (!rep || !window) {
    return ''
  }
  const range = `${formatOffsetClock(window.startMs)} – ${formatOffsetClock(window.endMs)}`
  const estimateTag = window.isEstimated ? ' · 估算时间窗' : ''
  return `当前定位：第 ${rep.rep_index} 次动作（${range}）${estimateTag}`
})

function clearProgrammaticSeekTimer(): void {
  if (programmaticSeekTimer !== null) {
    clearTimeout(programmaticSeekTimer)
    programmaticSeekTimer = null
  }
}

function resolveMaxDurationSec(): number | undefined {
  const video = reviewVideoEl.value
  if (video && Number.isFinite(video.duration) && video.duration > 0) {
    return video.duration
  }
  const recordingDurationMs = activeDetail.value?.recording_duration_ms
  return recordingDurationMs && recordingDurationMs > 0 ? recordingDurationMs / 1000 : undefined
}

function computeSelectedSliceBounds(): { startSec: number; endSec: number } | null {
  const window = selectedRepWindow.value
  if (!window) {
    return null
  }
  return computeSliceBoundsSec(
    window,
    SLICE_LEAD_IN_MS,
    SLICE_TAIL_OUT_MS,
    resolveMaxDurationSec(),
  )
}

function seekVideoToRep(repIndex: number): void {
  const detail = activeDetail.value
  if (!detail || !detail.has_recording) {
    return
  }
  const window = repTimeWindows.value.find((item) => item.repIndex === repIndex)
  if (!window) {
    return
  }
  playingRepIndex.value = repIndex
  pendingFocusRepIndex = repIndex
  const video = reviewVideoEl.value
  if (!video) {
    return
  }
  const bounds = computeSliceBoundsSec(
    window,
    SLICE_LEAD_IN_MS,
    SLICE_TAIL_OUT_MS,
    resolveMaxDurationSec(),
  )
  programmaticSeekInFlight = true
  clearProgrammaticSeekTimer()
  programmaticSeekTimer = setTimeout(() => {
    programmaticSeekInFlight = false
    programmaticSeekTimer = null
  }, 320)
  try {
    video.currentTime = bounds.startSec
  } catch {
    programmaticSeekInFlight = false
  }
}

function handleSelectRep(repIndex: number): void {
  selectedRepIndex.value = repIndex
  if (activeDetail.value?.has_recording) {
    seekVideoToRep(repIndex)
  }
}

function setPlaybackRate(rate: number): void {
  playbackRate.value = rate
  if (reviewVideoEl.value) {
    reviewVideoEl.value.playbackRate = rate
  }
}

function toggleSliceLoop(): void {
  sliceLoopEnabled.value = !sliceLoopEnabled.value
  if (sliceLoopEnabled.value && selectedRepIndex.value !== null) {
    seekVideoToRep(selectedRepIndex.value)
  }
}

function jumpToSliceStartForLoop(): void {
  const video = reviewVideoEl.value
  const bounds = computeSelectedSliceBounds()
  if (!video || !bounds) {
    return
  }
  playingRepIndex.value = selectedRepIndex.value
  pendingFocusRepIndex = selectedRepIndex.value
  programmaticSeekInFlight = true
  clearProgrammaticSeekTimer()
  programmaticSeekTimer = setTimeout(() => {
    programmaticSeekInFlight = false
    programmaticSeekTimer = null
  }, 320)
  try {
    video.currentTime = bounds.startSec
  } catch {
    programmaticSeekInFlight = false
  }
}

function syncPlayingRepFromVideo(forceFollow: boolean): void {
  const video = reviewVideoEl.value
  if (!video || !activeDetail.value) {
    return
  }
  const currentTimeMs = video.currentTime * 1000
  const repIndexAtTime = findRepIndexAtTimeMs(repTimeWindows.value, currentTimeMs)

  if (pendingFocusRepIndex !== null) {
    const focusWindow =
      repTimeWindows.value.find((item) => item.repIndex === pendingFocusRepIndex) ?? null
    if (focusWindow && currentTimeMs < focusWindow.startMs && !forceFollow) {
      playingRepIndex.value = pendingFocusRepIndex
      return
    }
    pendingFocusRepIndex = null
  }

  playingRepIndex.value = repIndexAtTime
  if (
    !sliceLoopEnabled.value &&
    repIndexAtTime !== null &&
    repIndexAtTime !== selectedRepIndex.value
  ) {
    selectedRepIndex.value = repIndexAtTime
  }
}

function handleVideoLoadedMetadata(): void {
  const video = reviewVideoEl.value
  if (!video) {
    return
  }
  if (Number.isFinite(video.duration) && video.duration > 0) {
    videoDurationMs.value = Math.round(video.duration * 1000)
  }
  video.playbackRate = playbackRate.value
  pendingFocusRepIndex = null
  playingRepIndex.value = selectedRepIndex.value
}

function handleVideoTimeUpdate(): void {
  if (programmaticSeekInFlight) {
    return
  }
  const video = reviewVideoEl.value
  if (!video) {
    return
  }
  if (sliceLoopEnabled.value) {
    const bounds = computeSelectedSliceBounds()
    if (bounds && video.currentTime >= bounds.endSec - 0.02) {
      jumpToSliceStartForLoop()
      if (video.paused) {
        void video.play().catch(() => {
          // Ignore autoplay rejection after looping seek.
        })
      }
      return
    }
  }
  syncPlayingRepFromVideo(false)
}

function handleVideoSeeked(): void {
  if (programmaticSeekInFlight) {
    programmaticSeekInFlight = false
    clearProgrammaticSeekTimer()
    const video = reviewVideoEl.value
    if (video) {
      const currentTimeMs = video.currentTime * 1000
      const focusWindow =
        pendingFocusRepIndex !== null
          ? (repTimeWindows.value.find((item) => item.repIndex === pendingFocusRepIndex) ?? null)
          : null
      if (focusWindow && currentTimeMs < focusWindow.startMs) {
        playingRepIndex.value = pendingFocusRepIndex
        return
      }
      pendingFocusRepIndex = null
      syncPlayingRepFromVideo(false)
    }
    return
  }
  // User dragged the native progress bar manually.
  pendingFocusRepIndex = null
  syncPlayingRepFromVideo(true)
}

function handleVideoEnded(): void {
  if (sliceLoopEnabled.value) {
    const video = reviewVideoEl.value
    const bounds = computeSelectedSliceBounds()
    if (video && bounds && selectedRepIndex.value !== null) {
      jumpToSliceStartForLoop()
      void video.play().catch(() => {
        // Ignore autoplay rejection after ended-loop seek.
      })
      return
    }
  }
  playingRepIndex.value = null
}

function resetReviewVideoState(): void {
  clearProgrammaticSeekTimer()
  programmaticSeekInFlight = false
  pendingFocusRepIndex = null
  videoDurationMs.value = 0
  playbackRate.value = 1
  sliceLoopEnabled.value = false
  playingRepIndex.value = null
}

function clearComparison(): void {
  comparisonSeq += 1
  comparisonSessionId.value = null
  comparisonDetail.value = null
  comparisonLoading.value = false
  comparisonError.value = null
}

async function loadComparisonSession(sessionId: number): Promise<void> {
  const current = activeDetail.value
  if (!current || sessionId === current.session_id) {
    clearComparison()
    return
  }
  const seq = ++comparisonSeq
  comparisonSessionId.value = sessionId
  comparisonLoading.value = true
  comparisonError.value = null
  try {
    const detail = await getSessionReviewDetail(sessionId, sandboxStore.activePersonaKey)
    if (seq !== comparisonSeq) {
      return
    }
    if (detail.exercise_code !== current.exercise_code || detail.session_id === current.session_id) {
      comparisonDetail.value = null
      comparisonSessionId.value = null
      return
    }
    comparisonDetail.value = detail
  } catch (err) {
    if (seq !== comparisonSeq) {
      return
    }
    comparisonDetail.value = null
    comparisonSessionId.value = null
    comparisonError.value = err instanceof Error ? err.message : '加载对比会话失败'
  } finally {
    if (seq === comparisonSeq) {
      comparisonLoading.value = false
    }
  }
}

async function handleComparisonChange(event: Event): Promise<void> {
  const raw = (event.target as HTMLSelectElement).value
  const sessionId = raw ? Number(raw) : null
  if (!sessionId || !Number.isInteger(sessionId) || sessionId < 1) {
    clearComparison()
    return
  }
  await loadComparisonSession(sessionId)
}

onBeforeUnmount(() => {
  clearProgrammaticSeekTimer()
})

function formatSessionTimestamp(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    return iso
  }
  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

async function loadSessionsAndDetail(preferredSessionId?: number): Promise<void> {
  const seq = ++loadSeq
  const personaKey = sandboxStore.activePersonaKey
  clearComparison()
  resetReviewVideoState()
  isLoading.value = true
  errorMessage.value = null

  try {
    const listResp = await listTrainingSessions(personaKey, 20)
    if (seq !== loadSeq) {
      return
    }
    sessions.value = listResp.items

    const candidateIds = new Set(listResp.items.map((item) => item.session_id))
    let targetId: number | null = null
    if (preferredSessionId && candidateIds.has(preferredSessionId)) {
      targetId = preferredSessionId
    } else if (
      trainerStore.lastArchivedSessionId &&
      candidateIds.has(trainerStore.lastArchivedSessionId)
    ) {
      targetId = trainerStore.lastArchivedSessionId
    } else {
      targetId = listResp.items[0]?.session_id ?? null
    }

    if (targetId !== null) {
      const detail = await getSessionReviewDetail(targetId, personaKey)
      if (seq !== loadSeq) {
        return
      }
      activeDetail.value = detail
      selectedRepIndex.value = selectInitialRepIndex(detail)
    } else {
      activeDetail.value = null
      selectedRepIndex.value = null
    }
  } catch (err) {
    if (seq !== loadSeq) {
      return
    }
    errorMessage.value = err instanceof Error ? err.message : '加载训练复盘记录失败'
  } finally {
    if (seq === loadSeq) {
      isLoading.value = false
    }
  }
}

async function selectSession(sessionId: number): Promise<void> {
  if (!Number.isInteger(sessionId) || sessionId < 1) {
    return
  }
  await loadSessionsAndDetail(sessionId)
}

function goToTrainer(): void {
  if (activeDetail.value) {
    trainerStore.setExercisePreset(
      activeDetail.value.exercise_code,
      Math.max(6, Math.min(20, activeDetail.value.valid_reps)),
      activeDetail.value.workout_plan_id,
    )
  }
  void router.push({ name: 'trainer' })
}

async function exportReviewReport(): Promise<void> {
  const detail = activeDetail.value
  if (!detail || isExportingReport.value) {
    return
  }
  isExportingReport.value = true
  reportError.value = null
  try {
    const report = buildSessionReportModel(detail, {
      personaKey: sandboxStore.activePersonaKey,
      generatedAt: new Date(),
    })
    const pdfBytes = await generateSessionReportPdf(report)
    downloadPdfBytes(pdfBytes, buildReportFileName(report))
  } catch (err) {
    reportError.value = err instanceof Error ? err.message : '生成 PDF 报告失败，请稍后重试'
  } finally {
    isExportingReport.value = false
  }
}

watch(
  [() => sandboxStore.activePersonaKey, () => sandboxStore.revisionTick],
  () => {
    trainerStore.clearArchivedSession()
    void loadSessionsAndDetail()
  },
)

onMounted(() => {
  const queryId = Number(route.query.sessionId)
  const initialId = Number.isInteger(queryId) && queryId >= 1 ? queryId : undefined
  void loadSessionsAndDetail(initialId)
})
</script>

<template>
  <section class="mx-auto max-w-[1480px] space-y-5">
    <!-- Header + Historical Session Selector -->
    <header
      class="linear-card stagger-card flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3.5"
      :style="{ '--stagger-index': 0 }"
    >
      <h2 class="text-[15px] font-semibold tracking-[-0.015em] text-linear-ink">
        练后诊断复盘
      </h2>

      <div class="flex flex-wrap items-center gap-2.5">
        <div v-if="sessions.length > 0" class="flex items-center gap-2">
          <label for="session-selector" class="text-xs text-linear-subtle">历史会话</label>
          <select
            id="session-selector"
            class="rounded-lg border border-tint/[0.08] bg-linear-canvas px-3 py-1.5 text-xs text-linear-ink transition-colors focus:border-linear-accent/70 focus:outline-none"
            :value="activeDetail?.session_id ?? ''"
            @change="selectSession(Number(($event.target as HTMLSelectElement).value))"
          >
            <option v-for="item in sessions" :key="item.session_id" :value="item.session_id">
              #{{ item.session_id }} · {{ item.exercise_name }} ({{ item.valid_reps }}次 ·
              {{ item.overall_score.toFixed(1) }}分{{
                item.rpe_score !== null ? ` · RPE ${item.rpe_score}` : ''
              }}{{
                item.inflection_rep_index ? ` · 拐点#${item.inflection_rep_index}` : ''
              }}
              · {{ formatSessionTimestamp(item.ended_at) }})
            </option>
          </select>
        </div>

        <div v-if="activeDetail" data-tour="review-comparison" class="flex items-center gap-2">
          <label for="comparison-selector" class="text-xs text-linear-subtle">对比历史</label>
          <select
            id="comparison-selector"
            class="rounded-lg border border-tint/[0.08] bg-linear-canvas px-3 py-1.5 text-xs text-linear-ink transition-colors focus:border-linear-accent/70 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
            :value="comparisonSessionId ?? ''"
            :disabled="comparisonCandidates.length === 0 || comparisonLoading"
            @change="handleComparisonChange"
          >
            <option value="">
              {{ comparisonCandidates.length === 0 ? '暂无可对比会话' : '不对比' }}
            </option>
            <option
              v-for="item in comparisonCandidates"
              :key="item.session_id"
              :value="item.session_id"
            >
              #{{ item.session_id }} · {{ item.valid_reps }}次 · {{ item.overall_score.toFixed(1) }}分{{
                item.inflection_rep_index ? ` · 拐点#${item.inflection_rep_index}` : ''
              }}
              · {{ formatSessionTimestamp(item.ended_at) }}
            </option>
          </select>
          <span
            v-if="comparisonLoading"
            class="text-[11px] text-linear-subtle"
          >
            加载中…
          </span>
          <span v-else-if="comparisonError" role="alert" class="text-[11px] text-rose-300">
            {{ comparisonError }}
          </span>
        </div>

        <button
          type="button"
          data-tour="review-export-report"
          class="linear-btn-ghost inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50"
          :disabled="!activeDetail || isExportingReport"
          :aria-busy="isExportingReport"
          @click="exportReviewReport"
        >
          <span
            v-if="isExportingReport"
            class="h-3 w-3 animate-spin rounded-full border border-current border-t-transparent"
            aria-hidden="true"
          />
          {{ isExportingReport ? '正在生成 PDF…' : '导出复盘报告' }}
        </button>

        <button
          type="button"
          class="linear-btn-primary rounded-lg px-3.5 py-1.5 text-xs font-medium"
          @click="goToTrainer"
        >
          返回实时纠偏开练
        </button>
      </div>
    </header>

    <!-- Report Generation Error Banner -->
    <div
      v-if="reportError"
      role="alert"
      class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-athletic-crimson/35 bg-athletic-crimson/[0.08] px-4 py-2.5 text-xs text-rose-100"
    >
      <span>{{ reportError }}</span>
      <button
        type="button"
        class="rounded-md border border-athletic-crimson/45 bg-athletic-crimson/20 px-2.5 py-0.5 font-medium text-rose-100"
        @click="reportError = null"
      >
        关闭
      </button>
    </div>

    <!-- Error Banner -->
    <div
      v-if="errorMessage"
      class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-athletic-crimson/35 bg-athletic-crimson/[0.08] p-4 text-xs text-rose-100"
    >
      <span>{{ errorMessage }}</span>
      <button
        type="button"
        class="rounded-md border border-athletic-crimson/45 bg-athletic-crimson/20 px-3 py-1 font-medium text-rose-100"
        @click="loadSessionsAndDetail()"
      >
        重试
      </button>
    </div>

    <!-- Loading Skeleton (mirrors 5 KPI cards, weakness card, timeline and snapshot) -->
    <div
      v-else-if="isLoading && !activeDetail"
      class="space-y-5"
      role="status"
      aria-label="训练复盘数据加载中"
      aria-busy="true"
    >
      <div class="space-y-5" aria-hidden="true">
        <div class="space-y-3.5">
          <div class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <div
              v-for="idx in 5"
              :key="idx"
              class="rounded-xl border border-tint/[0.07] bg-linear-surface p-4"
            >
              <div class="skeleton-block h-3 w-20" />
              <div class="skeleton-block mt-2.5 h-8 w-20" />
              <div class="skeleton-block mt-2 h-3 w-24 max-w-full" />
            </div>
          </div>

          <div class="rounded-xl border border-tint/[0.07] bg-linear-surface p-4">
            <div class="flex items-center justify-between gap-2">
              <div class="skeleton-block h-3.5 w-44" />
              <div class="skeleton-block h-5 w-24 rounded" />
            </div>
            <div class="mt-3 space-y-2">
              <div class="skeleton-block h-3 w-full" />
              <div class="skeleton-block h-3 w-2/3" />
            </div>
            <div class="skeleton-block mt-2.5 h-9 w-full rounded-lg" />
            <div class="mt-3 flex items-center gap-1.5 border-t border-tint/[0.06] pt-2.5">
              <div class="skeleton-block h-3 w-14" />
              <div class="skeleton-block h-5 w-16 rounded-md" />
              <div class="skeleton-block h-5 w-16 rounded-md" />
            </div>
          </div>
        </div>

        <!-- RepTimelineChart skeleton -->
        <div class="rounded-xl border border-tint/[0.07] bg-linear-surface p-4 lg:p-5">
          <div
            class="flex flex-wrap items-center justify-between gap-3 border-b border-tint/[0.06] pb-3.5"
          >
            <div class="skeleton-block h-4 w-60 max-w-full" />
            <div class="flex items-center gap-2">
              <div class="skeleton-block h-6 w-32 rounded-md" />
              <div class="skeleton-block hidden h-6 w-44 rounded-md sm:block" />
            </div>
          </div>
          <div class="skeleton-block mt-3 h-[310px] w-full rounded-lg" />
          <div class="mt-3 flex flex-wrap items-center gap-1.5 border-t border-tint/[0.06] pt-3">
            <div class="skeleton-block mr-1 h-3 w-14" />
            <div v-for="pill in 8" :key="pill" class="skeleton-block h-6 w-10 rounded-md" />
          </div>
        </div>

        <!-- Snapshot diagnosis skeleton -->
        <div class="rounded-xl border border-tint/[0.07] bg-linear-surface p-4 lg:p-5">
          <div
            class="flex flex-wrap items-center justify-between gap-3 border-b border-tint/[0.06] pb-3.5"
          >
            <div class="skeleton-block h-4 w-64 max-w-full" />
            <div class="skeleton-block h-3.5 w-48 max-w-full" />
          </div>
          <div class="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div class="space-y-3 lg:col-span-5">
              <div class="flex items-center justify-between">
                <div class="skeleton-block h-3 w-32" />
                <div class="skeleton-block h-3 w-16" />
              </div>
              <div class="skeleton-block aspect-video w-full rounded-lg" />
              <div class="grid grid-cols-2 gap-2">
                <div class="linear-subcard space-y-1.5 rounded-lg p-2.5">
                  <div class="skeleton-block h-3 w-16" />
                  <div class="skeleton-block h-5 w-12" />
                </div>
                <div class="linear-subcard space-y-1.5 rounded-lg p-2.5">
                  <div class="skeleton-block h-3 w-16" />
                  <div class="skeleton-block h-5 w-12" />
                </div>
              </div>
            </div>
            <div class="space-y-4 lg:col-span-7">
              <div class="space-y-2.5">
                <div class="skeleton-block h-3.5 w-40" />
                <div class="skeleton-block h-24 w-full rounded-lg" />
                <div class="skeleton-block h-24 w-full rounded-lg" />
              </div>
              <div class="space-y-2.5">
                <div class="skeleton-block h-3.5 w-40" />
                <div class="skeleton-block h-20 w-full rounded-lg" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Empty State -->
    <div
      v-else-if="!activeDetail"
      class="rounded-xl border border-dashed border-tint/[0.09] bg-linear-surface/50 p-10 text-center"
    >
      <p class="text-sm font-medium text-linear-ink">当前角色暂无历史训练复盘记录</p>
      <p class="mt-1 text-xs text-linear-subtle">
        前往实时纠偏完成一组视觉动作后，系统将自动归档并生成双指标诊断报告。
      </p>
    </div>

    <template v-else>
      <!-- 1. 顶部综合评分、主观 RPE 校准与短板摘要卡 -->
      <div class="space-y-3.5">
        <!-- 5 Diagnostic KPI Cards -->
        <div class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <div class="linear-card stagger-card rounded-xl p-4" :style="{ '--stagger-index': 1 }">
            <p class="text-xs text-linear-subtle">单组综合评分</p>
            <p
              class="mt-1.5 font-mono text-3xl font-semibold tabular-nums tracking-tight"
              :class="getScoreColorClass(activeDetail.overall_score)"
            >
              {{ activeDetail.overall_score.toFixed(1) }}
            </p>
            <p class="mt-1 font-mono text-[11px] text-linear-subtle">
              前 3 次基准 {{ activeDetail.baseline_score.toFixed(1) }} 分
            </p>
          </div>

          <div class="linear-card stagger-card rounded-xl p-4" :style="{ '--stagger-index': 2 }">
            <p class="text-xs text-linear-subtle">动作与有效次数</p>
            <p class="mt-1.5 text-base font-semibold text-linear-ink">
              {{ activeDetail.exercise_name }}
            </p>
            <p class="mt-1 font-mono text-xs tabular-nums text-linear-accent-soft">
              {{ activeDetail.valid_reps }} 次 ·
              {{ formatDurationMs(activeDetail.total_duration_ms) }}
            </p>
          </div>

          <div class="linear-card stagger-card rounded-xl p-4" :style="{ '--stagger-index': 3 }">
            <p class="text-xs text-linear-subtle">力竭拐点判定</p>
            <p
              class="mt-1.5 text-sm font-semibold leading-snug"
              :class="activeDetail.inflection_rep_index ? 'text-rose-300' : 'text-emerald-300'"
            >
              {{ activeDetail.inflection_message }}
            </p>
            <p class="mt-1 text-[11px] leading-snug text-linear-subtle">
              {{ formatInflectionReasonLabel(activeDetail.inflection_reason) }}
            </p>
          </div>

          <div class="linear-card stagger-card rounded-xl p-4" :style="{ '--stagger-index': 4 }">
            <div class="flex items-center justify-between gap-1.5">
              <p class="text-xs text-linear-subtle">主观 RPE</p>
              <span
                class="rounded border px-1.5 py-0.5 text-[10px] font-medium"
                :class="getRpeBadgeClass(activeDetail.rpe_score)"
              >
                {{ getRpeTierLabel(activeDetail.rpe_score) }}
              </span>
            </div>
            <p class="mt-1.5 font-mono text-sm font-semibold tabular-nums leading-snug text-linear-ink">
              {{
                formatRpeCalibrationSummary(
                  activeDetail.rpe_score,
                  activeDetail.rpe_calibration_factor,
                )
              }}
            </p>
            <p class="mt-1 text-[11px] leading-snug text-linear-subtle">
              {{
                activeDetail.rpe_score !== null
                  ? '已按主观体感倍率校准 72h 肌群疲劳增量'
                  : '未填写主观 RPE，按中性倍率 ×1.00 结算'
              }}
            </p>
          </div>

          <div class="linear-card stagger-card rounded-xl p-4" :style="{ '--stagger-index': 5 }">
            <p class="text-xs text-linear-subtle">负荷与异常抓拍</p>
            <p class="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-linear-accent-soft">
              +{{ activeDetail.session_load_score.toFixed(1) }}
            </p>
            <p class="mt-1 text-[11px] text-linear-subtle">
              异常 {{ anomalousRepsCount }} 次 · 抓拍 {{ snapshotCount }} 张
            </p>
          </div>
        </div>

        <!-- Weakness summary & Next-set advice -->
        <article
          class="linear-card stagger-card flex flex-col justify-between rounded-xl p-4"
          :style="{ '--stagger-index': 6 }"
        >
          <div class="space-y-2">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h3 class="text-[13px] font-semibold tracking-[-0.01em] text-linear-ink">
                短板诊断摘要与下组建议
              </h3>
              <span
                class="rounded border border-tint/[0.08] bg-tint/[0.03] px-2 py-0.5 text-[11px] text-linear-muted"
              >
                {{ activeDetail.input_source === 'camera' ? '实时摄像头' : '预录测试视频流' }}
              </span>
            </div>
            <p class="text-xs leading-relaxed text-linear-muted">
              {{ activeDetail.weakness_summary }}
            </p>
            <p
              class="rounded-lg border border-athletic-emerald/25 bg-athletic-emerald/[0.06] px-3 py-2 text-xs leading-relaxed text-emerald-100/90"
            >
              <span class="font-medium text-emerald-300">改进建议：</span>
              {{ activeDetail.next_set_advice }}
            </p>
          </div>

          <!-- Error frequency pills -->
          <div class="mt-3 flex flex-wrap items-center gap-1.5 border-t border-tint/[0.06] pt-2.5">
            <span class="text-[11px] text-linear-subtle">错误频次：</span>
            <template v-if="errorSummaryEntries.length > 0">
              <span
                v-for="item in errorSummaryEntries"
                :key="item.code"
                class="rounded-md border border-athletic-crimson/35 bg-athletic-crimson/[0.09] px-2 py-0.5 text-[11px] font-medium text-rose-200"
              >
                {{ item.label }} × {{ item.count }}
              </span>
            </template>
            <span
              v-else
              class="rounded-md border border-athletic-emerald/30 bg-athletic-emerald/[0.08] px-2 py-0.5 text-[11px] font-medium text-emerald-200"
            >
              零代偿错误
            </span>
          </div>
        </article>
      </div>

      <!-- 训练录像回放（仅 has_recording=true 的实时摄像头会话） -->
      <article
        v-if="activeDetail.has_recording"
        data-tour="review-video-sync"
        class="linear-card stagger-card rounded-xl p-4 lg:p-5"
        :style="{ '--stagger-index': 7 }"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="text-[13px] font-semibold tracking-[-0.01em] text-linear-ink">
            训练录像回放
          </h3>
          <div class="flex flex-wrap items-center gap-2">
            <span
              v-if="currentLocationLabel"
              class="rounded-md border border-linear-accent/35 bg-linear-accent/[0.08] px-2 py-0.5 font-mono text-[11px] tabular-nums text-linear-accent-soft"
            >
              {{ currentLocationLabel }}
            </span>
            <span class="font-mono text-[11px] text-linear-subtle">
              {{
                formatDurationMs(activeDetail.recording_duration_ms ?? activeDetail.total_duration_ms)
              }}
              <template v-if="activeDetail.recording_size_bytes">
                · {{ (activeDetail.recording_size_bytes / 1048576).toFixed(1) }} MB
              </template>
            </span>
          </div>
        </div>

        <!-- 紧凑回放工具条：倍速分段 + 单次切片循环 -->
        <div class="mt-3 flex flex-wrap items-center gap-2">
          <div
            class="inline-flex overflow-hidden rounded-lg border border-tint/[0.08] bg-linear-canvas"
            role="group"
            aria-label="录像播放倍速"
          >
            <button
              v-for="option in PLAYBACK_SPEED_OPTIONS"
              :key="option.rate"
              type="button"
              class="border-r border-tint/[0.06] px-2.5 py-1 text-[11px] font-medium transition-colors last:border-r-0"
              :class="
                playbackRate === option.rate
                  ? 'bg-linear-accent/[0.18] text-linear-accent-soft'
                  : 'text-linear-muted hover:bg-tint/[0.04] hover:text-linear-ink'
              "
              :aria-pressed="playbackRate === option.rate"
              @click="setPlaybackRate(option.rate)"
            >
              {{ option.label }}
            </button>
          </div>

          <button
            type="button"
            class="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors"
            :class="
              sliceLoopEnabled
                ? 'border-linear-accent/60 bg-linear-accent/[0.14] text-linear-accent-soft'
                : 'border-tint/[0.08] bg-linear-canvas text-linear-muted hover:border-tint/[0.14] hover:text-linear-ink'
            "
            :aria-pressed="sliceLoopEnabled"
            @click="toggleSliceLoop"
          >
            <span
              class="h-1.5 w-1.5 rounded-full"
              :class="sliceLoopEnabled ? 'bg-linear-accent' : 'bg-tint/30'"
            />
            单次切片循环{{ sliceLoopEnabled ? ' · 已开启' : '' }}
          </button>
        </div>

        <video
          v-if="recordingVideoUrl"
          ref="reviewVideoEl"
          :key="recordingVideoUrl"
          :src="recordingVideoUrl"
          controls
          playsinline
          preload="metadata"
          class="mt-3 aspect-video w-full rounded-lg bg-black object-contain"
          @loadedmetadata="handleVideoLoadedMetadata"
          @timeupdate="handleVideoTimeUpdate"
          @seeked="handleVideoSeeked"
          @ended="handleVideoEnded"
        />
      </article>

      <!-- 2. 中部：ECharts 5 逐次动作得分与发力时长双指标时间轴 -->
      <RepTimelineChart
        data-tour="review-timeline"
        class="stagger-card"
        :style="{ '--stagger-index': 8 }"
        :detail="activeDetail"
        :selected-rep-index="selectedRepIndex"
        :playing-rep-index="playingRepIndex"
        :comparison-detail="comparisonDetail"
        @select-rep="handleSelectRep"
      />

      <!-- 3. 底部联动诊断卡片（骨骼抓拍图 + 实测角度与标准区间对比 + 改进提示） -->
      <article
        v-if="selectedRep"
        data-tour="review-snapshot"
        class="linear-card stagger-card rounded-xl p-4 lg:p-5"
        :style="{ '--stagger-index': 9 }"
      >
        <div
          class="flex flex-wrap items-center justify-between gap-3 border-b border-tint/[0.06] pb-3.5"
        >
          <div class="flex flex-wrap items-center gap-2">
            <h3 class="text-[15px] font-semibold tracking-[-0.015em] text-linear-ink">
              第 {{ selectedRep.rep_index }} 次动作异常抓拍与角度偏差诊断
            </h3>
            <span
              v-if="selectedRep.is_inflection_point"
              class="rounded-md border border-athletic-crimson/45 bg-athletic-crimson/[0.12] px-2 py-0.5 text-[11px] font-medium text-rose-200"
            >
              力竭拐点
            </span>
            <span
              v-if="selectedRep.is_anomalous"
              class="rounded-md border border-athletic-amber/40 bg-athletic-amber/[0.1] px-2 py-0.5 text-[11px] font-medium text-amber-200"
            >
              检出 {{ selectedRep.error_codes.length }} 项代偿
            </span>
            <span
              v-else
              class="rounded-md border border-athletic-emerald/35 bg-athletic-emerald/[0.08] px-2 py-0.5 text-[11px] font-medium text-emerald-200"
            >
              姿态达标
            </span>
          </div>

          <div class="flex items-center gap-4 font-mono text-xs tabular-nums text-linear-muted">
            <span>
              质量分
              <strong class="ml-1" :class="getScoreColorClass(selectedRep.quality_score)">
                {{ selectedRep.quality_score.toFixed(1) }}
              </strong>
            </span>
            <span>
              总耗时 <strong class="text-linear-ink">{{ selectedRep.duration_sec.toFixed(2) }}s</strong>
            </span>
            <span>
              离心 <strong class="text-linear-ink">{{ selectedRep.eccentric_ms }} ms</strong>
            </span>
          </div>
        </div>

        <div class="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-12">
          <!-- Left 5 cols: Offscreen Canvas Skeleton Overlay Snapshot -->
          <div class="space-y-3 lg:col-span-5">
            <div class="flex items-center justify-between text-xs text-linear-subtle">
              <span>骨骼叠加异常关键帧抓拍</span>
              <span v-if="selectedRep.snapshot_size_bytes" class="font-mono text-[11px]">
                压缩体积 {{ formatSnapshotSizeKb(selectedRep.snapshot_size_bytes) }}
              </span>
            </div>

            <div
              v-if="selectedRep.snapshot_data_url || selectedRep.snapshot_path"
              class="overflow-hidden rounded-lg border border-tint/[0.08] bg-linear-canvas"
            >
              <img
                :src="selectedRep.snapshot_data_url ?? selectedRep.snapshot_path ?? ''"
                :alt="`第 ${selectedRep.rep_index} 次动作骨骼叠加抓拍图`"
                class="aspect-video w-full object-contain"
              />
            </div>

            <div
              v-else
              class="linear-dot-grid flex aspect-video flex-col items-center justify-center rounded-lg border border-dashed border-tint/[0.09] px-6 text-center"
            >
              <p
                class="text-xs font-medium"
                :class="selectedRep.is_anomalous ? 'text-amber-200' : 'text-emerald-200'"
              >
                {{
                  selectedRep.is_anomalous
                    ? '本次异常未保留静态抓拍图（超出单组 5 张抓拍配额）'
                    : '本次动作符合生物力学标准，未触发异常抓拍'
                }}
              </p>
              <p class="mt-1.5 text-[11px] text-linear-subtle">
                {{
                  selectedRep.is_anomalous
                    ? '右侧仍完整保留本次动作的实测关键关节角度、偏差幅度与纠偏指导。'
                    : '点击时间轴上任意珊瑚红色数据点即可查看对应异常帧的骨骼叠加抓拍图。'
                }}
              </p>
            </div>

            <!-- Measured Key Joint Raw Summary -->
            <div class="grid grid-cols-2 gap-2 text-xs">
              <div class="linear-subcard rounded-lg px-3 py-2.5">
                <p class="text-[11px] text-linear-subtle">
                  {{ getExerciseStrategy(activeDetail.exercise_code).metricsDisplay.reviewPrimaryMetricLabel }}
                </p>
                <p class="mt-0.5 font-mono text-base font-semibold tabular-nums text-linear-ink">
                  {{ selectedRep.min_primary_angle_deg.toFixed(1) }}°
                </p>
              </div>
              <div
                v-if="selectedRep.max_trunk_lean_deg !== null"
                class="linear-subcard rounded-lg px-3 py-2.5"
              >
                <p class="text-[11px] text-linear-subtle">最大躯干前倾角</p>
                <p class="mt-0.5 font-mono text-base font-semibold tabular-nums text-linear-ink">
                  {{ selectedRep.max_trunk_lean_deg.toFixed(1) }}°
                </p>
              </div>
              <div
                v-else-if="selectedRep.min_body_line_angle_deg !== null"
                class="linear-subcard rounded-lg px-3 py-2.5"
              >
                <p class="text-[11px] text-linear-subtle">最小身体直线角</p>
                <p class="mt-0.5 font-mono text-base font-semibold tabular-nums text-linear-ink">
                  {{ selectedRep.min_body_line_angle_deg.toFixed(1) }}°
                </p>
              </div>
              <div
                v-if="selectedRep.min_knee_ankle_ratio !== null"
                class="linear-subcard rounded-lg px-3 py-2.5"
              >
                <p class="text-[11px] text-linear-subtle">膝踝水平间距比</p>
                <p class="mt-0.5 font-mono text-base font-semibold tabular-nums text-linear-ink">
                  {{ selectedRep.min_knee_ankle_ratio.toFixed(2) }}
                </p>
              </div>
            </div>
          </div>

          <!-- Right 7 cols: Angle Deviation Comparison + Error Biomechanics Explanations -->
          <div class="space-y-4 lg:col-span-7">
            <!-- Quantitative Angle Deviation Table -->
            <div>
              <h4 class="text-xs font-semibold text-linear-muted">
                实测角度与标准参考区间对照
              </h4>

              <div v-if="selectedRep.angle_deviations.length > 0" class="mt-2.5 space-y-2">
                <div
                  v-for="dev in selectedRep.angle_deviations"
                  :key="dev.metric_key"
                  class="rounded-lg border px-3.5 py-2.5"
                  :class="
                    dev.is_error
                      ? 'border-athletic-crimson/35 bg-athletic-crimson/[0.06]'
                      : 'border-tint/[0.06] bg-linear-panel'
                  "
                >
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="flex items-center gap-2">
                      <span class="text-[13px] font-medium text-linear-ink">
                        {{ dev.joint_name }}
                      </span>
                      <span
                        class="rounded border px-1.5 py-0.5 text-[10px] font-medium"
                        :class="
                          dev.is_error
                            ? 'border-athletic-crimson/40 bg-athletic-crimson/[0.15] text-rose-200'
                            : 'border-athletic-emerald/30 bg-athletic-emerald/[0.08] text-emerald-200'
                        "
                      >
                        {{ dev.is_error ? '超出标准区间' : '符合标准' }}
                      </span>
                    </div>
                    <span
                      class="font-mono text-xs font-medium tabular-nums"
                      :class="dev.is_error ? 'text-rose-200' : 'text-emerald-300'"
                    >
                      偏差 {{ formatSignedDeviation(dev.delta_deg, dev.unit) }}
                    </span>
                  </div>

                  <div
                    class="mt-2 grid grid-cols-2 gap-2.5 font-mono text-xs tabular-nums text-linear-muted"
                  >
                    <div class="rounded-md border border-tint/[0.05] bg-linear-canvas/80 px-2.5 py-1.5">
                      <span class="text-linear-subtle">实测值：</span>
                      <strong class="text-linear-ink">
                        {{ formatAngleUnit(dev.measured_deg, dev.unit) }}
                      </strong>
                    </div>
                    <div class="rounded-md border border-tint/[0.05] bg-linear-canvas/80 px-2.5 py-1.5">
                      <span class="text-linear-subtle">标准范围：</span>
                      <strong class="text-linear-accent-soft">{{ dev.target_range }}</strong>
                    </div>
                  </div>
                </div>
              </div>

              <div
                v-else
                class="mt-2.5 rounded-lg border border-tint/[0.06] bg-linear-panel px-3.5 py-3 text-xs text-linear-subtle"
              >
                该历史记录未附加细粒度偏差条目，关键主关节实测角为
                {{ selectedRep.min_primary_angle_deg.toFixed(1) }}°。
              </div>
            </div>

            <!-- Biomechanical Causes & Coaching Cues -->
            <div>
              <h4 class="text-xs font-semibold text-linear-muted">
                生物力学成因与纠偏指导
              </h4>

              <div v-if="selectedRep.error_explanations.length > 0" class="mt-2.5 space-y-2">
                <div
                  v-for="exp in selectedRep.error_explanations"
                  :key="exp.error_code"
                  class="rounded-lg border border-athletic-crimson/30 bg-linear-panel p-3.5"
                >
                  <div class="flex items-center justify-between gap-2">
                    <span class="text-xs font-semibold text-rose-200">{{ exp.label }}</span>
                  </div>
                  <p class="mt-1.5 text-xs leading-relaxed text-linear-muted">
                    <span class="text-linear-subtle">成因：</span>{{ exp.biomechanics_cause }}
                  </p>
                  <p class="mt-1 text-xs leading-relaxed text-emerald-200">
                    <span class="font-medium text-emerald-300">纠偏提示：</span>
                    {{ exp.correction_cue }}
                  </p>
                </div>
              </div>

              <div
                v-else
                class="mt-2.5 rounded-lg border border-athletic-emerald/30 bg-athletic-emerald/[0.06] px-3.5 py-3 text-xs text-emerald-100/90"
              >
                本次动作无代偿错误，核心稳定与关节活动幅度均落在安全高效区间内，请继续保持。
              </div>
            </div>
          </div>
        </div>
      </article>
    </template>
  </section>
</template>
