<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import InfoTip from '@/components/InfoTip.vue'
import NumericStepperInput from '@/components/NumericStepperInput.vue'
import TrainerControlStrip from '@/components/trainer/TrainerControlStrip.vue'
import TrainerStagePanel from '@/components/trainer/TrainerStagePanel.vue'
import TrainerTelemetryRail from '@/components/trainer/TrainerTelemetryRail.vue'
import TrainerTransportBar from '@/components/trainer/TrainerTransportBar.vue'
import { useCameraRecordingFlow } from '@/composables/useCameraRecordingFlow'
import { usePlaybackTransport } from '@/composables/usePlaybackTransport'
import { createInitialTelemetry } from '@/composables/trainerTelemetry'
import { useTrainerDerivedState } from '@/composables/useTrainerDerivedState'
import { useTrainerToasts } from '@/composables/useTrainerToasts'
import { createTrainingSession, uploadSessionRecording } from '@/services/sessionsApi'
import type { SessionReviewDetail, VisionExerciseCode } from '@/services/types'
import { getPoseHudPalette } from '@/components/themeTokens'
import { useSandboxStore } from '@/stores/sandboxStore'
import { useThemeStore } from '@/stores/themeStore'
import { useTrainerStore } from '@/stores/trainerStore'
import { getExerciseStrategy, isVisionExerciseCode } from '@/vision'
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

watch(
  () => themeStore.theme,
  (nextTheme) => {
    runner?.setHudPalette(getPoseHudPalette(nextTheme))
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
    <TrainerControlStrip
      ref="controlStripRef"
      class="stagger-card"
      :style="{ '--stagger-index': 0 }"
      :exercise-code="exerciseCode"
      :source-mode="sourceMode"
      :uploaded-file-name="uploadedFileName"
      :show-trail="showTrail"
      :show-ghost-guide="showGhostGuide"
      @select-exercise="switchExercise"
      @switch-sandbox-preset="switchToSandboxPreset"
      @switch-camera="switchToCamera"
      @upload-local-video="handleLocalVideoFile"
      @reset-set="handleResetSet"
      @toggle-trail="handleToggleTrail"
      @toggle-ghost-guide="handleToggleGhostGuide"
    >
      <template #target-reps>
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
        :archive-button-label="archiveButtonLabel"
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
  </section>
</template>
