// Pure TypeScript demo tour state machine, geometry and layout helpers.
// Zero DOM / Vue / Pinia / implicit clock dependencies: time and viewport are passed in.

export type TourStepAction = 'auto' | 'manual'

export interface DemoTourStep {
  route: string
  targetSelector: string
  title: string
  body: string
  action?: TourStepAction
}

export interface DemoTourState {
  readonly isActive: boolean
  readonly currentIndex: number
  readonly totalSteps: number
}

export interface TourRect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface TourSize {
  readonly width: number
  readonly height: number
}

export type TourKeyAction = 'prev' | 'next' | 'exit'
export type TargetPresencePhase = 'located' | 'locating' | 'missing'
export type BubblePlacement = 'top' | 'bottom' | 'left' | 'right' | 'center'

export interface BubbleLayout {
  readonly x: number
  readonly y: number
  readonly placement: BubblePlacement
}

export const TOUR_TARGET_GRACE_MS = 2000
export const TOUR_SPOTLIGHT_PADDING_PX = 8
export const TOUR_VIEWPORT_MARGIN_PX = 12
export const TOUR_BUBBLE_GAP_PX = 14
export const TOUR_AUTO_ACTION_TIMEOUT_MS = 15000

export const STATE_CAPSULE_TOUR_SELECTOR = '[data-tour="state-capsule"]'
export const PLAN_DIFF_TOUR_SELECTOR = '[data-tour="plan-diff"]'
export const DASHBOARD_HEATMAP_TOUR_SELECTOR = '[data-tour="dashboard-heatmap"]'
export const HEATMAP_3D_TOGGLE_SELECTOR = '[data-tour="heatmap-3d-toggle"]'
export const COACH_COPILOT_BUTTON_SELECTOR = '[data-tour="coach-copilot-button"]'
export const COACH_COPILOT_DRAWER_SELECTOR = '[data-tour="coach-copilot-drawer"]'

function normalizeTotalSteps(totalSteps: number): number {
  if (!Number.isFinite(totalSteps)) return 0
  return Math.max(0, Math.floor(totalSteps))
}

export function clampTourIndex(index: number, totalSteps: number): number {
  const total = normalizeTotalSteps(totalSteps)
  if (total <= 0 || !Number.isFinite(index)) return 0
  return Math.min(total - 1, Math.max(0, Math.floor(index)))
}

export function createTourState(totalSteps: number): DemoTourState {
  return {
    isActive: false,
    currentIndex: 0,
    totalSteps: normalizeTotalSteps(totalSteps),
  }
}

export function startTour(state: DemoTourState, startIndex = 0): DemoTourState {
  const totalSteps = state.totalSteps
  if (totalSteps <= 0) {
    return { isActive: false, currentIndex: 0, totalSteps: 0 }
  }
  return {
    isActive: true,
    currentIndex: clampTourIndex(startIndex, totalSteps),
    totalSteps,
  }
}

export function isFirstStep(state: DemoTourState): boolean {
  return state.currentIndex <= 0
}

export function isLastStep(state: DemoTourState): boolean {
  return state.totalSteps <= 0 || state.currentIndex >= state.totalSteps - 1
}

export function canGoPrevious(state: DemoTourState): boolean {
  return state.isActive && !isFirstStep(state)
}

export function exitTour(state: DemoTourState): DemoTourState {
  if (!state.isActive) return state
  return { ...state, isActive: false }
}

export function goNextStep(state: DemoTourState): DemoTourState {
  if (!state.isActive) return state
  if (isLastStep(state)) {
    return exitTour(state)
  }
  return { ...state, currentIndex: state.currentIndex + 1 }
}

export function goPreviousStep(state: DemoTourState): DemoTourState {
  if (!state.isActive) return state
  if (isFirstStep(state)) return state
  return { ...state, currentIndex: state.currentIndex - 1 }
}

export function goToTourStep(state: DemoTourState, index: number): DemoTourState {
  if (!state.isActive) return state
  if (state.totalSteps <= 0) return exitTour(state)
  return { ...state, currentIndex: clampTourIndex(index, state.totalSteps) }
}

/**
 * Explicit skip of a missing target. Refuses to skip when the target is present;
 * monotonically advances to the next step and exits cleanly on the last step.
 */
export function skipMissingTarget(
  state: DemoTourState,
  targetMissing: boolean,
): DemoTourState {
  if (!state.isActive || !targetMissing) return state
  return goNextStep(state)
}

export function getCurrentStep<T extends DemoTourStep>(
  steps: readonly T[],
  state: DemoTourState,
): T | null {
  if (!state.isActive) return null
  const step = steps[state.currentIndex]
  return step !== undefined ? step : null
}

export function formatTourProgressLabel(state: DemoTourState): string {
  return `第 ${state.currentIndex + 1} / ${state.totalSteps} 步`
}

export function resolveTourKeyAction(key: string): TourKeyAction | null {
  if (key === 'ArrowLeft') return 'prev'
  if (key === 'ArrowRight') return 'next'
  if (key === 'Escape') return 'exit'
  return null
}

export function resolveTargetPresence(
  targetFound: boolean,
  elapsedSinceStepEnterMs: number,
  graceMs: number = TOUR_TARGET_GRACE_MS,
): TargetPresencePhase {
  if (targetFound) return 'located'
  const elapsed = Number.isFinite(elapsedSinceStepEnterMs)
    ? Math.max(0, elapsedSinceStepEnterMs)
    : 0
  const grace = Number.isFinite(graceMs) ? Math.max(0, graceMs) : 0
  return elapsed < grace ? 'locating' : 'missing'
}

export function isManualCapsuleStep(step: DemoTourStep | null): boolean {
  return Boolean(
    step &&
      step.action === 'manual' &&
      step.targetSelector.includes(STATE_CAPSULE_TOUR_SELECTOR),
  )
}

export function shouldTryHeatmap3d(step: DemoTourStep | null): boolean {
  return Boolean(step && step.targetSelector.includes(DASHBOARD_HEATMAP_TOUR_SELECTOR))
}

/**
 * Pure predicate: whether the tour must open the global coach copilot drawer
 * for the given step so its spotlight can land on the drawer itself.
 */
export function shouldOpenCoachDrawer(step: DemoTourStep | null): boolean {
  return Boolean(
    step && step.targetSelector.includes(COACH_COPILOT_DRAWER_SELECTOR),
  )
}

export function isAutoActionPending(
  startedAtMs: number | null,
  diffPresent: boolean,
  nowMs: number,
  timeoutMs: number = TOUR_AUTO_ACTION_TIMEOUT_MS,
): boolean {
  if (startedAtMs === null || diffPresent) return false
  if (!Number.isFinite(startedAtMs) || !Number.isFinite(nowMs)) return false
  return nowMs - startedAtMs < Math.max(0, timeoutMs)
}

export function isFiniteRect(rect: TourRect): boolean {
  return (
    Number.isFinite(rect.x) &&
    Number.isFinite(rect.y) &&
    Number.isFinite(rect.width) &&
    Number.isFinite(rect.height)
  )
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function sameRect(a: TourRect | null, b: TourRect | null): boolean {
  if (a === null || b === null) return a === b
  return (
    Math.abs(a.x - b.x) < 0.5 &&
    Math.abs(a.y - b.y) < 0.5 &&
    Math.abs(a.width - b.width) < 0.5 &&
    Math.abs(a.height - b.height) < 0.5
  )
}

export function rectsEqual(
  a: TourRect | null,
  b: TourRect | null,
): boolean {
  return sameRect(a, b)
}

export function rectListEquals(
  a: readonly TourRect[],
  b: readonly TourRect[],
): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i += 1) {
    if (!sameRect(a[i] ?? null, b[i] ?? null)) return false
  }
  return true
}

export function unionRects(rects: readonly TourRect[]): TourRect | null {
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY

  for (const rect of rects) {
    if (!isFiniteRect(rect) || rect.width <= 0 || rect.height <= 0) continue
    minX = Math.min(minX, rect.x)
    minY = Math.min(minY, rect.y)
    maxX = Math.max(maxX, rect.x + rect.width)
    maxY = Math.max(maxY, rect.y + rect.height)
  }

  if (!Number.isFinite(minX) || maxX <= minX || maxY <= minY) {
    return null
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
}

/**
 * Builds the rounded cutout rectangle for the giant box-shadow spotlight.
 * Clamped inside the viewport with a small margin; returns null when unusable.
 */
export function computeSpotlightCutout(
  target: TourRect | null,
  viewport: TourSize,
  padding: number = TOUR_SPOTLIGHT_PADDING_PX,
  margin: number = TOUR_VIEWPORT_MARGIN_PX,
): TourRect | null {
  if (!target || !isFiniteRect(target) || target.width <= 0 || target.height <= 0) {
    return null
  }
  if (!Number.isFinite(viewport.width) || !Number.isFinite(viewport.height)) {
    return null
  }
  if (viewport.width <= 2 * margin || viewport.height <= 2 * margin) {
    return null
  }

  const safePadding = Number.isFinite(padding) ? Math.max(0, padding) : 0
  const expanded: TourRect = {
    x: target.x - safePadding,
    y: target.y - safePadding,
    width: target.width + safePadding * 2,
    height: target.height + safePadding * 2,
  }

  const left = clamp(expanded.x, margin, viewport.width - margin)
  const top = clamp(expanded.y, margin, viewport.height - margin)
  const right = clamp(expanded.x + expanded.width, margin, viewport.width - margin)
  const bottom = clamp(expanded.y + expanded.height, margin, viewport.height - margin)

  if (right - left <= 0 || bottom - top <= 0) return null
  return { x: left, y: top, width: right - left, height: bottom - top }
}

/**
 * Four transparent pointer-capture rects covering everything OUTSIDE the cutout.
 * Inside the cutout, real page elements receive clicks normally.
 */
export function computeMaskBlockers(
  cutout: TourRect | null,
  viewport: TourSize,
): TourRect[] {
  const vw = Number.isFinite(viewport.width) ? Math.max(0, viewport.width) : 0
  const vh = Number.isFinite(viewport.height) ? Math.max(0, viewport.height) : 0
  if (vw <= 0 || vh <= 0) return []

  if (!cutout || !isFiniteRect(cutout)) {
    return [{ x: 0, y: 0, width: vw, height: vh }]
  }

  const left = clamp(cutout.x, 0, vw)
  const top = clamp(cutout.y, 0, vh)
  const right = clamp(cutout.x + cutout.width, 0, vw)
  const bottom = clamp(cutout.y + cutout.height, 0, vh)

  const candidates: TourRect[] = [
    { x: 0, y: 0, width: vw, height: top },
    { x: 0, y: bottom, width: vw, height: vh - bottom },
    { x: 0, y: top, width: left, height: bottom - top },
    { x: right, y: top, width: vw - right, height: bottom - top },
  ]
  return candidates.filter((rect) => rect.width > 0 && rect.height > 0)
}

function intersectionArea(a: TourRect, b: TourRect): number {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
  return width > 0 && height > 0 ? width * height : 0
}

/**
 * Places the narration bubble adjacent to the spotlight, preferring bottom/top/right/left,
 * always clamped inside the viewport. Picks the candidate with the smallest overlap over
 * the target (zero-overlap candidates in priority order win); centers when spotlight is null.
 */
export function computeBubbleLayout(
  spotlight: TourRect | null,
  bubble: TourSize,
  viewport: TourSize,
  gap: number = TOUR_BUBBLE_GAP_PX,
  margin: number = TOUR_VIEWPORT_MARGIN_PX,
): BubbleLayout {
  const vw = Number.isFinite(viewport.width) ? viewport.width : 0
  const vh = Number.isFinite(viewport.height) ? viewport.height : 0
  if (vw <= 0 || vh <= 0) {
    return { x: 0, y: 0, placement: 'center' }
  }

  const safeMargin = clamp(
    Number.isFinite(margin) ? margin : TOUR_VIEWPORT_MARGIN_PX,
    0,
    Math.min(vw, vh) / 2,
  )
  const rawBw = Number.isFinite(bubble.width) ? Math.max(0, bubble.width) : 0
  const rawBh = Number.isFinite(bubble.height) ? Math.max(0, bubble.height) : 0
  const bw = Math.min(rawBw, Math.max(0, vw - safeMargin * 2))
  const bh = Math.min(rawBh, Math.max(0, vh - safeMargin * 2))

  const minX = safeMargin
  const maxX = Math.max(minX, vw - safeMargin - bw)
  const minY = safeMargin
  const maxY = Math.max(minY, vh - safeMargin - bh)

  if (!spotlight || !isFiniteRect(spotlight)) {
    return {
      x: clamp((vw - bw) / 2, minX, maxX),
      y: clamp((vh - bh) / 2, minY, maxY),
      placement: 'center',
    }
  }

  const safeGap = Number.isFinite(gap) ? Math.max(0, gap) : 0
  const cx = spotlight.x + spotlight.width / 2 - bw / 2
  const cy = spotlight.y + spotlight.height / 2 - bh / 2

  const ordered: Array<{ placement: Exclude<BubblePlacement, 'center'>; x: number; y: number }> = [
    { placement: 'bottom', x: cx, y: spotlight.y + spotlight.height + safeGap },
    { placement: 'top', x: cx, y: spotlight.y - safeGap - bh },
    { placement: 'right', x: spotlight.x + spotlight.width + safeGap, y: cy },
    { placement: 'left', x: spotlight.x - safeGap - bw, y: cy },
  ]

  const targetForOverlap: TourRect = {
    x: clamp(spotlight.x, 0, vw),
    y: clamp(spotlight.y, 0, vh),
    width: clamp(spotlight.x + spotlight.width, 0, vw) - clamp(spotlight.x, 0, vw),
    height: clamp(spotlight.y + spotlight.height, 0, vh) - clamp(spotlight.y, 0, vh),
  }

  let best: { placement: BubblePlacement; x: number; y: number; overlap: number } | null = null
  for (const item of ordered) {
    const x = clamp(item.x, minX, maxX)
    const y = clamp(item.y, minY, maxY)
    const overlap = intersectionArea({ x, y, width: bw, height: bh }, targetForOverlap)
    if (best === null || overlap < best.overlap - 0.5) {
      best = { placement: item.placement, x, y, overlap }
    }
  }

  const resolved = best ?? { placement: 'bottom' as BubblePlacement, x: minX, y: minY, overlap: 0 }
  return { x: resolved.x, y: resolved.y, placement: resolved.placement }
}

/**
 * Pure button visibility/label model for the primary navigation action.
 */
export function getNextButtonLabel(
  state: DemoTourState,
  targetPhase: TargetPresencePhase,
): string {
  if (targetPhase === 'missing') {
    return isLastStep(state) ? '跳过并结束' : '跳过此步'
  }
  return isLastStep(state) ? '完成导览' : '下一步'
}
