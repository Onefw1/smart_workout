<script setup lang="ts">
import { ref } from 'vue'
import type { LiveTelemetrySnapshot } from '@/vision/poseRunner'

defineProps<{
  isCameraMode: boolean
  isCameraPreview: boolean
  isCameraRecording: boolean
  isCameraPaused: boolean
  isCameraCompleted: boolean
  isPaused: boolean
  isEnded: boolean
  isPlaying: boolean
  isSeekableTimeline: boolean
  isScrubbing: boolean
  canControlPlayback: boolean
  hasActiveError: boolean
  sourceError: string | null
  isSubmitting: boolean
  telemetry: LiveTelemetrySnapshot
  formattedElapsed: string
  recordingSizeLabel: string
  playbackButtonLabel: string
  transportHintText: string
  formattedPosition: string
  formattedDuration: string
  displayPositionMs: number
  progressPercent: number
}>()

const emit = defineEmits<{
  'start-recording': []
  'pause-recording': []
  'resume-recording': []
  'finish-recording': []
  'restart-recording': []
  'toggle-playback': []
  'progress-pointer-down': [event: PointerEvent, trackEl: HTMLElement | null]
  'progress-pointer-move': [event: PointerEvent, trackEl: HTMLElement | null]
  'progress-pointer-end': [event: PointerEvent, trackEl: HTMLElement | null]
  'progress-pointer-cancel': [event: PointerEvent]
  'progress-keydown': [event: KeyboardEvent]
}>()

const progressTrackRef = ref<HTMLDivElement | null>(null)

function handleStartRecording(): void {
  emit('start-recording')
}

function handlePauseRecording(): void {
  emit('pause-recording')
}

function handleResumeRecording(): void {
  emit('resume-recording')
}

function handleFinishRecording(): void {
  emit('finish-recording')
}

function handleRestartRecording(): void {
  emit('restart-recording')
}

function handleTogglePlayback(): void {
  emit('toggle-playback')
}

function handleProgressPointerDown(event: PointerEvent): void {
  emit('progress-pointer-down', event, progressTrackRef.value)
}

function handleProgressPointerMove(event: PointerEvent): void {
  emit('progress-pointer-move', event, progressTrackRef.value)
}

function handleProgressPointerEnd(event: PointerEvent): void {
  emit('progress-pointer-end', event, progressTrackRef.value)
}

function handleProgressPointerCancel(event: PointerEvent): void {
  emit('progress-pointer-cancel', event)
}

function handleProgressKeydown(event: KeyboardEvent): void {
  emit('progress-keydown', event)
}
</script>

<template>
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
</template>
