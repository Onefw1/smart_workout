<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import * as echarts from 'echarts'
import { buildRepTimelineChartOption } from '@/components/reviewFormatters'
import { computeSessionComparisonSummary } from '@/components/reviewVideoSync'
import type { SessionReviewDetail } from '@/services/types'
import { useThemeStore } from '@/stores/themeStore'

const props = withDefaults(
  defineProps<{
    detail: SessionReviewDetail
    selectedRepIndex: number | null
    playingRepIndex?: number | null
    comparisonDetail?: SessionReviewDetail | null
  }>(),
  {
    playingRepIndex: null,
    comparisonDetail: null,
  },
)

const themeStore = useThemeStore()

const emit = defineEmits<{
  (e: 'select-rep', repIndex: number): void
}>()

const chartContainer = ref<HTMLDivElement | null>(null)
let chartInstance: echarts.ECharts | null = null
let resizeObserver: ResizeObserver | null = null

const comparisonSummary = computed(() =>
  props.comparisonDetail
    ? computeSessionComparisonSummary(props.detail, props.comparisonDetail)
    : null,
)

const comparisonAnomalyCount = computed(
  () => props.comparisonDetail?.reps.filter((rep) => rep.is_anomalous).length ?? 0,
)

const scoreBadgeClass = computed(() => {
  const delta = comparisonSummary.value?.scoreDelta ?? 0
  if (delta > 0) {
    return 'border-athletic-emerald/35 bg-athletic-emerald/[0.09] text-emerald-200'
  }
  if (delta < 0) {
    return 'border-athletic-crimson/40 bg-athletic-crimson/[0.1] text-rose-200'
  }
  return 'border-tint/[0.08] bg-tint/[0.03] text-linear-muted'
})

const inflectionBadgeClass = computed(() => {
  const currentInflection = props.detail.inflection_rep_index
  const summary = comparisonSummary.value
  if (currentInflection === null) {
    return 'border-athletic-emerald/35 bg-athletic-emerald/[0.08] text-emerald-200'
  }
  if (summary?.inflectionDelta !== null && summary?.inflectionDelta !== undefined) {
    if (summary.inflectionDelta > 0) {
      return 'border-athletic-emerald/35 bg-athletic-emerald/[0.08] text-emerald-200'
    }
    if (summary.inflectionDelta < 0) {
      return 'border-athletic-crimson/40 bg-athletic-crimson/[0.1] text-rose-200'
    }
  }
  return 'border-athletic-amber/40 bg-athletic-amber/[0.1] text-amber-200'
})

const anomalyBadgeClass = computed(() => {
  const delta = comparisonSummary.value?.anomalyDelta ?? 0
  if (delta < 0) {
    return 'border-athletic-emerald/35 bg-athletic-emerald/[0.08] text-emerald-200'
  }
  if (delta > 0) {
    return 'border-athletic-crimson/40 bg-athletic-crimson/[0.1] text-rose-200'
  }
  return 'border-tint/[0.08] bg-tint/[0.03] text-linear-muted'
})

function renderChart(): void {
  if (!chartInstance) {
    return
  }
  const option = buildRepTimelineChartOption(
    props.detail,
    props.selectedRepIndex,
    themeStore.theme,
    props.comparisonDetail,
    props.playingRepIndex,
  )
  chartInstance.setOption(option, { notMerge: true })
}

onMounted(() => {
  if (!chartContainer.value) {
    return
  }
  chartInstance = echarts.init(chartContainer.value)
  chartInstance.on('click', (params: { dataIndex?: number }) => {
    if (typeof params.dataIndex === 'number') {
      const target = props.detail.reps[params.dataIndex]
      if (target) {
        emit('select-rep', target.rep_index)
      }
    }
  })

  renderChart()

  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => {
      chartInstance?.resize()
    })
    resizeObserver.observe(chartContainer.value)
  }
})

watch(
  [
    () => props.detail,
    () => props.selectedRepIndex,
    () => props.playingRepIndex,
    () => props.comparisonDetail,
    () => themeStore.themeRevision,
  ],
  () => {
    renderChart()
  },
  { deep: false },
)

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  resizeObserver = null
  chartInstance?.dispose()
  chartInstance = null
})
</script>

<template>
  <article class="linear-card rounded-xl p-4 lg:p-5">
    <div
      class="flex flex-wrap items-center justify-between gap-3 border-b border-tint/[0.06] pb-3.5"
    >
      <h3 class="text-[15px] font-semibold tracking-[-0.015em] text-linear-ink">
        逐次动作质量分与发力时长双指标时间轴
      </h3>

      <div class="flex flex-wrap items-center gap-2 text-[11px]">
        <span
          v-if="detail.inflection_rep_index !== null"
          class="inline-flex items-center gap-1.5 rounded-md border border-athletic-crimson/40 bg-athletic-crimson/[0.1] px-2.5 py-1 font-medium text-rose-200"
        >
          <span class="h-1.5 w-1.5 rounded-full bg-athletic-crimson" />
          {{ detail.inflection_message }}
        </span>
        <span
          v-else
          class="inline-flex items-center gap-1.5 rounded-md border border-athletic-emerald/35 bg-athletic-emerald/[0.08] px-2.5 py-1 font-medium text-emerald-200"
        >
          <span class="h-1.5 w-1.5 rounded-full bg-athletic-emerald" />
          {{ detail.inflection_message }}
        </span>
        <span
          class="rounded-md border border-tint/[0.07] bg-tint/[0.03] px-2.5 py-1 text-linear-muted"
        >
          点击任意数据点切换下方抓拍诊断
        </span>
      </div>
    </div>

    <!-- Cross-session comparison badge bar -->
    <div
      v-if="comparisonSummary && comparisonDetail"
      class="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-tint/[0.07] bg-linear-panel px-3 py-2"
    >
      <span class="text-[11px] text-linear-subtle">
        对比会话 #{{ comparisonDetail.session_id }} · {{ comparisonDetail.valid_reps }} 次 ·
        {{ comparisonDetail.overall_score.toFixed(1) }} 分 · 异常 {{ comparisonAnomalyCount }} 次
      </span>
      <span
        class="inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium"
        :class="scoreBadgeClass"
      >
        {{ comparisonSummary.scoreDeltaLabel }}
      </span>
      <span
        class="inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium"
        :class="inflectionBadgeClass"
      >
        {{ comparisonSummary.inflectionChangeLabel }}
      </span>
      <span
        class="inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium"
        :class="anomalyBadgeClass"
      >
        {{ comparisonSummary.anomalyChangeLabel }}
      </span>
    </div>

    <!-- ECharts Container -->
    <div
      ref="chartContainer"
      class="mt-3 h-[310px] w-full cursor-pointer"
      aria-label="逐次动作质量分与发力时长双指标时间轴"
    />

    <!-- Quick Rep Selection Strip (Accessible & Instant Red-Dot Linkage) -->
    <div class="mt-3 flex flex-wrap items-center gap-1.5 border-t border-tint/[0.06] pt-3">
      <span class="text-[11px] text-linear-subtle">快速定位：</span>
      <button
        v-for="rep in detail.reps"
        :key="rep.rep_index"
        type="button"
        class="inline-flex items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-[11px] tabular-nums transition"
        :class="
          selectedRepIndex === rep.rep_index
            ? 'border-linear-accent/65 bg-linear-accent/[0.14] font-medium text-linear-accent-soft'
            : playingRepIndex === rep.rep_index
              ? 'border-linear-accent/55 bg-linear-accent/[0.08] text-linear-accent-soft ring-1 ring-linear-accent/30'
              : rep.is_inflection_point
                ? 'border-athletic-crimson/45 bg-athletic-crimson/[0.12] text-rose-200 hover:bg-athletic-crimson/[0.2]'
                : rep.is_anomalous
                  ? 'border-athletic-crimson/30 bg-athletic-crimson/[0.06] text-rose-200 hover:border-athletic-crimson/50'
                  : 'border-tint/[0.07] bg-linear-panel text-linear-muted hover:border-tint/[0.14] hover:text-linear-ink'
        "
        @click="emit('select-rep', rep.rep_index)"
      >
        <span
          class="h-1.5 w-1.5 rounded-full"
          :class="
            rep.is_inflection_point || rep.is_anomalous
              ? 'bg-athletic-crimson'
              : 'bg-athletic-emerald'
          "
        />
        <span>#{{ rep.rep_index }}</span>
        <span class="text-[10px] opacity-75">{{ rep.quality_score.toFixed(0) }}分</span>
        <span
          v-if="rep.is_inflection_point"
          class="rounded bg-athletic-crimson/35 px-1 text-[9px] text-rose-50"
        >
          拐点
        </span>
      </button>
    </div>
  </article>
</template>
