<script setup lang="ts">
import type { WorkoutFlowPhase, WorkoutFlowStep } from '@/vision/workoutFlowMachine'

defineProps<{
  planTitle: string
  currentStep: WorkoutFlowStep | null
  nextStep: WorkoutFlowStep | null
  currentTargetReps?: number | null
  nextTargetReps?: number | null
  phase: WorkoutFlowPhase
  progressPercent: number
  completedSets: number
  totalSets: number
}>()

const emit = defineEmits<{
  'finish-early': []
  exit: []
}>()
</script>

<template>
  <section
    class="linear-card stagger-card space-y-3 rounded-xl px-4 py-3.5"
    :style="{ '--stagger-index': 0 }"
    aria-label="连贯训练流进度"
  >
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex min-w-0 flex-wrap items-center gap-2">
        <h2 class="truncate text-[15px] font-semibold tracking-[-0.015em] text-linear-ink">
          {{ planTitle }}
        </h2>
        <span
          class="rounded-md border border-linear-accent/40 bg-linear-accent/[0.12] px-2 py-0.5 text-[11px] font-medium text-indigo-200"
        >
          连贯课表模式
        </span>
        <span
          v-if="phase === 'resting'"
          class="rounded-md border border-athletic-amber/40 bg-athletic-amber/[0.1] px-2 py-0.5 text-[11px] font-medium text-amber-200"
        >
          组间休息中
        </span>
        <span
          v-else
          class="rounded-md border border-tint/[0.08] bg-tint/[0.03] px-2 py-0.5 font-mono text-[11px] tabular-nums text-linear-muted"
        >
          已完成 {{ completedSets }} / {{ totalSets }} 组
        </span>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          class="linear-btn-ghost rounded-lg px-3 py-1.5 text-xs font-medium"
          @click="emit('finish-early')"
        >
          提前结算战报
        </button>
        <button
          type="button"
          class="linear-btn-ghost rounded-lg border-athletic-crimson/35 px-3 py-1.5 text-xs font-medium text-rose-200"
          @click="emit('exit')"
        >
          退出课表模式
        </button>
      </div>
    </div>

    <div class="space-y-2">
      <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span v-if="currentStep" class="font-medium text-linear-ink">
          动作 {{ currentStep.exerciseIndex }}/{{ currentStep.totalExercises }} · 第
          {{ currentStep.setNumber }}/{{ currentStep.totalSets }} 组
        </span>
        <span v-else class="font-medium text-linear-ink">整节课已结束</span>
        <span class="font-mono tabular-nums text-linear-muted">{{ progressPercent }}%</span>
      </div>

      <div
        class="h-2 overflow-hidden rounded-full bg-tint/[0.08]"
        role="progressbar"
        aria-label="整节训练进度"
        :aria-valuenow="progressPercent"
        aria-valuemin="0"
        aria-valuemax="100"
      >
        <div
          class="h-full rounded-full bg-linear-accent-soft transition-all duration-300"
          :style="{ width: `${progressPercent}%` }"
        />
      </div>

      <div class="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div v-if="currentStep" class="flex flex-wrap items-center gap-1.5">
          <span
            class="rounded-md border border-linear-accent/40 bg-linear-accent/[0.12] px-2 py-0.5 font-medium text-indigo-200"
          >
            {{ currentStep.exerciseName }}
          </span>
          <span
            class="rounded-md border px-2 py-0.5 font-medium"
            :class="
              currentStep.visionSupported
                ? 'border-athletic-emerald/35 bg-athletic-emerald/[0.08] text-emerald-200'
                : 'border-athletic-amber/35 bg-athletic-amber/[0.08] text-amber-200'
            "
          >
            {{ currentStep.visionSupported ? '视觉纠偏组' : '辅助动作组' }}
          </span>
          <span class="font-mono tabular-nums text-linear-subtle">
            目标 {{ currentTargetReps ?? currentStep.targetReps }} 次
          </span>
        </div>
        <span v-else class="text-linear-subtle">可查看整课战报或返回状态总览</span>

        <span class="text-linear-muted">
          <template v-if="nextStep">
            下一组预告：{{ nextStep.exerciseName }} · 第 {{ nextStep.setNumber }}/{{
              nextStep.totalSets
            }}
            组 · 目标 {{ nextTargetReps ?? nextStep.targetReps }} 次
          </template>
          <template v-else>当前已是最后一组</template>
        </span>
      </div>
    </div>
  </section>
</template>
