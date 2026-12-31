<script setup lang="ts">
import { computed, defineAsyncComponent, h, ref } from 'vue'
import InfoTip from '@/components/InfoTip.vue'
import { useThemeStore } from '@/stores/themeStore'
import {
  SIMULATION_TIMELINE_PRESETS,
  formatFatigueDeltaBadge,
  formatReadinessComparison,
  formatRelativeStimulusTime,
  formatSimulationOffsetLabel,
  formatSimulationStateText,
  getMuscleActionGuidance,
  getMuscleVisualTokens,
  getPlanPreviewAvailability,
  getReadinessVisualMeta,
  getSimulationDeltaBadgeClass,
} from '@/components/dashboardFormatters'
import type {
  MuscleFatigueItem,
  MuscleGroupKey,
  ReadinessLevel,
  WorkoutPlanDay,
} from '@/services/types'

type HeatmapViewMode = '2d' | '3d'
type FallbackReason = 'webgl_unavailable' | 'init_failed'

const VIEW_MODE_STORAGE_KEY = 'sfc.heatmap.viewMode'

function readStoredViewMode(): HeatmapViewMode {
  try {
    const saved = window.localStorage.getItem(VIEW_MODE_STORAGE_KEY)
    return saved === '3d' ? '3d' : '2d'
  } catch {
    return '2d'
  }
}

function writeStoredViewMode(mode: HeatmapViewMode): void {
  try {
    window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode)
  } catch {
    // Ignore storage quota or private-mode access errors
  }
}

const props = withDefaults(
  defineProps<{
    muscles: MuscleFatigueItem[]
    selectedMuscleKey: MuscleGroupKey
    todayPlan: WorkoutPlanDay | null
    calculatedAt: string
    offsetHours?: number
    previewTodayPlan?: boolean
    previewApplied?: boolean
    baselineReadinessScore?: number
    simulatedReadinessScore?: number
    simulatedReadinessLevel?: ReadinessLevel
    simulatedReadinessLabel?: string
    readinessDelta?: number
    isSimulating?: boolean
    simulationError?: string | null
  }>(),
  {
    offsetHours: 0,
    previewTodayPlan: false,
    previewApplied: false,
    baselineReadinessScore: 0,
    simulatedReadinessScore: 0,
    simulatedReadinessLevel: 'optimal',
    simulatedReadinessLabel: '状态极佳',
    readinessDelta: 0,
    isSimulating: false,
    simulationError: null,
  },
)

const emit = defineEmits<{
  select: [muscleKey: MuscleGroupKey]
  'update:offsetHours': [hours: number]
  selectPresetHours: [hours: number]
  'update:previewTodayPlan': [enabled: boolean]
  resetSimulation: []
}>()

const themeStore = useThemeStore()
const isDarkTheme = computed(() => themeStore.isDark)
const bodySilhouetteFill = computed(() => (isDarkTheme.value ? '#17191E' : '#DDE1EA'))
const bodySilhouetteStroke = computed(() => (isDarkTheme.value ? '#2D3039' : '#AEB6C6'))

const hoveredMuscleKey = ref<MuscleGroupKey | null>(null)
const viewMode = ref<HeatmapViewMode>(readStoredViewMode())
const is3dDisabled = ref(false)
const fallbackNotice = ref<string | null>(null)

function handle3dFallback(reason: FallbackReason): void {
  is3dDisabled.value = true
  viewMode.value = '2d'
  hoveredMuscleKey.value = null
  fallbackNotice.value =
    reason === 'webgl_unavailable'
      ? '当前浏览器不支持 WebGL，已切换至 2D 视图'
      : '3D 人体视图初始化或加载失败，已自动切换至 2D 视图'
}

function setViewMode(mode: HeatmapViewMode): void {
  if (mode === '3d' && is3dDisabled.value) {
    return
  }
  if (viewMode.value === mode) {
    return
  }
  hoveredMuscleKey.value = null
  viewMode.value = mode
  writeStoredViewMode(mode)
}

const Heatmap3dLoadingPlaceholder = () =>
  h(
    'div',
    {
      class: 'relative h-[368px] w-full select-none pt-3',
      role: 'status',
      'aria-label': '三维人体视图加载中',
      'aria-busy': 'true',
    },
    [
      h(
        'div',
        {
          class: 'relative flex h-full w-full items-center justify-center rounded-lg',
          'aria-hidden': 'true',
        },
        [h('div', { class: 'skeleton-block h-[320px] w-44 rounded-[56px]' })],
      ),
      h(
        'div',
        {
          class: 'pointer-events-none absolute bottom-1 right-1 flex items-center gap-2',
          'aria-hidden': 'true',
        },
        [
          h('div', { class: 'skeleton-block hidden h-3 w-28 sm:block' }),
          h('div', { class: 'skeleton-block h-6 w-24 rounded-md' }),
        ],
      ),
    ],
  )

const Heatmap3dErrorPlaceholder = () => null

const MuscleBody3dStage = defineAsyncComponent({
  loader: () => import('./heatmap3d/MuscleBody3dStage.vue'),
  loadingComponent: Heatmap3dLoadingPlaceholder,
  errorComponent: Heatmap3dErrorPlaceholder,
  delay: 0,
  timeout: 10000,
  onError(_error, _retry, fail) {
    handle3dFallback('init_failed')
    fail()
  },
})

const muscleMap = computed(() => {
  const map = new Map<MuscleGroupKey, MuscleFatigueItem>()
  for (const item of props.muscles) {
    map.set(item.muscle_key, item)
  }
  return map
})

const selectedMuscle = computed<MuscleFatigueItem | null>(() => {
  return muscleMap.value.get(props.selectedMuscleKey) ?? props.muscles[0] ?? null
})

const hoveredMuscle = computed<MuscleFatigueItem | null>(() => {
  if (!hoveredMuscleKey.value) {
    return null
  }
  return muscleMap.value.get(hoveredMuscleKey.value) ?? null
})

const selectedTokens = computed(() =>
  getMuscleVisualTokens(selectedMuscle.value?.level ?? 'green'),
)

const selectedGuidance = computed(() => {
  if (!selectedMuscle.value) {
    return null
  }
  return getMuscleActionGuidance(selectedMuscle.value, props.todayPlan)
})

const frontMuscles = computed(() => props.muscles.filter((m) => m.view_side === 'front'))
const backMuscles = computed(() => props.muscles.filter((m) => m.view_side === 'back'))

const isSimulationActive = computed(() => props.offsetHours > 0 || props.previewTodayPlan)

const previewAvailability = computed(() => getPlanPreviewAvailability(props.todayPlan))

const simulationStateText = computed(() =>
  formatSimulationStateText(props.offsetHours, props.previewTodayPlan, props.previewApplied),
)

const readinessComparisonText = computed(() =>
  formatReadinessComparison(
    props.baselineReadinessScore,
    props.simulatedReadinessScore,
    props.readinessDelta,
  ),
)

const simulatedReadinessMeta = computed(() =>
  getReadinessVisualMeta(props.simulatedReadinessLevel),
)

const readinessDeltaBadgeClass = computed(() =>
  getSimulationDeltaBadgeClass(props.readinessDelta, true),
)

function onTimelineSliderInput(event: Event): void {
  const rawValue = Number((event.target as HTMLInputElement).value)
  if (Number.isFinite(rawValue)) {
    emit('update:offsetHours', Math.max(0, Math.min(72, Math.round(rawValue))))
  }
}

function onSelectPreset(hours: number): void {
  emit('selectPresetHours', hours)
}

function onTogglePreviewPlan(): void {
  if (!previewAvailability.value.enabled) {
    return
  }
  emit('update:previewTodayPlan', !props.previewTodayPlan)
}

function onResetSimulation(): void {
  emit('resetSimulation')
}

function getRegionFill(key: MuscleGroupKey): string {
  const item = muscleMap.value.get(key)
  const tokens = getMuscleVisualTokens(item?.level ?? 'green')
  if (hoveredMuscleKey.value === key || props.selectedMuscleKey === key) {
    return tokens.activeFillHex
  }
  return tokens.fillHex
}

function getRegionOpacity(key: MuscleGroupKey): number {
  if (props.selectedMuscleKey === key) {
    return 0.96
  }
  if (hoveredMuscleKey.value === key) {
    return 0.9
  }
  return 0.72
}

function getRegionStroke(key: MuscleGroupKey): string {
  if (props.selectedMuscleKey === key) {
    return isDarkTheme.value ? '#F8FAFC' : '#17181C'
  }
  if (hoveredMuscleKey.value === key) {
    return isDarkTheme.value ? '#E2E8F0' : '#3F4654'
  }
  const item = muscleMap.value.get(key)
  return getMuscleVisualTokens(item?.level ?? 'green').strokeHex
}

function getRegionStrokeWidth(key: MuscleGroupKey): number {
  if (props.selectedMuscleKey === key) {
    return 2.4
  }
  if (hoveredMuscleKey.value === key) {
    return 1.8
  }
  return 1
}

function getRegionLabel(key: MuscleGroupKey): string {
  const item = muscleMap.value.get(key)
  if (!item) {
    return key
  }
  return `${item.display_name}：疲劳值 ${item.fatigue_score.toFixed(1)}（${item.level_label}）`
}

function onSelectMuscle(key: MuscleGroupKey): void {
  emit('select', key)
}

function onHoverMuscle(key: MuscleGroupKey | null): void {
  hoveredMuscleKey.value = key
}

function onKeySelect(event: KeyboardEvent, key: MuscleGroupKey): void {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    emit('select', key)
  }
}
</script>

<template>
  <section class="linear-card rounded-xl p-4 lg:p-5">
    <div class="flex flex-wrap items-center justify-between gap-3 border-b border-tint/[0.06] pb-3.5">
      <div class="flex flex-wrap items-center gap-2">
        <h2 class="text-[15px] font-semibold tracking-[-0.015em] text-linear-ink">
          近 72 小时肌群疲劳热力图
        </h2>
        <InfoTip
          text="疲劳值按近 72 小时时间衰减口径计算：0–39 为绿区、40–69 为琥珀区、70–100 为红区；红区肌群禁止高负荷超载。"
          label="查看疲劳热力图口径"
        />
      </div>

      <div class="flex flex-wrap items-center gap-3 text-xs text-linear-muted">
        <span class="inline-flex items-center gap-1.5">
          <span class="h-2 w-2 rounded-full bg-athletic-emerald" />
          绿区 0–39
        </span>
        <span class="inline-flex items-center gap-1.5">
          <span class="h-2 w-2 rounded-full bg-athletic-amber" />
          琥珀 40–69
        </span>
        <span class="inline-flex items-center gap-1.5">
          <span class="h-2 w-2 rounded-full bg-athletic-crimson" />
          深红 70–100
        </span>

        <div
          class="inline-flex overflow-hidden rounded-md border border-tint/[0.08] bg-linear-panel/90 font-mono text-[11px]"
          role="group"
          aria-label="热力图视图切换"
        >
          <button
            type="button"
            class="px-2.5 py-1 font-medium transition-colors"
            :aria-pressed="viewMode === '2d'"
            :class="
              viewMode === '2d'
                ? 'bg-linear-accent/[0.14] text-linear-accent-soft'
                : 'text-linear-muted hover:bg-tint/[0.05] hover:text-linear-ink'
            "
            @click="setViewMode('2d')"
          >
            2D
          </button>
          <button
            type="button"
            data-tour="heatmap-3d-toggle"
            class="border-l border-tint/[0.08] px-2.5 py-1 font-medium transition-colors"
            :aria-pressed="viewMode === '3d'"
            :disabled="is3dDisabled"
            :title="is3dDisabled ? '当前会话 3D 视图不可用，已回退 2D' : '切换至可旋转 3D 人体视图'"
            :class="
              is3dDisabled
                ? 'cursor-not-allowed text-linear-subtle/60 opacity-60'
                : viewMode === '3d'
                  ? 'bg-linear-accent/[0.14] text-linear-accent-soft'
                  : 'text-linear-muted hover:bg-tint/[0.05] hover:text-linear-ink'
            "
            @click="setViewMode('3d')"
          >
            3D
          </button>
        </div>
      </div>
    </div>

    <!-- 72h 恢复推演与今日课表预演沙盘控制条 -->
    <div
      class="mt-3.5 rounded-xl border p-3.5 transition-colors"
      :class="
        isSimulationActive
          ? 'border-linear-accent/45 bg-linear-accent/[0.07]'
          : 'border-tint/[0.06] bg-linear-panel/80'
      "
    >
      <div class="flex flex-wrap items-center justify-between gap-2.5">
        <div class="flex flex-wrap items-center gap-2">
          <span
            class="h-2 w-2 rounded-full transition-colors"
            :class="
              isSimulationActive
                ? 'animate-pulse bg-linear-accent-soft'
                : 'bg-athletic-emerald/80'
            "
          />
          <span class="text-xs font-semibold text-linear-ink">72h 恢复推演与课表预演</span>
          <span
            class="rounded border px-1.5 py-0.5 font-mono text-[10px]"
            :class="
              isSimulationActive
                ? 'border-linear-accent/45 bg-linear-accent/[0.16] text-indigo-200'
                : 'border-tint/[0.08] bg-tint/[0.03] text-linear-subtle'
            "
          >
            {{ simulationStateText }}
          </span>
          <span
            v-if="isSimulating"
            class="inline-flex items-center gap-1 font-mono text-[10px] text-linear-accent-soft"
            role="status"
            aria-live="polite"
          >
            <span
              class="h-3 w-3 animate-spin rounded-full border border-linear-accent-soft border-t-transparent"
            />
            推演计算中
          </span>
        </div>

        <div v-if="isSimulationActive" class="flex flex-wrap items-center gap-2">
          <span
            class="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[11px] tabular-nums"
            :class="readinessDeltaBadgeClass"
          >
            <span class="text-[10px] opacity-80">准备度</span>
            <span class="font-semibold">{{ readinessComparisonText }}</span>
            <span
              class="rounded border px-1.5 py-0.2 text-[10px]"
              :class="simulatedReadinessMeta.badgeClass"
            >
              {{ simulatedReadinessLabel }}
            </span>
          </span>
          <button
            type="button"
            class="rounded-md border border-tint/[0.12] bg-tint/[0.05] px-2.5 py-1 text-[11px] font-medium text-linear-ink transition hover:border-linear-accent/50 hover:bg-linear-accent/[0.16] hover:text-white"
            @click="onResetSimulation"
          >
            回到此刻
          </button>
        </div>
      </div>

      <div
        class="mt-3 grid grid-cols-1 items-center gap-3 border-t border-tint/[0.06] pt-3 lg:grid-cols-12"
      >
        <!-- Timeline Slider & Quick Presets -->
        <div class="space-y-2 lg:col-span-8">
          <div class="flex flex-wrap items-center gap-3">
            <label
              for="fatigue-timeline-slider"
              class="shrink-0 font-mono text-[11px] text-linear-muted"
            >
              时间轴偏移
            </label>
            <input
              id="fatigue-timeline-slider"
              type="range"
              min="0"
              max="72"
              step="6"
              :value="offsetHours"
              aria-label="72小时疲劳恢复推演时间轴"
              class="h-1.5 flex-1 cursor-pointer appearance-none rounded-lg bg-tint/[0.1] accent-indigo-400"
              @input="onTimelineSliderInput"
            />
            <span
              class="min-w-[48px] rounded border border-tint/[0.08] bg-linear-canvas/80 px-2 py-0.5 text-center font-mono text-xs font-semibold tabular-nums text-linear-ink"
            >
              {{ formatSimulationOffsetLabel(offsetHours) }}
            </span>
          </div>

          <div class="flex flex-wrap items-center gap-1.5">
            <button
              v-for="preset in SIMULATION_TIMELINE_PRESETS"
              :key="preset"
              type="button"
              class="rounded-md border px-2.5 py-1 font-mono text-[11px] transition-colors"
              :aria-pressed="offsetHours === preset"
              :class="
                offsetHours === preset
                  ? 'border-linear-accent/60 bg-linear-accent/[0.14] font-semibold text-linear-accent-soft'
                  : 'border-tint/[0.08] bg-linear-surface text-linear-muted hover:border-tint/[0.16] hover:text-linear-ink'
              "
              @click="onSelectPreset(preset)"
            >
              {{ formatSimulationOffsetLabel(preset) }}
            </button>
          </div>
        </div>

        <!-- Today's Plan Virtual Load Preview Toggle -->
        <div
          class="flex flex-col justify-center gap-1.5 rounded-lg border border-tint/[0.06] bg-linear-surface/80 px-3 py-2 lg:col-span-4"
        >
          <div class="flex items-center justify-between gap-2.5">
            <div class="min-w-0">
              <p class="text-xs font-medium text-linear-ink">预演今日课表负荷</p>
              <p class="truncate text-[10px] text-linear-subtle">
                {{
                  previewAvailability.enabled
                    ? previewTodayPlan && previewApplied
                      ? '已虚拟叠加今日课表（只读，不写库）'
                      : '模拟完成今日课表后的瞬时与衰减负荷'
                    : previewAvailability.disabledReason
                }}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              :aria-checked="previewTodayPlan"
              :disabled="!previewAvailability.enabled"
              :title="
                previewAvailability.enabled
                  ? '切换虚拟叠加今日课表负荷'
                  : (previewAvailability.disabledReason ?? '当前不可预演')
              "
              class="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-linear-accent"
              :class="
                !previewAvailability.enabled
                  ? 'cursor-not-allowed border-tint/[0.06] bg-tint/[0.04] opacity-45'
                  : previewTodayPlan
                    ? 'cursor-pointer border-linear-accent/70 bg-linear-accent/70'
                    : 'cursor-pointer border-tint/[0.14] bg-tint/[0.08] hover:border-tint/[0.24]'
              "
              @click="onTogglePreviewPlan"
            >
              <span
                class="inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform"
                :class="previewTodayPlan ? 'translate-x-4' : 'translate-x-0.5'"
              />
            </button>
          </div>
        </div>
      </div>

      <div
        v-if="simulationError"
        role="alert"
        class="mt-2.5 rounded-lg border border-athletic-crimson/35 bg-athletic-crimson/[0.08] px-3 py-1.5 text-[11px] text-rose-200"
      >
        {{ simulationError }}
      </div>
    </div>

    <div class="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-12">
      <!-- Left: Front & Back SVG Body Stage -->
      <div class="linear-dot-grid relative rounded-xl border border-tint/[0.06] p-4 lg:col-span-7">
        <!-- WebGL / Async Init Fallback Notice -->
        <div
          v-if="fallbackNotice"
          role="alert"
          class="mb-2 flex items-center justify-between gap-2 rounded-lg border border-athletic-amber/35 bg-athletic-amber/[0.09] px-3 py-1.5 text-[11px] text-amber-100"
        >
          <span>{{ fallbackNotice }}</span>
          <button
            type="button"
            aria-label="关闭提示"
            class="rounded px-1.5 py-0.5 text-amber-200/80 transition hover:bg-tint/[0.06] hover:text-linear-ink"
            @click="fallbackNotice = null"
          >
            ×
          </button>
        </div>

        <!-- Floating Hover Tooltip -->
        <div
          v-if="hoveredMuscle"
          class="pointer-events-none absolute left-3.5 right-3.5 z-10 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-tint/[0.1] bg-linear-panel/95 px-3 py-1.5 text-xs shadow-linear-elevated backdrop-blur"
          :class="fallbackNotice ? 'top-[54px]' : 'top-3'"
        >
          <div class="flex items-center gap-2">
            <span
              class="h-2 w-2 rounded-full"
              :class="getMuscleVisualTokens(hoveredMuscle.level).barClass"
            />
            <span class="font-medium text-linear-ink">{{ hoveredMuscle.display_name }}</span>
            <span
              class="rounded border border-tint/[0.07] bg-tint/[0.04] px-1.5 py-0.5 font-mono text-[10px] text-linear-muted"
            >
              {{ hoveredMuscle.view_side === 'front' ? '前视图' : '后视图' }}
            </span>
          </div>
          <div class="flex items-center gap-3 font-mono tabular-nums">
            <span :class="getMuscleVisualTokens(hoveredMuscle.level).textClass">
              疲劳 {{ hoveredMuscle.fatigue_score.toFixed(1) }}
            </span>
            <span
              v-if="isSimulationActive"
              class="rounded border px-1.5 py-0.5 text-[10px]"
              :class="getSimulationDeltaBadgeClass(hoveredMuscle.fatigue_delta, false)"
            >
              {{ formatFatigueDeltaBadge(hoveredMuscle.fatigue_delta) }}
            </span>
            <span class="text-linear-subtle">
              {{
                hoveredMuscle.hours_to_green > 0
                  ? `预计 ${hoveredMuscle.hours_to_green.toFixed(1)}h 回绿`
                  : '已恢复绿区'
              }}
            </span>
          </div>
        </div>

        <div v-if="viewMode === '2d'" class="grid grid-cols-2 gap-3 pt-5">
          <!-- FRONT VIEW SVG -->
          <div class="flex flex-col items-center">
            <span
              class="mb-2 rounded-md border border-tint/[0.07] bg-linear-panel/90 px-2.5 py-0.5 text-[10px] tracking-wider text-linear-muted"
            >
              前视图 · 4 区
            </span>
            <svg
              viewBox="0 0 220 420"
              class="h-[340px] w-full max-w-[230px] select-none"
              role="img"
              aria-label="人体前视图肌群疲劳热力图"
            >
              <defs>
                <filter id="muscle-glow-front" x="-20%" y="-20%" width="140%" height="140%">
                  <feGaussianBlur stdDeviation="2.8" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>

              <!-- Base Body Silhouette -->
              <g :fill="bodySilhouetteFill" :stroke="bodySilhouetteStroke" stroke-width="1.4">
                <circle cx="110" cy="36" r="20" />
                <rect x="100" y="55" width="20" height="16" rx="6" />
                <path
                  d="M66 74 C76 68 144 68 154 74 L174 96 L186 188 C187 196 175 198 171 190 L158 118 L151 206 L156 312 L152 392 C152 400 135 400 134 392 L127 298 L114 230 L106 230 L93 298 L86 392 C85 400 68 400 68 392 L64 312 L69 206 L62 118 L49 190 C45 198 33 196 34 188 L46 96 Z"
                />
              </g>

              <!-- Shoulders (Front Delts) -->
              <g
                data-muscle-key="shoulders"
                role="button"
                tabindex="0"
                :aria-label="getRegionLabel('shoulders')"
                class="cursor-pointer outline-none transition-all duration-200"
                :filter="
                  selectedMuscleKey === 'shoulders' || hoveredMuscleKey === 'shoulders'
                    ? 'url(#muscle-glow-front)'
                    : undefined
                "
                @mouseenter="onHoverMuscle('shoulders')"
                @mouseleave="onHoverMuscle(null)"
                @click="onSelectMuscle('shoulders')"
                @keydown="onKeySelect($event, 'shoulders')"
              >
                <path
                  d="M52 80 C62 72 74 74 78 86 L72 112 C60 112 50 104 48 92 Z"
                  :fill="getRegionFill('shoulders')"
                  :fill-opacity="getRegionOpacity('shoulders')"
                  :stroke="getRegionStroke('shoulders')"
                  :stroke-width="getRegionStrokeWidth('shoulders')"
                />
                <path
                  d="M168 80 C158 72 146 74 142 86 L148 112 C160 112 170 104 172 92 Z"
                  :fill="getRegionFill('shoulders')"
                  :fill-opacity="getRegionOpacity('shoulders')"
                  :stroke="getRegionStroke('shoulders')"
                  :stroke-width="getRegionStrokeWidth('shoulders')"
                />
              </g>

              <!-- Chest (Pectoralis Major) -->
              <g
                data-muscle-key="chest"
                role="button"
                tabindex="0"
                :aria-label="getRegionLabel('chest')"
                class="cursor-pointer outline-none transition-all duration-200"
                :filter="
                  selectedMuscleKey === 'chest' || hoveredMuscleKey === 'chest'
                    ? 'url(#muscle-glow-front)'
                    : undefined
                "
                @mouseenter="onHoverMuscle('chest')"
                @mouseleave="onHoverMuscle(null)"
                @click="onSelectMuscle('chest')"
                @keydown="onKeySelect($event, 'chest')"
              >
                <path
                  d="M78 85 C90 82 104 84 108 92 L108 124 C95 129 80 125 74 114 Z"
                  :fill="getRegionFill('chest')"
                  :fill-opacity="getRegionOpacity('chest')"
                  :stroke="getRegionStroke('chest')"
                  :stroke-width="getRegionStrokeWidth('chest')"
                />
                <path
                  d="M142 85 C130 82 116 84 112 92 L112 124 C125 129 140 125 146 114 Z"
                  :fill="getRegionFill('chest')"
                  :fill-opacity="getRegionOpacity('chest')"
                  :stroke="getRegionStroke('chest')"
                  :stroke-width="getRegionStrokeWidth('chest')"
                />
              </g>

              <!-- Abs (Core) -->
              <g
                data-muscle-key="abs"
                role="button"
                tabindex="0"
                :aria-label="getRegionLabel('abs')"
                class="cursor-pointer outline-none transition-all duration-200"
                :filter="
                  selectedMuscleKey === 'abs' || hoveredMuscleKey === 'abs'
                    ? 'url(#muscle-glow-front)'
                    : undefined
                "
                @mouseenter="onHoverMuscle('abs')"
                @mouseleave="onHoverMuscle(null)"
                @click="onSelectMuscle('abs')"
                @keydown="onKeySelect($event, 'abs')"
              >
                <rect
                  x="88"
                  y="132"
                  width="20"
                  height="22"
                  rx="5"
                  :fill="getRegionFill('abs')"
                  :fill-opacity="getRegionOpacity('abs')"
                  :stroke="getRegionStroke('abs')"
                  :stroke-width="getRegionStrokeWidth('abs')"
                />
                <rect
                  x="112"
                  y="132"
                  width="20"
                  height="22"
                  rx="5"
                  :fill="getRegionFill('abs')"
                  :fill-opacity="getRegionOpacity('abs')"
                  :stroke="getRegionStroke('abs')"
                  :stroke-width="getRegionStrokeWidth('abs')"
                />
                <rect
                  x="89"
                  y="158"
                  width="19"
                  height="22"
                  rx="5"
                  :fill="getRegionFill('abs')"
                  :fill-opacity="getRegionOpacity('abs')"
                  :stroke="getRegionStroke('abs')"
                  :stroke-width="getRegionStrokeWidth('abs')"
                />
                <rect
                  x="112"
                  y="158"
                  width="19"
                  height="22"
                  rx="5"
                  :fill="getRegionFill('abs')"
                  :fill-opacity="getRegionOpacity('abs')"
                  :stroke="getRegionStroke('abs')"
                  :stroke-width="getRegionStrokeWidth('abs')"
                />
                <path
                  d="M91 184 L129 184 L122 208 L98 208 Z"
                  :fill="getRegionFill('abs')"
                  :fill-opacity="getRegionOpacity('abs')"
                  :stroke="getRegionStroke('abs')"
                  :stroke-width="getRegionStrokeWidth('abs')"
                />
              </g>

              <!-- Quads (Quadriceps) -->
              <g
                data-muscle-key="quads"
                role="button"
                tabindex="0"
                :aria-label="getRegionLabel('quads')"
                class="cursor-pointer outline-none transition-all duration-200"
                :filter="
                  selectedMuscleKey === 'quads' || hoveredMuscleKey === 'quads'
                    ? 'url(#muscle-glow-front)'
                    : undefined
                "
                @mouseenter="onHoverMuscle('quads')"
                @mouseleave="onHoverMuscle(null)"
                @click="onSelectMuscle('quads')"
                @keydown="onKeySelect($event, 'quads')"
              >
                <path
                  d="M72 222 C84 218 98 222 104 238 L98 308 C88 314 75 310 70 296 Z"
                  :fill="getRegionFill('quads')"
                  :fill-opacity="getRegionOpacity('quads')"
                  :stroke="getRegionStroke('quads')"
                  :stroke-width="getRegionStrokeWidth('quads')"
                />
                <path
                  d="M148 222 C136 218 122 222 116 238 L122 308 C132 314 145 310 150 296 Z"
                  :fill="getRegionFill('quads')"
                  :fill-opacity="getRegionOpacity('quads')"
                  :stroke="getRegionStroke('quads')"
                  :stroke-width="getRegionStrokeWidth('quads')"
                />
              </g>
            </svg>
          </div>

          <!-- BACK VIEW SVG -->
          <div class="flex flex-col items-center">
            <span
              class="mb-2 rounded-md border border-tint/[0.07] bg-linear-panel/90 px-2.5 py-0.5 text-[10px] tracking-wider text-linear-muted"
            >
              后视图 · 6 区
            </span>
            <svg
              viewBox="0 0 220 420"
              class="h-[340px] w-full max-w-[230px] select-none"
              role="img"
              aria-label="人体后视图肌群疲劳热力图"
            >
              <defs>
                <filter id="muscle-glow-back" x="-20%" y="-20%" width="140%" height="140%">
                  <feGaussianBlur stdDeviation="2.8" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>

              <!-- Base Body Silhouette -->
              <g :fill="bodySilhouetteFill" :stroke="bodySilhouetteStroke" stroke-width="1.4">
                <circle cx="110" cy="36" r="20" />
                <rect x="100" y="55" width="20" height="16" rx="6" />
                <path
                  d="M66 74 C76 68 144 68 154 74 L174 96 L186 188 C187 196 175 198 171 190 L158 118 L151 206 L156 312 L152 392 C152 400 135 400 134 392 L127 298 L114 230 L106 230 L93 298 L86 392 C85 400 68 400 68 392 L64 312 L69 206 L62 118 L49 190 C45 198 33 196 34 188 L46 96 Z"
                />
              </g>

              <!-- Upper Back (Traps & Lats) -->
              <g
                data-muscle-key="upper_back"
                role="button"
                tabindex="0"
                :aria-label="getRegionLabel('upper_back')"
                class="cursor-pointer outline-none transition-all duration-200"
                :filter="
                  selectedMuscleKey === 'upper_back' || hoveredMuscleKey === 'upper_back'
                    ? 'url(#muscle-glow-back)'
                    : undefined
                "
                @mouseenter="onHoverMuscle('upper_back')"
                @mouseleave="onHoverMuscle(null)"
                @click="onSelectMuscle('upper_back')"
                @keydown="onKeySelect($event, 'upper_back')"
              >
                <path
                  d="M74 82 C88 73 132 73 146 82 L150 116 L134 156 L110 148 L86 156 L70 116 Z"
                  :fill="getRegionFill('upper_back')"
                  :fill-opacity="getRegionOpacity('upper_back')"
                  :stroke="getRegionStroke('upper_back')"
                  :stroke-width="getRegionStrokeWidth('upper_back')"
                />
              </g>

              <!-- Triceps -->
              <g
                data-muscle-key="triceps"
                role="button"
                tabindex="0"
                :aria-label="getRegionLabel('triceps')"
                class="cursor-pointer outline-none transition-all duration-200"
                :filter="
                  selectedMuscleKey === 'triceps' || hoveredMuscleKey === 'triceps'
                    ? 'url(#muscle-glow-back)'
                    : undefined
                "
                @mouseenter="onHoverMuscle('triceps')"
                @mouseleave="onHoverMuscle(null)"
                @click="onSelectMuscle('triceps')"
                @keydown="onKeySelect($event, 'triceps')"
              >
                <path
                  d="M48 96 L64 102 L60 148 L43 144 Z"
                  :fill="getRegionFill('triceps')"
                  :fill-opacity="getRegionOpacity('triceps')"
                  :stroke="getRegionStroke('triceps')"
                  :stroke-width="getRegionStrokeWidth('triceps')"
                />
                <path
                  d="M172 96 L156 102 L160 148 L177 144 Z"
                  :fill="getRegionFill('triceps')"
                  :fill-opacity="getRegionOpacity('triceps')"
                  :stroke="getRegionStroke('triceps')"
                  :stroke-width="getRegionStrokeWidth('triceps')"
                />
              </g>

              <!-- Lower Back (Lumbar Erectors) -->
              <g
                data-muscle-key="lower_back"
                role="button"
                tabindex="0"
                :aria-label="getRegionLabel('lower_back')"
                class="cursor-pointer outline-none transition-all duration-200"
                :filter="
                  selectedMuscleKey === 'lower_back' || hoveredMuscleKey === 'lower_back'
                    ? 'url(#muscle-glow-back)'
                    : undefined
                "
                @mouseenter="onHoverMuscle('lower_back')"
                @mouseleave="onHoverMuscle(null)"
                @click="onSelectMuscle('lower_back')"
                @keydown="onKeySelect($event, 'lower_back')"
              >
                <path
                  d="M88 158 L110 152 L132 158 L128 194 L110 198 L92 194 Z"
                  :fill="getRegionFill('lower_back')"
                  :fill-opacity="getRegionOpacity('lower_back')"
                  :stroke="getRegionStroke('lower_back')"
                  :stroke-width="getRegionStrokeWidth('lower_back')"
                />
              </g>

              <!-- Glutes -->
              <g
                data-muscle-key="glutes"
                role="button"
                tabindex="0"
                :aria-label="getRegionLabel('glutes')"
                class="cursor-pointer outline-none transition-all duration-200"
                :filter="
                  selectedMuscleKey === 'glutes' || hoveredMuscleKey === 'glutes'
                    ? 'url(#muscle-glow-back)'
                    : undefined
                "
                @mouseenter="onHoverMuscle('glutes')"
                @mouseleave="onHoverMuscle(null)"
                @click="onSelectMuscle('glutes')"
                @keydown="onKeySelect($event, 'glutes')"
              >
                <path
                  d="M72 200 C85 196 102 198 108 206 L108 238 C94 242 78 238 70 226 Z"
                  :fill="getRegionFill('glutes')"
                  :fill-opacity="getRegionOpacity('glutes')"
                  :stroke="getRegionStroke('glutes')"
                  :stroke-width="getRegionStrokeWidth('glutes')"
                />
                <path
                  d="M148 200 C135 196 118 198 112 206 L112 238 C126 242 142 238 150 226 Z"
                  :fill="getRegionFill('glutes')"
                  :fill-opacity="getRegionOpacity('glutes')"
                  :stroke="getRegionStroke('glutes')"
                  :stroke-width="getRegionStrokeWidth('glutes')"
                />
              </g>

              <!-- Hamstrings -->
              <g
                data-muscle-key="hamstrings"
                role="button"
                tabindex="0"
                :aria-label="getRegionLabel('hamstrings')"
                class="cursor-pointer outline-none transition-all duration-200"
                :filter="
                  selectedMuscleKey === 'hamstrings' || hoveredMuscleKey === 'hamstrings'
                    ? 'url(#muscle-glow-back)'
                    : undefined
                "
                @mouseenter="onHoverMuscle('hamstrings')"
                @mouseleave="onHoverMuscle(null)"
                @click="onSelectMuscle('hamstrings')"
                @keydown="onKeySelect($event, 'hamstrings')"
              >
                <path
                  d="M72 246 C84 244 98 246 104 252 L98 310 C87 314 76 310 72 300 Z"
                  :fill="getRegionFill('hamstrings')"
                  :fill-opacity="getRegionOpacity('hamstrings')"
                  :stroke="getRegionStroke('hamstrings')"
                  :stroke-width="getRegionStrokeWidth('hamstrings')"
                />
                <path
                  d="M148 246 C136 244 122 246 116 252 L122 310 C133 314 144 310 148 300 Z"
                  :fill="getRegionFill('hamstrings')"
                  :fill-opacity="getRegionOpacity('hamstrings')"
                  :stroke="getRegionStroke('hamstrings')"
                  :stroke-width="getRegionStrokeWidth('hamstrings')"
                />
              </g>

              <!-- Calves -->
              <g
                data-muscle-key="calves"
                role="button"
                tabindex="0"
                :aria-label="getRegionLabel('calves')"
                class="cursor-pointer outline-none transition-all duration-200"
                :filter="
                  selectedMuscleKey === 'calves' || hoveredMuscleKey === 'calves'
                    ? 'url(#muscle-glow-back)'
                    : undefined
                "
                @mouseenter="onHoverMuscle('calves')"
                @mouseleave="onHoverMuscle(null)"
                @click="onSelectMuscle('calves')"
                @keydown="onKeySelect($event, 'calves')"
              >
                <path
                  d="M72 322 C80 318 92 320 96 330 L90 376 C82 380 74 376 70 364 Z"
                  :fill="getRegionFill('calves')"
                  :fill-opacity="getRegionOpacity('calves')"
                  :stroke="getRegionStroke('calves')"
                  :stroke-width="getRegionStrokeWidth('calves')"
                />
                <path
                  d="M148 322 C140 318 128 320 124 330 L130 376 C138 380 146 376 150 364 Z"
                  :fill="getRegionFill('calves')"
                  :fill-opacity="getRegionOpacity('calves')"
                  :stroke="getRegionStroke('calves')"
                  :stroke-width="getRegionStrokeWidth('calves')"
                />
              </g>
            </svg>
          </div>
        </div>

        <!-- 3D Procedural Body Stage (lazy-loaded) -->
        <MuscleBody3dStage
          v-else
          :muscles="muscles"
          :selected-muscle-key="selectedMuscleKey"
          :hovered-muscle-key="hoveredMuscleKey"
          @hover="onHoverMuscle"
          @select="onSelectMuscle"
          @fallback="handle3dFallback"
        />

        <!-- 10-Muscle Quick Selector Strip -->
        <div class="mt-4 border-t border-tint/[0.06] pt-3">
          <div class="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
            <button
              v-for="item in [...frontMuscles, ...backMuscles]"
              :key="item.muscle_key"
              type="button"
              class="flex items-center justify-between rounded-md border px-2 py-1.5 text-left text-[11px] transition-all"
              :class="
                item.muscle_key === selectedMuscleKey
                  ? 'border-linear-accent/60 bg-linear-accent/[0.14] text-linear-accent-soft'
                  : 'border-tint/[0.06] bg-linear-panel/90 text-linear-muted hover:border-tint/[0.12] hover:bg-linear-elevated hover:text-linear-ink'
              "
              @mouseenter="onHoverMuscle(item.muscle_key)"
              @mouseleave="onHoverMuscle(null)"
              @click="onSelectMuscle(item.muscle_key)"
            >
              <span class="flex min-w-0 items-center gap-1.5 truncate">
                <span
                  class="h-1.5 w-1.5 shrink-0 rounded-full"
                  :class="getMuscleVisualTokens(item.level).barClass"
                />
                <span class="truncate">{{ item.display_name }}</span>
              </span>
              <span class="ml-1 font-mono text-[10px] tabular-nums text-linear-subtle">
                {{ Math.round(item.fatigue_score) }}
              </span>
            </button>
          </div>
        </div>
      </div>

      <!-- Right: Selected Muscle Detail & Guidance Panel (Linear Inspector) -->
      <div
        v-if="selectedMuscle && selectedGuidance"
        class="linear-subcard flex flex-col justify-between rounded-xl p-4 lg:col-span-5"
      >
        <div class="space-y-3.5">
          <div class="flex items-start justify-between gap-3">
            <div>
              <div class="flex items-center gap-2">
                <h3 class="text-base font-semibold tracking-[-0.015em] text-linear-ink">
                  {{ selectedMuscle.display_name }}
                </h3>
                <span
                  class="rounded border border-tint/[0.08] bg-tint/[0.03] px-1.5 py-0.5 font-mono text-[10px] text-linear-muted"
                >
                  {{ selectedMuscle.view_side === 'front' ? '前视图' : '后视图' }}
                </span>
              </div>
            </div>
            <span
              class="rounded-md border px-2 py-0.5 text-xs font-medium"
              :class="selectedTokens.badgeClass"
            >
              {{ selectedMuscle.level_label }}
            </span>
          </div>

          <!-- Fatigue Score & Threshold Bar -->
          <div class="linear-inset rounded-lg p-3.5">
            <div class="flex items-baseline justify-between gap-2">
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-xs text-linear-muted">
                  {{ isSimulationActive ? '推演 72h 残余疲劳值' : '当前 72h 残余疲劳值' }}
                </span>
                <span
                  v-if="isSimulationActive"
                  class="rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums"
                  :class="getSimulationDeltaBadgeClass(selectedMuscle.fatigue_delta, false)"
                >
                  较此刻 {{ formatFatigueDeltaBadge(selectedMuscle.fatigue_delta) }}
                </span>
              </div>
              <span
                class="font-mono text-2xl font-semibold tabular-nums"
                :class="selectedTokens.textClass"
              >
                {{ selectedMuscle.fatigue_score.toFixed(1) }}
                <span class="text-xs font-normal text-linear-subtle">/ 100</span>
              </span>
            </div>

            <div class="relative mt-2.5 h-2 w-full overflow-hidden rounded-full bg-tint/[0.07]">
              <div
                class="h-full rounded-full transition-all duration-300"
                :class="selectedTokens.barClass"
                :style="{ width: `${Math.min(100, selectedMuscle.fatigue_score)}%` }"
              />
              <span
                class="absolute bottom-0 top-0 w-px bg-tint/40"
                style="left: 40%"
                title="40 分琥珀阈值"
              />
              <span
                class="absolute bottom-0 top-0 w-px bg-rose-300/80"
                style="left: 70%"
                title="70 分红区禁载阈值"
              />
            </div>

            <div class="mt-1.5 flex justify-between font-mono text-[10px] text-linear-subtle">
              <span>0 绿区</span>
              <span>40 琥珀</span>
              <span>70 红区</span>
              <span>100</span>
            </div>
          </div>

          <!-- Key Telemetry Rows -->
          <div class="grid grid-cols-2 gap-2.5">
            <div class="rounded-lg border border-tint/[0.06] bg-linear-surface p-3">
              <p class="text-[11px] text-linear-subtle">预计恢复至绿区</p>
              <p class="mt-1 font-mono text-sm font-semibold tabular-nums text-linear-ink">
                {{
                  selectedMuscle.hours_to_green > 0
                    ? `${selectedMuscle.hours_to_green.toFixed(1)} 小时`
                    : '已恢复 (0h)'
                }}
              </p>
            </div>
            <div class="rounded-lg border border-tint/[0.06] bg-linear-surface p-3">
              <p class="text-[11px] text-linear-subtle">近 72h 有效负荷</p>
              <p
                class="mt-1 font-mono text-sm font-semibold tabular-nums text-linear-accent-soft"
              >
                {{ selectedMuscle.effective_load_72h.toFixed(1) }}
              </p>
            </div>
          </div>

          <div class="rounded-lg border border-tint/[0.06] bg-linear-surface p-3 text-xs">
            <div class="flex items-center justify-between gap-2">
              <span class="text-linear-subtle">最近主要刺激来源</span>
              <span class="font-mono text-[11px] text-linear-subtle">
                {{ formatRelativeStimulusTime(selectedMuscle.last_stimulus_at, calculatedAt) }}
              </span>
            </div>
            <p class="mt-1 font-medium text-linear-ink">
              {{ selectedMuscle.last_stimulus_source ?? '近 72 小时内暂无直接训练刺激记录' }}
            </p>
          </div>

          <!-- Action Guidance / Overtraining Alert -->
          <div
            class="rounded-lg border p-3.5 text-xs"
            :class="
              selectedGuidance.tone === 'danger'
                ? 'border-athletic-crimson/35 bg-athletic-crimson/[0.07] text-rose-100'
                : selectedGuidance.tone === 'caution'
                  ? 'border-athletic-amber/35 bg-athletic-amber/[0.07] text-amber-100'
                  : 'border-athletic-emerald/30 bg-athletic-emerald/[0.06] text-emerald-100'
            "
          >
            <p class="font-medium">{{ selectedGuidance.headline }}</p>
            <p class="mt-1.5 leading-relaxed opacity-85">{{ selectedGuidance.detail }}</p>

            <div class="mt-3">
              <p class="text-[11px] font-medium opacity-75">
                {{
                  selectedGuidance.tone === 'danger'
                    ? '安全替代 / 低负荷恢复推荐：'
                    : '适配训练动作推荐：'
                }}
              </p>
              <div class="mt-1.5 flex flex-wrap gap-1.5">
                <span
                  v-for="exName in selectedGuidance.recommendedExercises"
                  :key="exName"
                  class="rounded-md border border-tint/[0.1] bg-linear-canvas/70 px-2 py-0.5 text-[11px] text-linear-ink"
                >
                  {{ exName }}
                </span>
              </div>
            </div>

            <div
              v-if="selectedGuidance.matchedTodayExercises.length > 0"
              class="mt-2.5 border-t border-tint/[0.08] pt-2 text-[11px]"
            >
              今日课表涉及动作：
              <span class="font-medium">
                {{ selectedGuidance.matchedTodayExercises.join('、') }}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>
