<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import InfoTip from '@/components/InfoTip.vue'
import NumericStepperInput from '@/components/NumericStepperInput.vue'
import RestCountdownOverlay from '@/components/trainer/RestCountdownOverlay.vue'
import TrainerControlStrip from '@/components/trainer/TrainerControlStrip.vue'
import TrainerStagePanel from '@/components/trainer/TrainerStagePanel.vue'
import TrainerTelemetryRail from '@/components/trainer/TrainerTelemetryRail.vue'
import TrainerTodayPlanEntry from '@/components/trainer/TrainerTodayPlanEntry.vue'
import TrainerTransportBar from '@/components/trainer/TrainerTransportBar.vue'
import WorkoutFlowAuxCard from '@/components/trainer/WorkoutFlowAuxCard.vue'
import WorkoutFlowBanner from '@/components/trainer/WorkoutFlowBanner.vue'
import WorkoutSummaryModal from '@/components/trainer/WorkoutSummaryModal.vue'
import { useCameraRecordingFlow } from '@/composables/useCameraRecordingFlow'
import { usePlaybackTransport } from '@/composables/usePlaybackTransport'
import { createInitialTelemetry } from '@/composables/trainerTelemetry'
import { useTrainerDerivedState } from '@/composables/useTrainerDerivedState'
import { useTrainerToasts } from '@/composables/useTrainerToasts'
import { getDashboardOverview } from '@/services/dashboardApi'
import { createTrainingSession, uploadSessionRecording } from '@/services/sessionsApi'
import type { PersonaKey, SessionReviewDetail, VisionExerciseCode, WorkoutPlanDay } from '@/services/types'
import { getPoseHudPalette } from '@/components/themeTokens'
import { useSandboxStore } from '@/stores/sandboxStore'
import { useThemeStore } from '@/stores/themeStore'
import { useTrainerStore } from '@/stores/trainerStore'
import { canStartWorkoutFlow, getExerciseStrategy, isVisionExerciseCode } from '@/vision'
import {
  PoseWorkoutRunner,
  type PoseEngineStatus,
  type VideoSourceMode,
} from '@/vision/poseRunner'

const router = useRouter()
const route = useRoute()
const sandboxStore = useSandboxStore()
const themeStore = useThemeStore()
const trainerStore = useTrainerStore()

const controlStripRef = ref<InstanceType<typeof TrainerControlStrip> | null>(null)
const stageRef = ref<InstanceType<typeof TrainerStagePanel> | null>(null)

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
const showTrail = ref(true)
const showGhostGuide = ref(true)

const telemetry = ref(createInitialTelemetry(exerciseCode.value))
let runner: PoseWorkoutRunner | null = null

// ---------- Embedded today plan entry for free single-action mode (FR-19) ----------
const todayPlan = ref<WorkoutPlanDay | null>(null)
const todayPlanLoading = ref(false)
const todayPlanError = ref<string | null>(null)
const isStartingFlowFromTrainer = ref(false)
let todayPlanPersonaKey: PersonaKey | null = null
let todayPlanRequestSeq = 0

async function loadTodayPlan(): Promise<void> {
  const personaKey = sandboxStore.activePersonaKey
  const seq = ++todayPlanRequestSeq
  if (todayPlanPersonaKey !== personaKey) {
    todayPlan.value = null
    todayPlanPersonaKey = personaKey
  }
  todayPlanLoading.value = true
  todayPlanError.value = null
  try {
    const overview = await getDashboardOverview(personaKey)
    if (seq !== todayPlanRequestSeq) return
    if (sandboxStore.activePersonaKey !== personaKey) return
    todayPlan.value = overview.today_plan
  } catch (err) {
    if (seq !== todayPlanRequestSeq) return
    todayPlanError.value = err instanceof Error ? err.message : '今日课表加载失败'
  } finally {
    if (seq === todayPlanRequestSeq) {
      todayPlanLoading.value = false
    }
  }
}

async function handleStartFlowFromTrainer(): Promise<void> {
  if (isStartingFlowFromTrainer.value) return
  const plan = todayPlan.value
  if (!plan || !canStartWorkoutFlow(plan) || trainerStore.workoutFlow) return
  isStartingFlowFromTrainer.value = true
  try {
    const started = trainerStore.startWorkoutFlow(sandboxStore.activePersonaKey, plan)
    if (!started) return
    pendingArchiveDetail.value = null
    submitError.value = null
    sourceMode.value = 'sandbox_preset'
    uploadedFileName.value = null
    sourceError.value = null
    clearTransientFeedback()
    await router.replace({ name: 'trainer', query: { mode: 'workout' } })
    await syncFlowRunnerToCurrentStep()
  } finally {
    isStartingFlowFromTrainer.value = false
  }
}

// ---------- Immersive Workout Flow computed state (FR-19) ----------
const flow = computed(() => trainerStore.workoutFlow)
const isWorkoutFlowMode = computed(() => Boolean(flow.value))
const flowCurrentStep = computed(() => trainerStore.flowCurrentStep)
const flowNextStep = computed(() => trainerStore.flowNextStep)
const flowCurrentTargetReps = computed(() => trainerStore.flowCurrentTargetReps)
const flowNextTargetReps = computed(() => trainerStore.flowNextTargetReps)
const flowProgressPercent = computed(() => trainerStore.flowProgressPercent)
const flowCompletedSets = computed(() =>
  flow.value
    ? flow.value.records.filter((record) => record.status === 'completed').length
    : 0,
)
const flowTotalSets = computed(() => flow.value?.steps.length ?? 0)
const isFlowResting = computed(() => Boolean(flow.value && flow.value.phase === 'resting'))
const isFlowSummary = computed(() =>
  Boolean(flow.value && flow.value.phase === 'summary' && trainerStore.workoutFlowSummary),
)
const isFlowNonVisionActive = computed(() =>
  Boolean(
    flow.value &&
      flow.value.phase === 'active_set' &&
      flowCurrentStep.value &&
      !flowCurrentStep.value.visionSupported,
  ),
)
const isFlowVisualActive = computed(() =>
  Boolean(
    flow.value &&
      flow.value.phase === 'active_set' &&
      flowCurrentStep.value?.visionSupported === true,
  ),
)
const stageVisible = computed(() => !isWorkoutFlowMode.value || isFlowVisualActive.value)
const flowRestPlan = computed(() =>
  flow.value && flow.value.phase === 'resting' ? flow.value.lastRest : null,
)
const flowPreviousRecord = computed(() => {
  const records = flow.value?.records
  if (!records || records.length === 0) return null
  return records[records.length - 1] ?? null
})
const flowRestKey = computed(() => {
  const activeFlow = flow.value
  if (!activeFlow || activeFlow.phase !== 'resting') return ''
  return `${flowPreviousRecord.value?.stepId ?? 'step'}-${activeFlow.records.length}-rest`
})
const flowReductionApplied = computed(() => {
  const suggested = flowRestPlan.value?.suggestedNextReps
  if (suggested === null || suggested === undefined) return false
  return flowNextTargetReps.value === suggested
})

const {
  isScrubbing,
  isCameraMode,
  playbackStatus,
  isPlaying,
  isPaused,
  isEnded,
  isCameraPreview,
  isCameraRecording,
  isCameraPaused,
  isCameraCompleted,
  canControlPlayback,
  isSeekableTimeline,
  displayPositionMs,
  progressPercent,
  formattedPosition,
  formattedDuration,
  playbackButtonLabel,
  transportHintText,
  resetScrub,
  handleProgressPointerDown,
  handleProgressPointerMove,
  handleProgressPointerEnd,
  handleProgressPointerCancel,
  handleProgressKeydown,
  handleGlobalKeydown,
} = usePlaybackTransport({
  telemetry,
  sourceMode,
  sourceError,
  onCommitSeek: (targetMs) => {
    clearFloatingBanner()
    toastList.value = []
    submitError.value = null
    runner?.seekTo(targetMs)
  },
  onTogglePlayback: () => {
    runner?.togglePlayback()
  },
})

const {
  toastList,
  activeBannerToast,
  clearBannerTimer,
  clearFloatingBanner,
  pushToast,
  clearToastLog,
} = useTrainerToasts(playbackStatus, { onReplayReset: resetScrub })

const {
  activePhaseSteps,
  activeMetricsDisplay,
  hasActiveError,
  formattedElapsed,
  activePhaseIndex,
  activePhaseLabel,
  tertiaryFormattedValue,
  recentCompletedReps,
  effectiveRpeScore,
  rpePreviewFactor,
  rpeTierLabel,
  rpeBadgeClass,
  canArchiveSession,
} = useTrainerDerivedState({
  exerciseCode,
  recordRpe,
  rpeScore,
  telemetry,
  sourceError,
  isCameraMode,
  isCameraCompleted,
})

const {
  recordingSizeLabel,
  archiveButtonLabel,
  confirmDiscardCameraRecording,
  handleBeforeUnload,
  handleStartRecording,
  handlePauseRecording,
  handleResumeRecording,
  handleFinishRecording,
  handleRestartRecording,
} = useCameraRecordingFlow({
  runner: () => runner,
  sourceMode,
  telemetry,
  pendingArchiveDetail,
  isSubmitting,
  isCameraMode,
  isCameraPreview,
  isCameraRecording,
  isCameraPaused,
  isCameraCompleted,
  clearFloatingBanner,
  clearToastLog,
  clearSubmitError: () => {
    submitError.value = null
  },
  resetScrub,
})

function clearTransientFeedback(): void {
  clearFloatingBanner()
  toastList.value = []
  submitError.value = null
  resetScrub()
}

function handleTogglePlayback(): void {
  if (!canControlPlayback.value) return
  runner?.togglePlayback()
}

function handleTriggerLocalVideoPicker(): void {
  controlStripRef.value?.triggerLocalVideoPicker()
}

async function switchExercise(nextExercise: VisionExerciseCode): Promise<void> {
  if (exerciseCode.value === nextExercise) return
  if (!confirmDiscardCameraRecording('切换动作')) return
  pendingArchiveDetail.value = null
  exerciseCode.value = nextExercise
  const nextStrategy = getExerciseStrategy(nextExercise)
  targetReps.value = nextStrategy.defaultTargetReps
  trainerStore.setExercisePreset(nextExercise, targetReps.value, trainerStore.linkedWorkoutPlanId)
  clearTransientFeedback()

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
  clearTransientFeedback()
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
  clearTransientFeedback()
  if (runner) {
    await runner.startCameraSource()
  }
}

async function handleLocalVideoFile(file: File): Promise<void> {
  if (!runner) return
  if (!confirmDiscardCameraRecording('切换输入源')) return
  pendingArchiveDetail.value = null
  sourceMode.value = 'sandbox_upload'
  uploadedFileName.value = file.name
  sourceError.value = null
  clearTransientFeedback()
  await runner.startUploadedVideoSource(file)
}

function handleResetSet(): void {
  if (!confirmDiscardCameraRecording('重置本组')) return
  pendingArchiveDetail.value = null
  clearFloatingBanner()
  toastList.value = []
  submitError.value = null
  recordRpe.value = false
  rpeScore.value = 6
  resetScrub()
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

function handleToggleVoice(): void {
  voiceMuted.value = !voiceMuted.value
  runner?.setMuted(voiceMuted.value)
}

function handleToggleTrail(): void {
  showTrail.value = !showTrail.value
  runner?.setOverlayOptions({ showTrail: showTrail.value })
}

function handleToggleGhostGuide(): void {
  showGhostGuide.value = !showGhostGuide.value
  runner?.setOverlayOptions({ showGhostGuide: showGhostGuide.value })
}

const displayArchiveButtonLabel = computed(() => {
  if (!isWorkoutFlowMode.value) return archiveButtonLabel.value
  if (isSubmitting.value) return '正在归档本组...'
  if (!isFlowVisualActive.value) return '当前步骤不适用视觉归档'
  const reps = telemetry.value.repCount
  if (isCameraMode.value) {
    if (isCameraPreview.value) return '点击「开始记录」并完成记录后可归档本组'
    if (isCameraRecording.value || isCameraPaused.value) return '请先点击「结束记录」再归档本组'
    if (isCameraCompleted.value && reps < 1) return '完成至少 1 次动作后可归档本组'
  }
  return reps >= 1
    ? `完成本组并进入休息（已记录 ${reps} 次）`
    : '完成至少 1 次动作后可归档本组'
})

let flowSyncSeq = 0

async function startFreeModeRunner(code: VisionExerciseCode): Promise<void> {
  if (!runner) return
  flowSyncSeq += 1
  sourceMode.value = 'sandbox_preset'
  uploadedFileName.value = null
  sourceError.value = null
  exerciseCode.value = code
  targetReps.value = trainerStore.targetReps
  recordRpe.value = false
  rpeScore.value = 6
  trainerStore.setExercisePreset(code, targetReps.value, trainerStore.linkedWorkoutPlanId)
  clearTransientFeedback()
  runner.setTargetReps(targetReps.value)
  runner.setExercise(code)
  await runner.startSandboxPresetSource(code)
}

async function syncFlowRunnerToCurrentStep(): Promise<void> {
  const seq = ++flowSyncSeq
  const activeFlow = trainerStore.workoutFlow
  if (!activeFlow) return
  if (activeFlow.phase !== 'active_set') {
    runner?.stopCurrentMedia()
    return
  }
  const step = trainerStore.flowCurrentStep
  if (!step) return
  pendingArchiveDetail.value = null
  clearTransientFeedback()
  if (!step.visionSupported || !isVisionExerciseCode(step.exerciseCode)) {
    runner?.stopCurrentMedia()
    return
  }
  const visionCode: VisionExerciseCode = step.exerciseCode
  const nextTargetReps = trainerStore.flowCurrentTargetReps ?? step.targetReps
  exerciseCode.value = visionCode
  targetReps.value = nextTargetReps
  recordRpe.value = false
  rpeScore.value = 6
  if (!runner) return
  runner.setTargetReps(nextTargetReps)
  runner.setExercise(visionCode)
  if (sourceMode.value === 'camera') {
    if (seq !== flowSyncSeq) return
    await runner.startCameraSource()
    return
  }
  sourceMode.value = 'sandbox_preset'
  uploadedFileName.value = null
  sourceError.value = null
  if (seq !== flowSyncSeq) return
  await runner.startSandboxPresetSource(visionCode)
}

async function handleFlowVisionSetComplete(): Promise<void> {
  if (!runner || isSubmitting.value) return
  const activeFlow = trainerStore.workoutFlow
  const step = trainerStore.flowCurrentStep
  if (!activeFlow || activeFlow.phase !== 'active_set' || !step || !step.visionSupported) {
    return
  }
  submitError.value = null
  isSubmitting.value = true
  try {
    let detail = pendingArchiveDetail.value
    if (!detail) {
      const payload = runner.buildSessionCreatePayload(
        sandboxStore.activePersonaKey,
        activeFlow.planId,
        effectiveRpeScore.value,
      )
      if (!payload) {
        submitError.value = isCameraMode.value
          ? '请先在实时摄像头模式下点击「开始记录」、完成有效动作并点击「结束记录」后再归档本组。'
          : '请至少完成 1 次有效动作后再归档本组。'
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
        const message = uploadErr instanceof Error ? uploadErr.message : '网络异常'
        submitError.value = `本组已归档（#${detail.session_id}），但训练录像上传失败：${message}，已继续进入组间休息。`
      }
    }

    pendingArchiveDetail.value = null
    const accepted = trainerStore.recordFlowVisionSet(sandboxStore.activePersonaKey, detail)
    if (!accepted) {
      submitError.value = '当前训练流状态已变化，本组归档未计入连贯课表，请确认当前角色后重试。'
      return
    }
    runner.stopCurrentMedia()
    await sandboxStore.refreshPersonas().catch(() => {
      // Non-blocking topbar refresh
    })
  } catch (err) {
    submitError.value =
      err instanceof Error ? err.message : '本组归档失败，请确认后端服务正常运行。'
  } finally {
    isSubmitting.value = false
  }
}

async function handleRestComplete(): Promise<void> {
  if (!trainerStore.completeRest(sandboxStore.activePersonaKey)) return
  await syncFlowRunnerToCurrentStep()
}

function handleApplyReduction(reps: number): void {
  trainerStore.applyNextSetTargetReps(reps)
}

function handleAuxComplete(): void {
  if (!trainerStore.markFlowNonVisionSet(sandboxStore.activePersonaKey)) return
  clearTransientFeedback()
  if (trainerStore.flowPhase !== 'resting') {
    runner?.stopCurrentMedia()
  }
}

async function handleAuxSkip(): Promise<void> {
  if (!trainerStore.skipCurrentFlowStep(sandboxStore.activePersonaKey)) return
  clearTransientFeedback()
  await syncFlowRunnerToCurrentStep()
}

function handleFinishFlowEarly(): void {
  const activeFlow = trainerStore.workoutFlow
  if (!activeFlow || activeFlow.phase === 'summary') return
  const remaining = activeFlow.steps.length - activeFlow.records.length
  if (remaining > 0) {
    const confirmed = window.confirm(
      '提前结算将生成当前整课战报，未完成的组次不计入完成进度，是否继续？',
    )
    if (!confirmed) return
  }
  flowSyncSeq += 1
  runner?.stopCurrentMedia()
  trainerStore.finishFlowEarly()
}

async function handleExitWorkoutFlow(): Promise<void> {
  if (!trainerStore.workoutFlow) return
  const confirmed = window.confirm('退出课表模式将终止当前连贯训练流并清除本节进度，是否继续？')
  if (!confirmed) return
  const fallbackCode = trainerStore.selectedExercise
  flowSyncSeq += 1
  trainerStore.clearWorkoutFlow()
  pendingArchiveDetail.value = null
  submitError.value = null
  clearTransientFeedback()
  runner?.stopCurrentMedia()
  await router.replace({ name: 'trainer' })
  await startFreeModeRunner(fallbackCode)
}

function handleSummaryViewReview(sessionId: number): void {
  flowSyncSeq += 1
  trainerStore.clearWorkoutFlow()
  runner?.stopCurrentMedia()
  void router.push({
    name: 'review',
    query: { sessionId: String(sessionId) },
  })
}

function handleSummaryBackDashboard(): void {
  flowSyncSeq += 1
  trainerStore.clearWorkoutFlow()
  runner?.stopCurrentMedia()
  void router.push({ name: 'dashboard' })
}

async function handleFinishAndGenerateDiagnosis(): Promise<void> {
  if (isWorkoutFlowMode.value) {
    await handleFlowVisionSetComplete()
    return
  }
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
  () => [sandboxStore.activePersonaKey, sandboxStore.resetTick] as const,
  () => {
    submitError.value = null
    pendingArchiveDetail.value = null
    void loadTodayPlan()
    if (!trainerStore.workoutFlow) return
    // Switching sandbox persona or resetting demo data must terminate the ongoing
    // immersive flow, stale timers/overlays and cross-persona state immediately.
    flowSyncSeq += 1
    trainerStore.clearWorkoutFlow()
    trainerStore.setExercisePreset('squat', 8, null)
    void router.replace({ name: 'trainer' })
    void startFreeModeRunner('squat')
  },
)

watch(
  () => sandboxStore.revisionTick,
  () => {
    void loadTodayPlan()
  },
)

watch(
  () => themeStore.theme,
  (nextTheme) => {
    runner?.setHudPalette(getPoseHudPalette(nextTheme))
  },
)

onMounted(async () => {
  void loadTodayPlan()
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
      pushToast(toast)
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
  runner.setHudPalette(getPoseHudPalette(themeStore.theme))
  runner.setOverlayOptions({ showTrail: showTrail.value, showGhostGuide: showGhostGuide.value })

  const videoEl = stageRef.value?.getVideoElement() ?? null
  const overlayCanvasEl = stageRef.value?.getOverlayCanvasElement() ?? null
  if (videoEl && overlayCanvasEl) {
    runner.attachElements(videoEl, overlayCanvasEl)
    if (trainerStore.workoutFlow && route.query.mode === 'workout') {
      await syncFlowRunnerToCurrentStep()
    } else {
      if (trainerStore.workoutFlow) trainerStore.clearWorkoutFlow()
      await runner.startSandboxPresetSource(exerciseCode.value)
    }
  }
  window.addEventListener('keydown', handleGlobalKeydown)
  window.addEventListener('beforeunload', handleBeforeUnload)
})

onBeforeUnmount(() => {
  flowSyncSeq += 1
  if (trainerStore.workoutFlow) trainerStore.clearWorkoutFlow()
  window.removeEventListener('keydown', handleGlobalKeydown)
  window.removeEventListener('beforeunload', handleBeforeUnload)
  clearBannerTimer()
  runner?.dispose()
  runner = null
})
</script>

<template>
  <section class="mx-auto max-w-[1480px] space-y-4">
    <!-- Immersive Workout Flow Banner (only rendered while flow mode is active) -->
    <WorkoutFlowBanner
      v-if="flow && flow.phase !== 'summary'"
      :plan-title="flow.planTitle"
      :current-step="flowCurrentStep"
      :next-step="flowNextStep"
      :current-target-reps="flowCurrentTargetReps"
      :next-target-reps="flowNextTargetReps"
      :phase="flow.phase"
      :progress-percent="flowProgressPercent"
      :completed-sets="flowCompletedSets"
      :total-sets="flowTotalSets"
      @finish-early="handleFinishFlowEarly"
      @exit="handleExitWorkoutFlow"
    />

    <!-- Embedded Today Plan Entry: visible in free single-action mode -->
    <TrainerTodayPlanEntry
      v-if="!isWorkoutFlowMode"
      :plan="todayPlan"
      :is-loading="todayPlanLoading"
      :error-message="todayPlanError"
      :is-starting="isStartingFlowFromTrainer"
      @start="handleStartFlowFromTrainer"
      @retry="loadTodayPlan"
    />

    <!-- Top Control Strip: always visible in the unified trainer workbench;
         flow mode locks conflicting manual switches while keeping the visual HUD usable -->
    <TrainerControlStrip
      ref="controlStripRef"
      class="stagger-card"
      :style="{ '--stagger-index': 0 }"
      :exercise-code="exerciseCode"
      :source-mode="sourceMode"
      :uploaded-file-name="uploadedFileName"
      :show-trail="showTrail"
      :show-ghost-guide="showGhostGuide"
      :flow-locked="isWorkoutFlowMode"
      @select-exercise="switchExercise"
      @switch-sandbox-preset="switchToSandboxPreset"
      @switch-camera="switchToCamera"
      @upload-local-video="handleLocalVideoFile"
      @reset-set="handleResetSet"
      @toggle-trail="handleToggleTrail"
      @toggle-ghost-guide="handleToggleGhostGuide"
    >
      <template #target-reps>
        <span
          v-if="isWorkoutFlowMode"
          class="inline-flex items-center gap-1.5 rounded-md border border-tint/[0.08] bg-linear-panel px-2.5 py-1 text-xs text-linear-muted"
          title="连贯课表模式下目标次数由当前步骤自动同步"
        >
          目标次数
          <strong class="font-mono tabular-nums text-linear-ink">{{ targetReps }}</strong>
        </span>
        <NumericStepperInput
          v-else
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
      </template>
    </TrainerControlStrip>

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
      <TrainerStagePanel
        v-show="stageVisible"
        ref="stageRef"
        :source-mode="sourceMode"
        :telemetry="telemetry"
        :engine-status="engineStatus"
        :engine-status-text="engineStatusText"
        :source-error="sourceError"
        :active-banner-toast="activeBannerToast"
        :active-metrics-display="activeMetricsDisplay"
        :tertiary-formatted-value="tertiaryFormattedValue"
        :formatted-elapsed="formattedElapsed"
        :recording-size-label="recordingSizeLabel"
        :has-active-error="hasActiveError"
        :can-control-playback="canControlPlayback"
        :is-camera-mode="isCameraMode"
        :is-camera-preview="isCameraPreview"
        :is-camera-recording="isCameraRecording"
        :is-camera-completed="isCameraCompleted"
        :is-paused="isPaused"
        :is-ended="isEnded"
        @toggle-playback="handleTogglePlayback"
        @switch-sandbox-preset="switchToSandboxPreset"
        @trigger-local-video-picker="handleTriggerLocalVideoPicker"
      >
        <template #transport>
          <TrainerTransportBar
            :is-camera-mode="isCameraMode"
            :is-camera-preview="isCameraPreview"
            :is-camera-recording="isCameraRecording"
            :is-camera-paused="isCameraPaused"
            :is-camera-completed="isCameraCompleted"
            :is-paused="isPaused"
            :is-ended="isEnded"
            :is-playing="isPlaying"
            :is-seekable-timeline="isSeekableTimeline"
            :is-scrubbing="isScrubbing"
            :can-control-playback="canControlPlayback"
            :has-active-error="hasActiveError"
            :source-error="sourceError"
            :is-submitting="isSubmitting"
            :telemetry="telemetry"
            :formatted-elapsed="formattedElapsed"
            :recording-size-label="recordingSizeLabel"
            :playback-button-label="playbackButtonLabel"
            :transport-hint-text="transportHintText"
            :formatted-position="formattedPosition"
            :formatted-duration="formattedDuration"
            :display-position-ms="displayPositionMs"
            :progress-percent="progressPercent"
            @start-recording="handleStartRecording"
            @pause-recording="handlePauseRecording"
            @resume-recording="handleResumeRecording"
            @finish-recording="handleFinishRecording"
            @restart-recording="handleRestartRecording"
            @toggle-playback="handleTogglePlayback"
            @progress-pointer-down="handleProgressPointerDown"
            @progress-pointer-move="handleProgressPointerMove"
            @progress-pointer-end="handleProgressPointerEnd"
            @progress-pointer-cancel="handleProgressPointerCancel"
            @progress-keydown="handleProgressKeydown"
          />
        </template>
      </TrainerStagePanel>

      <!-- Immersive Flow: Adaptive Rest Countdown Overlay -->
      <RestCountdownOverlay
        v-if="isFlowResting && flowRestPlan"
        :key="flowRestKey"
        class="xl:col-span-8"
        :rest-plan="flowRestPlan"
        :previous-record="flowPreviousRecord"
        :next-step="flowNextStep"
        :next-target-reps="flowNextTargetReps"
        :reduction-applied="flowReductionApplied"
        :voice-muted="voiceMuted"
        @complete="handleRestComplete"
        @apply-reduction="handleApplyReduction"
      />

      <!-- Immersive Flow: Non-vision Auxiliary Exercise Guide Card -->
      <WorkoutFlowAuxCard
        v-if="isFlowNonVisionActive && flowCurrentStep"
        :key="flowCurrentStep.stepId"
        class="xl:col-span-8"
        :step="flowCurrentStep"
        :target-reps="flowCurrentTargetReps ?? flowCurrentStep.targetReps"
        @complete="handleAuxComplete"
        @skip="handleAuxSkip"
      />

      <TrainerTelemetryRail
        :telemetry="telemetry"
        :target-reps="targetReps"
        :formatted-elapsed="formattedElapsed"
        :has-active-error="hasActiveError"
        :active-phase-steps="activePhaseSteps"
        :active-phase-label="activePhaseLabel"
        :active-phase-index="activePhaseIndex"
        :can-archive-session="canArchiveSession"
        :is-submitting="isSubmitting"
        :archive-button-label="displayArchiveButtonLabel"
        :voice-muted="voiceMuted"
        :voice-supported="voiceSupported"
        :toast-list="toastList"
        :recent-completed-reps="recentCompletedReps"
        @finish-set="handleFinishAndGenerateDiagnosis"
        @toggle-voice="handleToggleVoice"
      >
        <template #rpe>
          <div
            class="mt-4 space-y-2.5 rounded-lg border border-tint/[0.07] bg-linear-panel p-3"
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
                    class="h-3.5 w-3.5 rounded border-tint/30 bg-linear-canvas accent-linear-accent"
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
                    : 'border-tint/[0.05] bg-linear-canvas/60'
                "
              >
                1-3 轻松
              </span>
              <span
                class="rounded border px-1 py-0.5"
                :class="
                  recordRpe && rpeScore >= 4 && rpeScore <= 6
                    ? 'border-linear-accent/45 bg-linear-accent/[0.14] text-indigo-200'
                    : 'border-tint/[0.05] bg-linear-canvas/60'
                "
              >
                4-6 适中
              </span>
              <span
                class="rounded border px-1 py-0.5"
                :class="
                  recordRpe && rpeScore >= 7 && rpeScore <= 8
                    ? 'border-athletic-amber/45 bg-athletic-amber/[0.12] text-amber-200'
                    : 'border-tint/[0.05] bg-linear-canvas/60'
                "
              >
                7-8 吃力
              </span>
              <span
                class="rounded border px-1 py-0.5"
                :class="
                  recordRpe && rpeScore >= 9
                    ? 'border-athletic-crimson/45 bg-athletic-crimson/[0.12] text-rose-200'
                    : 'border-tint/[0.05] bg-linear-canvas/60'
                "
              >
                9-10 极限力竭
              </span>
            </div>
          </div>
        </template>
      </TrainerTelemetryRail>
    </div>

    <!-- Whole-Session Summary Report Modal -->
    <WorkoutSummaryModal
      v-if="isFlowSummary && flow && trainerStore.workoutFlowSummary"
      :summary="trainerStore.workoutFlowSummary"
      :records="flow.records"
      :plan-title="flow.planTitle"
      @view-review="handleSummaryViewReview"
      @back-dashboard="handleSummaryBackDashboard"
    />
  </section>
</template>
