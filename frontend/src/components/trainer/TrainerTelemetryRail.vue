<script setup lang="ts">
import { computed } from 'vue'
import InfoTip from '@/components/InfoTip.vue'
import TrainerAngleScope from '@/components/trainer/TrainerAngleScope.vue'
import {
  FORM_ERROR_METADATA,
  MAX_SNAPSHOTS_PER_SESSION,
  type ExercisePhaseStepConfig,
  type RepCompletedEvent,
} from '@/vision'
import type { CoachingToastItem, LiveTelemetrySnapshot } from '@/vision/poseRunner'

const props = defineProps<{
  telemetry: LiveTelemetrySnapshot
  targetReps: number
  formattedElapsed: string
  hasActiveError: boolean
  activePhaseSteps: readonly ExercisePhaseStepConfig[]
  activePhaseLabel: string
  activePhaseIndex: number
  canArchiveSession: boolean
  isSubmitting: boolean
  archiveButtonLabel: string
  voiceMuted: boolean
  voiceSupported: boolean
  toastList: CoachingToastItem[]
  recentCompletedReps: RepCompletedEvent[]
}>()

const emit = defineEmits<{
  'finish-set': []
  'toggle-voice': []
}>()

const ringRadius = 64
const ringCircumference = 2 * Math.PI * ringRadius
const ringDashOffset = computed(() => {
  const ratio = Math.min(1, props.telemetry.repCount / Math.max(1, props.targetReps))
  return ringCircumference * (1 - ratio)
})

function handleFinishAndGenerateDiagnosis(): void {
  emit('finish-set')
}

function handleToggleVoice(): void {
  emit('toggle-voice')
}
</script>

<template>
  <aside class="flex flex-col gap-3.5 xl:col-span-4">
    <!-- Large Rep Counter Ring Card -->
    <div class="linear-card stagger-card rounded-xl p-4" :style="{ '--stagger-index': 2 }">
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
              stroke="currentColor" class="text-tint/10"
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
            <span class="font-mono text-4xl font-semibold tabular-nums text-linear-ink">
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
                  ? 'border-athletic-emerald/25 bg-linear-panel text-emerald-300'
                  : 'border-tint/[0.06] bg-linear-panel text-linear-subtle'
            "
          >
            <p class="text-[11px] font-medium">{{ step.subLabel }}</p>
          </div>
        </div>
      </div>

      <!-- Optional Post-Set Subjective Fatigue RPE (1-10) Control (FR-08) -->
      <slot name="rpe" />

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

    <!-- 实时关节角度示波器（Canvas + rAF，位于遥测侧栏内不遮挡骨骼画面） -->
    <div class="stagger-card" :style="{ '--stagger-index': 6 }">
      <TrainerAngleScope :telemetry="telemetry" />
    </div>

    <!-- Voice Coaching Switch Card (FR-07) -->
    <div
      class="linear-card stagger-card flex items-center justify-between gap-3 rounded-xl px-4 py-3"
      :style="{ '--stagger-index': 7 }"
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
            : 'border-tint/[0.08] bg-tint/[0.03] text-linear-muted hover:text-linear-ink'
        "
        @click="handleToggleVoice"
      >
        {{ voiceMuted ? '已静音' : '语音开启' }}
      </button>
    </div>

    <!-- Scrolling Coaching Cues & Per-Rep Log -->
    <div
      class="linear-card stagger-card flex flex-1 flex-col rounded-xl p-4"
      :style="{ '--stagger-index': 9 }"
    >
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
          class="rounded-lg border border-dashed border-tint/[0.08] bg-linear-canvas/45 px-3 py-6 text-center text-xs text-linear-subtle"
        >
          姿态识别运行中，完成动作或触发纠偏规则后将在此实时滚动记录。
        </div>
      </div>
    </div>
  </aside>
</template>
