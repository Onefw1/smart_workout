<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import InfoTip from '@/components/InfoTip.vue'
import NumericStepperInput from '@/components/NumericStepperInput.vue'
import {
  computeRpeCalibrationFactor,
  getRpeBadgeClass,
  getRpeTierLabel,
} from '@/components/reviewFormatters'
import { createTrainingSession, uploadSessionRecording } from '@/services/sessionsApi'
import type { SessionReviewDetail, VisionExerciseCode } from '@/services/types'
import { useSandboxStore } from '@/stores/sandboxStore'
import { useTrainerStore } from '@/stores/trainerStore'
import {
  EXERCISE_STRATEGY_LIST,
  FORM_ERROR_METADATA,
  MAX_SNAPSHOTS_PER_SESSION,
  formatPlaybackTime,
  getExerciseStrategy,
  isVisionExerciseCode,
} from '@/vision'
import {
  PoseWorkoutRunner,
  type CoachingToastItem,
  type LiveTelemetrySnapshot,
  type PoseEngineStatus,
  type VideoSourceMode,
} from '@/vision/poseRunner'

const router = useRouter()
const route = useRoute()
const sandboxStore = useSandboxStore()
const trainerStore = useTrainerStore()

const videoRef = ref<HTMLVideoElement | null>(null)
const overlayCanvasRef = ref<HTMLCanvasElement | null>(null)
const fileInputRef = ref<HTMLInputElement | null>(null)
const progressTrackRef = ref<HTMLDivElement | null>(null)

const exerciseCode = ref<VisionExerciseCode>(trainerStore.selectedExercise)
const targetReps = ref<number>(trainerStore.targetReps)
const recordRpe = ref<boolean>(false)
const rpeScore = ref<number>(6)
const sourceMode = ref<VideoSourceMode>('sandbox_preset')
const uploadedFileName = ref<string | null>(null)

const engineStatus = ref<PoseEngineStatus>('idle')
const engineStatusText = ref('准备加载端侧姿态引擎...')
const sourceError = ref<string | null>(null)
const submitError = ref<string | null>(null)
const isSubmitting = ref(false)
const pendingArchiveDetail = ref<SessionReviewDetail | null>(null)
const voiceMuted = ref(false)
const voiceSupported = ref(true)

const toastList = ref<CoachingToastItem[]>([])
const activeBannerToast = ref<CoachingToastItem | null>(null)
const BANNER_VISIBLE_MS = 3600
let bannerTimer: ReturnType<typeof setTimeout> | null = null
let bannerRemainingMs = BANNER_VISIBLE_MS
let bannerStartedAtMs = 0

const isScrubbing = ref(false)
const scrubPositionMs = ref(0)
let activeScrubPointerId: number | null = null

const telemetry = ref<LiveTelemetrySnapshot>({
  exerciseCode: exerciseCode.value,
  phase: 'IDLE',
  repCount: 0,
  trackingLost: false,
  activeErrors: [],
  primaryAngleDeg: null,
  secondaryAngleDeg: null,
  tertiaryMetricValue: null,
  kneeAnkleRatio: null,
  activeSide: null,
  currentFps: 0,
  averageFps: 0,
  elapsedMs: 0,
  lastCompletedRep: null,
  completedReps: [],
  sessionSummary: {
    exerciseCode: exerciseCode.value,
    validReps: 0,
    overallScore: 0,
    totalDurationMs: 0,
    errorCounts: {},
    committedSnapshotCount: 0,
    remainingSnapshotQuota: MAX_SNAPSHOTS_PER_SESSION,
  },
  snapshots: [],
  trackingBadge: 'mediapipe_live',
  playbackStatus: 'idle',
  transportKind: 'seekable',
  positionMs: 0,
  durationMs: 0,
  recordingStatus: 'idle',
  recordingSupported: true,
  localRecordingUrl: null,
  recordingSizeBytes: null,
})

let runner: PoseWorkoutRunner | null = null

const activeStrategy = computed(() => getExerciseStrategy(exerciseCode.value))
const activePhaseSteps = computed(() => activeStrategy.value.phaseSteps)
const activeMetricsDisplay = computed(() => activeStrategy.value.metricsDisplay)

const ringRadius = 64
const ringCircumference = 2 * Math.PI * ringRadius

const ringDashOffset = computed(() => {
  const ratio = Math.min(1, telemetry.value.repCount / Math.max(1, targetReps.value))
  return ringCircumference * (1 - ratio)
})

const hasActiveError = computed(() => telemetry.value.activeErrors.length > 0)

const formattedElapsed = computed(() => {
  const totalSec = Math.floor(telemetry.value.elapsedMs / 1000)
  const mins = Math.floor(totalSec / 60)
  const secs = totalSec % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
})

const activePhaseIndex = computed(() => {
  const idx = activePhaseSteps.value.findIndex((s) => s.key === telemetry.value.phase)
  return idx >= 0 ? idx : 0
})

const activePhaseLabel = computed(() => {
  const found = activePhaseSteps.value.find((s) => s.key === telemetry.value.phase)
  return found?.subLabel ?? '准备中'
})

const tertiaryFormattedValue = computed(() => {
  const mode = activeMetricsDisplay.value.tertiaryMode
  if (mode === 'ratio') {
    return telemetry.value.tertiaryMetricValue !== null
      ? telemetry.value.tertiaryMetricValue.toFixed(2)
      : '侧视忽略'
  }
  if (mode === 'angle') {
    return telemetry.value.tertiaryMetricValue !== null
      ? `${Math.round(telemetry.value.tertiaryMetricValue)}°`
      : '--'
  }
  return telemetry.value.sessionSummary.validReps > 0
    ? telemetry.value.sessionSummary.overallScore.toFixed(1)
    : '--'
})

const recentCompletedReps = computed(() => [...telemetry.value.completedReps].reverse())
const effectiveRpeScore = computed<number | null>(() => (recordRpe.value ? rpeScore.value : null))
const rpePreviewFactor = computed(() => computeRpeCalibrationFactor(effectiveRpeScore.value))
const rpeTierLabel = computed(() => getRpeTierLabel(effectiveRpeScore.value))
const rpeBadgeClass = computed(() => getRpeBadgeClass(effectiveRpeScore.value))

// ---- Demo playback transport (FR-05 / AC-05-3 / AC-05-4) ----
const isCameraMode = computed(() => sourceMode.value === 'camera')
const playbackStatus = computed(() => telemetry.value.playbackStatus)
const isPlaying = computed(() => playbackStatus.value === 'playing')
const isPaused = computed(() => playbackStatus.value === 'paused')
const isEnded = computed(() => playbackStatus.value === 'ended')
const isIdlePlayback = computed(() => playbackStatus.value === 'idle')
const isCameraPreview = computed(
  () => isCameraMode.value && telemetry.value.recordingStatus === 'preview',
)
const isCameraRecording = computed(
  () => isCameraMode.value && telemetry.value.recordingStatus === 'recording',
)
const isCameraPaused = computed(
  () => isCameraMode.value && telemetry.value.recordingStatus === 'paused',
)
const isCameraCompleted = computed(
  () => isCameraMode.value && telemetry.value.recordingStatus === 'completed',
)
const canControlPlayback = computed(() => {
  if (sourceError.value) return false
  if (isCameraMode.value) {
    return isCameraRecording.value || isCameraPaused.value
  }
  return !isIdlePlayback.value
})
const isSeekableTimeline = computed(
  () => telemetry.value.transportKind === 'seekable' && telemetry.value.durationMs > 0,
)

const canArchiveSession = computed(() => {
  if (sourceError.value) return false
  if (isCameraMode.value) {
    return isCameraCompleted.value && telemetry.value.repCount >= 1
  }
  return telemetry.value.repCount >= 1
})

const recordingSizeLabel = computed(() => {
  const size = telemetry.value.recordingSizeBytes
  if (size === null || size <= 0) return '无录像文件'
  if (size >= 1048576) return `${(size / 1048576).toFixed(1)} MB`
  return `${Math.max(1, Math.round(size / 1024))} KB`
})

const archiveButtonLabel = computed(() => {
  if (isSubmitting.value) {
    return pendingArchiveDetail.value ? '正在重试上传录像...' : '正在归档会话并生成诊断...'
  }
  if (pendingArchiveDetail.value) {
    return '会话已归档 · 重试上传录像并进入复盘'
  }
  if (isCameraMode.value) {
    if (isCameraPreview.value) return '点击「开始记录」并完成记录后可生成诊断'
    if (isCameraRecording.value || isCameraPaused.value) return '请先点击「结束记录」再生成诊断'
    if (isCameraCompleted.value && telemetry.value.repCount < 1) {
      return '完成至少 1 次动作后可生成诊断'
    }
  }
  return telemetry.value.repCount >= 1
    ? `结束本组并生成诊断（已记录 ${telemetry.value.repCount} 次）`
    : '完成至少 1 次动作后可生成诊断'
})

const displayPositionMs = computed(() =>
  isScrubbing.value ? scrubPositionMs.value : telemetry.value.positionMs,
)
const progressPercent = computed(() => {
  const durationMs = telemetry.value.durationMs
  if (durationMs <= 0) return 0
  return Math.max(0, Math.min(100, (displayPositionMs.value / durationMs) * 100))
})
const formattedPosition = computed(() => formatPlaybackTime(displayPositionMs.value))
const formattedDuration = computed(() => formatPlaybackTime(telemetry.value.durationMs))

const playbackButtonLabel = computed(() => {
  if (isCameraMode.value) {
    return isPaused.value ? '继续分析' : '暂停分析'
  }
  if (isEnded.value) return '重播'
  if (isPaused.value) return '继续'
  return '暂停'
})

const transportHintText = computed(() => {
  if (sourceError.value) return '输入源不可用，播放控制已禁用'
  if (isCameraMode.value) return '实时流不可拖动 · 仅支持暂停分析/继续'
  if (isIdlePlayback.value) return '正在准备演示流...'
  return '当前视频未提供可定位时长，仅支持暂停/继续'
})

function clearBannerTimer(): void {
  if (bannerTimer) {
    clearTimeout(bannerTimer)
    bannerTimer = null
  }
  bannerRemainingMs = 0
}

function startBannerCountdown(): void {
  if (bannerTimer) {
    clearTimeout(bannerTimer)
  }
  bannerStartedAtMs = Date.now()
  bannerTimer = setTimeout(() => {
    bannerTimer = null
    activeBannerToast.value = null
    bannerRemainingMs = 0
  }, Math.max(0, bannerRemainingMs))
}

function freezeBannerCountdown(): void {
  if (!bannerTimer) return
  clearTimeout(bannerTimer)
  bannerTimer = null
  bannerRemainingMs = Math.max(0, bannerRemainingMs - (Date.now() - bannerStartedAtMs))
}

function clearFloatingBanner(): void {
  clearBannerTimer()
  activeBannerToast.value = null
}

function showFloatingBanner(toast: CoachingToastItem): void {
  activeBannerToast.value = toast
  bannerRemainingMs = BANNER_VISIBLE_MS
  startBannerCountdown()
}

watch(playbackStatus, (status, prev) => {
  if (status === 'paused' || status === 'ended') {
    if (prev === 'playing') {
      freezeBannerCountdown()
    }
  } else if (status === 'playing') {
    if (prev === 'ended') {
      // Replay restarts the set analysis: drop stale cues from the previous run
      toastList.value = []
      clearFloatingBanner()
      isScrubbing.value = false
    } else if (prev === 'paused' && activeBannerToast.value) {
      startBannerCountdown()
    }
  }
})

function handleTogglePlayback(): void {
  if (!canControlPlayback.value) return
  runner?.togglePlayback()
}

function hasDiscardableCameraRecording(): boolean {
  if (sourceMode.value !== 'camera') return false
  const status = telemetry.value.recordingStatus
  return status === 'recording' || status === 'paused' || status === 'completed'
}

function confirmDiscardCameraRecording(actionLabel: string): boolean {
  if (!hasDiscardableCameraRecording()) return true
  if (pendingArchiveDetail.value) {
    return window.confirm(
      `会话已归档但录像尚未上传成功，${actionLabel}将丢弃待上传录像，是否继续？`,
    )
  }
  const message =
    telemetry.value.recordingStatus === 'completed'
      ? `当前摄像头录像尚未归档，${actionLabel}将丢弃该录像，是否继续？`
      : `当前正在记录中，${actionLabel}将停止并丢弃当前录像，是否继续？`
  return window.confirm(message)
}

function handleBeforeUnload(event: BeforeUnloadEvent): void {
  if (hasDiscardableCameraRecording()) {
    event.preventDefault()
    event.returnValue = ''
  }
}

async function handleStartRecording(): Promise<void> {
  if (!runner || !isCameraPreview.value) return
  clearFloatingBanner()
  toastList.value = []
  submitError.value = null
  pendingArchiveDetail.value = null
  isScrubbing.value = false
  await runner.startCameraRecording()
}

function handlePauseRecording(): void {
  if (!isCameraRecording.value) return
  runner?.pauseCameraRecording()
}

function handleResumeRecording(): void {
  if (!isCameraPaused.value) return
  runner?.resumeCameraRecording()
}

async function handleFinishRecording(): Promise<void> {
  if (!runner || (!isCameraRecording.value && !isCameraPaused.value)) return
  clearFloatingBanner()
  await runner.finishCameraRecording()
}

function handleRestartRecording(): void {
  if (!runner || !isCameraCompleted.value) return
  if (!confirmDiscardCameraRecording('重新录制')) return
  clearFloatingBanner()
  toastList.value = []
  submitError.value = null
  pendingArchiveDetail.value = null
  isScrubbing.value = false
  runner.resetWorkoutState()
}

function commitSeek(targetMs: number): void {
  if (!isSeekableTimeline.value || !canControlPlayback.value) return
  clearFloatingBanner()
  toastList.value = []
  submitError.value = null
  runner?.seekTo(targetMs)
}

function resolvePositionFromClientX(clientX: number): number {
  const el = progressTrackRef.value
  const durationMs = telemetry.value.durationMs
  if (!el || durationMs <= 0) return 0
  const rect = el.getBoundingClientRect()
  if (rect.width <= 0) return 0
  const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
  return Math.round(ratio * durationMs)
}

function handleProgressPointerDown(event: PointerEvent): void {
  if (!isSeekableTimeline.value || !canControlPlayback.value) return
  const el = progressTrackRef.value
  if (!el) return
  event.preventDefault()
  activeScrubPointerId = event.pointerId
  try {
    el.setPointerCapture(event.pointerId)
  } catch {
    // Pointer capture may be unavailable in synthetic environments
  }
  isScrubbing.value = true
  scrubPositionMs.value = resolvePositionFromClientX(event.clientX)
}

function handleProgressPointerMove(event: PointerEvent): void {
  if (!isScrubbing.value || event.pointerId !== activeScrubPointerId) return
  scrubPositionMs.value = resolvePositionFromClientX(event.clientX)
}

function handleProgressPointerEnd(event: PointerEvent): void {
  if (!isScrubbing.value || event.pointerId !== activeScrubPointerId) return
  const targetMs = resolvePositionFromClientX(event.clientX)
  const el = progressTrackRef.value
  if (el) {
    try {
      el.releasePointerCapture(event.pointerId)
    } catch {
      // Ignore capture release failures
    }
  }
  activeScrubPointerId = null
  isScrubbing.value = false
  commitSeek(targetMs)
}

function handleProgressPointerCancel(event: PointerEvent): void {
  if (event.pointerId !== activeScrubPointerId) return
  activeScrubPointerId = null
  isScrubbing.value = false
}

function handleProgressKeydown(event: KeyboardEvent): void {
  if (!isSeekableTimeline.value || !canControlPlayback.value) return
  const durationMs = telemetry.value.durationMs
  const stepMs = event.shiftKey ? 5000 : 1000
  if (event.key === 'ArrowLeft') {
    event.preventDefault()
    event.stopPropagation()
    commitSeek(telemetry.value.positionMs - stepMs)
  } else if (event.key === 'ArrowRight') {
    event.preventDefault()
    event.stopPropagation()
    commitSeek(telemetry.value.positionMs + stepMs)
  } else if (event.key === 'Home') {
    event.preventDefault()
    event.stopPropagation()
    commitSeek(0)
  } else if (event.key === 'End') {
    event.preventDefault()
    event.stopPropagation()
    commitSeek(durationMs)
  }
}

function isInteractiveKeyboardTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  if (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    tag === 'BUTTON' ||
    tag === 'A'
  ) {
    return true
  }
  return target.isContentEditable
}

function handleGlobalKeydown(event: KeyboardEvent): void {
  if (event.code !== 'Space' || event.repeat) return
  if (event.ctrlKey || event.metaKey || event.altKey) return
  if (isInteractiveKeyboardTarget(event.target)) return
  if (!canControlPlayback.value) return
  event.preventDefault()
  runner?.togglePlayback()
}

function handleToggleVoice(): void {
  voiceMuted.value = !voiceMuted.value
  runner?.setMuted(voiceMuted.value)
}

async function switchExercise(nextExercise: VisionExerciseCode): Promise<void> {
  if (exerciseCode.value === nextExercise) return
  if (!confirmDiscardCameraRecording('切换动作')) return
  pendingArchiveDetail.value = null
  exerciseCode.value = nextExercise
  const nextStrategy = getExerciseStrategy(nextExercise)
  targetReps.value = nextStrategy.defaultTargetReps
  trainerStore.setExercisePreset(nextExercise, targetReps.value, trainerStore.linkedWorkoutPlanId)
  toastList.value = []
  clearFloatingBanner()
  isScrubbing.value = false
  submitError.value = null

  if (!runner) return
  runner.setTargetReps(targetReps.value)
  runner.setExercise(nextExercise)
  if (sourceMode.value === 'sandbox_preset') {
    await runner.startSandboxPresetSource(nextExercise)
  }
}

async function switchToSandboxPreset(): Promise<void> {
  if (!confirmDiscardCameraRecording('切换输入源')) return
  pendingArchiveDetail.value = null
  sourceMode.value = 'sandbox_preset'
  uploadedFileName.value = null
  sourceError.value = null
  submitError.value = null
  toastList.value = []
  clearFloatingBanner()
  isScrubbing.value = false
  if (runner) {
    await runner.startSandboxPresetSource(exerciseCode.value)
  }
}

async function switchToCamera(): Promise<void> {
  if (sourceMode.value === 'camera' && !sourceError.value) return
  if (!confirmDiscardCameraRecording('切换输入源')) return
  pendingArchiveDetail.value = null
  sourceMode.value = 'camera'
  uploadedFileName.value = null
  sourceError.value = null
  submitError.value = null
  toastList.value = []
  clearFloatingBanner()
  isScrubbing.value = false
  if (runner) {
    await runner.startCameraSource()
  }
}

function triggerLocalVideoPicker(): void {
  fileInputRef.value?.click()
}

async function handleLocalVideoChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file || !runner) return
  if (!confirmDiscardCameraRecording('切换输入源')) {
    input.value = ''
    return
  }
  pendingArchiveDetail.value = null

  sourceMode.value = 'sandbox_upload'
  uploadedFileName.value = file.name
  sourceError.value = null
  submitError.value = null
  toastList.value = []
  clearFloatingBanner()
  isScrubbing.value = false
  await runner.startUploadedVideoSource(file)
  input.value = ''
}

function handleResetSet(): void {
  if (!confirmDiscardCameraRecording('重置本组')) return
  pendingArchiveDetail.value = null
  clearFloatingBanner()
  toastList.value = []
  submitError.value = null
  recordRpe.value = false
  rpeScore.value = 6
  isScrubbing.value = false
  runner?.resetWorkoutState()
}

function handleRpeScoreUpdate(next: number): void {
  rpeScore.value = Math.max(1, Math.min(10, Math.round(next)))
  recordRpe.value = true
}

function handleTargetRepsUpdate(next: number): void {
  const clamped = Math.max(1, Math.min(30, Math.round(next)))
  targetReps.value = clamped
  trainerStore.setExercisePreset(exerciseCode.value, clamped, trainerStore.linkedWorkoutPlanId)
  runner?.setTargetReps(clamped)
}

async function handleFinishAndGenerateDiagnosis(): Promise<void> {
  if (!runner || isSubmitting.value) return
  submitError.value = null
  isSubmitting.value = true
  try {
    let detail = pendingArchiveDetail.value
    if (!detail) {
      const payload = runner.buildSessionCreatePayload(
        sandboxStore.activePersonaKey,
        trainerStore.linkedWorkoutPlanId,
        effectiveRpeScore.value,
      )
      if (!payload) {
        submitError.value = isCameraMode.value
          ? '请先在实时摄像头模式下点击「开始记录」、完成有效动作并点击「结束记录」后再生成诊断。'
          : '请至少完成 1 次有效动作后再结束本组并生成复盘诊断。'
        return
      }
      detail = await createTrainingSession(payload)
      trainerStore.recordArchivedSession(detail)
    }

    const recording = runner.getRecordingArtifact()
    if (isCameraMode.value && recording && recording.blob.size > 0) {
      try {
        detail = await uploadSessionRecording(detail.session_id, recording.blob, {
          personaKey: sandboxStore.activePersonaKey,
          durationMs: recording.durationMs,
        })
        trainerStore.recordArchivedSession(detail)
      } catch (uploadErr) {
        pendingArchiveDetail.value = detail
        const message = uploadErr instanceof Error ? uploadErr.message : '网络异常'
        submitError.value = `会话已归档（#${detail.session_id}），但训练录像上传失败：${message}。请点击「重试上传录像并进入复盘」。`
        return
      }
    }

    pendingArchiveDetail.value = null
    runner.stopCurrentMedia()
    await sandboxStore.refreshPersonas().catch(() => {
      // Non-blocking topbar refresh
    })
    await router.push({
      name: 'review',
      query: { sessionId: String(detail.session_id) },
    })
  } catch (err) {
    submitError.value =
      err instanceof Error ? err.message : '训练会话归档失败，请确认后端服务正常运行。'
  } finally {
    isSubmitting.value = false
  }
}

watch(
  () => sandboxStore.activePersonaKey,
  () => {
    submitError.value = null
    pendingArchiveDetail.value = null
  },
)

onMounted(async () => {
  // Support deep link from weekly plan / dashboard: /trainer?exercise=bicep_curl&reps=10
  const queryExercise = route.query.exercise
  if (isVisionExerciseCode(queryExercise)) {
    exerciseCode.value = queryExercise
    targetReps.value = getExerciseStrategy(queryExercise).defaultTargetReps
  }
  const queryReps = Number(route.query.reps)
  if (Number.isInteger(queryReps) && queryReps >= 1 && queryReps <= 30) {
    targetReps.value = queryReps
  }

  runner = new PoseWorkoutRunner({
    onTelemetry: (snap) => {
      telemetry.value = snap
    },
    onToast: (toast) => {
      toastList.value = [toast, ...toastList.value].slice(0, 24)
      showFloatingBanner(toast)
    },
    onEngineStatus: (status, message) => {
      engineStatus.value = status
      engineStatusText.value = message
    },
    onSourceError: (msg) => {
      sourceError.value = msg
    },
  })

  voiceSupported.value = runner.voiceSupported
  runner.setTargetReps(targetReps.value)

  if (videoRef.value && overlayCanvasRef.value) {
    runner.attachElements(videoRef.value, overlayCanvasRef.value)
    await runner.startSandboxPresetSource(exerciseCode.value)
  }
  window.addEventListener('keydown', handleGlobalKeydown)
  window.addEventListener('beforeunload', handleBeforeUnload)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleGlobalKeydown)
  window.removeEventListener('beforeunload', handleBeforeUnload)
  clearBannerTimer()
  runner?.dispose()
  runner = null
})
</script>

<template>
  <section class="mx-auto max-w-[1480px] space-y-4">
    <!-- Top Control Strip: 6-Exercise Strategy Registry Selector + Controls -->
    <div class="linear-card space-y-3 rounded-xl px-4 py-3.5">
      <div class="flex flex-wrap items-center justify-between gap-2.5">
        <div class="flex flex-wrap items-center gap-2">
          <h2 class="text-[13px] font-semibold text-linear-ink">训练动作与机位</h2>
          <span
            class="rounded-md border border-linear-accent/35 bg-linear-accent/[0.1] px-2 py-0.5 text-[11px] font-medium text-indigo-200"
          >
            推荐机位：{{ activeStrategy.recommendedViewLabel }}
          </span>
          <InfoTip :text="activeStrategy.cameraHint" label="查看拍摄机位建议" />
        </div>

        <!-- Target Reps Stepper & Input Source Switcher -->
        <div class="flex flex-wrap items-center gap-2">
          <NumericStepperInput
            :model-value="targetReps"
            :min="1"
            :max="30"
            :step="1"
            label="目标次数"
            decrement-aria-label="减少目标次数"
            increment-aria-label="增加目标次数"
            input-width-class="w-9"
            @update:model-value="handleTargetRepsUpdate"
          />

          <div
            class="inline-flex rounded-lg border border-white/[0.07] bg-linear-canvas p-0.5"
            role="group"
            aria-label="视频输入源切换"
          >
            <button
              type="button"
              class="rounded-md px-2.5 py-1 text-xs font-medium transition"
              :class="
                sourceMode === 'sandbox_preset'
                  ? 'bg-linear-accent/20 text-indigo-100 ring-1 ring-linear-accent/45'
                  : 'text-linear-muted hover:text-linear-ink'
              "
              @click="switchToSandboxPreset"
            >
              沙盒预录视频流
            </button>
            <button
              type="button"
              class="rounded-md px-2.5 py-1 text-xs font-medium transition"
              :class="
                sourceMode === 'camera'
                  ? 'bg-linear-accent/20 text-indigo-100 ring-1 ring-linear-accent/45'
                  : 'text-linear-muted hover:text-linear-ink'
              "
              @click="switchToCamera"
            >
              实时摄像头流
            </button>
          </div>

          <input
            ref="fileInputRef"
            type="file"
            accept="video/*"
            class="hidden"
            @change="handleLocalVideoChange"
          />
          <button
            type="button"
            class="linear-btn-ghost rounded-md px-2.5 py-1.5 text-xs font-medium"
            @click="triggerLocalVideoPicker"
          >
            {{ uploadedFileName ? `本地视频: ${uploadedFileName.slice(0, 14)}` : '上传本地视频' }}
          </button>

          <button
            type="button"
            class="linear-btn-ghost rounded-md px-2.5 py-1.5 text-xs font-medium"
            @click="handleResetSet"
          >
            重置本组
          </button>
        </div>
      </div>

      <!-- 6-Movement Strategy Selector Grid -->
      <div
        class="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6"
        role="group"
        aria-label="训练动作切换"
      >
        <button
          v-for="item in EXERCISE_STRATEGY_LIST"
          :key="item.code"
          type="button"
          :aria-pressed="exerciseCode === item.code"
          class="flex flex-col justify-between rounded-lg border px-3 py-2 text-left transition"
          :class="
            exerciseCode === item.code
              ? 'border-linear-accent/60 bg-linear-accent/[0.14] text-linear-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
              : 'border-white/[0.06] bg-linear-panel text-linear-muted hover:border-white/[0.12] hover:bg-linear-hover hover:text-linear-ink'
          "
          @click="switchExercise(item.code)"
        >
          <div class="flex items-center justify-between gap-1.5">
            <span class="truncate text-xs font-semibold text-linear-ink">{{ item.name }}</span>
            <span
              class="shrink-0 rounded border px-1.5 py-0.5 text-[10px]"
              :class="
                exerciseCode === item.code
                  ? 'border-linear-accent/45 bg-linear-canvas/70 text-indigo-200'
                  : 'border-white/[0.07] bg-linear-canvas/60 text-linear-subtle'
              "
            >
              {{ item.recommendedView === 'side' ? '侧面' : '正面/斜侧' }}
            </span>
          </div>

          <div class="mt-1.5 flex flex-wrap gap-1">
            <span
              v-for="tag in item.targetMuscleTags.slice(0, 2)"
              :key="tag"
              class="rounded border border-white/[0.06] bg-white/[0.03] px-1.5 py-0.5 text-[10px] text-linear-muted"
            >
              {{ tag }}
            </span>
          </div>
        </button>
      </div>
    </div>

    <!-- Error Notice for Submission -->
    <div
      v-if="submitError"
      class="flex items-center justify-between rounded-lg border border-athletic-crimson/35 bg-athletic-crimson/[0.08] px-3.5 py-2 text-xs text-rose-200"
    >
      <span class="flex items-center gap-2">
        <span class="h-1.5 w-1.5 rounded-full bg-athletic-crimson" />
        {{ submitError }}
      </span>
      <button type="button" class="text-rose-100 underline" @click="submitError = null">关闭</button>
    </div>

    <!-- Main 12-Column Workbench Grid -->
    <div class="grid grid-cols-1 gap-4 xl:grid-cols-12">
      <!-- Left 8 Columns: Real-Time Vision Stage + Live Metrics + Offscreen Snapshots -->
      <div class="space-y-3.5 xl:col-span-8">
        <!-- Video + Full-Size Transparent Canvas Overlay + Demo Transport Bar -->
        <div
          class="overflow-hidden rounded-xl border bg-[#060708] shadow-linear-elevated transition-colors"
          :class="hasActiveError ? 'border-athletic-crimson/65' : 'border-white/[0.08]'"
        >
          <div
            class="relative aspect-video w-full overflow-hidden"
            :class="canControlPlayback ? 'cursor-pointer' : ''"
            :title="canControlPlayback ? '点击画面或按空格键切换暂停/继续' : undefined"
            @click="handleTogglePlayback"
          >
            <video
              ref="videoRef"
              autoplay
              playsinline
              muted
              class="pointer-events-none h-full w-full object-contain"
              :class="{ '-scale-x-100': sourceMode === 'camera' }"
            />
            <canvas
              ref="overlayCanvasRef"
              class="pointer-events-none absolute inset-0 h-full w-full object-contain"
            />

            <!-- Top-Left Engine & FPS HUD -->
            <div class="pointer-events-none absolute left-3 top-3 flex flex-wrap items-center gap-1.5">
              <span
                class="inline-flex items-center gap-1.5 rounded-md border border-white/[0.1] bg-linear-canvas/85 px-2.5 py-1 text-[11px] font-medium text-linear-ink backdrop-blur-md"
              >
                <span
                  class="h-1.5 w-1.5 rounded-full"
                  :class="
                    engineStatus === 'ready'
                      ? 'bg-athletic-emerald'
                      : engineStatus === 'loading'
                        ? 'bg-athletic-amber animate-pulse'
                        : 'bg-linear-accent-soft'
                  "
                />
                {{
                  telemetry.trackingBadge === 'mediapipe_live'
                    ? '端侧姿态推理'
                    : '沙盒标定演示流'
                }}
              </span>
              <span
                class="rounded-md border border-white/[0.1] bg-linear-canvas/85 px-2.5 py-1 font-mono text-[11px] tabular-nums text-linear-muted backdrop-blur-md"
              >
                FPS <strong class="text-linear-ink">{{ telemetry.currentFps }}</strong> · 均值
                {{ telemetry.averageFps.toFixed(1) }}
              </span>
              <span
                v-if="isCameraRecording"
                class="inline-flex items-center gap-1.5 rounded-md border border-rose-400/50 bg-rose-500/[0.16] px-2.5 py-1 text-[11px] font-medium text-rose-100 backdrop-blur-md"
              >
                <span class="h-1.5 w-1.5 animate-pulse rounded-full bg-rose-400" />
                记录中 · 录像同步录制
              </span>
              <span
                v-else-if="isPaused"
                class="inline-flex items-center gap-1.5 rounded-md border border-athletic-amber/50 bg-athletic-amber/[0.14] px-2.5 py-1 text-[11px] font-medium text-amber-200 backdrop-blur-md"
              >
                <span class="h-1.5 w-1.5 rounded-full bg-athletic-amber" />
                {{ isCameraMode ? '记录已暂停 · 计时与录像已冻结' : '已暂停 · 计时与语音已冻结' }}
              </span>
              <span
                v-else-if="isEnded"
                class="inline-flex items-center gap-1.5 rounded-md border border-athletic-emerald/45 bg-linear-canvas/85 px-2.5 py-1 text-[11px] font-medium text-emerald-200 backdrop-blur-md"
              >
                <span class="h-1.5 w-1.5 rounded-full bg-athletic-emerald" />
                {{ isCameraMode ? '记录完成 · 可回放复盘与归档' : '演示完成 · 可重播或结束归档' }}
              </span>
            </div>

            <!-- Top-Right Semantic Posture State Pill -->
            <div class="pointer-events-none absolute right-3 top-3">
              <span
                v-if="telemetry.trackingLost"
                class="inline-flex items-center gap-1.5 rounded-md border border-athletic-amber/45 bg-linear-canvas/85 px-2.5 py-1 text-xs font-medium text-amber-200 backdrop-blur-md"
              >
                未检测到完整人体关键点
              </span>
              <span
                v-else-if="isCameraPreview"
                class="inline-flex items-center gap-1.5 rounded-md border border-athletic-amber/45 bg-linear-canvas/85 px-2.5 py-1 text-xs font-medium text-amber-200 backdrop-blur-md"
              >
                预览分析中 · 未记录
              </span>
              <span
                v-else-if="hasActiveError"
                class="inline-flex items-center gap-1.5 rounded-md border border-athletic-crimson/60 bg-athletic-crimson/20 px-2.5 py-1 text-xs font-medium text-rose-100 backdrop-blur-md"
              >
                代偿告警 ·
                {{ telemetry.activeErrors.map((c) => FORM_ERROR_METADATA[c].label).join(' / ') }}
              </span>
              <span
                v-else
                class="inline-flex items-center gap-1.5 rounded-md border border-athletic-emerald/45 bg-linear-canvas/85 px-2.5 py-1 text-xs font-medium text-emerald-200 backdrop-blur-md"
              >
                <span class="h-1.5 w-1.5 rounded-full bg-athletic-emerald" />
                {{ isCameraCompleted ? '记录已完成 · 可回放复盘' : '骨骼姿态达标 · 荧光绿' }}
              </span>
            </div>

            <!-- Floating Coaching Toast Banner -->
            <div
              v-if="activeBannerToast"
              class="pointer-events-none absolute bottom-3 left-1/2 w-[90%] max-w-lg -translate-x-1/2 rounded-lg border px-4 py-2 text-center text-xs font-medium shadow-linear-elevated backdrop-blur-md"
              :class="
                activeBannerToast.severity === 'error'
                  ? 'border-athletic-crimson/60 bg-linear-canvas/90 text-rose-100'
                  : 'border-athletic-emerald/50 bg-linear-canvas/90 text-emerald-100'
              "
            >
              {{ activeBannerToast.message }}
            </div>

            <!-- Graceful Camera Fallback Overlay (AC-05-2) -->
            <div
              v-if="sourceError"
              class="absolute inset-0 flex flex-col items-center justify-center bg-linear-canvas/92 p-6 text-center backdrop-blur-sm"
            >
              <div
                class="linear-card max-w-md space-y-3 rounded-xl border-athletic-amber/35 p-5"
              >
                <p class="text-sm font-semibold text-amber-200">视频输入源提示</p>
                <p class="text-xs leading-relaxed text-linear-muted">{{ sourceError }}</p>
                <div class="flex flex-wrap justify-center gap-2 pt-1">
                  <button
                    type="button"
                    class="linear-btn-primary rounded-lg px-3.5 py-1.5 text-xs font-medium"
                    @click="switchToSandboxPreset"
                  >
                    一键切换至沙盒预录视频流
                  </button>
                  <button
                    type="button"
                    class="linear-btn-ghost rounded-lg px-3.5 py-1.5 text-xs font-medium"
                    @click="triggerLocalVideoPicker"
                  >
                    上传本地训练视频
                  </button>
                </div>
              </div>
            </div>
          </div>

          <!-- Camera Recording Transport Bar / Demo Playback Transport Bar -->
          <div
            class="flex flex-wrap items-center gap-2.5 border-t border-white/[0.06] bg-linear-panel/95 px-3 py-2"
          >
            <template v-if="isCameraMode">
              <button
                v-if="isCameraPreview"
                type="button"
                class="linear-btn-primary inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-40"
                :disabled="sourceError !== null || isSubmitting"
                @click.stop="handleStartRecording"
              >
                <svg viewBox="0 0 24 24" fill="currentColor" class="h-3.5 w-3.5" aria-hidden="true">
                  <path d="M8 5v14l11-7z" />
                </svg>
                <span>开始记录</span>
              </button>
              <template v-else-if="isCameraRecording">
                <button
                  type="button"
                  class="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-white/[0.1] bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-linear-ink transition hover:border-white/[0.18] hover:bg-white/[0.08]"
                  @click.stop="handlePauseRecording"
                >
                  暂停记录
                </button>
                <button
                  type="button"
                  class="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-athletic-crimson/50 bg-athletic-crimson/[0.14] px-2.5 py-1.5 text-xs font-medium text-rose-100 transition hover:bg-athletic-crimson/[0.22]"
                  @click.stop="handleFinishRecording"
                >
                  结束记录
                </button>
              </template>
              <template v-else-if="isCameraPaused">
                <button
                  type="button"
                  class="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-linear-accent/50 bg-linear-accent/[0.16] px-2.5 py-1.5 text-xs font-medium text-indigo-100 transition hover:bg-linear-accent/[0.22]"
                  @click.stop="handleResumeRecording"
                >
                  继续记录
                </button>
                <button
                  type="button"
                  class="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-athletic-crimson/50 bg-athletic-crimson/[0.14] px-2.5 py-1.5 text-xs font-medium text-rose-100 transition hover:bg-athletic-crimson/[0.22]"
                  @click.stop="handleFinishRecording"
                >
                  结束记录
                </button>
              </template>
              <template v-else-if="isCameraCompleted">
                <button
                  type="button"
                  class="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-white/[0.1] bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-linear-ink transition hover:border-white/[0.18] hover:bg-white/[0.08]"
                  @click.stop="handleRestartRecording"
                >
                  重新录制
                </button>
              </template>

              <span class="min-w-0 flex-1 truncate text-[11px] text-linear-subtle">
                <template v-if="isCameraPreview">
                  预览分析中 · 未保存记录；点击「开始记录」后清零并开始录像
                </template>
                <template v-else-if="isCameraRecording">
                  ● 记录中 · 已录制 {{ formattedElapsed }}
                  <template v-if="!telemetry.recordingSupported">
                    · 当前浏览器不支持录像，仅记录动作指标
                  </template>
                </template>
                <template v-else-if="isCameraPaused">
                  已暂停记录 {{ formattedElapsed }} · 暂停期间不录像、不计时
                </template>
                <template v-else-if="isCameraCompleted">
                  记录完成 · 时长 {{ formattedElapsed }} · {{ recordingSizeLabel }}
                </template>
                <template v-else>正在连接实时摄像头...</template>
              </span>
            </template>

            <template v-else>
              <button
                type="button"
                class="inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-40"
                :class="
                  isPaused || isEnded
                    ? 'border-linear-accent/50 bg-linear-accent/[0.16] text-indigo-100 hover:bg-linear-accent/[0.22]'
                    : 'border-white/[0.1] bg-white/[0.04] text-linear-ink hover:border-white/[0.18] hover:bg-white/[0.08]'
                "
                :disabled="!canControlPlayback"
                :aria-label="playbackButtonLabel"
                @click.stop="handleTogglePlayback"
              >
                <svg
                  v-if="isPlaying"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  class="h-3.5 w-3.5"
                  aria-hidden="true"
                >
                  <path d="M6 5h4v14H6zM14 5h4v14h-4z" />
                </svg>
                <svg
                  v-else-if="isEnded"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  class="h-3.5 w-3.5"
                  aria-hidden="true"
                >
                  <path d="M1 4v6h6" />
                  <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
                </svg>
                <svg
                  v-else
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  class="h-3.5 w-3.5"
                  aria-hidden="true"
                >
                  <path d="M8 5v14l11-7z" />
                </svg>
                <span>{{ playbackButtonLabel }}</span>
              </button>

              <template v-if="isSeekableTimeline">
                <span class="shrink-0 font-mono text-[11px] tabular-nums text-linear-muted">
                  <strong class="text-linear-ink">{{ formattedPosition }}</strong>
                  / {{ formattedDuration }}
                </span>
                <div
                  ref="progressTrackRef"
                  role="slider"
                  tabindex="0"
                  aria-label="演示播放进度"
                  :aria-valuemin="0"
                  :aria-valuemax="Math.round(telemetry.durationMs / 1000)"
                  :aria-valuenow="Math.round(displayPositionMs / 1000)"
                  :aria-valuetext="`${formattedPosition} / ${formattedDuration}`"
                  :aria-disabled="!canControlPlayback"
                  title="点击或拖动定位，将从此处重新开始本组分析"
                  class="group relative h-6 min-w-[120px] flex-1 touch-none select-none rounded-md outline-none focus-visible:ring-2 focus-visible:ring-linear-accent/60"
                  :class="canControlPlayback ? 'cursor-pointer' : 'cursor-not-allowed opacity-50'"
                  @pointerdown="handleProgressPointerDown"
                  @pointermove="handleProgressPointerMove"
                  @pointerup="handleProgressPointerEnd"
                  @pointercancel="handleProgressPointerCancel"
                  @keydown="handleProgressKeydown"
                >
                  <div
                    class="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 overflow-hidden rounded-full bg-white/10"
                  >
                    <div
                      class="h-full rounded-full transition-[width] duration-150"
                      :class="hasActiveError ? 'bg-athletic-crimson' : 'bg-linear-accent'"
                      :style="{ width: `${progressPercent}%` }"
                    />
                  </div>
                  <span
                    class="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-linear-accent shadow-[0_0_0_3px_rgba(99,102,241,0.25)] transition-transform group-hover:scale-110"
                    :class="isScrubbing ? 'scale-125' : ''"
                    :style="{ left: `${progressPercent}%` }"
                  />
                </div>
                <span
                  v-if="isScrubbing"
                  class="shrink-0 rounded border border-linear-accent/40 bg-linear-accent/[0.12] px-1.5 py-0.5 font-mono text-[10px] text-indigo-200"
                >
                  松开定位 · 重新分析本组
                </span>
              </template>
              <span v-else class="min-w-0 flex-1 truncate text-[11px] text-linear-subtle">
                {{ transportHintText }}
              </span>
            </template>
          </div>
        </div>

        <!-- Local Camera Recording Playback (after finishing capture) -->
        <div v-if="isCameraCompleted" class="linear-card rounded-xl p-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="text-[13px] font-semibold tracking-[-0.01em] text-linear-ink">
              录像回放
            </h3>
            <span class="font-mono text-[11px] text-linear-subtle">
              {{ formattedElapsed }} · {{ recordingSizeLabel }}
            </span>
          </div>
          <video
            v-if="telemetry.localRecordingUrl"
            :src="telemetry.localRecordingUrl"
            controls
            playsinline
            class="mt-3 aspect-video w-full rounded-lg bg-black object-contain"
          />
          <p
            v-else
            class="mt-3 rounded-lg border border-dashed border-white/[0.09] bg-linear-canvas/50 px-4 py-5 text-center text-xs text-linear-subtle"
          >
            当前浏览器不支持录像，已仅保留动作指标与异常抓拍，仍可继续归档复盘。
          </p>
        </div>

        <!-- Live Biomechanics Metrics Row (Registry-Driven) -->
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div class="linear-card rounded-xl px-4 py-3">
            <div class="flex items-center justify-between text-xs text-linear-muted">
              <span>{{ activeMetricsDisplay.primaryLabel }}</span>
              <span class="font-mono text-[11px] text-linear-subtle">
                {{ activeMetricsDisplay.primaryTarget }}
              </span>
            </div>
            <p class="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-linear-ink">
              {{
                telemetry.primaryAngleDeg !== null
                  ? `${Math.round(telemetry.primaryAngleDeg)}°`
                  : '--'
              }}
            </p>
          </div>

          <div class="linear-card rounded-xl px-4 py-3">
            <div class="flex items-center justify-between text-xs text-linear-muted">
              <span>{{ activeMetricsDisplay.secondaryLabel }}</span>
              <span class="font-mono text-[11px] text-linear-subtle">
                {{ activeMetricsDisplay.secondaryTarget }}
              </span>
            </div>
            <p class="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-linear-ink">
              {{
                telemetry.secondaryAngleDeg !== null
                  ? `${Math.round(telemetry.secondaryAngleDeg)}°`
                  : '--'
              }}
            </p>
          </div>

          <div class="linear-card rounded-xl px-4 py-3">
            <div class="flex items-center justify-between text-xs text-linear-muted">
              <span>{{ activeMetricsDisplay.tertiaryLabel }}</span>
              <span class="font-mono text-[11px] text-linear-subtle">
                {{ activeMetricsDisplay.tertiaryTarget }}
              </span>
            </div>
            <p class="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-linear-ink">
              {{ tertiaryFormattedValue }}
            </p>
          </div>
        </div>

        <!-- Offscreen Canvas Anomalous Snapshot Strip (<= 5 snapshots, <= 150 KB each) -->
        <div class="linear-card rounded-xl p-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-1.5">
              <h3 class="text-[13px] font-semibold tracking-[-0.01em] text-linear-ink">
                异常动作自动抓拍（{{ telemetry.snapshots.length }} / {{ MAX_SNAPSHOTS_PER_SESSION }}）
              </h3>
              <InfoTip
                text="动作代偿或极值异常时自动抓取带骨骼与角度标注的压缩帧（单张 ≤ 150 KB）；仅实时摄像头开始记录并归档后上传合成训练录像。"
                label="查看异常抓拍与录像说明"
              />
            </div>
            <span class="font-mono text-[11px] text-linear-subtle">
              {{ engineStatusText }}
            </span>
          </div>

          <div
            v-if="telemetry.snapshots.length === 0"
            class="mt-3 rounded-lg border border-dashed border-white/[0.08] bg-linear-canvas/50 px-4 py-5 text-center text-xs text-linear-subtle"
          >
            暂无异常抓拍，出现代偿动作时将自动截取最差帧。
          </div>

          <div v-else class="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-5">
            <article
              v-for="snap in telemetry.snapshots"
              :key="snap.repIndex"
              class="overflow-hidden rounded-lg border border-athletic-crimson/35 bg-linear-panel"
            >
              <img
                :src="snap.dataUrl"
                :alt="snap.caption"
                class="aspect-video w-full object-cover"
              />
              <div class="space-y-0.5 px-2.5 py-1.5">
                <div class="flex items-center justify-between text-[11px] font-medium text-rose-200">
                  <span>第 {{ snap.repIndex }} 次</span>
                  <span class="font-mono text-[10px] text-linear-subtle">
                    {{ (snap.sizeBytes / 1024).toFixed(1) }} KB
                  </span>
                </div>
                <p class="truncate text-[11px] text-linear-muted" :title="snap.caption">
                  {{ snap.errorCode ? FORM_ERROR_METADATA[snap.errorCode].label : '动作异常' }}
                </p>
              </div>
            </article>
          </div>
        </div>
      </div>

      <!-- Right 4 Columns: Real-Time Telemetry Rail -->
      <aside class="flex flex-col gap-3.5 xl:col-span-4">
        <!-- Large Rep Counter Ring Card -->
        <div class="linear-card rounded-xl p-4">
          <div class="flex items-center justify-between">
            <h3 class="text-[13px] font-semibold tracking-[-0.01em] text-linear-ink">
              实时动作计数环
            </h3>
            <span class="font-mono text-xs tabular-nums text-linear-muted">
              用时 {{ formattedElapsed }}
            </span>
          </div>

          <div class="mt-4 flex items-center justify-around gap-4">
            <div class="relative flex h-36 w-36 items-center justify-center">
              <svg class="h-36 w-36 -rotate-90" viewBox="0 0 148 148" aria-hidden="true">
                <circle
                  cx="74"
                  cy="74"
                  :r="ringRadius"
                  stroke="rgba(255, 255, 255, 0.07)"
                  stroke-width="7.5"
                  fill="none"
                />
                <circle
                  cx="74"
                  cy="74"
                  :r="ringRadius"
                  :stroke="hasActiveError ? '#F43F5E' : '#22C55E'"
                  stroke-width="7.5"
                  stroke-linecap="round"
                  fill="none"
                  :stroke-dasharray="ringCircumference"
                  :stroke-dashoffset="ringDashOffset"
                  class="transition-all duration-300"
                />
              </svg>
              <div class="absolute inset-0 flex flex-col items-center justify-center">
                <span class="font-mono text-4xl font-semibold tabular-nums text-white">
                  {{ telemetry.repCount }}
                </span>
                <span class="font-mono text-xs text-linear-subtle">/ {{ targetReps }} 次</span>
              </div>
            </div>

            <div class="space-y-3 text-xs">
              <div>
                <p class="text-linear-subtle">当前均分</p>
                <p class="mt-0.5 font-mono text-2xl font-semibold tabular-nums text-emerald-300">
                  {{
                    telemetry.sessionSummary.validReps > 0
                      ? telemetry.sessionSummary.overallScore.toFixed(1)
                      : '--'
                  }}
                </p>
              </div>
              <div>
                <p class="text-linear-subtle">异常抓拍配额</p>
                <p class="mt-0.5 font-mono text-xs font-medium tabular-nums text-linear-ink">
                  已捕获 {{ telemetry.snapshots.length }} / {{ MAX_SNAPSHOTS_PER_SESSION }} 张
                </p>
              </div>
            </div>
          </div>

          <!-- Action Phase Progress Bar -->
          <div class="mt-4 space-y-2">
            <div class="flex items-center justify-between text-xs">
              <span class="text-linear-subtle">动作阶段</span>
              <span
                class="font-medium"
                :class="hasActiveError ? 'text-rose-300' : 'text-emerald-300'"
              >
                {{ activePhaseLabel }}
              </span>
            </div>
            <div class="grid grid-cols-4 gap-1.5">
              <div
                v-for="(step, idx) in activePhaseSteps"
                :key="step.key"
                class="rounded-md border px-2 py-1.5 text-center transition"
                :class="
                  idx === activePhaseIndex
                    ? hasActiveError
                      ? 'border-athletic-crimson/60 bg-athletic-crimson/[0.12] text-rose-100'
                      : 'border-athletic-emerald/60 bg-athletic-emerald/[0.12] text-emerald-100'
                    : idx < activePhaseIndex
                      ? 'border-athletic-emerald/25 bg-linear-panel text-emerald-300/80'
                      : 'border-white/[0.06] bg-linear-panel text-linear-subtle'
                "
              >
                <p class="text-[11px] font-medium">{{ step.subLabel }}</p>
              </div>
            </div>
          </div>

          <!-- Optional Post-Set Subjective Fatigue RPE (1-10) Control (FR-08) -->
          <div
            class="mt-4 space-y-2.5 rounded-lg border border-white/[0.07] bg-linear-panel p-3"
          >
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="inline-flex items-center gap-1.5">
                <label
                  for="trainer-record-rpe"
                  class="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-linear-ink"
                >
                  <input
                    id="trainer-record-rpe"
                    v-model="recordRpe"
                    type="checkbox"
                    class="h-3.5 w-3.5 rounded border-white/20 bg-linear-canvas accent-linear-accent"
                  />
                  <span>记录本次 RPE（1–10 主观疲劳度）</span>
                </label>
                <InfoTip
                  :text="
                    recordRpe
                      ? '归档时将按此 RPE 倍率校准 72 小时热力图疲劳增量。'
                      : '未勾选时按中性倍率 ×1.00 归档；修改数值会自动启用。'
                  "
                  label="查看 RPE 校准说明"
                />
              </span>

              <span
                class="rounded border px-2 py-0.5 font-mono text-[10px] font-medium"
                :class="rpeBadgeClass"
              >
                {{ rpeTierLabel }} · ×{{ rpePreviewFactor.toFixed(2) }}
              </span>
            </div>

            <div class="flex items-center gap-2">
              <NumericStepperInput
                id="trainer-rpe-stepper"
                :model-value="rpeScore"
                :min="1"
                :max="10"
                :step="1"
                label="RPE"
                aria-label="主观疲劳度 RPE"
                decrement-aria-label="降低主观疲劳度 RPE"
                increment-aria-label="提高主观疲劳度 RPE"
                input-width-class="w-9"
                @update:model-value="handleRpeScoreUpdate"
              />
            </div>

            <div class="grid grid-cols-4 gap-1 text-center text-[10px] text-linear-subtle">
              <span
                class="rounded border px-1 py-0.5"
                :class="
                  recordRpe && rpeScore <= 3
                    ? 'border-athletic-emerald/45 bg-athletic-emerald/[0.12] text-emerald-200'
                    : 'border-white/[0.05] bg-linear-canvas/60'
                "
              >
                1-3 轻松
              </span>
              <span
                class="rounded border px-1 py-0.5"
                :class="
                  recordRpe && rpeScore >= 4 && rpeScore <= 6
                    ? 'border-linear-accent/45 bg-linear-accent/[0.14] text-indigo-200'
                    : 'border-white/[0.05] bg-linear-canvas/60'
                "
              >
                4-6 适中
              </span>
              <span
                class="rounded border px-1 py-0.5"
                :class="
                  recordRpe && rpeScore >= 7 && rpeScore <= 8
                    ? 'border-athletic-amber/45 bg-athletic-amber/[0.12] text-amber-200'
                    : 'border-white/[0.05] bg-linear-canvas/60'
                "
              >
                7-8 吃力
              </span>
              <span
                class="rounded border px-1 py-0.5"
                :class="
                  recordRpe && rpeScore >= 9
                    ? 'border-athletic-crimson/45 bg-athletic-crimson/[0.12] text-rose-200'
                    : 'border-white/[0.05] bg-linear-canvas/60'
                "
              >
                9-10 极限力竭
              </span>
            </div>
          </div>

          <!-- Primary CTA: Finish Set & Archive -->
          <button
            type="button"
            :disabled="!canArchiveSession || isSubmitting"
            class="linear-btn-primary mt-3.5 w-full rounded-lg px-4 py-2.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-40"
            @click="handleFinishAndGenerateDiagnosis"
          >
            {{ archiveButtonLabel }}
          </button>
        </div>

        <!-- Voice Coaching Switch Card (FR-07) -->
        <div
          class="linear-card flex items-center justify-between gap-3 rounded-xl px-4 py-3"
        >
          <div class="flex min-w-0 flex-wrap items-center gap-1.5">
            <p class="text-[13px] font-medium text-linear-ink">实时语音纠偏</p>
            <InfoTip
              :text="
                !voiceSupported
                  ? '当前浏览器不支持语音合成，已自动降级为屏幕高亮提示。'
                  : '同类错误设有 4.0 秒防刷屏冷却，避免播报队列积压；静音后仅保留屏幕提示。'
              "
              label="查看语音播报说明"
            />
          </div>
          <button
            type="button"
            class="shrink-0 rounded-md border px-3 py-1.5 text-xs font-medium transition"
            :class="
              !voiceMuted && voiceSupported
                ? 'border-athletic-emerald/40 bg-athletic-emerald/[0.1] text-emerald-200 hover:bg-athletic-emerald/[0.16]'
                : 'border-white/[0.08] bg-white/[0.03] text-linear-muted hover:text-linear-ink'
            "
            @click="handleToggleVoice"
          >
            {{ voiceMuted ? '已静音' : '语音开启' }}
          </button>
        </div>

        <!-- Scrolling Coaching Cues & Per-Rep Log -->
        <div class="linear-card flex flex-1 flex-col rounded-xl p-4">
          <div class="flex items-center justify-between">
            <h3 class="text-[13px] font-semibold tracking-[-0.01em] text-linear-ink">
              实时纠偏提示与逐次记录
            </h3>
            <span class="font-mono text-[11px] text-linear-subtle">
              {{ toastList.length }} 条提示
            </span>
          </div>

          <div class="mt-3 max-h-64 space-y-2 overflow-y-auto pr-1">
            <div
              v-for="item in toastList"
              :key="item.id"
              class="rounded-lg border px-3 py-2 text-xs"
              :class="
                item.severity === 'error'
                  ? 'border-athletic-crimson/35 bg-athletic-crimson/[0.07] text-rose-100'
                  : 'border-linear-accent/35 bg-linear-accent/[0.09] text-indigo-100'
              "
            >
              <div class="flex items-center justify-between gap-2 text-[11px] opacity-75">
                <span class="font-medium">
                  {{ item.severity === 'error' ? '实时纠偏' : '进度里程碑' }}
                </span>
                <span class="font-mono">
                  {{ item.spoken ? '已播报' : '文字提示' }}
                </span>
              </div>
              <p class="mt-1 leading-relaxed">{{ item.message }}</p>
            </div>

            <div
              v-for="rep in recentCompletedReps"
              :key="`rep-${rep.repIndex}`"
              class="linear-subcard flex items-center justify-between rounded-lg px-3 py-2 text-xs"
            >
              <div>
                <p class="font-medium text-linear-ink">
                  第 {{ rep.repIndex }} 次
                  <span class="ml-1.5 font-mono text-[11px] text-linear-subtle">
                    {{ (rep.durationMs / 1000).toFixed(1) }}s · 极值 {{ rep.minPrimaryAngleDeg }}°
                  </span>
                </p>
                <p
                  class="mt-0.5 text-[11px]"
                  :class="rep.isAnomalous ? 'text-rose-300' : 'text-emerald-300'"
                >
                  {{
                    rep.isAnomalous
                      ? rep.errorCodes.map((c) => FORM_ERROR_METADATA[c].label).join(' · ')
                      : '动作达标'
                  }}
                </p>
              </div>
              <span
                class="rounded-md border px-2 py-0.5 font-mono text-xs font-semibold tabular-nums"
                :class="
                  rep.qualityScore >= 85
                    ? 'border-athletic-emerald/30 bg-athletic-emerald/[0.08] text-emerald-200'
                    : rep.qualityScore >= 70
                      ? 'border-athletic-amber/30 bg-athletic-amber/[0.08] text-amber-200'
                      : 'border-athletic-crimson/30 bg-athletic-crimson/[0.08] text-rose-200'
                "
              >
                {{ rep.qualityScore.toFixed(0) }}
              </span>
            </div>

            <div
              v-if="toastList.length === 0 && recentCompletedReps.length === 0"
              class="rounded-lg border border-dashed border-white/[0.08] bg-linear-canvas/45 px-3 py-6 text-center text-xs text-linear-subtle"
            >
              姿态识别运行中，完成动作或触发纠偏规则后将在此实时滚动记录。
            </div>
          </div>
        </div>
      </aside>
    </div>
  </section>
</template>
