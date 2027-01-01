<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  COACH_COPILOT_BUTTON_SELECTOR,
  HEATMAP_3D_TOGGLE_SELECTOR,
  PLAN_DIFF_TOUR_SELECTOR,
  STATE_CAPSULE_TOUR_SELECTOR,
  canGoPrevious,
  computeBubbleLayout,
  computeMaskBlockers,
  computeSpotlightCutout,
  createTourState,
  exitTour,
  formatTourProgressLabel,
  getCurrentStep,
  getNextButtonLabel,
  goNextStep,
  goPreviousStep,
  goToTourStep,
  isAutoActionPending,
  isManualCapsuleStep,
  rectListEquals,
  rectsEqual,
  resolveTargetPresence,
  resolveTourKeyAction,
  shouldOpenCoachDrawer,
  shouldTryHeatmap3d,
  skipMissingTarget,
  startTour,
  unionRects,
  type BubbleLayout,
  type DemoTourState,
  type DemoTourStep,
  type TargetPresencePhase,
  type TourRect,
  type TourSize,
} from './demoTourMachine'
import { DEMO_TOUR_STEPS } from './demoTourScript'
import { useCoachStore } from '@/stores/coachStore'

const props = withDefaults(
  defineProps<{
    active: boolean
    steps?: readonly DemoTourStep[]
  }>(),
  {
    steps: () => DEMO_TOUR_STEPS,
  },
)

const emit = defineEmits<{
  'update:active': [value: boolean]
}>()

const route = useRoute()
const router = useRouter()
const coachStore = useCoachStore()

const tourState = ref<DemoTourState>(createTourState(props.steps.length))
const currentStep = computed(() => getCurrentStep(props.steps, tourState.value))
const progressLabel = computed(() => formatTourProgressLabel(tourState.value))
const canPrev = computed(() => canGoPrevious(tourState.value))
const nextLabel = computed(() =>
  getNextButtonLabel(tourState.value, targetPhase.value),
)
const isManualStep = computed(() => isManualCapsuleStep(currentStep.value))
const coachStepNeedsDrawer = computed(() => shouldOpenCoachDrawer(currentStep.value))
// If the user collapses the tour-opened drawer mid-step, the bubble offers a
// one-click way back instead of leaving a dead spotlight or full-screen mask.
const showReopenCoachButton = computed(
  () => coachStepNeedsDrawer.value && !coachStore.drawerOpen,
)

const viewportSize = ref<TourSize>({ width: 0, height: 0 })
const spotlight = ref<TourRect | null>(null)
const targetRects = ref<TourRect[]>([])
const targetPhase = ref<TargetPresencePhase>('locating')
const diffPresent = ref(false)
const nowMs = ref(0)
const autoActionStartedAtMs = ref<number | null>(null)
const autoActionNotice = ref<string | null>(null)

const bubbleEl = ref<HTMLDivElement | null>(null)
const bubbleSize = ref<TourSize>({ width: 380, height: 220 })
const bubbleLayout = ref<BubbleLayout>({ x: 0, y: 0, placement: 'center' })

const cutout = computed(() =>
  computeSpotlightCutout(spotlight.value, viewportSize.value),
)
const blockers = computed(() =>
  computeMaskBlockers(cutout.value, viewportSize.value),
)
const autoActionRunning = computed(() =>
  isAutoActionPending(
    autoActionStartedAtMs.value,
    diffPresent.value,
    nowMs.value,
  ),
)
const showAutoExecuteButton = computed(
  () => isManualStep.value && !diffPresent.value,
)
const autoExecuteLabel = computed(() =>
  autoActionRunning.value ? '正在生成对比…' : '自动执行',
)
const manualStatusText = computed(() => {
  if (diffPresent.value) {
    return '已生成课表调整对比并纳入高亮范围；草案不会自动采纳，可在卡片中自行查看或处理。'
  }
  if (autoActionRunning.value) {
    return '已触发调优流程，正在生成推理步骤与调整前后对比…'
  }
  return autoActionNotice.value
})

const spotlightStyle = computed(() => {
  const c = cutout.value
  if (!c) return {}
  return {
    left: `${c.x}px`,
    top: `${c.y}px`,
    width: `${c.width}px`,
    height: `${c.height}px`,
    boxShadow:
      '0 0 0 9999px rgba(15, 23, 42, 0.56), 0 0 0 3px rgb(var(--c-accent) / 0.85), 0 0 24px rgb(var(--c-accent) / 0.28)',
  }
})

const bubbleStyle = computed(() => ({
  left: `${bubbleLayout.value.x}px`,
  top: `${bubbleLayout.value.y}px`,
}))

function rectBoxStyle(rect: TourRect, insetPx = 0): Record<string, string> {
  return {
    left: `${rect.x - insetPx}px`,
    top: `${rect.y - insetPx}px`,
    width: `${rect.width + insetPx * 2}px`,
    height: `${rect.height + insetPx * 2}px`,
  }
}

const prefersReducedMotion = ref(false)
let motionQuery: MediaQueryList | null = null
let rafId: number | null = null
let stepSeq = 0
let stepEnteredAtMs = 0
let hasAutoScrolled = false
let hasTriedHeatmap3d = false
// Tracks whether the currently visible coach drawer was opened by the tour itself,
// so the tour never leaves an orphaned drawer behind after exiting.
let openedCoachDrawerByTour = false

function releaseTourOpenedDrawer(): void {
  if (!openedCoachDrawerByTour) return
  openedCoachDrawerByTour = false
  if (coachStore.drawerOpen) coachStore.closeDrawer()
}

function queryElements(selector: string): Element[] {
  try {
    return Array.from(document.querySelectorAll(selector))
  } catch {
    // Invalid custom selector degrades to missing-target flow instead of throwing.
    return []
  }
}

function trySwitchHeatmapTo3d(): void {
  try {
    const btn = document.querySelector<HTMLButtonElement>(
      HEATMAP_3D_TOGGLE_SELECTOR,
    )
    if (btn && !btn.disabled && btn.getAttribute('aria-pressed') !== 'true') {
      btn.click()
    }
  } catch {
    // 3D view is optional; 2D fallback stays highlighted and explained.
  }
}

function refreshFromDom(): void {
  if (!tourState.value.isActive) return
  const step = currentStep.value
  if (!step) return

  const vw = window.innerWidth
  const vh = window.innerHeight
  if (
    Math.abs(viewportSize.value.width - vw) > 0.5 ||
    Math.abs(viewportSize.value.height - vh) > 0.5
  ) {
    viewportSize.value = { width: vw, height: vh }
  }

  const now = performance.now()
  nowMs.value = now

  const visibleTargets: Array<{ el: Element; rect: TourRect }> = []
  const collectVisible = (selector: string): void => {
    for (const el of queryElements(selector)) {
      const box = el.getBoundingClientRect()
      if (box.width > 1 && box.height > 1) {
        visibleTargets.push({
          el,
          rect: { x: box.left, y: box.top, width: box.width, height: box.height },
        })
      }
    }
  }
  collectVisible(step.targetSelector)
  // Coach drawer step: if the drawer was collapsed by the user mid-step, fall
  // back to spotlighting the top-bar entry button so the step stays usable.
  if (visibleTargets.length === 0 && shouldOpenCoachDrawer(step)) {
    collectVisible(COACH_COPILOT_BUTTON_SELECTOR)
  }

  const rects: TourRect[] = visibleTargets.map((target) => target.rect)
  const visibleElements: Element[] = visibleTargets.map((target) => target.el)

  const found = visibleElements.length > 0
  const phase = resolveTargetPresence(found, now - stepEnteredAtMs)
  if (targetPhase.value !== phase) targetPhase.value = phase

  const nextDiffPresent = queryElements(PLAN_DIFF_TOUR_SELECTOR).length > 0
  if (diffPresent.value !== nextDiffPresent) diffPresent.value = nextDiffPresent

  if (found && !hasAutoScrolled) {
    hasAutoScrolled = true
    const union = unionRects(rects)
    if (
      union &&
      (union.y < 64 || union.y + union.height > vh - 16)
    ) {
      visibleElements[0]?.scrollIntoView({
        block: 'nearest',
        behavior: prefersReducedMotion.value ? 'auto' : 'smooth',
      })
    }
    if (!hasTriedHeatmap3d && shouldTryHeatmap3d(step)) {
      hasTriedHeatmap3d = true
      trySwitchHeatmapTo3d()
    }
  }

  const nextUnion = unionRects(rects)
  if (!rectsEqual(spotlight.value, nextUnion)) {
    spotlight.value = nextUnion
  }
  if (!rectListEquals(targetRects.value, rects)) {
    targetRects.value = rects
  }

  const bubbleBox = bubbleEl.value?.getBoundingClientRect()
  if (
    bubbleBox &&
    bubbleBox.width > 0 &&
    bubbleBox.height > 0 &&
    (Math.abs(bubbleSize.value.width - bubbleBox.width) > 1 ||
      Math.abs(bubbleSize.value.height - bubbleBox.height) > 1)
  ) {
    bubbleSize.value = { width: bubbleBox.width, height: bubbleBox.height }
  }

  const layout = computeBubbleLayout(
    spotlight.value,
    bubbleSize.value,
    viewportSize.value,
  )
  const prevLayout = bubbleLayout.value
  if (
    Math.abs(prevLayout.x - layout.x) > 0.5 ||
    Math.abs(prevLayout.y - layout.y) > 0.5 ||
    prevLayout.placement !== layout.placement
  ) {
    bubbleLayout.value = layout
  }
}

function tick(): void {
  if (!tourState.value.isActive) {
    rafId = null
    return
  }
  refreshFromDom()
  rafId = window.requestAnimationFrame(tick)
}

function startLoop(): void {
  stopLoop()
  rafId = window.requestAnimationFrame(tick)
}

function stopLoop(): void {
  if (rafId !== null) {
    window.cancelAnimationFrame(rafId)
    rafId = null
  }
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName.toUpperCase()
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  )
}

function handleKeydown(event: KeyboardEvent): void {
  if (!tourState.value.isActive) return
  if (event.ctrlKey || event.metaKey || event.altKey) return
  const action = resolveTourKeyAction(event.key)
  if (!action) return
  if (action !== 'exit' && isEditableTarget(event.target)) return
  event.preventDefault()
  event.stopPropagation()
  if (action === 'exit') closeTour()
  else if (action === 'prev') void goPrev()
  else void goNext()
}

function handleViewportChange(): void {
  refreshFromDom()
}

function handleMotionChange(): void {
  prefersReducedMotion.value = Boolean(motionQuery?.matches)
}

function attachListeners(): void {
  window.addEventListener('keydown', handleKeydown, true)
  window.addEventListener('resize', handleViewportChange, { passive: true })
  window.addEventListener('scroll', handleViewportChange, true)
  if (typeof window.matchMedia === 'function') {
    motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    prefersReducedMotion.value = motionQuery.matches
    motionQuery.addEventListener('change', handleMotionChange)
  }
}

function detachListeners(): void {
  window.removeEventListener('keydown', handleKeydown, true)
  window.removeEventListener('resize', handleViewportChange)
  window.removeEventListener('scroll', handleViewportChange, true)
  if (motionQuery) {
    motionQuery.removeEventListener('change', handleMotionChange)
    motionQuery = null
  }
}

async function enterStep(): Promise<void> {
  const seq = ++stepSeq
  const step = currentStep.value
  if (!step) {
    closeTour()
    return
  }

  // Leaving the coach drawer step (dot jump / prev) releases a tour-opened drawer.
  if (!shouldOpenCoachDrawer(step)) {
    releaseTourOpenedDrawer()
  }

  stepEnteredAtMs = performance.now()
  targetPhase.value = 'locating'
  hasAutoScrolled = false
  hasTriedHeatmap3d = false
  autoActionStartedAtMs.value = null
  autoActionNotice.value = null
  spotlight.value = null
  targetRects.value = []

  if (route.path !== step.route) {
    try {
      await router.push(step.route)
    } catch {
      // Navigation failure still lands on the locatable/skippable bubble state.
    }
  }

  // Coach drawer step: open the drawer so the spotlight lands on it and the
  // bubble docks to its left; remember that the tour owns this open state.
  if (shouldOpenCoachDrawer(step) && !coachStore.drawerOpen) {
    coachStore.openDrawer()
    openedCoachDrawerByTour = true
  }

  await nextTick()
  if (seq !== stepSeq || !tourState.value.isActive) return
  refreshFromDom()
  if (shouldOpenCoachDrawer(step)) {
    // Let the drawer's own open-watcher finish its autofocus tick first so the
    // bubble keeps keyboard focus (arrow keys stay with the tour).
    await nextTick()
    if (seq !== stepSeq || !tourState.value.isActive) return
    refreshFromDom()
  }
  bubbleEl.value?.focus({ preventScroll: true })
}

function reopenCoachDrawer(): void {
  if (!shouldOpenCoachDrawer(currentStep.value)) return
  if (!coachStore.drawerOpen) {
    coachStore.openDrawer()
    openedCoachDrawerByTour = true
  }
  void nextTick(() => {
    refreshFromDom()
  })
}

function closeTour(): void {
  stepSeq += 1
  releaseTourOpenedDrawer()
  tourState.value = exitTour(tourState.value)
  stopLoop()
  emit('update:active', false)
  void nextTick(() => {
    const trigger = document.querySelector<HTMLElement>(
      '[data-tour="tour-entry-button"]',
    )
    trigger?.focus({ preventScroll: true })
  })
}

async function goNext(): Promise<void> {
  if (!tourState.value.isActive) return
  const previousIndex = tourState.value.currentIndex
  const next =
    targetPhase.value === 'missing'
      ? skipMissingTarget(tourState.value, true)
      : goNextStep(tourState.value)
  tourState.value = next
  if (!next.isActive) {
    closeTour()
    return
  }
  if (next.currentIndex !== previousIndex) {
    await enterStep()
  }
}

async function goPrev(): Promise<void> {
  if (!tourState.value.isActive || !canPrev.value) return
  const previousIndex = tourState.value.currentIndex
  const next = goPreviousStep(tourState.value)
  tourState.value = next
  if (next.currentIndex !== previousIndex) {
    await enterStep()
  }
}

async function jumpToStep(index: number): Promise<void> {
  if (!tourState.value.isActive) return
  const previousIndex = tourState.value.currentIndex
  const next = goToTourStep(tourState.value, index)
  tourState.value = next
  if (next.currentIndex !== previousIndex) {
    await enterStep()
  } else {
    bubbleEl.value?.focus({ preventScroll: true })
  }
}

function runAutoExecute(): void {
  if (!tourState.value.isActive || autoActionRunning.value) return
  autoActionNotice.value = null
  let clicked = false
  try {
    const root = document.querySelector(STATE_CAPSULE_TOUR_SELECTOR)
    const candidate =
      root?.querySelector<HTMLButtonElement>(
        'button[aria-pressed="false"]:not(:disabled)',
      ) ??
      root?.querySelector<HTMLButtonElement>('button:not(:disabled)')
    if (candidate) {
      autoActionStartedAtMs.value = performance.now()
      candidate.click()
      clicked = true
    }
  } catch {
    clicked = false
  }
  if (!clicked) {
    autoActionStartedAtMs.value = null
    autoActionNotice.value =
      '暂未找到可自动点击的状态胶囊，您可以直接点击高亮区域内的胶囊，或跳过此步。'
  }
}

watch(
  () => props.active,
  (active) => {
    if (active) {
      if (
        !tourState.value.isActive ||
        tourState.value.totalSteps !== props.steps.length
      ) {
        tourState.value = startTour(createTourState(props.steps.length), 0)
      }
      attachListeners()
      startLoop()
      void enterStep()
    } else {
      stepSeq += 1
      releaseTourOpenedDrawer()
      tourState.value = exitTour(tourState.value)
      stopLoop()
      detachListeners()
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  stepSeq += 1
  releaseTourOpenedDrawer()
  stopLoop()
  detachListeners()
})
</script>

<template>
  <Teleport to="body">
    <div
      v-if="currentStep"
      class="pointer-events-none fixed inset-0 z-[100]"
    >
      <!-- Union cutout cast by a single box-shadow so overlapping targets never double-darken -->
      <div
        v-if="cutout"
        class="tour-spotlight pointer-events-none fixed rounded-xl"
        :style="spotlightStyle"
        aria-hidden="true"
      />
      <div
        v-else
        class="pointer-events-none fixed inset-0"
        style="background-color: rgba(15, 23, 42, 0.56)"
        aria-hidden="true"
      />

      <!-- Per-target crisp outlines inside the union cutout -->
      <div
        v-for="(rect, index) in targetRects"
        :key="`ring-${index}`"
        class="pointer-events-none fixed rounded-lg border-2 border-linear-accent"
        :style="rectBoxStyle(rect, 4)"
        aria-hidden="true"
      />

      <!-- Click blockers outside the cutout only: highlighted targets stay interactive -->
      <div
        v-for="(rect, index) in blockers"
        :key="`blocker-${index}`"
        class="pointer-events-auto fixed z-[101]"
        :style="rectBoxStyle(rect, 0)"
        aria-hidden="true"
        @click.stop
      />

      <!-- Narration bubble -->
      <div
        ref="bubbleEl"
        role="dialog"
        :aria-label="currentStep.title"
        tabindex="-1"
        class="tour-bubble pointer-events-auto fixed z-[110] w-[min(380px,calc(100vw-24px))] rounded-xl border border-tint/[0.14] bg-linear-panel p-4 text-linear-ink shadow-2xl focus:outline-none"
        :style="bubbleStyle"
      >
        <div class="flex items-center justify-between gap-2">
          <span class="shrink-0 text-xs font-medium text-linear-accent-soft">
            {{ progressLabel }}
          </span>

          <div
            class="flex items-center gap-0.5"
            role="group"
            aria-label="导览步骤进度"
          >
            <button
              v-for="stepNumber in props.steps.length"
              :key="`dot-${stepNumber}`"
              type="button"
              class="inline-flex items-center justify-center rounded-full p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-linear-accent/50"
              :aria-label="`跳转到第 ${stepNumber} 步`"
              :aria-current="
                stepNumber - 1 === tourState.currentIndex ? 'step' : undefined
              "
              :title="`第 ${stepNumber} 步`"
              @click="jumpToStep(stepNumber - 1)"
            >
              <span
                class="tour-dot block rounded-full"
                :class="
                  stepNumber - 1 === tourState.currentIndex
                    ? 'h-2 w-4 bg-linear-accent'
                    : stepNumber - 1 < tourState.currentIndex
                      ? 'h-2 w-2 bg-linear-accent/50'
                      : 'h-2 w-2 bg-tint/25'
                "
              />
            </button>
          </div>

          <button
            type="button"
            class="shrink-0 rounded-md px-2 py-0.5 text-xs font-medium text-linear-muted transition-colors hover:text-linear-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-linear-accent/50"
            @click="closeTour"
          >
            退出
          </button>
        </div>

        <h2 class="mt-1.5 text-[15px] font-semibold leading-snug text-linear-ink">
          {{ currentStep.title }}
        </h2>
        <p class="mt-2 text-xs leading-relaxed text-linear-muted">
          {{ currentStep.body }}
        </p>

        <p
          v-if="targetPhase === 'locating'"
          class="mt-2.5 rounded-lg border border-tint/[0.08] bg-linear-inset px-3 py-2 text-xs leading-relaxed text-linear-muted"
          aria-live="polite"
        >
          正在定位高亮区域（页面可能仍在加载），您也可以直接点击「下一步」跳过。
        </p>
        <p
          v-else-if="targetPhase === 'missing'"
          class="mt-2.5 rounded-lg border border-athletic-amber/40 bg-athletic-amber/[0.08] px-3 py-2 text-xs leading-relaxed text-amber-200"
          aria-live="polite"
        >
          暂未找到目标区域，可能仍在加载或当前角色暂无相关数据。请点击下方跳过按钮继续，按 Esc 可随时退出导览。
        </p>

        <div
          v-else-if="isManualStep && manualStatusText"
          class="mt-2.5 rounded-lg border border-athletic-emerald/25 bg-linear-panel px-3 py-2 text-xs leading-relaxed text-emerald-200"
          aria-live="polite"
        >
          {{ manualStatusText }}
        </div>

        <div
          v-else-if="showReopenCoachButton"
          class="mt-2.5 rounded-lg border border-tint/[0.08] bg-linear-inset px-3 py-2 text-xs leading-relaxed text-linear-muted"
          aria-live="polite"
        >
          教练抽屉当前已收起，可点击下方「重新打开教练」继续查看，或直接点击顶栏按钮呼出。
        </div>

        <div class="mt-3.5 flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-2">
            <button
              v-if="showReopenCoachButton"
              type="button"
              class="linear-btn-ghost rounded-md px-3 py-1.5 text-xs font-medium"
              @click="reopenCoachDrawer"
            >
              重新打开教练
            </button>
            <button
              v-if="showAutoExecuteButton"
              type="button"
              :disabled="autoActionRunning"
              class="linear-btn-ghost rounded-md px-3 py-1.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-55"
              @click="runAutoExecute"
            >
              {{ autoExecuteLabel }}
            </button>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              :disabled="!canPrev"
              class="linear-btn-ghost rounded-md px-3 py-1.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-45"
              @click="goPrev"
            >
              上一步
            </button>
            <button
              type="button"
              class="tour-btn-primary rounded-md px-3.5 py-1.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-linear-accent/50"
              @click="goNext"
            >
              {{ nextLabel }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.tour-spotlight {
  transition:
    top 0.2s ease,
    left 0.2s ease,
    width 0.2s ease,
    height 0.2s ease;
}

.tour-bubble {
  transition:
    top 0.2s ease,
    left 0.2s ease;
}

.tour-dot {
  transition:
    width 0.2s ease,
    background-color 0.2s ease;
}

.tour-btn-primary {
  background-color: rgb(var(--c-accent));
  color: #ffffff;
  border: 1px solid rgb(var(--c-accent));
  transition: box-shadow 0.15s ease;
}

.tour-btn-primary:hover {
  box-shadow: 0 0 0 3px rgb(var(--c-accent) / 0.25);
}

@media (prefers-reduced-motion: reduce) {
  .tour-spotlight {
    transition: none;
  }

  .tour-bubble {
    transition: none;
  }

  .tour-dot {
    transition: none;
  }

  .tour-btn-primary {
    transition: none;
  }
}
</style>
