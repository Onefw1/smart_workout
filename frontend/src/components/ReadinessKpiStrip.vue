<script setup lang="ts">
import { computed } from 'vue'
import {
  computeReadinessRingOffset,
  computeWeeklyVolumeSummary,
  getReadinessVisualMeta,
} from '@/components/dashboardFormatters'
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

const riskCardClass = computed(() => {
  if (!primaryAlert.value) {
    return 'border-athletic-emerald/35 bg-gradient-to-br from-obsidian-850 via-obsidian-850 to-athletic-emerald/10'
  }
  if (primaryAlert.value.severity === 'critical') {
    return 'border-athletic-crimson/60 bg-gradient-to-br from-obsidian-850 via-obsidian-850 to-athletic-crimson/15 shadow-[0_0_24px_rgba(244,63,94,0.14)]'
  }
  return 'border-athletic-amber/50 bg-gradient-to-br from-obsidian-850 via-obsidian-850 to-athletic-amber/12'
})
</script>

<template>
  <div class="grid grid-cols-1 gap-4 xl:grid-cols-3">
    <!-- Card 1: 身体准备度环形进度卡片 -->
    <article
      class="flex items-center gap-5 rounded-2xl border border-obsidian-700 bg-obsidian-850 p-5 transition-all"
      :class="readinessMeta.glowClass"
    >
      <div class="relative h-28 w-28 shrink-0">
        <svg viewBox="0 0 108 108" class="h-full w-full -rotate-90" aria-hidden="true">
          <circle
            cx="54"
            cy="54"
            :r="RING_RADIUS"
            fill="none"
            :stroke="readinessMeta.trackColor"
            stroke-width="9"
          />
          <circle
            cx="54"
            cy="54"
            :r="RING_RADIUS"
            fill="none"
            :stroke="readinessMeta.strokeColor"
            stroke-width="9"
            stroke-linecap="round"
            :stroke-dasharray="ringGeometry.circumference"
            :stroke-dashoffset="ringGeometry.dashOffset"
            class="transition-all duration-700 ease-out"
          />
        </svg>
        <div class="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span
            class="font-mono text-2xl font-extrabold tabular-nums leading-none"
            :class="readinessMeta.scoreTextClass"
          >
            {{ Math.round(ringGeometry.clampedScore) }}
          </span>
          <span class="mt-1 font-mono text-[10px] uppercase tracking-wider text-slate-400">
            / 100
          </span>
        </div>
      </div>

      <div class="min-w-0 flex-1 space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <p class="text-xs font-mono uppercase tracking-[0.16em] text-slate-400">
            Body Readiness
          </p>
          <span
            class="rounded-full border px-2.5 py-0.5 text-[11px] font-semibold"
            :class="readinessMeta.badgeClass"
          >
            {{ overview.readiness_label }}
          </span>
        </div>

        <h2 class="text-base font-semibold text-slate-50">身体准备度评分</h2>
        <p class="line-clamp-2 text-xs leading-relaxed text-slate-300">
          {{ overview.recommended_focus }}
        </p>

        <div class="flex flex-wrap items-center gap-2 pt-0.5 text-[11px] font-mono">
          <span class="rounded-md bg-athletic-emerald/15 px-2 py-0.5 text-emerald-300">
            绿区 {{ overview.load_72h_summary.green_muscle_count }}
          </span>
          <span class="rounded-md bg-athletic-amber/15 px-2 py-0.5 text-amber-300">
            琥珀 {{ overview.load_72h_summary.amber_muscle_count }}
          </span>
          <span class="rounded-md bg-athletic-crimson/15 px-2 py-0.5 text-rose-300">
            红区 {{ overview.load_72h_summary.red_muscle_count }}
          </span>
        </div>
      </div>
    </article>

    <!-- Card 2: 本周有效训练容量卡片 -->
    <article
      class="flex flex-col justify-between rounded-2xl border border-obsidian-700 bg-obsidian-850 p-5"
    >
      <div class="flex items-start justify-between gap-3">
        <div>
          <p class="text-xs font-mono uppercase tracking-[0.16em] text-slate-400">
            Weekly Effective Volume
          </p>
          <h2 class="mt-1 text-base font-semibold text-slate-50">本周有效训练容量</h2>
        </div>
        <span
          class="rounded-full border border-athletic-sky/40 bg-athletic-sky/10 px-2.5 py-0.5 font-mono text-[11px] text-sky-200"
        >
          已完成 {{ volumeSummary.completedDays }}/{{ volumeSummary.plannedTrainingDays || 5 }} 练日
        </span>
      </div>

      <div class="mt-3 flex items-baseline gap-2">
        <span class="font-mono text-3xl font-extrabold tabular-nums text-slate-50">
          {{ volumeSummary.weeklyTotalVolume.toFixed(1) }}
        </span>
        <span class="text-xs text-slate-400">周计划总容量分</span>
        <span class="ml-auto font-mono text-xs text-athletic-sky">
          已累计 {{ volumeSummary.completedVolume.toFixed(1) }}
        </span>
      </div>

      <div class="mt-3">
        <div class="h-2 w-full overflow-hidden rounded-full bg-obsidian-950">
          <div
            class="h-full rounded-full bg-gradient-to-r from-athletic-cyan to-athletic-sky transition-all duration-500"
            :style="{ width: `${volumeSummary.completionPct}%` }"
          />
        </div>
        <div class="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
          <span>
            近 72h 有效负荷：
            <strong class="font-mono text-slate-100">
              {{ volumeSummary.load72hTotal.toFixed(1) }}
            </strong>
          </span>
          <span class="text-slate-400">
            72h 训练
            <strong class="font-mono text-slate-200">{{ volumeSummary.sessionsCount72h }}</strong>
            次 · 今日容量
            <strong class="font-mono text-slate-200">
              {{ overview.today_plan.total_volume_score.toFixed(1) }}
            </strong>
          </span>
        </div>
      </div>
    </article>

    <!-- Card 3: 当前过劳/恢复风险提示卡片 -->
    <article
      class="flex flex-col justify-between rounded-2xl border p-5 transition-colors"
      :class="riskCardClass"
    >
      <div class="flex items-start justify-between gap-3">
        <div>
          <p class="text-xs font-mono uppercase tracking-[0.16em] text-slate-400">
            Recovery & Risk Monitor
          </p>
          <h2 class="mt-1 text-base font-semibold text-slate-50">
            {{ primaryAlert ? primaryAlert.title : '当前恢复状态良好' }}
          </h2>
        </div>
        <span
          class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold"
          :class="
            !primaryAlert
              ? 'border-athletic-emerald/45 bg-athletic-emerald/15 text-emerald-200'
              : primaryAlert.severity === 'critical'
                ? 'border-athletic-crimson/60 bg-athletic-crimson/20 text-rose-100'
                : 'border-athletic-amber/55 bg-athletic-amber/20 text-amber-100'
          "
        >
          <span
            class="h-2 w-2 rounded-full"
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
        <p class="mt-2.5 text-xs leading-relaxed text-rose-100/95">
          {{ primaryAlert.message }}
        </p>
        <div
          class="mt-3 rounded-xl border border-athletic-crimson/35 bg-obsidian-950/60 px-3 py-2 text-xs text-slate-200"
        >
          <span class="font-semibold text-rose-200">建议处置：</span>
          {{ primaryAlert.recommendation }}
        </div>
      </template>

      <template v-else>
        <p class="mt-2.5 text-xs leading-relaxed text-slate-300">
          全肌群均未触及 70 分过劳红线，无连续疲劳累积异常。可按今日基准课表推进，或使用下方状态胶囊做弹性调优。
        </p>
        <div
          class="mt-3 flex items-center justify-between rounded-xl border border-athletic-emerald/25 bg-obsidian-950/60 px-3 py-2 text-xs text-emerald-200"
        >
          <span>护栏状态：正常绿区通行</span>
          <span class="font-mono text-[11px] text-slate-300">
            角色：{{ overview.persona.display_name }}
          </span>
        </div>
      </template>
    </article>
  </div>
</template>
