<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  formatRelativeStimulusTime,
  getMuscleActionGuidance,
  getMuscleVisualTokens,
} from '@/components/dashboardFormatters'
import type { MuscleFatigueItem, MuscleGroupKey, WorkoutPlanDay } from '@/services/types'

const props = defineProps<{
  muscles: MuscleFatigueItem[]
  selectedMuscleKey: MuscleGroupKey
  todayPlan: WorkoutPlanDay | null
  calculatedAt: string
}>()

const emit = defineEmits<{
  select: [muscleKey: MuscleGroupKey]
}>()

const hoveredMuscleKey = ref<MuscleGroupKey | null>(null)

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
    return '#F8FAFC'
  }
  if (hoveredMuscleKey.value === key) {
    return '#E2E8F0'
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
    <div class="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-3.5">
      <div>
        <p class="linear-kicker font-mono">72H Muscle Fatigue Heatmap · 10 Standard Zones</p>
        <h2 class="mt-0.5 text-[15px] font-semibold tracking-[-0.015em] text-linear-ink">
          近 72 小时交互式人体肌群疲劳热力图
        </h2>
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
      </div>
    </div>

    <div class="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-12">
      <!-- Left: Front & Back SVG Body Stage -->
      <div class="linear-dot-grid relative rounded-xl border border-white/[0.06] p-4 lg:col-span-7">
        <!-- Floating Hover Tooltip -->
        <div
          v-if="hoveredMuscle"
          class="pointer-events-none absolute left-3.5 right-3.5 top-3 z-10 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.1] bg-linear-panel/95 px-3 py-1.5 text-xs shadow-linear-elevated backdrop-blur"
        >
          <div class="flex items-center gap-2">
            <span
              class="h-2 w-2 rounded-full"
              :class="getMuscleVisualTokens(hoveredMuscle.level).barClass"
            />
            <span class="font-medium text-linear-ink">{{ hoveredMuscle.display_name }}</span>
            <span
              class="rounded border border-white/[0.07] bg-white/[0.04] px-1.5 py-0.5 font-mono text-[10px] text-linear-muted"
            >
              {{ hoveredMuscle.view_side === 'front' ? '前视图' : '后视图' }}
            </span>
          </div>
          <div class="flex items-center gap-3 font-mono tabular-nums">
            <span :class="getMuscleVisualTokens(hoveredMuscle.level).textClass">
              疲劳 {{ hoveredMuscle.fatigue_score.toFixed(1) }}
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

        <div class="grid grid-cols-2 gap-3 pt-5">
          <!-- FRONT VIEW SVG -->
          <div class="flex flex-col items-center">
            <span
              class="mb-2 rounded-md border border-white/[0.07] bg-linear-panel/90 px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-linear-muted"
            >
              FRONT · 前视图 (4)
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
              <g fill="#17191E" stroke="#2D3039" stroke-width="1.4">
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
              class="mb-2 rounded-md border border-white/[0.07] bg-linear-panel/90 px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-linear-muted"
            >
              BACK · 后视图 (6)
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
              <g fill="#17191E" stroke="#2D3039" stroke-width="1.4">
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

        <!-- 10-Muscle Quick Selector Strip -->
        <div class="mt-4 border-t border-white/[0.06] pt-3">
          <div class="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
            <button
              v-for="item in [...frontMuscles, ...backMuscles]"
              :key="item.muscle_key"
              type="button"
              class="flex items-center justify-between rounded-md border px-2 py-1.5 text-left text-[11px] transition-all"
              :class="
                item.muscle_key === selectedMuscleKey
                  ? 'border-linear-accent/60 bg-linear-accent/[0.14] text-white'
                  : 'border-white/[0.06] bg-linear-panel/90 text-linear-muted hover:border-white/[0.12] hover:bg-linear-elevated hover:text-linear-ink'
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
                  class="rounded border border-white/[0.08] bg-white/[0.03] px-1.5 py-0.5 font-mono text-[10px] text-linear-muted"
                >
                  {{ selectedMuscle.view_side === 'front' ? '前视图' : '后视图' }}
                </span>
              </div>
              <p class="mt-0.5 font-mono text-[11px] text-linear-subtle">
                zone_key: {{ selectedMuscle.muscle_key }}
              </p>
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
            <div class="flex items-baseline justify-between">
              <span class="text-xs text-linear-muted">当前 72h 残余疲劳值</span>
              <span
                class="font-mono text-2xl font-semibold tabular-nums"
                :class="selectedTokens.textClass"
              >
                {{ selectedMuscle.fatigue_score.toFixed(1) }}
                <span class="text-xs font-normal text-linear-subtle">/ 100</span>
              </span>
            </div>

            <div class="relative mt-2.5 h-2 w-full overflow-hidden rounded-full bg-white/[0.07]">
              <div
                class="h-full rounded-full transition-all duration-300"
                :class="selectedTokens.barClass"
                :style="{ width: `${Math.min(100, selectedMuscle.fatigue_score)}%` }"
              />
              <span
                class="absolute bottom-0 top-0 w-px bg-white/40"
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
            <div class="rounded-lg border border-white/[0.06] bg-linear-surface p-3">
              <p class="text-[11px] text-linear-subtle">预计恢复至绿区</p>
              <p class="mt-1 font-mono text-sm font-semibold tabular-nums text-linear-ink">
                {{
                  selectedMuscle.hours_to_green > 0
                    ? `${selectedMuscle.hours_to_green.toFixed(1)} 小时`
                    : '已恢复 (0h)'
                }}
              </p>
            </div>
            <div class="rounded-lg border border-white/[0.06] bg-linear-surface p-3">
              <p class="text-[11px] text-linear-subtle">近 72h 有效负荷</p>
              <p
                class="mt-1 font-mono text-sm font-semibold tabular-nums text-linear-accent-soft"
              >
                {{ selectedMuscle.effective_load_72h.toFixed(1) }}
              </p>
            </div>
          </div>

          <div class="rounded-lg border border-white/[0.06] bg-linear-surface p-3 text-xs">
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
                  class="rounded-md border border-white/[0.1] bg-linear-canvas/70 px-2 py-0.5 text-[11px] text-linear-ink"
                >
                  {{ exName }}
                </span>
              </div>
            </div>

            <div
              v-if="selectedGuidance.matchedTodayExercises.length > 0"
              class="mt-2.5 border-t border-white/[0.08] pt-2 text-[11px]"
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
