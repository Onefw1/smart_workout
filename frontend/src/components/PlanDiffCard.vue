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

const props = defineProps<{
  proposal: PlanAdaptResponse
  isAdopting: boolean
  isDiscarding: boolean
}>()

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
    class="overflow-hidden rounded-2xl border border-athletic-cyan/45 bg-obsidian-900/95 shadow-[0_0_32px_rgba(6,182,212,0.12)] transition-all"
    aria-label="自适应课表变更对比卡片"
  >
    <!-- Top Banner: Reasoning Tags & Orchestration Source -->
    <div class="border-b border-obsidian-700 bg-obsidian-950/80 px-5 py-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-2">
          <span
            class="rounded-full border px-2.5 py-0.5 text-[11px] font-semibold"
            :class="
              proposal.is_fallback
                ? 'border-athletic-amber/55 bg-athletic-amber/15 text-amber-200'
                : 'border-athletic-cyan/55 bg-athletic-cyan/15 text-cyan-200'
            "
          >
            {{ proposal.is_fallback ? '规则引擎兜底 · Rule Fallback' : 'AI 混合编排 · LLM' }}
          </span>
          <span
            v-if="proposal.guardrail_triggered"
            class="rounded-full border border-athletic-crimson/60 bg-athletic-crimson/20 px-2.5 py-0.5 text-[11px] font-semibold text-rose-100"
          >
            安全护栏已介入修正
          </span>
          <span class="font-mono text-[11px] text-slate-400">
            草案 #{{ proposal.revision_id }} · 耗时 {{ proposal.latency_ms }} ms
          </span>
        </div>

        <div class="flex flex-wrap items-center gap-1.5">
          <span
            v-for="constraint in proposal.constraints"
            :key="constraint"
            class="rounded-md border border-obsidian-700 bg-obsidian-850 px-2 py-0.5 text-[11px] text-slate-200"
          >
            {{ formatConstraintLabel(constraint) }}
          </span>
        </div>
      </div>

      <!-- Prominent Reasoning Tags -->
      <div class="mt-3 flex flex-wrap items-center gap-2">
        <span class="text-[11px] font-mono uppercase tracking-wider text-slate-400">
          推理依据：
        </span>
        <span
          v-for="tag in proposal.reasoning_tags"
          :key="tag"
          class="rounded-lg border border-athletic-sky/45 bg-athletic-sky/15 px-2.5 py-1 text-xs font-semibold text-sky-100"
        >
          {{ tag }}
        </span>
      </div>

      <!-- Fallback Notice -->
      <div
        v-if="proposal.is_fallback"
        class="mt-3 rounded-xl border border-athletic-amber/40 bg-athletic-amber/10 px-3.5 py-2 text-xs text-amber-100"
      >
        <span class="font-semibold">降级提示：</span>
        {{ fallbackNotice }}
      </div>

      <!-- Guardrail Notes -->
      <div
        v-if="proposal.guardrail_triggered && proposal.guardrail_notes.length > 0"
        class="mt-2.5 rounded-xl border border-athletic-crimson/45 bg-athletic-crimson/10 px-3.5 py-2 text-xs text-rose-100"
      >
        <p class="font-semibold">确定性安全护栏说明：</p>
        <ul class="mt-1 list-inside list-disc space-y-0.5">
          <li v-for="note in proposal.guardrail_notes" :key="note">{{ note }}</li>
        </ul>
      </div>

      <p class="mt-3 text-xs leading-relaxed text-slate-200">
        {{ proposal.explanation }}
      </p>
    </div>

    <!-- Summary Metrics Comparison Strip -->
    <div class="grid grid-cols-1 gap-3 border-b border-obsidian-700 bg-obsidian-850/70 px-5 py-3.5 sm:grid-cols-3">
      <div class="rounded-xl border border-obsidian-700/80 bg-obsidian-900 p-3">
        <p class="text-[11px] text-slate-400">预计总时长对比</p>
        <div class="mt-1 flex items-baseline gap-2 font-mono">
          <span class="text-xs text-slate-400 line-through">
            {{ proposal.before_plan.estimated_duration_min }}m
          </span>
          <span class="text-slate-500">→</span>
          <span class="text-base font-bold text-emerald-300">
            {{ proposal.after_plan.estimated_duration_min }} 分钟
          </span>
          <span class="ml-auto text-xs text-athletic-sky">{{ durationDeltaText }}</span>
        </div>
      </div>

      <div class="rounded-xl border border-obsidian-700/80 bg-obsidian-900 p-3">
        <p class="text-[11px] text-slate-400">总训练容量对比</p>
        <div class="mt-1 flex items-baseline gap-2 font-mono">
          <span class="text-xs text-slate-400 line-through">
            {{ proposal.before_plan.total_volume_score.toFixed(1) }}
          </span>
          <span class="text-slate-500">→</span>
          <span class="text-base font-bold text-athletic-sky">
            {{ proposal.after_plan.total_volume_score.toFixed(1) }}
          </span>
          <span class="ml-auto text-xs text-amber-300">{{ volumeDeltaText }}</span>
        </div>
      </div>

      <div class="rounded-xl border border-obsidian-700/80 bg-obsidian-900 p-3">
        <p class="text-[11px] text-slate-400">决策时生理快照</p>
        <div class="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
          <span class="font-mono font-semibold text-slate-100">
            准备度 {{ proposal.physiological_snapshot.readiness_score.toFixed(1) }}
          </span>
          <span
            v-for="rm in proposal.physiological_snapshot.red_muscles"
            :key="rm.muscle_key"
            class="rounded bg-athletic-crimson/20 px-1.5 py-0.5 font-mono text-[10px] text-rose-200"
          >
            红区 {{ rm.display_name }} {{ Math.round(rm.fatigue_score) }}
          </span>
          <span
            v-if="proposal.physiological_snapshot.red_muscles.length === 0"
            class="rounded bg-athletic-emerald/15 px-1.5 py-0.5 text-[10px] text-emerald-200"
          >
            无红区肌群
          </span>
        </div>
      </div>
    </div>

    <!-- Per-Exercise Diff List -->
    <div class="space-y-2.5 p-5">
      <div class="flex items-center justify-between text-xs text-slate-400">
        <span>
          原方案：<strong class="text-slate-300">{{ proposal.before_plan.title }}</strong>
        </span>
        <span>
          新方案：<strong class="text-emerald-300">{{ proposal.after_plan.title }}</strong>
        </span>
      </div>

      <div
        v-for="(item, idx) in proposal.diff_items"
        :key="`${item.change_type}-${idx}`"
        class="rounded-xl border p-3.5 transition-colors"
        :class="getDiffChangeMeta(item.change_type).borderClass"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <span
              class="rounded-md border px-2 py-0.5 text-[11px] font-semibold"
              :class="getDiffChangeMeta(item.change_type).badgeClass"
            >
              {{ getDiffChangeMeta(item.change_type).label }}
            </span>
            <span
              class="rounded-md bg-obsidian-950/75 px-2 py-0.5 font-mono text-[11px] text-sky-200"
            >
              {{ item.reason_tag }}
            </span>
          </div>

          <div class="flex items-center gap-2 font-mono text-[11px] text-slate-300">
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

        <div class="mt-2.5 grid grid-cols-1 gap-2.5 md:grid-cols-2">
          <!-- Original Exercise -->
          <div
            v-if="item.before_exercise"
            class="rounded-lg border border-obsidian-700/70 bg-obsidian-950/60 px-3 py-2"
            :class="
              item.change_type === 'removed' || item.change_type === 'replaced'
                ? 'opacity-65'
                : ''
            "
          >
            <p class="text-[10px] font-mono uppercase text-slate-500">原动作</p>
            <p
              class="mt-0.5 text-sm font-medium"
              :class="
                item.change_type === 'removed' || item.change_type === 'replaced'
                  ? 'text-slate-400 line-through'
                  : 'text-slate-200'
              "
            >
              {{ item.before_exercise.name }}
            </p>
            <p
              class="mt-0.5 font-mono text-xs"
              :class="
                item.change_type === 'removed' || item.change_type === 'replaced'
                  ? 'text-slate-500 line-through'
                  : 'text-slate-400'
              "
            >
              {{ formatExercisePrescription(item.before_exercise) }} ·
              {{ item.before_exercise.estimated_min }} 分钟
            </p>
          </div>
          <div
            v-else
            class="flex items-center rounded-lg border border-dashed border-obsidian-700/60 bg-obsidian-950/30 px-3 py-2 text-xs text-slate-500"
          >
            原计划无此动作（本次新增）
          </div>

          <!-- New / Replacement Exercise -->
          <div
            v-if="item.after_exercise"
            class="rounded-lg border px-3 py-2"
            :class="
              item.change_type === 'kept'
                ? 'border-obsidian-700/70 bg-obsidian-900'
                : 'border-athletic-emerald/45 bg-athletic-emerald/10'
            "
          >
            <p class="text-[10px] font-mono uppercase text-emerald-300/80">
              {{ item.change_type === 'kept' ? '保留执行' : '调整后动作' }}
            </p>
            <div class="mt-0.5 flex items-center gap-2">
              <p class="text-sm font-semibold text-slate-50">
                {{ item.after_exercise.name }}
              </p>
              <span
                v-if="item.after_exercise.vision_supported"
                class="rounded bg-athletic-cyan/20 px-1.5 py-0.5 text-[10px] text-cyan-200"
              >
                AI 纠偏支持
              </span>
            </div>
            <p class="mt-0.5 font-mono text-xs text-emerald-200">
              {{ formatExercisePrescription(item.after_exercise) }} ·
              {{ item.after_exercise.estimated_min }} 分钟
            </p>
          </div>
          <div
            v-else
            class="flex items-center rounded-lg border border-dashed border-athletic-crimson/35 bg-athletic-crimson/5 px-3 py-2 text-xs text-rose-200/80"
          >
            已安全移除该动作
          </div>
        </div>

        <p class="mt-2 text-xs text-slate-300">
          {{ item.reason_detail }}
        </p>
      </div>
    </div>

    <!-- Action Bar -->
    <div
      class="flex flex-wrap items-center justify-between gap-3 border-t border-obsidian-700 bg-obsidian-950/80 px-5 py-3.5"
    >
      <p class="text-xs text-slate-400">
        确认采纳后将实时更新今日/周训练课表，并自动写入不可篡改的智能调优审计日志。
      </p>
      <div class="flex items-center gap-2.5">
        <button
          type="button"
          :disabled="isAdopting || isDiscarding"
          class="rounded-xl border border-obsidian-700 bg-obsidian-800 px-4 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-slate-500 hover:bg-obsidian-700 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
          @click="emit('discard')"
        >
          {{ isDiscarding ? '放弃中...' : '放弃并重置' }}
        </button>
        <button
          type="button"
          :disabled="isAdopting || isDiscarding"
          class="rounded-xl border border-athletic-emerald/60 bg-athletic-emerald/20 px-5 py-2 text-xs font-semibold text-emerald-100 shadow-lg shadow-athletic-emerald/10 transition-colors hover:bg-athletic-emerald/30 disabled:cursor-not-allowed disabled:opacity-50"
          @click="emit('adopt')"
        >
          {{ isAdopting ? '采纳应用中...' : '确认采纳此方案' }}
        </button>
      </div>
    </div>
  </section>
</template>
