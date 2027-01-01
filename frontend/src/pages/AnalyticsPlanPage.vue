<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import AuditLogAccordion from '@/components/AuditLogAccordion.vue'
import DualTrackTrendChart from '@/components/DualTrackTrendChart.vue'
import {
  downloadPdfBytes,
  generateAnalyticsReportPdf,
} from '@/components/report/reportCanvasRenderer'
import { buildAnalyticsReportModel, buildReportFileName } from '@/components/report/reportBuilder'
import WeeklyPlanGrid from '@/components/WeeklyPlanGrid.vue'
import { getRiskAlertBannerClass } from '@/components/analyticsFormatters'
import { getAnalyticsTrends, getPlanAuditLogs } from '@/services/analyticsApi'
import { getDashboardOverview, getFatigueHeatmap } from '@/services/dashboardApi'
import { getWeeklyPlan } from '@/services/plansApi'
import type {
  AnalyticsTrendsResponse,
  AuditLogListResponse,
  WeeklyPlanResponse,
  WorkoutPlanDay,
} from '@/services/types'
import { useProfileStore } from '@/stores/profileStore'
import { useSandboxStore } from '@/stores/sandboxStore'
import { useTrainerStore } from '@/stores/trainerStore'

const router = useRouter()
const sandboxStore = useSandboxStore()
const trainerStore = useTrainerStore()
const profileStore = useProfileStore()

const trends = ref<AnalyticsTrendsResponse | null>(null)
const weeklyPlan = ref<WeeklyPlanResponse | null>(null)
const auditLogs = ref<AuditLogListResponse | null>(null)
const isLoading = ref(false)
const errorMessage = ref<string | null>(null)

const isExportingReport = ref(false)
const reportError = ref<string | null>(null)

const canExportReport = computed(
  () => Boolean(trends.value && weeklyPlan.value) && !isExportingReport.value,
)

let requestSeq = 0

async function loadAnalyticsData(): Promise<void> {
  const seq = ++requestSeq
  const personaKey = sandboxStore.activePersonaKey
  isLoading.value = true
  errorMessage.value = null

  try {
    const [trendsRes, weeklyRes, logsRes] = await Promise.all([
      getAnalyticsTrends(personaKey),
      getWeeklyPlan(personaKey),
      getPlanAuditLogs(personaKey, 20),
    ])

    if (seq !== requestSeq) {
      return
    }
    trends.value = trendsRes
    weeklyPlan.value = weeklyRes
    auditLogs.value = logsRes
  } catch (err) {
    if (seq !== requestSeq) {
      return
    }
    errorMessage.value = err instanceof Error ? err.message : '加载周期趋势与审计数据失败'
  } finally {
    if (seq === requestSeq) {
      isLoading.value = false
    }
  }
}

function onLaunchTrainer(day: WorkoutPlanDay): void {
  if (!day.can_launch_trainer || !day.default_vision_exercise) {
    return
  }
  const matched = day.exercises.find((ex) => ex.exercise_code === day.default_vision_exercise)
  trainerStore.setExercisePreset(
    day.default_vision_exercise,
    matched?.reps && matched.reps > 0 ? matched.reps : 12,
    day.plan_id,
  )
  void router.push({
    name: 'trainer',
    query: { exercise: day.default_vision_exercise },
  })
}

function onLaunchWorkoutFlow(day: WorkoutPlanDay): void {
  if (!trainerStore.startWorkoutFlow(sandboxStore.activePersonaKey, day)) return
  void router.push({
    name: 'trainer',
    query: { mode: 'workout' },
  })
}

async function exportCycleReport(): Promise<void> {
  const currentTrends = trends.value
  const currentWeeklyPlan = weeklyPlan.value
  if (!currentTrends || !currentWeeklyPlan || isExportingReport.value) {
    return
  }
  isExportingReport.value = true
  reportError.value = null
  const personaKey = sandboxStore.activePersonaKey
  try {
    const cachedProfile = profileStore.getProfile(personaKey)
    const [overview, heatmap, profile] = await Promise.all([
      getDashboardOverview(personaKey),
      getFatigueHeatmap(personaKey),
      cachedProfile ? Promise.resolve(cachedProfile) : profileStore.fetchProfile(personaKey),
    ])
    if (sandboxStore.activePersonaKey !== personaKey) {
      return
    }
    const report = buildAnalyticsReportModel({
      personaKey,
      generatedAt: new Date(),
      profile,
      overview,
      heatmap,
      trends: currentTrends,
      weeklyPlan: currentWeeklyPlan,
      auditLogs: auditLogs.value?.items ?? [],
    })
    const pdfBytes = await generateAnalyticsReportPdf(report)
    downloadPdfBytes(pdfBytes, buildReportFileName(report))
  } catch (err) {
    reportError.value = err instanceof Error ? err.message : '生成 PDF 报告失败，请稍后重试'
  } finally {
    isExportingReport.value = false
  }
}

watch(
  [() => sandboxStore.activePersonaKey, () => sandboxStore.revisionTick],
  () => {
    void loadAnalyticsData()
  },
)

onMounted(() => {
  void loadAnalyticsData()
})
</script>

<template>
  <section class="mx-auto max-w-[1480px] space-y-5">
    <!-- Page Header -->
    <header
      class="linear-card stagger-card flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3.5"
      :style="{ '--stagger-index': 0 }"
    >
      <h2 class="text-[15px] font-semibold tracking-[-0.015em] text-linear-ink">
        周期趋势与审计追溯
      </h2>

      <button
        type="button"
        data-tour="analytics-export-report"
        class="linear-btn-ghost inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50"
        :disabled="!canExportReport"
        :aria-busy="isExportingReport"
        @click="exportCycleReport"
      >
        <span
          v-if="isExportingReport"
          class="h-3 w-3 animate-spin rounded-full border border-current border-t-transparent"
          aria-hidden="true"
        />
        {{ isExportingReport ? '正在生成 PDF…' : '导出周期报告' }}
      </button>
    </header>

    <!-- Report Generation Error Banner -->
    <div
      v-if="reportError"
      role="alert"
      class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-athletic-crimson/35 bg-athletic-crimson/[0.08] px-4 py-2.5 text-xs text-rose-100"
    >
      <span>{{ reportError }}</span>
      <button
        type="button"
        class="rounded-md border border-athletic-crimson/45 bg-athletic-crimson/20 px-2.5 py-0.5 font-medium text-rose-100"
        @click="reportError = null"
      >
        关闭
      </button>
    </div>

    <!-- Error State -->
    <div
      v-if="errorMessage"
      class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-athletic-crimson/35 bg-athletic-crimson/[0.08] p-4 text-xs text-rose-100"
    >
      <span>{{ errorMessage }}</span>
      <button
        type="button"
        class="rounded-md border border-athletic-crimson/45 bg-athletic-crimson/20 px-3 py-1 font-medium text-rose-100"
        @click="loadAnalyticsData"
      >
        重新加载
      </button>
    </div>

    <!-- Loading Skeleton (mirrors trend chart, weekly grid and audit list) -->
    <div
      v-else-if="isLoading && !trends"
      class="space-y-5"
      role="status"
      aria-label="周期趋势数据加载中"
      aria-busy="true"
    >
      <div class="space-y-5" aria-hidden="true">
        <!-- DualTrackTrendChart skeleton -->
        <div class="rounded-xl border border-tint/[0.07] bg-linear-surface p-4 lg:p-5">
          <div
            class="flex flex-wrap items-center justify-between gap-4 border-b border-tint/[0.06] pb-3.5"
          >
            <div class="skeleton-block h-4 w-52 max-w-full" />
            <div class="skeleton-block h-7 w-44 rounded-lg" />
          </div>

          <div class="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div v-for="stat in 3" :key="stat" class="linear-subcard space-y-2.5 rounded-lg px-3.5 py-3">
              <div class="flex items-center justify-between gap-2">
                <div class="skeleton-block h-3 w-28 max-w-full" />
                <div class="skeleton-block h-4 w-14 shrink-0 rounded" />
              </div>
              <div class="skeleton-block h-8 w-20" />
            </div>
          </div>

          <div class="skeleton-block mt-4 h-[340px] w-full rounded-lg" />
        </div>

        <!-- WeeklyPlanGrid skeleton -->
        <div class="rounded-xl border border-tint/[0.07] bg-linear-surface p-4 lg:p-5">
          <div
            class="flex flex-wrap items-center justify-between gap-3 border-b border-tint/[0.06] pb-3.5"
          >
            <div class="flex items-center gap-2">
              <div class="skeleton-block h-4 w-28" />
              <div class="skeleton-block h-3 w-44" />
            </div>
            <div class="skeleton-block h-6 w-28 rounded-md" />
          </div>

          <div class="mt-4 grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-7">
            <div
              v-for="day in 7"
              :key="day"
              class="flex flex-col justify-between rounded-lg border border-tint/[0.06] bg-linear-panel p-3"
            >
              <div class="space-y-2.5">
                <div class="flex items-start justify-between gap-1.5">
                  <div class="space-y-1.5">
                    <div class="skeleton-block h-3 w-10" />
                    <div class="skeleton-block h-2.5 w-14" />
                  </div>
                  <div class="skeleton-block h-4 w-12 rounded" />
                </div>
                <div class="skeleton-block h-3.5 w-20" />
                <div class="flex gap-1">
                  <div class="skeleton-block h-4 w-10 rounded" />
                  <div class="skeleton-block h-4 w-10 rounded" />
                </div>
                <div class="space-y-1.5 border-t border-tint/[0.06] pt-2">
                  <div class="skeleton-block h-10 w-full rounded-md" />
                  <div class="skeleton-block h-10 w-full rounded-md" />
                </div>
              </div>
              <div class="mt-3 space-y-2 border-t border-tint/[0.06] pt-2.5">
                <div class="flex items-center justify-between gap-1">
                  <div class="skeleton-block h-2.5 w-10" />
                  <div class="skeleton-block h-2.5 w-12" />
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- AuditLogAccordion skeleton -->
        <div class="rounded-xl border border-tint/[0.07] bg-linear-surface p-4 lg:p-5">
          <div
            class="flex flex-wrap items-center justify-between gap-3 border-b border-tint/[0.06] pb-3.5"
          >
            <div class="skeleton-block h-4 w-56 max-w-full" />
            <div class="skeleton-block h-6 w-28 rounded-md" />
          </div>
          <div
            class="mt-4 divide-y divide-tint/[0.06] overflow-hidden rounded-lg border border-tint/[0.07] bg-linear-panel"
          >
            <div
              v-for="row in 3"
              :key="row"
              class="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
            >
              <div class="space-y-2">
                <div class="skeleton-block h-3.5 w-64 max-w-full" />
                <div class="skeleton-block h-3 w-40 max-w-full" />
              </div>
              <div class="skeleton-block h-8 w-28" />
            </div>
          </div>
        </div>
      </div>
    </div>

    <template v-else-if="trends && weeklyPlan && auditLogs">
      <!-- 1. 平台期 / 过劳风险预警横幅区 -->
      <div
        v-if="trends.risk_alerts.length > 0"
        data-tour="risk-alerts"
        class="stagger-card space-y-2.5"
        :style="{ '--stagger-index': 1 }"
      >
        <div
          v-for="alert in trends.risk_alerts"
          :key="alert.alert_type"
          class="rounded-xl border p-4"
          :class="getRiskAlertBannerClass(alert).container"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <span
                class="rounded-md border px-2 py-0.5 text-[11px] font-medium"
                :class="getRiskAlertBannerClass(alert).badge"
              >
                {{ alert.alert_type === 'overtraining' ? '过劳高危预警' : '平台期提示' }}
              </span>
              <h3 class="text-[13px] font-semibold" :class="getRiskAlertBannerClass(alert).title">
                {{ alert.title }}
              </h3>
            </div>
            <span class="font-mono text-xs tabular-nums text-linear-muted">
              ACWR {{ trends.acwr_7d_28d.toFixed(2) }}
            </span>
          </div>
          <p class="mt-2 text-xs leading-relaxed text-linear-ink/90">{{ alert.message }}</p>
          <p class="mt-1 text-xs leading-relaxed text-linear-muted">
            <span class="font-medium text-linear-ink">处置建议：</span>{{ alert.recommendation }}
          </p>
        </div>
      </div>

      <div
        v-else
        data-tour="risk-alerts"
        class="stagger-card flex flex-wrap items-center justify-between gap-3 rounded-xl border border-athletic-emerald/30 bg-athletic-emerald/[0.06] px-4 py-3 text-xs text-emerald-100"
        :style="{ '--stagger-index': 1 }"
      >
        <div class="flex items-center gap-2">
          <span class="h-1.5 w-1.5 rounded-full bg-athletic-emerald" />
          <span class="font-medium text-emerald-200">周期状态健康：</span>
          <span class="text-linear-muted">
            近 4 周保持良性渐进超负荷，未触发平台期或连续过劳风险预警。
          </span>
        </div>
        <span class="font-mono tabular-nums text-emerald-300">
          ACWR {{ trends.acwr_7d_28d.toFixed(2) }}
        </span>
      </div>

      <!-- 2. 上半区：ECharts 5 双轨趋势看板（近 4 周实线 + 未来 2 周虚线） -->
      <DualTrackTrendChart
        data-tour="dual-track-trend"
        class="stagger-card"
        :style="{ '--stagger-index': 2 }"
        :trends="trends"
      />

      <!-- 3. 下半区 A：7 天周训练课表视图 -->
      <WeeklyPlanGrid
        class="stagger-card"
        :style="{ '--stagger-index': 3 }"
        :weekly-plan="weeklyPlan"
        @launch-trainer="onLaunchTrainer"
        @launch-workout-flow="onLaunchWorkoutFlow"
      />

      <!-- 4. 下半区 B：可展开智能调优审计日志时间线 -->
      <AuditLogAccordion
        class="stagger-card"
        :style="{ '--stagger-index': 4 }"
        :items="auditLogs.items"
        :total="auditLogs.total"
      />
    </template>
  </section>
</template>
