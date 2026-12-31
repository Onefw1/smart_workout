<script setup lang="ts">
import { computed } from 'vue'
import {
  computeReadinessRingOffset,
  computeWeeklyVolumeSummary,
  getReadinessVisualMeta,
} from '@/components/dashboardFormatters'
import { useCountUp } from '@/composables/useCountUp'
import type { DashboardOverviewResponse, WeeklyPlanResponse } from '@/services/types'

const props = defineProps<{
  overview: DashboardOverviewResponse
  weeklyPlan: WeeklyPlanResponse | null
}>()

const RING_RADIUS = 44

const ringGeometry = computed(() =>
  computeReadinessRingOffset(props.overview.readiness_score, RING_RADIUS),
)

const readinessMeta = computed(() => getReadinessVisualMeta(props.overview.readiness_level))

const volumeSummary = computed(() =>
  computeWeeklyVolumeSummary(props.weeklyPlan, props.overview.load_72h_summary),
)

const primaryAlert = computed(() => props.overview.active_risk_alerts[0] ?? null)

const animatedReadinessScore = useCountUp(() => props.overview.readiness_score)
const animatedWeeklyTotalVolume = useCountUp(() => volumeSummary.value.weeklyTotalVolume)
const animatedCompletedVolume = useCountUp(() => volumeSummary.value.completedVolume)
const animatedLoad72hTotal = useCountUp(() => volumeSummary.value.load72hTotal)
const animatedTodayVolume = useCountUp(
  () => props.overview.today_plan.total_volume_score,
)

const riskCardClass = computed(() => {
  if (!primaryAlert.value) {
    return 'border-tint/[0.07]'
  }
  if (primaryAlert.value.severity === 'critical') {
    return 'border-athletic-crimson/35 bg-[radial-gradient(ellipse_80%_60%_at_100%_0%,rgba(244,63,94,0.09),transparent)]'
  }
  return 'border-athletic-amber/35 bg-[radial-gradient(ellipse_80%_60%_at_100%_0%,rgba(245,158,11,0.08),transparent)]'
})
</script>

<template>
  <div class="grid grid-cols-1 gap-3.5 xl:grid-cols-3">
    <!-- Card 1: 身体准备度环形进度卡片 -->
    <article
      class="linear-card stagger-card flex items-center gap-4 rounded-xl p-4 transition-colors"
      :style="{ '--stagger-index': 0 }"
      :class="readinessMeta.glowClass"
    >
      <div class="relative h-24 w-24 shrink-0">
        <svg viewBox="0 0 108 108" class="h-full w-full -rotate-90" aria-hidden="true">
          <circle
            cx="54"
            cy="54"
            :r="RING_RADIUS"
            fill="none"
            :stroke="readinessMeta.trackColor"
            stroke-width="6.5"
          />
          <circle
            cx="54"
            cy="54"
            :r="RING_RADIUS"
            fill="none"
            :stroke="readinessMeta.strokeColor"
            stroke-width="6.5"
            stroke-linecap="round"
            :stroke-dasharray="ringGeometry.circumference"
            :stroke-dashoffset="ringGeometry.dashOffset"
            class="transition-all duration-700 ease-out"
          />
        </svg>
        <div class="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span
            class="font-mono text-2xl font-semibold tabular-nums leading-none tracking-tight"
            :class="readinessMeta.scoreTextClass"
          >
            {{ Math.round(animatedReadinessScore) }}
          </span>
          <span class="mt-1 font-mono text-[10px] text-linear-subtle">/ 100</span>
        </div>
      </div>

      <div class="min-w-0 flex-1 space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="text-[14px] font-semibold tracking-[-0.015em] text-linear-ink">
            身体准备度评分
          </h2>
          <span
            class="rounded-md border px-2 py-0.5 text-[11px] font-medium"
            :class="readinessMeta.badgeClass"
          >
            {{ overview.readiness_label }}
          </span>
        </div>
        <p class="line-clamp-2 text-xs leading-relaxed text-linear-muted">
          {{ overview.recommended_focus }}
        </p>

        <div class="flex flex-wrap items-center gap-1.5 pt-1 font-mono text-[11px] tabular-nums">
          <span
            class="inline-flex items-center gap-1 rounded border border-tint/[0.06] bg-tint/[0.025] px-1.5 py-0.5 text-linear-muted"
          >
            <span class="h-1.5 w-1.5 rounded-full bg-athletic-emerald" />
            绿 {{ overview.load_72h_summary.green_muscle_count }}
          </span>
          <span
            class="inline-flex items-center gap-1 rounded border border-tint/[0.06] bg-tint/[0.025] px-1.5 py-0.5 text-linear-muted"
          >
            <span class="h-1.5 w-1.5 rounded-full bg-athletic-amber" />
            琥珀 {{ overview.load_72h_summary.amber_muscle_count }}
          </span>
          <span
            class="inline-flex items-center gap-1 rounded border border-tint/[0.06] bg-tint/[0.025] px-1.5 py-0.5 text-linear-muted"
          >
            <span class="h-1.5 w-1.5 rounded-full bg-athletic-crimson" />
            红 {{ overview.load_72h_summary.red_muscle_count }}
          </span>
        </div>
      </div>
    </article>

    <!-- Card 2: 本周有效训练容量卡片 -->
    <article
      class="linear-card stagger-card flex flex-col justify-between rounded-xl p-4"
      :style="{ '--stagger-index': 1 }"
    >
      <div class="flex items-start justify-between gap-3">
        <h2 class="text-[14px] font-semibold tracking-[-0.015em] text-linear-ink">
          本周有效训练容量
        </h2>
        <span
          class="rounded-md border border-tint/[0.08] bg-tint/[0.03] px-2 py-0.5 font-mono text-[11px] text-linear-muted"
        >
          已完成 {{ volumeSummary.completedDays }}/{{ volumeSummary.plannedTrainingDays || 5 }} 练日
        </span>
      </div>

      <div class="mt-3 flex items-baseline gap-2">
        <span class="font-mono text-3xl font-semibold tabular-nums tracking-tight text-linear-ink">
          {{ animatedWeeklyTotalVolume.toFixed(1) }}
        </span>
        <span class="text-xs text-linear-subtle">周计划总容量分</span>
        <span class="ml-auto font-mono text-xs tabular-nums text-linear-accent-soft">
          已累计 {{ animatedCompletedVolume.toFixed(1) }}
        </span>
      </div>

      <div class="mt-3">
        <div class="h-1.5 w-full overflow-hidden rounded-full bg-tint/[0.07]">
          <div
            class="h-full rounded-full bg-gradient-to-r from-linear-accent to-linear-accent-soft transition-all duration-500"
            :style="{ width: `${volumeSummary.completionPct}%` }"
          />
        </div>
        <div
          class="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-linear-muted"
        >
          <span>
            近 72h 负荷
            <strong class="ml-1 font-mono tabular-nums text-linear-ink">
              {{ animatedLoad72hTotal.toFixed(1) }}
            </strong>
          </span>
          <span class="text-linear-subtle">
            72h 训练
            <strong class="font-mono tabular-nums text-linear-muted">
              {{ volumeSummary.sessionsCount72h }}
            </strong>
            次 · 今日
            <strong class="font-mono tabular-nums text-linear-muted">
              {{ animatedTodayVolume.toFixed(1) }}
            </strong>
          </span>
        </div>
      </div>
    </article>

    <!-- Card 3: 当前过劳/恢复风险提示卡片 -->
    <article
      class="linear-card stagger-card flex flex-col justify-between rounded-xl p-4 transition-colors"
      :style="{ '--stagger-index': 2 }"
      :class="riskCardClass"
    >
      <div class="flex items-start justify-between gap-3">
        <h2 class="text-[14px] font-semibold tracking-[-0.015em] text-linear-ink">
          {{ primaryAlert ? primaryAlert.title : '当前恢复状态良好' }}
        </h2>
        <span
          class="inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium"
          :class="
            !primaryAlert
              ? 'border-athletic-emerald/35 bg-athletic-emerald/[0.08] text-emerald-200'
              : primaryAlert.severity === 'critical'
                ? 'border-athletic-crimson/40 bg-athletic-crimson/[0.1] text-rose-200'
                : 'border-athletic-amber/40 bg-athletic-amber/[0.1] text-amber-200'
          "
        >
          <span
            class="h-1.5 w-1.5 rounded-full"
            :class="
              !primaryAlert
                ? 'bg-athletic-emerald'
                : primaryAlert.severity === 'critical'
                  ? 'animate-pulse bg-athletic-crimson'
                  : 'bg-athletic-amber'
            "
          />
          {{
            !primaryAlert
              ? '无过劳风险'
              : primaryAlert.severity === 'critical'
                ? '高危预警'
                : '风险提示'
          }}
        </span>
      </div>

      <template v-if="primaryAlert">
        <p class="mt-2.5 text-xs leading-relaxed text-rose-100/85">
          {{ primaryAlert.message }}
        </p>
        <div
          class="mt-3 rounded-lg border border-athletic-crimson/25 bg-linear-canvas/70 px-3 py-2 text-xs text-linear-ink"
        >
          <span class="font-medium text-rose-300">建议处置：</span>
          <span class="text-linear-muted">{{ primaryAlert.recommendation }}</span>
        </div>
      </template>

      <template v-else>
        <p class="mt-2.5 text-xs leading-relaxed text-linear-muted">
          全肌群均未触及 70 分过劳红线，可按今日课表正常推进。
        </p>
        <div
          class="mt-3 flex items-center justify-between rounded-lg border border-tint/[0.06] bg-linear-canvas/60 px-3 py-2 text-xs"
        >
          <span class="text-emerald-300">护栏状态：绿区通行</span>
          <span class="font-mono text-[11px] text-linear-subtle">
            {{ overview.persona.display_name }}
          </span>
        </div>
      </template>
    </article>
  </div>
</template>
