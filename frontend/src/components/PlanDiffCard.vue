<script setup lang="ts">
import { computed } from 'vue'
import {
  formatConstraintLabel,
  formatExercisePrescription,
  formatFallbackReason,
  formatSignedDelta,
  getDiffChangeMeta,
} from '@/components/dashboardFormatters'
import type { PlanAdaptResponse } from '@/services/types'

const props = withDefaults(
  defineProps<{
    proposal: PlanAdaptResponse
    isAdopting: boolean
    isDiscarding: boolean
    /** 当上方推理流组件已展示完整来源与推理依据时置为 true，避免重复平铺同一内容 */
    hideReasoningBanner?: boolean
  }>(),
  {
    hideReasoningBanner: false,
  },
)

const emit = defineEmits<{
  adopt: []
  discard: []
}>()

const fallbackNotice = computed(() => formatFallbackReason(props.proposal.fallback_reason))

const durationDeltaText = computed(() =>
  formatSignedDelta(props.proposal.duration_delta_min, ' 分钟'),
)

const volumeDeltaText = computed(() => formatSignedDelta(props.proposal.volume_delta_pct, '%'))
</script>

<template>
  <section
    class="overflow-hidden rounded-xl border border-linear-accent/35 bg-linear-panel shadow-linear-elevated transition-all"
    aria-label="自适应课表变更对比卡片"
  >
    <!-- Top Banner: Reasoning Tags & Orchestration Source -->
    <div
      v-if="!props.hideReasoningBanner"
      class="border-b border-tint/[0.06] bg-linear-canvas/80 px-4 py-3.5"
    >
      <div class="flex flex-wrap items-center justify-between gap-2.5">
        <div class="flex flex-wrap items-center gap-2">
          <span
            class="rounded-md border px-2 py-0.5 text-[11px] font-medium"
            :class="
              proposal.is_fallback
                ? 'border-athletic-amber/35 bg-athletic-amber/[0.09] text-amber-200'
                : 'border-linear-accent/45 bg-linear-accent/[0.14] text-indigo-200'
            "
          >
            {{ proposal.is_fallback ? '规则引擎兜底' : '智能编排' }}
          </span>
          <span
            v-if="proposal.guardrail_triggered"
            class="rounded-md border border-athletic-crimson/40 bg-athletic-crimson/[0.1] px-2 py-0.5 text-[11px] font-medium text-rose-200"
          >
            安全护栏已介入修正
          </span>
          <span class="font-mono text-[11px] text-linear-subtle">
            #{{ proposal.revision_id }} · {{ proposal.latency_ms }} ms
          </span>
        </div>

        <div class="flex flex-wrap items-center gap-1.5">
          <span
            v-for="constraint in proposal.constraints"
            :key="constraint"
            class="rounded border border-tint/[0.07] bg-tint/[0.03] px-2 py-0.5 text-[11px] text-linear-muted"
          >
            {{ formatConstraintLabel(constraint) }}
          </span>
        </div>
      </div>

      <!-- Prominent Reasoning Tags -->
      <div class="mt-2.5 flex flex-wrap items-center gap-1.5">
        <span class="text-[10px] font-medium text-linear-subtle">
          推理依据
        </span>
        <span
          v-for="tag in proposal.reasoning_tags"
          :key="tag"
          class="rounded-md border border-linear-accent/35 bg-linear-accent/[0.1] px-2 py-0.5 text-[11px] font-medium text-indigo-100"
        >
          {{ tag }}
        </span>
      </div>

      <!-- Fallback Notice -->
      <div
        v-if="proposal.is_fallback"
        class="mt-2.5 rounded-lg border border-athletic-amber/30 bg-athletic-amber/[0.07] px-3 py-2 text-xs text-amber-100/90"
      >
        <span class="font-medium text-amber-200">降级提示：</span>
        {{ fallbackNotice }}
      </div>

      <!-- Guardrail Notes -->
      <div
        v-if="proposal.guardrail_triggered && proposal.guardrail_notes.length > 0"
        class="mt-2 rounded-lg border border-athletic-crimson/35 bg-athletic-crimson/[0.07] px-3 py-2 text-xs text-rose-100/90"
      >
        <p class="font-medium text-rose-200">确定性安全护栏说明：</p>
        <ul class="mt-1 list-inside list-disc space-y-0.5">
          <li v-for="note in proposal.guardrail_notes" :key="note">{{ note }}</li>
        </ul>
      </div>

      <p class="mt-2.5 text-xs leading-relaxed text-linear-muted">
        {{ proposal.explanation }}
      </p>
    </div>

    <!-- Summary Metrics Comparison Strip -->
    <div
      class="grid grid-cols-1 gap-2.5 border-b border-tint/[0.06] bg-tint/[0.015] px-4 py-3 sm:grid-cols-3"
    >
      <div class="linear-subcard rounded-lg px-3 py-2.5">
        <p class="text-[11px] text-linear-subtle">预计总时长对比</p>
        <div class="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
          <span class="text-xs text-linear-subtle line-through">
            {{ proposal.before_plan.estimated_duration_min }}m
          </span>
          <span class="text-linear-subtle">→</span>
          <span class="text-sm font-semibold text-emerald-300">
            {{ proposal.after_plan.estimated_duration_min }} 分钟
          </span>
          <span class="ml-auto text-[11px] text-linear-accent-soft">{{ durationDeltaText }}</span>
        </div>
      </div>

      <div class="linear-subcard rounded-lg px-3 py-2.5">
        <p class="text-[11px] text-linear-subtle">总训练容量对比</p>
        <div class="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
          <span class="text-xs text-linear-subtle line-through">
            {{ proposal.before_plan.total_volume_score.toFixed(1) }}
          </span>
          <span class="text-linear-subtle">→</span>
          <span class="text-sm font-semibold text-linear-ink">
            {{ proposal.after_plan.total_volume_score.toFixed(1) }}
          </span>
          <span class="ml-auto text-[11px] text-amber-300">{{ volumeDeltaText }}</span>
        </div>
      </div>

      <div class="linear-subcard rounded-lg px-3 py-2.5">
        <p class="text-[11px] text-linear-subtle">决策时生理快照</p>
        <div class="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
          <span class="font-mono font-medium tabular-nums text-linear-ink">
            准备度 {{ proposal.physiological_snapshot.readiness_score.toFixed(1) }}
          </span>
          <span
            v-for="rm in proposal.physiological_snapshot.red_muscles"
            :key="rm.muscle_key"
            class="rounded border border-athletic-crimson/35 bg-athletic-crimson/[0.1] px-1.5 py-0.5 font-mono text-[10px] text-rose-200"
          >
            {{ rm.display_name }} {{ Math.round(rm.fatigue_score) }}
          </span>
          <span
            v-if="proposal.physiological_snapshot.red_muscles.length === 0"
            class="rounded border border-athletic-emerald/30 bg-athletic-emerald/[0.08] px-1.5 py-0.5 text-[10px] text-emerald-200"
          >
            无红区肌群
          </span>
        </div>
      </div>
    </div>

    <!-- Per-Exercise Diff List -->
    <div class="space-y-2 p-4">
      <div class="flex items-center justify-between text-xs text-linear-subtle">
        <span>
          原方案：<strong class="font-medium text-linear-muted">{{ proposal.before_plan.title }}</strong>
        </span>
        <span>
          新方案：<strong class="font-medium text-emerald-300">{{ proposal.after_plan.title }}</strong>
        </span>
      </div>

      <div
        v-for="(item, idx) in proposal.diff_items"
        :key="`${item.change_type}-${idx}`"
        class="rounded-lg border p-3 transition-colors"
        :class="getDiffChangeMeta(item.change_type).borderClass"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <span
              class="rounded border px-1.5 py-0.5 text-[10px] font-medium"
              :class="getDiffChangeMeta(item.change_type).badgeClass"
            >
              {{ getDiffChangeMeta(item.change_type).label }}
            </span>
            <span
              class="rounded border border-tint/[0.06] bg-linear-canvas px-1.5 py-0.5 font-mono text-[10px] text-linear-accent-soft"
            >
              {{ item.reason_tag }}
            </span>
          </div>

          <div class="flex items-center gap-2 font-mono text-[11px] tabular-nums text-linear-muted">
            <span v-if="item.sets_delta !== 0">
              组数 {{ formatSignedDelta(item.sets_delta, '') }}
            </span>
            <span v-if="item.reps_delta !== 0">
              次数 {{ formatSignedDelta(item.reps_delta, '') }}
            </span>
            <span v-if="item.duration_delta_min !== 0">
              时长 {{ formatSignedDelta(item.duration_delta_min, 'm') }}
            </span>
          </div>
        </div>

        <div class="mt-2.5 grid grid-cols-1 gap-2 md:grid-cols-2">
          <!-- Original Exercise -->
          <div
            v-if="item.before_exercise"
            class="rounded-md border border-tint/[0.06] bg-linear-canvas/70 px-3 py-2"
            :class="
              item.change_type === 'removed' || item.change_type === 'replaced'
                ? 'opacity-60'
                : ''
            "
          >
            <p class="text-[10px] font-medium text-linear-subtle">原动作</p>
            <p
              class="mt-0.5 text-[13px] font-medium"
              :class="
                item.change_type === 'removed' || item.change_type === 'replaced'
                  ? 'text-linear-muted line-through'
                  : 'text-linear-ink'
              "
            >
              {{ item.before_exercise.name }}
            </p>
            <p
              class="mt-0.5 font-mono text-[11px]"
              :class="
                item.change_type === 'removed' || item.change_type === 'replaced'
                  ? 'text-linear-subtle line-through'
                  : 'text-linear-muted'
              "
            >
              {{ formatExercisePrescription(item.before_exercise) }} ·
              {{ item.before_exercise.estimated_min }} 分钟
            </p>
          </div>
          <div
            v-else
            class="flex items-center rounded-md border border-dashed border-tint/[0.08] bg-linear-canvas/35 px-3 py-2 text-xs text-linear-subtle"
          >
            原计划无此动作（本次新增）
          </div>

          <!-- New / Replacement Exercise -->
          <div
            v-if="item.after_exercise"
            class="rounded-md border px-3 py-2"
            :class="
              item.change_type === 'kept'
                ? 'border-tint/[0.06] bg-linear-surface'
                : 'border-athletic-emerald/30 bg-athletic-emerald/[0.06]'
            "
          >
            <p class="text-[10px] font-medium text-emerald-300">
              {{ item.change_type === 'kept' ? '保留执行' : '调整后动作' }}
            </p>
            <div class="mt-0.5 flex items-center gap-2">
              <p class="text-[13px] font-medium text-linear-ink">
                {{ item.after_exercise.name }}
              </p>
              <span
                v-if="item.after_exercise.vision_supported"
                class="rounded border border-linear-accent/40 bg-linear-accent/15 px-1.5 py-0.5 text-[10px] text-indigo-200"
              >
                视觉纠偏支持
              </span>
            </div>
            <p class="mt-0.5 font-mono text-[11px] text-emerald-300">
              {{ formatExercisePrescription(item.after_exercise) }} ·
              {{ item.after_exercise.estimated_min }} 分钟
            </p>
          </div>
          <div
            v-else
            class="flex items-center rounded-md border border-dashed border-athletic-crimson/30 bg-athletic-crimson/[0.04] px-3 py-2 text-xs text-rose-200/80"
          >
            已安全移除该动作
          </div>
        </div>

        <p class="mt-2 text-xs text-linear-muted">
          {{ item.reason_detail }}
        </p>
      </div>
    </div>

    <!-- Action Bar -->
    <div
      class="flex flex-wrap items-center justify-between gap-3 border-t border-tint/[0.06] bg-linear-canvas/80 px-4 py-3"
    >
      <p class="text-xs text-linear-subtle">
        确认采纳后实时更新今日与周课表，并写入审计日志。
      </p>
      <div class="flex items-center gap-2">
        <button
          type="button"
          :disabled="isAdopting || isDiscarding"
          class="linear-btn-ghost rounded-lg px-3.5 py-1.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-45"
          @click="emit('discard')"
        >
          {{ isDiscarding ? '放弃中...' : '放弃并重置' }}
        </button>
        <button
          type="button"
          :disabled="isAdopting || isDiscarding"
          class="linear-btn-primary rounded-lg px-4 py-1.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-45"
          @click="emit('adopt')"
        >
          {{ isAdopting ? '采纳应用中...' : '确认采纳此方案' }}
        </button>
      </div>
    </div>
  </section>
</template>
