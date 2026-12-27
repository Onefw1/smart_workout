import { computed, ref, type Ref } from 'vue'
import { formatPlaybackTime } from '@/vision'
import type { LiveTelemetrySnapshot, VideoSourceMode } from '@/vision/poseRunner'

export interface PlaybackTransportOptions {
  telemetry: Ref<LiveTelemetrySnapshot>
  sourceMode: Ref<VideoSourceMode>
  sourceError: Ref<string | null>
  onCommitSeek: (targetMs: number) => void
  onTogglePlayback: () => void
}

export function usePlaybackTransport(options: PlaybackTransportOptions) {
  const { telemetry, sourceMode, sourceError, onCommitSeek, onTogglePlayback } = options

  const isScrubbing = ref(false)
  const scrubPositionMs = ref(0)
  let activeScrubPointerId: number | null = null
  let scrubElement: HTMLElement | null = null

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

  function resetScrub(): void {
    isScrubbing.value = false
  }

  function commitSeek(targetMs: number): void {
    if (!isSeekableTimeline.value || !canControlPlayback.value) return
    onCommitSeek(targetMs)
  }

  function resolvePositionFromClientX(clientX: number, el: HTMLElement | null): number {
    const durationMs = telemetry.value.durationMs
    if (!el || durationMs <= 0) return 0
    const rect = el.getBoundingClientRect()
    if (rect.width <= 0) return 0
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
    return Math.round(ratio * durationMs)
  }

  function handleProgressPointerDown(event: PointerEvent, el: HTMLElement | null): void {
    if (!isSeekableTimeline.value || !canControlPlayback.value) return
    if (!el) return
    event.preventDefault()
    activeScrubPointerId = event.pointerId
    scrubElement = el
    try {
      el.setPointerCapture(event.pointerId)
    } catch {
      // Pointer capture may be unavailable in synthetic environments
    }
    isScrubbing.value = true
    scrubPositionMs.value = resolvePositionFromClientX(event.clientX, el)
  }

  function handleProgressPointerMove(event: PointerEvent, el: HTMLElement | null): void {
    if (!isScrubbing.value || event.pointerId !== activeScrubPointerId) return
    scrubPositionMs.value = resolvePositionFromClientX(event.clientX, scrubElement ?? el)
  }

  function handleProgressPointerEnd(event: PointerEvent, el: HTMLElement | null): void {
    if (!isScrubbing.value || event.pointerId !== activeScrubPointerId) return
    const trackEl = scrubElement ?? el
    const targetMs = resolvePositionFromClientX(event.clientX, trackEl)
    if (trackEl) {
      try {
        trackEl.releasePointerCapture(event.pointerId)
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
    onTogglePlayback()
  }

  return {
    isScrubbing,
    scrubPositionMs,
    isCameraMode,
    playbackStatus,
    isPlaying,
    isPaused,
    isEnded,
    isIdlePlayback,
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
    commitSeek,
    resolvePositionFromClientX,
    handleProgressPointerDown,
    handleProgressPointerMove,
    handleProgressPointerEnd,
    handleProgressPointerCancel,
    handleProgressKeydown,
    handleGlobalKeydown,
  }
}
