<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import InfoTip from '@/components/InfoTip.vue'
import {
  type AdaptStepStatus,
  type ReasoningBasisKind,
  buildReasoningBasisItems,
  computeAdaptStepStates,
  computeTypewriterProgress,
  formatWaitedSeconds,
  getAdaptSourceMeta,
  getStepStatusMeta,
} from '@/components/adaptReasoningSteps'
import { formatConstraintLabel, formatFallbackReason } from '@/components/dashboardFormatters'
import type { PlanAdaptResponse } from '@/services/types'

const props = defineProps<{
  /** 本次请求开始时间（ms 时间戳，由父组件在每次发起请求时刷新） */
  startedAt: number
  /** 当前请求是否仍在进行中 */
  isAdapting: boolean
  /** 当前这次请求返回的响应（新请求发起时父组件会先置为 null，杜绝串用旧响应） */
  response: PlanAdaptResponse | null
  /** 当前这次请求的错误信息（非空且非请求中即失败态） */
  error: string | null
}>()

const emit = defineEmits<{
  retry: []
}>()

const TICK_INTERVAL_MS = 16
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'

const nowMs = ref<number>(props.startedAt)
const responseReceivedAtMs = ref<number | null>(props.response ? Date.now() : null)
const expandedAll = ref(false)
const reducedMotion = ref(false)

let ticker: ReturnType<typeof setInterval> | null = null
let motionQuery: MediaQueryList | null = null

const phase = computed<'pending' | 'success' | 'error'>(() => {
  if (props.error !== null && !props.isAdapting) {
    return 'error'
  }
  if (props.response !== null && !props.isAdapting) {
    return 'success'
  }
  return 'pending'
})

const stepStates = computed(() =>
  computeAdaptStepStates({
    startedAt: props.startedAt,
    now: nowMs.value,
    hasReturned: phase.value === 'success',
    hasFailed: phase.value === 'error',
  }),
)

const visibleSteps = computed(() => stepStates.value.filter((step) => step.visible))

const elapsedSinceStartMs = computed(() => Math.max(0, nowMs.value - props.startedAt))

const reasoningItems = computed(() =>
  props.response ? buildReasoningBasisItems(props.response) : [],
)

const typewriterElapsedMs = computed(() => {
  if (responseReceivedAtMs.value === null) {
    return 0
  }
  return Math.max(0, nowMs.value - responseReceivedAtMs.value)
})

const typewriterResult = computed(() =>
  computeTypewriterProgress(
    reasoningItems.value.map((item) => item.text),
    typewriterElapsedMs.value,
    {
      // reducedMotion 为 true 时（系统减少动态效果或用户点击展开全部）直接返回全文
      reducedMotion: reducedMotion.value || expandedAll.value,
    },
  ),
)

const isAllTypewriterComplete = computed(() => typewriterResult.value.isAllComplete)

const visibleReasoningRows = computed(() =>
  reasoningItems.value.flatMap((item, index) => {
    const progress = typewriterResult.value.items[index]
    if (!progress || !progress.started) {
      return []
    }
    return [{ key: item.key, item, progress }]
  }),
)

const sourceMeta = computed(() =>
  props.response ? getAdaptSourceMeta(props.response.orchestration_source) : null,
)

const headerTitle = computed(() => {
  if (phase.value === 'success') {
    return '课表调优推理依据'
  }
  if (phase.value === 'error') {
    return '课表调优未完成'
  }
  return '课表调优推理步骤'
})

const liveStatusText = computed(() => {
  if (phase.value === 'success') {
    const label = sourceMeta.value ? sourceMeta.value.label : ''
    return `课表调优已返回，真实来源：${label}，推理依据共 ${reasoningItems.value.length} 条。`
  }
  if (phase.value === 'error') {
    return `课表调优请求失败：${props.error ?? ''}`
  }
  const activeStep = stepStates.value.find((step) => step.status === 'active')
  return activeStep ? `正在进行：${activeStep.label}` : '正在准备课表调优'
})

const shouldTick = computed(() => {
  if (phase.value === 'pending') {
    return true
  }
  if (phase.value === 'success') {
    return !reducedMotion.value && !expandedAll.value && !isAllTypewriterComplete.value
  }
  return false
})

function startTicker(): void {
  if (ticker !== null) {
    return
  }
  nowMs.value = Date.now()
  ticker = setInterval(() => {
    nowMs.value = Date.now()
  }, TICK_INTERVAL_MS)
}

function stopTicker(): void {
  if (ticker !== null) {
    clearInterval(ticker)
    ticker = null
  }
}

function syncTicker(): void {
  if (shouldTick.value) {
    startTicker()
  } else {
    stopTicker()
  }
}

function onMotionPreferenceChange(event: MediaQueryListEvent): void {
  reducedMotion.value = event.matches
}

watch(shouldTick, syncTicker)

watch(
  () => props.response,
  (next, prev) => {
    if (next && next !== prev) {
      const arrivedAt = Date.now()
      responseReceivedAtMs.value = arrivedAt
      nowMs.value = arrivedAt
      expandedAll.value = false
      syncTicker()
    }
  },
)

onMounted(() => {
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    motionQuery = window.matchMedia(REDUCED_MOTION_QUERY)
    reducedMotion.value = motionQuery.matches
    motionQuery.addEventListener('change', onMotionPreferenceChange)
  }
  syncTicker()
})

onBeforeUnmount(() => {
  stopTicker()
  if (motionQuery) {
    motionQuery.removeEventListener('change', onMotionPreferenceChange)
    motionQuery = null
  }
})

function expandAll(): void {
  expandedAll.value = true
  nowMs.value = Date.now()
  stopTicker()
}

function expandAllIfTyping(): void {
  if (!isAllTypewriterComplete.value) {
    expandAll()
  }
}

function stepRowClass(status: AdaptStepStatus): string {
  switch (status) {
    case 'active':
      return 'border-linear-accent/40 bg-linear-canvas'
    case 'error':
      return 'border-athletic-crimson/35 bg-linear-canvas'
    case 'done':
      return 'border-tint/[0.06] bg-linear-canvas'
    case 'pending':
    default:
      return 'border-tint/[0.05] bg-linear-canvas'
  }
}

function categoryChipClass(kind: ReasoningBasisKind): string {
  if (kind === 'guardrail') {
    return 'border-athletic-crimson/30 text-rose-200'
  }
  if (kind === 'tag') {
    return 'border-linear-accent/35 text-indigo-200'
  }
  return 'border-tint/[0.08] text-linear-muted'
}
</script>

<template>
  <section
    class="overflow-hidden rounded-xl border bg-linear-panel shadow-linear-card transition-colors"
    :class="
      phase === 'error'
        ? 'border-athletic-crimson/35'
        : 'border-linear-accent/30'
    "
    aria-label="课表调优推理过程与依据"
  >
    <p class="sr-only" role="status" aria-live="polite">{{ liveStatusText }}</p>

    <!-- Header: title + InfoTip + phase-specific source / timer -->
    <div
      class="flex flex-wrap items-center justify-between gap-2 border-b border-tint/[0.06] bg-linear-canvas px-4 py-2.5"
    >
      <div class="flex flex-wrap items-center gap-1.5">
        <h3 class="text-[13px] font-semibold tracking-[-0.01em] text-linear-ink">
          {{ headerTitle }}
        </h3>
        <InfoTip
          text="步骤为前端进度展示：前两步整理页面已加载的疲劳与胶囊数据；调用智能编排、安全护栏与课表差异均须待后端真实响应返回后才标记完成。上游模型硬超时 ≤ 3.0s，超时或异常会自动切换规则引擎并如实标注真实来源。"
          label="查看推理步骤与降级口径说明"
        />
      </div>

      <div class="flex flex-wrap items-center gap-1.5">
        <span v-if="phase === 'pending'" class="text-[11px] text-linear-subtle">
          已等待
          <span class="font-mono tabular-nums">{{ formatWaitedSeconds(elapsedSinceStartMs) }}</span>
          秒
        </span>

        <template v-if="phase === 'success' && response && sourceMeta">
          <span
            class="rounded-md border px-2 py-0.5 text-[11px] font-medium"
            :class="sourceMeta.badgeClass"
          >
            {{ sourceMeta.label }}
          </span>
          <InfoTip
            v-if="response.fallback_reason"
            :text="formatFallbackReason(response.fallback_reason)"
            label="查看降级原因"
          />
          <span
            v-if="response.guardrail_triggered"
            class="rounded-md border border-athletic-crimson/35 bg-athletic-crimson/[0.08] px-2 py-0.5 text-[11px] font-medium text-rose-200"
          >
            安全护栏已介入修正
          </span>
          <span class="font-mono text-[11px] tabular-nums text-linear-subtle">
            #{{ response.revision_id }} · {{ response.latency_ms }} ms
          </span>
        </template>
      </div>
    </div>

    <!-- Steps: appear sequentially; spinner on active, checkmark on done -->
    <div class="px-4 pt-3">
      <TransitionGroup tag="ol" name="adapt-step" class="space-y-1.5" aria-label="调优进度步骤">
        <li
          v-for="step in visibleSteps"
          :key="step.key"
          class="flex items-center gap-2.5 rounded-lg border px-3 py-1.5"
          :class="stepRowClass(step.status)"
          :aria-current="step.status === 'active' ? 'step' : undefined"
        >
          <span class="flex h-4 w-4 shrink-0 items-center justify-center">
            <svg
              v-if="step.status === 'done'"
              class="h-4 w-4 text-emerald-300"
              viewBox="0 0 20 20"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M4.5 10.5l3.5 3.5L15.5 6.5"
                stroke="currentColor"
                stroke-width="2.2"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
            <span v-else-if="step.status === 'active'" class="step-spinner" aria-hidden="true" />
            <svg
              v-else-if="step.status === 'error'"
              class="h-4 w-4 text-rose-200"
              viewBox="0 0 20 20"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M6 6l8 8M14 6l-8 8"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
              />
            </svg>
            <span
              v-else
              class="h-2.5 w-2.5 rounded-full border-2 border-tint/30"
              aria-hidden="true"
            />
          </span>

          <span
            class="min-w-0 flex-1 text-xs font-medium"
            :class="getStepStatusMeta(step.status).labelClass"
          >
            {{ step.label }}
          </span>
          <span
            class="shrink-0 text-[11px]"
            :class="getStepStatusMeta(step.status).statusTextClass"
          >
            {{ step.statusText }}
          </span>
        </li>
      </TransitionGroup>
    </div>

    <!-- Error banner + retry button calling existing requestPlanAdaptation via parent -->
    <div v-if="phase === 'error'" class="px-4 pb-4 pt-3" role="alert">
      <div
        class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-athletic-crimson/35 bg-athletic-crimson/[0.08] px-3.5 py-2.5"
      >
        <p class="min-w-0 flex-1 text-xs leading-relaxed text-rose-200">
          {{ error }}
        </p>
        <button
          type="button"
          class="linear-btn-primary shrink-0 rounded-lg px-3.5 py-1.5 text-xs font-medium"
          @click="emit('retry')"
        >
          重试调优
        </button>
      </div>
    </div>

    <!-- Structured reasoning basis with typewriter effect -->
    <div v-if="phase === 'success' && response" class="px-4 pb-4 pt-3">
      <div
        v-if="response.constraints.length > 0 || response.custom_note"
        class="mb-2.5 flex flex-wrap items-center gap-1.5"
      >
        <span
          v-for="constraint in response.constraints"
          :key="constraint"
          class="rounded border border-tint/[0.07] bg-linear-canvas px-2 py-0.5 text-[11px] text-linear-muted"
        >
          {{ formatConstraintLabel(constraint) }}
        </span>
        <span
          v-if="response.custom_note && response.custom_note.trim().length > 0"
          class="rounded border border-tint/[0.07] bg-linear-canvas px-2 py-0.5 text-[11px] text-linear-muted"
        >
          补充：{{ response.custom_note }}
        </span>
      </div>

      <div v-if="reasoningItems.length > 0">
        <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
          <span class="text-xs font-medium text-linear-ink">
            推理依据
            <span class="font-normal text-linear-subtle">（共 {{ reasoningItems.length }} 条）</span>
          </span>
          <button
            v-if="!isAllTypewriterComplete"
            type="button"
            class="rounded-md border border-linear-accent/40 bg-linear-canvas px-2.5 py-0.5 text-[11px] font-medium text-linear-accent-soft transition-colors hover:border-linear-accent/70"
            @click.stop="expandAll"
          >
            立即展开全部
          </button>
        </div>

        <ul
          class="space-y-1.5 rounded-lg border border-tint/[0.06] bg-linear-canvas p-2.5"
          :class="isAllTypewriterComplete ? '' : 'cursor-pointer'"
          :title="isAllTypewriterComplete ? undefined : '点击立即展开全部推理依据'"
          @click="expandAllIfTyping"
        >
          <li
            v-for="row in visibleReasoningRows"
            :key="row.key"
            class="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs leading-relaxed"
          >
            <span
              class="shrink-0 rounded border bg-linear-canvas px-1.5 py-0.5 text-[10px] font-medium"
              :class="categoryChipClass(row.item.kind)"
            >
              {{ row.item.categoryLabel }}
            </span>
            <span class="min-w-0 flex-1 text-linear-muted">
              <span class="sr-only">{{ row.item.text }}</span>
              <span aria-hidden="true">{{ row.progress.visibleText }}</span>
              <span
                v-if="!row.progress.complete && !reducedMotion"
                class="typewriter-cursor"
                aria-hidden="true"
              />
            </span>
          </li>
        </ul>
      </div>
    </div>
  </section>
</template>

<style scoped>
.step-spinner {
  display: inline-block;
  width: 14px;
  height: 14px;
  border-radius: 9999px;
  border: 2px solid rgb(var(--c-accent) / 0.28);
  border-top-color: rgb(var(--c-accent-soft));
  animation: adapt-step-spin 0.75s linear infinite;
}

.typewriter-cursor {
  display: inline-block;
  width: 2px;
  height: 0.95em;
  margin-left: 2px;
  vertical-align: -0.12em;
  background-color: rgb(var(--c-accent-soft));
  animation: typewriter-cursor-blink 0.9s steps(2, start) infinite;
}

.adapt-step-enter-active {
  transition:
    opacity 0.2s ease-out,
    transform 0.2s ease-out;
}

.adapt-step-enter-from {
  opacity: 0;
  transform: translateY(4px);
}

.adapt-step-leave-active {
  display: none;
}

@keyframes adapt-step-spin {
  to {
    transform: rotate(360deg);
  }
}

@keyframes typewriter-cursor-blink {
  to {
    visibility: hidden;
  }
}

@media (prefers-reduced-motion: reduce) {
  .step-spinner,
  .typewriter-cursor {
    animation: none;
  }

  .adapt-step-enter-active {
    transition: none;
  }

  .adapt-step-enter-from {
    opacity: 1;
    transform: none;
  }
}
</style>
