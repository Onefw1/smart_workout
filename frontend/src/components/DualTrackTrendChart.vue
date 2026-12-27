<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import * as echarts from 'echarts'
import {
  TREND_MODE_DEFINITIONS,
  buildDualTrackTrendChartOption,
  type TrendMetricMode,
} from '@/components/analyticsFormatters'
import type { AnalyticsTrendsResponse } from '@/services/types'

const props = defineProps<{
  trends: AnalyticsTrendsResponse
}>()

const activeMode = ref<TrendMetricMode>('combined')
const chartContainer = ref<HTMLDivElement | null>(null)
let chartInstance: echarts.ECharts | null = null
let resizeObserver: ResizeObserver | null = null

function renderChart(): void {
  if (!chartInstance) {
    return
  }
  const option = buildDualTrackTrendChartOption(props.trends, activeMode.value)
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
  [() => props.trends, activeMode],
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
      class="flex flex-wrap items-start justify-between gap-4 border-b border-white/[0.06] pb-3.5"
    >
      <div>
        <p class="linear-kicker font-mono">6-Week Dual-Track Analytics · ECharts 5</p>
        <h3 class="mt-0.5 text-[15px] font-semibold tracking-[-0.015em] text-linear-ink">
          近 4 周实测（实线）+ 未来 2 周确定性趋势预测（虚线）
        </h3>
      </div>

      <!-- Metric Toggle Buttons (Linear Segmented Tabs) -->
      <div
        class="flex flex-wrap items-center gap-0.5 rounded-lg border border-white/[0.07] bg-linear-canvas p-0.5"
      >
        <button
          v-for="item in TREND_MODE_DEFINITIONS"
          :key="item.key"
          type="button"
          class="rounded-md px-2.5 py-1 text-xs font-medium transition"
          :class="
            activeMode === item.key
              ? 'bg-linear-hover text-linear-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] ring-1 ring-white/[0.1]'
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
          <span class="text-xs text-linear-subtle">急慢性负荷比 (ACWR 7d/28d)</span>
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
          {{ trends.acwr_7d_28d.toFixed(2) }}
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
          {{ trends.quality_score_2w_delta >= 0 ? '+' : ''
          }}{{ trends.quality_score_2w_delta.toFixed(1) }} 分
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
                : 'border-white/[0.07] bg-white/[0.03] text-linear-muted'
            "
          >
            预警线 ≥ 3 天
          </span>
        </div>
        <p
          class="mt-1 font-mono text-2xl font-semibold tabular-nums"
          :class="trends.consecutive_low_readiness_days >= 3 ? 'text-rose-300' : 'text-linear-ink'"
        >
          {{ trends.consecutive_low_readiness_days }} 天
        </p>
      </div>
    </div>

    <!-- ECharts Canvas -->
    <div
      ref="chartContainer"
      class="mt-4 h-[340px] w-full"
      aria-label="近 4 周实测与未来 2 周预测双轨趋势图"
    />

    <div
      class="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3 text-[11px] text-linear-subtle"
    >
      <span>实线区间（W-3 ~ W0）：基于历史真实训练会话与 72h 衰减回放聚合</span>
      <span>虚线区间（W+1 ~ W+2）：基于 OLS 阻尼回归与当前周课表计划负荷确定性外推（零随机性）</span>
    </div>
  </article>
</template>
