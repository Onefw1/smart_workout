<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import InfoTip from '@/components/InfoTip.vue'
import { useCountUp } from '@/composables/useCountUp'
import * as echarts from 'echarts'
import {
  TREND_MODE_DEFINITIONS,
  buildDualTrackTrendChartOption,
  type TrendMetricMode,
} from '@/components/analyticsFormatters'
import type { AnalyticsTrendsResponse } from '@/services/types'
import { useThemeStore } from '@/stores/themeStore'

const props = defineProps<{
  trends: AnalyticsTrendsResponse
}>()

const themeStore = useThemeStore()
const activeMode = ref<TrendMetricMode>('combined')

const animatedAcwr = useCountUp(() => props.trends.acwr_7d_28d)
const animatedQualityDelta = useCountUp(() => props.trends.quality_score_2w_delta)
const animatedLowReadinessDays = useCountUp(
  () => props.trends.consecutive_low_readiness_days,
)
const chartContainer = ref<HTMLDivElement | null>(null)
let chartInstance: echarts.ECharts | null = null
let resizeObserver: ResizeObserver | null = null

function renderChart(): void {
  if (!chartInstance) {
    return
  }
  const option = buildDualTrackTrendChartOption(props.trends, activeMode.value, themeStore.theme)
  chartInstance.setOption(option, { notMerge: true })
}

onMounted(() => {
  if (!chartContainer.value) {
    return
  }
  chartInstance = echarts.init(chartContainer.value)
  renderChart()

  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => {
      chartInstance?.resize()
    })
    resizeObserver.observe(chartContainer.value)
  }
})

watch(
  [() => props.trends, activeMode, () => themeStore.themeRevision],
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
      class="flex flex-wrap items-start justify-between gap-4 border-b border-tint/[0.06] pb-3.5"
    >
      <div class="flex flex-wrap items-center gap-2">
        <h3 class="text-[15px] font-semibold tracking-[-0.015em] text-linear-ink">
          近 4 周实测与未来 2 周趋势预测
        </h3>
        <InfoTip
          text="实线（近 4 周）基于历史真实训练会话与 72 小时衰减回放聚合；虚线（未来 2 周）基于最小二乘阻尼回归与本周课表负荷确定性外推，零随机性。"
          label="查看双轨趋势口径"
        />
      </div>

      <!-- Metric Toggle Buttons (Linear Segmented Tabs) -->
      <div
        class="flex flex-wrap items-center gap-0.5 rounded-lg border border-tint/[0.07] bg-linear-canvas p-0.5"
      >
        <button
          v-for="item in TREND_MODE_DEFINITIONS"
          :key="item.key"
          type="button"
          class="rounded-md px-2.5 py-1 text-xs font-medium transition"
          :class="
            activeMode === item.key
              ? 'bg-linear-hover text-linear-ink shadow-inset-highlight ring-1 ring-tint/[0.1]'
              : 'text-linear-muted hover:text-linear-ink'
          "
          @click="activeMode = item.key"
        >
          {{ item.label }}
        </button>
      </div>
    </div>

    <!-- Quantified Risk Metrics Strip -->
    <div class="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
      <div class="linear-subcard rounded-lg px-3.5 py-3">
        <div class="flex items-center justify-between">
          <span class="text-xs text-linear-subtle">急慢性负荷比（ACWR）</span>
          <span
            class="rounded border px-1.5 py-0.5 text-[10px] font-medium"
            :class="
              trends.acwr_7d_28d > 1.35
                ? 'border-athletic-crimson/35 bg-athletic-crimson/[0.1] text-rose-200'
                : 'border-athletic-emerald/30 bg-athletic-emerald/[0.08] text-emerald-200'
            "
          >
            {{ trends.acwr_7d_28d > 1.35 ? '高于 1.35 阈值' : '安全区间' }}
          </span>
        </div>
        <p
          class="mt-1 font-mono text-2xl font-semibold tabular-nums"
          :class="trends.acwr_7d_28d > 1.35 ? 'text-rose-300' : 'text-linear-accent-soft'"
        >
          {{ animatedAcwr.toFixed(2) }}
        </p>
      </div>

      <div class="linear-subcard rounded-lg px-3.5 py-3">
        <div class="flex items-center justify-between">
          <span class="text-xs text-linear-subtle">近 2 周质量分变化</span>
          <span
            class="rounded border px-1.5 py-0.5 text-[10px] font-medium"
            :class="
              trends.quality_score_2w_delta <= -8
                ? 'border-athletic-crimson/35 bg-athletic-crimson/[0.1] text-rose-200'
                : trends.quality_score_2w_delta >= 0
                  ? 'border-athletic-emerald/30 bg-athletic-emerald/[0.08] text-emerald-200'
                  : 'border-athletic-amber/35 bg-athletic-amber/[0.1] text-amber-200'
            "
          >
            {{
              trends.quality_score_2w_delta <= -8
                ? '显著下滑'
                : trends.quality_score_2w_delta >= 0
                  ? '稳步提升'
                  : '轻度波动'
            }}
          </span>
        </div>
        <p
          class="mt-1 font-mono text-2xl font-semibold tabular-nums"
          :class="
            trends.quality_score_2w_delta <= -8
              ? 'text-rose-300'
              : trends.quality_score_2w_delta >= 0
                ? 'text-emerald-300'
                : 'text-amber-300'
          "
        >
          {{ animatedQualityDelta >= 0 ? '+' : ''
          }}{{ animatedQualityDelta.toFixed(1) }} 分
        </p>
      </div>

      <div class="linear-subcard rounded-lg px-3.5 py-3">
        <div class="flex items-center justify-between">
          <span class="text-xs text-linear-subtle">连续低准备度天数 (&lt; 50 分)</span>
          <span
            class="rounded border px-1.5 py-0.5 text-[10px] font-medium"
            :class="
              trends.consecutive_low_readiness_days >= 3
                ? 'border-athletic-crimson/35 bg-athletic-crimson/[0.1] text-rose-200'
                : 'border-tint/[0.07] bg-tint/[0.03] text-linear-muted'
            "
          >
            预警线 ≥ 3 天
          </span>
        </div>
        <p
          class="mt-1 font-mono text-2xl font-semibold tabular-nums"
          :class="trends.consecutive_low_readiness_days >= 3 ? 'text-rose-300' : 'text-linear-ink'"
        >
          {{ Math.round(animatedLowReadinessDays) }} 天
        </p>
      </div>
    </div>

    <!-- ECharts Canvas -->
    <div
      ref="chartContainer"
      class="mt-4 h-[340px] w-full"
      aria-label="近 4 周实测与未来 2 周预测双轨趋势图"
    />
  </article>
</template>
