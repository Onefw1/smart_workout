<script setup lang="ts">
import { computed } from 'vue'
import type { WorkoutFlowRecord, WorkoutFlowSummary } from '@/vision/workoutFlowMachine'

const props = defineProps<{
  summary: WorkoutFlowSummary
  records: readonly WorkoutFlowRecord[]
  planTitle: string
}>()

const emit = defineEmits<{
  'view-review': [sessionId: number]
  'back-dashboard': []
}>()

const archivedRecords = computed(() =>
  props.records.filter(
    (record): record is WorkoutFlowRecord & { sessionId: number } =>
      record.visionSupported && typeof record.sessionId === 'number',
  ),
)

const averageScoreText = computed(() =>
  props.summary.averageQualityScore === null
    ? '--'
    : props.summary.averageQualityScore.toFixed(1),
)

const progressPercent = computed(() => {
  if (props.summary.totalSets <= 0) return 0
  return Math.min(
    100,
    Math.round(
      ((props.summary.completedSets + props.summary.skippedSets) / props.summary.totalSets) * 100,
    ),
  )
})

const inflectionSummaryText = computed(() => {
  if (props.summary.visionSetsCompleted === 0) {
    return '本节未包含视觉纠偏组，暂无质量评分与力竭拐点数据。'
  }
  if (props.summary.inflectionSetCount > 0) {
    return `本节共 ${props.summary.inflectionSetCount} 组检出力竭拐点，建议下一次训练适当延长同动作组间休息或下调负荷。`
  }
  return '本节未检出力竭拐点，动作质量整体保持稳定。'
})
</script>

<template>
  <div
    class="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/55 px-4 py-6 backdrop-blur-sm"
    role="dialog"
    aria-modal="true"
    aria-label="整节训练战报"
  >
    <section
      class="linear-card max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl p-5 shadow-linear-elevated"
      @click.stop
    >
      <header class="flex flex-wrap items-start justify-between gap-3 border-b border-tint/[0.07] pb-3.5">
        <div class="min-w-0">
          <h2 class="text-lg font-semibold tracking-[-0.015em] text-linear-ink">整节训练战报</h2>
          <p class="mt-1 truncate text-xs text-linear-muted">{{ planTitle }}</p>
        </div>
        <span
          class="rounded-md border border-linear-accent/40 bg-linear-accent/[0.12] px-2.5 py-1 font-mono text-xs font-medium tabular-nums text-indigo-200"
        >
          总用时 {{ summary.formattedElapsed }}
        </span>
      </header>

      <div class="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div class="linear-subcard rounded-xl px-3.5 py-3">
          <p class="text-[11px] text-linear-subtle">完成进度</p>
          <p class="mt-1 font-mono text-xl font-semibold tabular-nums text-linear-ink">
            {{ summary.completedSets }} / {{ summary.totalSets }} 组
          </p>
          <div class="mt-2 h-1.5 overflow-hidden rounded-full bg-tint/[0.08]">
            <div
              class="h-full rounded-full bg-linear-accent-soft transition-all"
              :style="{ width: `${progressPercent}%` }"
            />
          </div>
          <p class="mt-1.5 text-[11px] text-linear-subtle">
            跳过 {{ summary.skippedSets }} 组 · 未完成 {{ summary.pendingSets }} 组
          </p>
        </div>

        <div class="linear-subcard rounded-xl px-3.5 py-3">
          <p class="text-[11px] text-linear-subtle">总有效次数</p>
          <p class="mt-1 font-mono text-xl font-semibold tabular-nums text-emerald-300">
            {{ summary.totalValidReps }}
          </p>
          <p class="mt-1.5 text-[11px] text-linear-subtle">仅统计视觉组有效次数</p>
        </div>

        <div class="linear-subcard rounded-xl px-3.5 py-3">
          <p class="text-[11px] text-linear-subtle">视觉组平均分</p>
          <p class="mt-1 font-mono text-xl font-semibold tabular-nums text-linear-ink">
            {{ averageScoreText }}
          </p>
          <p class="mt-1.5 text-[11px] text-linear-subtle">
            已完成 {{ summary.visionSetsCompleted }} 个视觉组
          </p>
        </div>

        <div class="linear-subcard rounded-xl px-3.5 py-3">
          <p class="text-[11px] text-linear-subtle">力竭预警</p>
          <p
            class="mt-1 font-mono text-xl font-semibold tabular-nums"
            :class="summary.inflectionSetCount > 0 ? 'text-rose-300' : 'text-emerald-300'"
          >
            {{ summary.inflectionSetCount }} 组
          </p>
          <p class="mt-1.5 text-[11px] text-linear-subtle">触发拐点的视觉组数量</p>
        </div>
      </div>

      <div
        class="mt-3.5 rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed"
        :class="
          summary.inflectionSetCount > 0
            ? 'border-athletic-amber/35 bg-athletic-amber/[0.08] text-amber-200'
            : 'border-athletic-emerald/30 bg-athletic-emerald/[0.06] text-emerald-200'
        "
      >
        {{ inflectionSummaryText }}
      </div>

      <div class="mt-4">
        <div class="flex items-center justify-between gap-2">
          <h3 class="text-[13px] font-semibold text-linear-ink">已归档视觉组</h3>
          <span class="font-mono text-[11px] tabular-nums text-linear-subtle">
            共 {{ archivedRecords.length }} 组
          </span>
        </div>

        <div
          v-if="archivedRecords.length === 0"
          class="mt-2.5 rounded-xl border border-dashed border-tint/[0.09] bg-linear-canvas/40 px-4 py-5 text-center text-xs text-linear-subtle"
        >
          本节暂无已归档的视觉训练组。
        </div>

        <ul v-else class="mt-2.5 space-y-2">
          <li
            v-for="record in archivedRecords"
            :key="record.stepId"
            class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-tint/[0.07] bg-linear-panel px-3.5 py-2.5"
          >
            <div class="min-w-0">
              <p class="text-xs font-medium text-linear-ink">
                {{ record.exerciseName }} · 第 {{ record.setNumber }}/{{ record.totalSets }} 组
                <span class="ml-1 font-mono text-[11px] text-linear-subtle">
                  #{{ record.sessionId }}
                </span>
              </p>
              <p class="mt-1 text-[11px] text-linear-muted">
                有效 {{ record.actualReps ?? 0 }} 次 · 均分
                {{ record.qualityScore !== null ? record.qualityScore.toFixed(1) : '--' }} ·
                <span :class="record.hasInflection ? 'text-rose-300' : 'text-emerald-300'">
                  {{
                    record.hasInflection
                      ? `力竭拐点（第 ${record.inflectionRepIndex ?? 1} 次）`
                      : '未触发力竭拐点'
                  }}
                </span>
              </p>
            </div>
            <button
              type="button"
              class="linear-btn-ghost shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium"
              @click="emit('view-review', record.sessionId)"
            >
              查看单组复盘
            </button>
          </li>
        </ul>
      </div>

      <footer class="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-tint/[0.07] pt-4">
        <button
          type="button"
          class="linear-btn-primary rounded-lg px-4 py-2 text-xs font-semibold"
          @click="emit('back-dashboard')"
        >
          返回状态总览
        </button>
      </footer>
    </section>
  </div>
</template>
