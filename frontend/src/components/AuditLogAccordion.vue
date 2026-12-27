<script setup lang="ts">
import { ref, watch } from 'vue'
import { formatAuditTimestamp } from '@/components/analyticsFormatters'
import {
  formatConstraintLabel,
  formatExercisePrescription,
  formatFallbackReason,
  formatSignedDelta,
  getDiffChangeMeta,
} from '@/components/dashboardFormatters'
import type { AuditLogItem } from '@/services/types'

const props = defineProps<{
  items: AuditLogItem[]
  total: number
}>()

const expandedIds = ref<Set<number>>(new Set())

function toggleExpanded(revisionId: number): void {
  const next = new Set(expandedIds.value)
  if (next.has(revisionId)) {
    next.delete(revisionId)
  } else {
    next.add(revisionId)
  }
  expandedIds.value = next
}

function isExpanded(revisionId: number): boolean {
  return expandedIds.value.has(revisionId)
}

watch(
  () => props.items,
  (nextItems) => {
    // Auto-collapse when switching persona/list; keep first entry easily expandable
    const validIds = new Set(nextItems.map((item) => item.revision_id))
    expandedIds.value = new Set([...expandedIds.value].filter((id) => validIds.has(id)))
  },
)
</script>

<template>
  <article class="linear-card rounded-xl p-4 lg:p-5">
    <div
      class="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-3.5"
    >
      <div>
        <p class="linear-kicker font-mono">Immutable Adaptation Audit Trail · FR-12</p>
        <h3 class="mt-0.5 text-[15px] font-semibold tracking-[-0.015em] text-linear-ink">
          智能调优审计日志时间线（按采纳时间倒序）
        </h3>
      </div>
      <span
        class="rounded-md border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 font-mono text-[11px] text-linear-muted"
      >
        共 {{ total }} 条已采纳记录
      </span>
    </div>

    <div
      v-if="items.length === 0"
      class="mt-4 rounded-lg border border-dashed border-white/[0.09] bg-linear-canvas/45 px-5 py-8 text-center text-xs text-linear-subtle"
    >
      暂无已采纳的课表调优审计记录。可在 Dashboard 点击状态胶囊并采纳调整方案后在此追溯。
    </div>

    <div
      v-else
      class="mt-4 divide-y divide-white/[0.06] overflow-hidden rounded-lg border border-white/[0.07] bg-linear-panel"
    >
      <div v-for="item in items" :key="item.revision_id" class="transition-colors">
        <!-- Collapsed Header Button (Linear Activity Row) -->
        <button
          type="button"
          class="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-white/[0.025]"
          :aria-expanded="isExpanded(item.revision_id)"
          @click="toggleExpanded(item.revision_id)"
        >
          <div class="min-w-0 space-y-1.5">
            <div class="flex flex-wrap items-center gap-2">
              <span class="font-mono text-xs font-semibold text-linear-ink">
                #{{ item.revision_id }}
              </span>
              <span class="font-mono text-[11px] tabular-nums text-linear-subtle">
                {{ formatAuditTimestamp(item.adopted_at) }}
              </span>
              <span
                class="rounded border border-white/[0.07] bg-white/[0.03] px-1.5 py-0.5 text-[11px] text-linear-muted"
              >
                课表日 {{ item.plan_date }}
              </span>
              <span
                class="rounded border px-1.5 py-0.5 text-[10px] font-medium"
                :class="
                  item.orchestration_source === 'llm'
                    ? 'border-linear-accent/40 bg-linear-accent/[0.12] text-indigo-200'
                    : 'border-athletic-amber/35 bg-athletic-amber/[0.09] text-amber-200'
                "
              >
                {{ item.orchestration_source === 'llm' ? 'LLM 编排' : '规则引擎兜底' }}
              </span>
              <span
                v-if="item.guardrail_triggered"
                class="rounded border border-athletic-crimson/40 bg-athletic-crimson/[0.1] px-1.5 py-0.5 text-[10px] font-medium text-rose-200"
              >
                安全护栏介入
              </span>
              <span
                class="rounded border border-athletic-emerald/30 bg-athletic-emerald/[0.08] px-1.5 py-0.5 text-[10px] font-medium text-emerald-200"
              >
                已采纳
              </span>
            </div>

            <!-- Triggered Constraint Tags -->
            <div class="flex flex-wrap items-center gap-1.5">
              <span
                v-for="constraint in item.constraints"
                :key="constraint"
                class="rounded border border-white/[0.07] bg-linear-canvas px-2 py-0.5 text-[11px] text-linear-muted"
              >
                {{ formatConstraintLabel(constraint) }}
              </span>
              <span v-if="item.custom_note" class="text-[11px] text-linear-subtle">
                · 备注：{{ item.custom_note }}
              </span>
            </div>
          </div>

          <div class="flex shrink-0 items-center gap-3.5">
            <div class="text-right font-mono text-xs tabular-nums">
              <p class="text-linear-ink">
                时长 {{ formatSignedDelta(item.duration_delta_min, 'm') }}
              </p>
              <p class="text-[11px] text-linear-subtle">
                容量 {{ formatSignedDelta(item.volume_delta_pct, '%') }}
              </p>
            </div>
            <span
              class="inline-flex h-6 w-6 items-center justify-center rounded-md border border-white/[0.08] bg-white/[0.03] text-xs text-linear-muted transition-transform"
              :class="isExpanded(item.revision_id) ? 'rotate-180' : ''"
            >
              ▾
            </span>
          </div>
        </button>

        <!-- Expanded Full Snapshot & Diff Body -->
        <div
          v-if="isExpanded(item.revision_id)"
          class="space-y-3.5 border-t border-white/[0.06] bg-linear-canvas/65 px-4 py-4"
        >
          <!-- Explanation & Reasoning Tags -->
          <div class="space-y-2">
            <p class="text-xs leading-relaxed text-linear-muted">{{ item.explanation }}</p>
            <div class="flex flex-wrap gap-1.5">
              <span
                v-for="tag in item.reasoning_tags"
                :key="tag"
                class="rounded-md border border-linear-accent/35 bg-linear-accent/[0.1] px-2 py-0.5 text-[11px] font-medium text-indigo-100"
              >
                {{ tag }}
              </span>
            </div>
            <p
              v-if="item.is_fallback"
              class="rounded-lg border border-athletic-amber/30 bg-athletic-amber/[0.07] px-3 py-2 text-[11px] text-amber-100/90"
            >
              降级溯源：{{ formatFallbackReason(item.fallback_reason) }}
            </p>
            <div
              v-if="item.guardrail_notes.length > 0"
              class="rounded-lg border border-athletic-crimson/35 bg-athletic-crimson/[0.07] px-3 py-2 text-[11px] text-rose-100/90"
            >
              <span class="font-medium text-rose-200">护栏拦截记录：</span>
              {{ item.guardrail_notes.join('；') }}
            </div>
          </div>

          <!-- Physiological Context Snapshot -->
          <div class="linear-subcard rounded-lg p-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="text-xs font-medium text-linear-ink">调整时刻生理上下文快照</span>
              <span class="font-mono text-xs tabular-nums text-linear-muted">
                综合准备度
                <strong
                  class="ml-1"
                  :class="
                    item.physiological_snapshot.readiness_score < 50
                      ? 'text-rose-300'
                      : item.physiological_snapshot.readiness_score < 75
                        ? 'text-amber-300'
                        : 'text-emerald-300'
                  "
                >
                  {{ item.physiological_snapshot.readiness_score.toFixed(1) }}
                </strong>
                分
              </span>
            </div>

            <div class="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
              <span class="text-linear-subtle">红区肌群：</span>
              <template v-if="item.physiological_snapshot.red_muscles.length > 0">
                <span
                  v-for="rm in item.physiological_snapshot.red_muscles"
                  :key="rm.muscle_key"
                  class="rounded border border-athletic-crimson/35 bg-athletic-crimson/[0.1] px-2 py-0.5 font-mono text-rose-200"
                >
                  {{ rm.display_name }} {{ rm.fatigue_score.toFixed(1) }}
                </span>
              </template>
              <span v-else class="text-emerald-300">无红区肌群</span>
            </div>
          </div>

          <!-- Before vs After Plan Comparison -->
          <div class="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <div class="linear-subcard rounded-lg p-3">
              <div class="flex items-center justify-between text-xs">
                <span class="font-medium text-linear-muted">
                  调整前 · {{ item.before_plan.title }}
                </span>
                <span class="font-mono tabular-nums text-linear-subtle">
                  {{ item.before_plan.estimated_duration_min }}m · 容量
                  {{ item.before_plan.total_volume_score.toFixed(1) }}
                </span>
              </div>
              <ul class="mt-2 space-y-1 text-xs text-linear-muted">
                <li
                  v-for="ex in item.before_plan.exercises"
                  :key="ex.exercise_code"
                  class="flex items-center justify-between rounded border border-white/[0.04] bg-linear-canvas/70 px-2.5 py-1.5"
                >
                  <span>{{ ex.name }}</span>
                  <span class="font-mono text-[11px] text-linear-subtle">
                    {{ formatExercisePrescription(ex) }}
                  </span>
                </li>
              </ul>
            </div>

            <div class="rounded-lg border border-linear-accent/35 bg-linear-surface p-3">
              <div class="flex items-center justify-between text-xs">
                <span class="font-medium text-indigo-200">
                  调整后 · {{ item.after_plan.title }}
                </span>
                <span class="font-mono tabular-nums text-linear-accent-soft">
                  {{ item.after_plan.estimated_duration_min }}m · 容量
                  {{ item.after_plan.total_volume_score.toFixed(1) }}
                </span>
              </div>
              <ul class="mt-2 space-y-1 text-xs text-linear-ink">
                <li
                  v-for="ex in item.after_plan.exercises"
                  :key="ex.exercise_code"
                  class="flex items-center justify-between rounded border border-white/[0.05] bg-linear-canvas/70 px-2.5 py-1.5"
                >
                  <span>{{ ex.name }}</span>
                  <span class="font-mono text-[11px] text-emerald-300">
                    {{ formatExercisePrescription(ex) }}
                  </span>
                </li>
              </ul>
            </div>
          </div>

          <!-- Itemized Diff List -->
          <div v-if="item.diff_items.length > 0" class="space-y-2">
            <p class="linear-kicker font-mono">逐项变更 Diff 明细</p>
            <div
              v-for="(diff, idx) in item.diff_items"
              :key="idx"
              class="rounded-lg border px-3 py-2 text-xs"
              :class="getDiffChangeMeta(diff.change_type).borderClass"
            >
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex flex-wrap items-center gap-2">
                  <span
                    class="rounded border px-1.5 py-0.5 text-[10px] font-medium"
                    :class="getDiffChangeMeta(diff.change_type).badgeClass"
                  >
                    {{ getDiffChangeMeta(diff.change_type).label }}
                  </span>
                  <span
                    v-if="diff.before_exercise"
                    :class="
                      diff.change_type === 'removed' || diff.change_type === 'replaced'
                        ? 'text-linear-subtle line-through'
                        : 'text-linear-muted'
                    "
                  >
                    {{ diff.before_exercise.name }}
                  </span>
                  <span
                    v-if="
                      diff.before_exercise && diff.after_exercise && diff.change_type === 'replaced'
                    "
                    class="text-linear-subtle"
                  >
                    →
                  </span>
                  <span
                    v-if="diff.after_exercise && diff.change_type !== 'kept'"
                    class="font-medium text-linear-ink"
                  >
                    {{ diff.after_exercise.name }} ({{
                      formatExercisePrescription(diff.after_exercise)
                    }})
                  </span>
                </div>
                <span class="font-mono text-[11px] text-linear-accent-soft">
                  {{ diff.reason_tag }}
                </span>
              </div>
              <p class="mt-1 text-[11px] text-linear-muted">{{ diff.reason_detail }}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  </article>
</template>
