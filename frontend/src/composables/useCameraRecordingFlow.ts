import { computed, type ComputedRef, type Ref } from 'vue'
import type { SessionReviewDetail } from '@/services/types'
import type { LiveTelemetrySnapshot, PoseWorkoutRunner, VideoSourceMode } from '@/vision/poseRunner'

export interface CameraRecordingFlowOptions {
  runner: () => PoseWorkoutRunner | null
  sourceMode: Ref<VideoSourceMode>
  telemetry: Ref<LiveTelemetrySnapshot>
  pendingArchiveDetail: Ref<SessionReviewDetail | null>
  isSubmitting: Ref<boolean>
  isCameraMode: ComputedRef<boolean>
  isCameraPreview: ComputedRef<boolean>
  isCameraRecording: ComputedRef<boolean>
  isCameraPaused: ComputedRef<boolean>
  isCameraCompleted: ComputedRef<boolean>
  clearFloatingBanner: () => void
  clearToastLog: () => void
  clearSubmitError: () => void
  resetScrub: () => void
}

export function useCameraRecordingFlow(options: CameraRecordingFlowOptions) {
  const {
    runner,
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
    clearSubmitError,
    resetScrub,
  } = options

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
    const activeRunner = runner()
    if (!activeRunner || !isCameraPreview.value) return
    clearFloatingBanner()
    clearToastLog()
    clearSubmitError()
    pendingArchiveDetail.value = null
    resetScrub()
    await activeRunner.startCameraRecording()
  }

  function handlePauseRecording(): void {
    if (!isCameraRecording.value) return
    runner()?.pauseCameraRecording()
  }

  function handleResumeRecording(): void {
    if (!isCameraPaused.value) return
    runner()?.resumeCameraRecording()
  }

  async function handleFinishRecording(): Promise<void> {
    const activeRunner = runner()
    if (!activeRunner || (!isCameraRecording.value && !isCameraPaused.value)) return
    clearFloatingBanner()
    await activeRunner.finishCameraRecording()
  }

  function handleRestartRecording(): void {
    const activeRunner = runner()
    if (!activeRunner || !isCameraCompleted.value) return
    if (!confirmDiscardCameraRecording('重新录制')) return
    clearFloatingBanner()
    clearToastLog()
    clearSubmitError()
    pendingArchiveDetail.value = null
    resetScrub()
    activeRunner.resetWorkoutState()
  }

  return {
    recordingSizeLabel,
    archiveButtonLabel,
    hasDiscardableCameraRecording,
    confirmDiscardCameraRecording,
    handleBeforeUnload,
    handleStartRecording,
    handlePauseRecording,
    handleResumeRecording,
    handleFinishRecording,
    handleRestartRecording,
  }
}
