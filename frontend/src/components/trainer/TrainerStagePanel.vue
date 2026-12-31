<script setup lang="ts">
import { ref } from 'vue'
import InfoTip from '@/components/InfoTip.vue'
import {
  FORM_ERROR_METADATA,
  MAX_SNAPSHOTS_PER_SESSION,
  type ExerciseMetricDisplayConfig,
} from '@/vision'
import type {
  CoachingToastItem,
  LiveTelemetrySnapshot,
  PoseEngineStatus,
  VideoSourceMode,
} from '@/vision/poseRunner'

defineProps<{
  sourceMode: VideoSourceMode
  telemetry: LiveTelemetrySnapshot
  engineStatus: PoseEngineStatus
  engineStatusText: string
  sourceError: string | null
  activeBannerToast: CoachingToastItem | null
  activeMetricsDisplay: ExerciseMetricDisplayConfig
  tertiaryFormattedValue: string
  formattedElapsed: string
  recordingSizeLabel: string
  hasActiveError: boolean
  canControlPlayback: boolean
  isCameraMode: boolean
  isCameraPreview: boolean
  isCameraRecording: boolean
  isCameraCompleted: boolean
  isPaused: boolean
  isEnded: boolean
}>()

const emit = defineEmits<{
  'toggle-playback': []
  'switch-sandbox-preset': []
  'trigger-local-video-picker': []
}>()

const videoRef = ref<HTMLVideoElement | null>(null)
const overlayCanvasRef = ref<HTMLCanvasElement | null>(null)

function handleTogglePlayback(): void {
  emit('toggle-playback')
}

function switchToSandboxPreset(): void {
  emit('switch-sandbox-preset')
}

function triggerLocalVideoPicker(): void {
  emit('trigger-local-video-picker')
}

defineExpose({
  getVideoElement: () => videoRef.value,
  getOverlayCanvasElement: () => overlayCanvasRef.value,
})
</script>

<template>
  <div class="space-y-3.5 xl:col-span-8">
    <!-- Video + Full-Size Transparent Canvas Overlay + Demo Transport Bar -->
    <div
      class="stagger-card overflow-hidden rounded-xl border bg-[#060708] shadow-linear-elevated transition-colors"
      :style="{ '--stagger-index': 1 }"
      :class="hasActiveError ? 'border-athletic-crimson/65' : 'border-tint/[0.08]'"
    >
      <div
        data-tour="trainer-stage"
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
            class="inline-flex items-center gap-1.5 rounded-md border border-tint/[0.1] bg-linear-canvas/85 px-2.5 py-1 text-[11px] font-medium text-linear-ink backdrop-blur-md"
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
            class="rounded-md border border-tint/[0.1] bg-linear-canvas/85 px-2.5 py-1 font-mono text-[11px] tabular-nums text-linear-muted backdrop-blur-md"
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
      <slot name="transport" />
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
        class="mt-3 rounded-lg border border-dashed border-tint/[0.09] bg-linear-canvas/50 px-4 py-5 text-center text-xs text-linear-subtle"
      >
        当前浏览器不支持录像，已仅保留动作指标与异常抓拍，仍可继续归档复盘。
      </p>
    </div>

    <!-- Live Biomechanics Metrics Row (Registry-Driven) -->
    <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
      <div class="linear-card stagger-card rounded-xl px-4 py-3" :style="{ '--stagger-index': 3 }">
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

      <div class="linear-card stagger-card rounded-xl px-4 py-3" :style="{ '--stagger-index': 4 }">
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

      <div class="linear-card stagger-card rounded-xl px-4 py-3" :style="{ '--stagger-index': 5 }">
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
    <div class="linear-card stagger-card rounded-xl p-4" :style="{ '--stagger-index': 8 }">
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
        class="mt-3 rounded-lg border border-dashed border-tint/[0.08] bg-linear-canvas/50 px-4 py-5 text-center text-xs text-linear-subtle"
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
</template>
