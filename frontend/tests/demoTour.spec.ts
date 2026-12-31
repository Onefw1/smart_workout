import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  THEME_TOKENS,
  blendOver,
  contrastRatio,
} from '@/components/themeTokens'
import {
  TOUR_AUTO_ACTION_TIMEOUT_MS,
  TOUR_TARGET_GRACE_MS,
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
  isFirstStep,
  isLastStep,
  isManualCapsuleStep,
  rectListEquals,
  rectsEqual,
  resolveTargetPresence,
  resolveTourKeyAction,
  shouldTryHeatmap3d,
  skipMissingTarget,
  startTour,
  unionRects,
  type DemoTourState,
  type TourRect,
} from '@/components/tour/demoTourMachine'
import { DEMO_TOUR_STEPS } from '@/components/tour/demoTourScript'

const EXISTING_ROUTE_PATHS = ['/', '/trainer', '/review', '/analytics', '/plan']

function readFrontendFile(relativePath: string): string {
  return readFileSync(resolve(__dirname, '..', relativePath), 'utf-8')
}

function collectVueFiles(dir: string): string[] {
  const entries = readdirSync(dir, { withFileTypes: true })
  const files: string[] = []
  for (const entry of entries) {
    const fullPath = resolve(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...collectVueFiles(fullPath))
    } else if (entry.isFile() && entry.name.endsWith('.vue')) {
      files.push(fullPath)
    }
  }
  return files
}

function activeState(currentIndex = 0, totalSteps = 6): DemoTourState {
  return startTour(createTourState(totalSteps), currentIndex)
}

describe('demoTourScript preset script contract', () => {
  it('defines 6 ordered steps across existing routes with required shape', () => {
    expect(DEMO_TOUR_STEPS).toHaveLength(6)
    expect(DEMO_TOUR_STEPS.map((step) => step.route)).toEqual([
      '/',
      '/',
      '/trainer',
      '/review',
      '/analytics',
      '/plan',
    ])

    for (const step of DEMO_TOUR_STEPS) {
      expect(EXISTING_ROUTE_PATHS).toContain(step.route)
      expect(step.targetSelector.length).toBeGreaterThan(0)
      expect(step.targetSelector).toContain('data-tour="')
      expect(step.title.trim().length).toBeGreaterThan(0)
      expect(step.body.trim().length).toBeGreaterThan(0)
      expect(step.action === undefined || ['auto', 'manual'].includes(step.action)).toBe(
        true,
      )
    }
  })

  it('uses pure Chinese titles and bodies with no Latin letters or bilingual pairs', () => {
    for (const step of DEMO_TOUR_STEPS) {
      expect(/[A-Za-z]/.test(step.title), `Latin in title: ${step.title}`).toBe(false)
      expect(/[A-Za-z]/.test(step.body), `Latin in body: ${step.body}`).toBe(false)
      expect(/[一-龥]/.test(step.title)).toBe(true)
      expect(/[一-龥]/.test(step.body)).toBe(true)
    }
  })

  it('marks only step 2 as manual capsule flow and step 1 as 3D heatmap step', () => {
    expect(isManualCapsuleStep(DEMO_TOUR_STEPS[0] ?? null)).toBe(false)
    expect(isManualCapsuleStep(DEMO_TOUR_STEPS[1] ?? null)).toBe(true)
    expect(isManualCapsuleStep(DEMO_TOUR_STEPS[5] ?? null)).toBe(false)
    expect(
      isManualCapsuleStep({
        route: '/',
        targetSelector: '[data-tour="state-capsule"]',
        title: '测试',
        body: '测试',
        action: 'auto',
      }),
    ).toBe(false)
    expect(isManualCapsuleStep(null)).toBe(false)

    expect(shouldTryHeatmap3d(DEMO_TOUR_STEPS[0] ?? null)).toBe(true)
    expect(shouldTryHeatmap3d(DEMO_TOUR_STEPS[1] ?? null)).toBe(false)
    expect(shouldTryHeatmap3d(null)).toBe(false)
  })

  it('keeps every data-tour token in script selectors present in Vue source files', () => {
    const srcDir = resolve(__dirname, '../src')
    const allVueSource = collectVueFiles(srcDir)
      .map((file) => readFileSync(file, 'utf-8'))
      .join('\n')

    for (const step of DEMO_TOUR_STEPS) {
      const tokens = Array.from(
        step.targetSelector.matchAll(/data-tour="([^"]+)"/g),
        (match) => match[1] ?? '',
      )
      expect(tokens.length).toBeGreaterThan(0)
      for (const token of tokens) {
        expect(token.length).toBeGreaterThan(0)
        expect(
          allVueSource.includes(`data-tour="${token}"`),
          `Missing data-tour="${token}" in src/**/*.vue`,
        ).toBe(true)
      }
    }
  })

  it('keeps pure machine and script modules free of DOM, Vue and implicit clocks', () => {
    const forbidden = [
      /\bwindow\b/,
      /\bdocument\b/,
      /\bperformance\b/,
      /\bDate\.now\b/,
      /\bsetTimeout\b/,
      /\bsetInterval\b/,
      /from\s+['"]vue['"]/,
      /from\s+['"]pinia['"]/,
      /\bfetch\s*\(/,
    ]
    for (const file of [
      'src/components/tour/demoTourMachine.ts',
      'src/components/tour/demoTourScript.ts',
    ]) {
      const source = readFrontendFile(file)
      for (const pattern of forbidden) {
        expect(source, `${file} must not match ${pattern}`).not.toMatch(pattern)
      }
    }
  })
})

describe('demoTourMachine state transitions', () => {
  it('creates inactive state with normalized step totals', () => {
    expect(createTourState(6)).toEqual({ isActive: false, currentIndex: 0, totalSteps: 6 })
    expect(createTourState(0).totalSteps).toBe(0)
    expect(createTourState(-4).totalSteps).toBe(0)
    expect(createTourState(3.8).totalSteps).toBe(3)
    expect(createTourState(Number.NaN).totalSteps).toBe(0)
    expect(createTourState(Number.POSITIVE_INFINITY).totalSteps).toBe(0)
  })

  it('starts from index 0 by default, clamps startIndex, handles empty scripts', () => {
    const initial = createTourState(6)
    expect(startTour(initial)).toEqual({ isActive: true, currentIndex: 0, totalSteps: 6 })
    expect(startTour(initial, 2).currentIndex).toBe(2)
    expect(startTour(initial, -5).currentIndex).toBe(0)
    expect(startTour(initial, 99).currentIndex).toBe(5)
    expect(startTour(initial, Number.NaN).currentIndex).toBe(0)
    expect(startTour(createTourState(0))).toEqual({
      isActive: false,
      currentIndex: 0,
      totalSteps: 0,
    })
    expect(initial.isActive).toBe(false)
  })

  it('advances step by step and exits cleanly after the last step', () => {
    let state = startTour(createTourState(6))
    expect(isFirstStep(state)).toBe(true)
    expect(canGoPrevious(state)).toBe(false)
    expect(formatTourProgressLabel(state)).toBe('第 1 / 6 步')

    for (let expected = 1; expected <= 5; expected += 1) {
      state = goNextStep(state)
      expect(state.isActive).toBe(true)
      expect(state.currentIndex).toBe(expected)
      expect(canGoPrevious(state)).toBe(true)
    }
    expect(isLastStep(state)).toBe(true)
    expect(formatTourProgressLabel(state)).toBe('第 6 / 6 步')

    const finished = goNextStep(state)
    expect(finished.isActive).toBe(false)
    expect(exitTour(finished)).toBe(finished)
  })

  it('moves backward, never below 0 and never starts an inactive tour', () => {
    const idle = createTourState(6)
    expect(goNextStep(idle)).toBe(idle)
    expect(goPreviousStep(idle)).toBe(idle)
    expect(skipMissingTarget(idle, true)).toBe(idle)
    expect(goToTourStep(idle, 3)).toBe(idle)
    expect(getCurrentStep(DEMO_TOUR_STEPS, idle)).toBeNull()

    const first = activeState(0)
    expect(goPreviousStep(first)).toBe(first)

    const mid = activeState(3)
    expect(goPreviousStep(mid).currentIndex).toBe(2)
    expect(canGoPrevious(mid)).toBe(true)
  })

  it('supports progress-dot jumps with clamped indices and immutable updates', () => {
    const state = activeState(0)
    const jumped = goToTourStep(state, 4)
    expect(jumped.currentIndex).toBe(4)
    expect(jumped.isActive).toBe(true)
    expect(state.currentIndex).toBe(0)
    expect(goToTourStep(state, 99).currentIndex).toBe(5)
    expect(goToTourStep(state, -2).currentIndex).toBe(0)
    expect(goToTourStep(state, Number.NaN).currentIndex).toBe(0)
  })

  it('skips missing targets monotonically and never skips a present target', () => {
    const state = activeState(1)
    expect(skipMissingTarget(state, false)).toBe(state)
    expect(skipMissingTarget(state, true).currentIndex).toBe(2)

    const lastMissing = activeState(5)
    const afterLastSkip = skipMissingTarget(lastMissing, true)
    expect(afterLastSkip.isActive).toBe(false)

    let walk = startTour(createTourState(6))
    let guard = 0
    while (walk.isActive && guard < 20) {
      walk = skipMissingTarget(walk, true)
      guard += 1
    }
    expect(guard).toBe(6)
    expect(walk.isActive).toBe(false)
  })

  it('walks the full 6-step closed loop including mixed manual and missing steps', () => {
    let state = startTour(createTourState(DEMO_TOUR_STEPS.length))
    const visitedRoutes: string[] = []

    while (state.isActive) {
      const step = getCurrentStep(DEMO_TOUR_STEPS, state)
      expect(step).not.toBeNull()
      if (step) visitedRoutes.push(step.route)

      if (state.currentIndex === 2) {
        // Simulate locating grace expired with target absent -> explicit missing skip
        expect(resolveTargetPresence(false, TOUR_TARGET_GRACE_MS + 50)).toBe('missing')
        expect(getNextButtonLabel(state, 'missing')).toBe('跳过此步')
        state = skipMissingTarget(state, true)
      } else {
        state = goNextStep(state)
      }
    }

    expect(visitedRoutes).toEqual(['/', '/', '/trainer', '/review', '/analytics', '/plan'])
  })

  it('resolves current step and exit action safely', () => {
    const state = activeState(2)
    expect(getCurrentStep(DEMO_TOUR_STEPS, state)?.route).toBe('/trainer')
    const exited = exitTour(state)
    expect(exited.isActive).toBe(false)
    expect(getCurrentStep(DEMO_TOUR_STEPS, exited)).toBeNull()
  })
})

describe('keyboard mapping, presence grace window and auto-action helpers', () => {
  it('maps arrow and escape keys and ignores other keys', () => {
    expect(resolveTourKeyAction('ArrowLeft')).toBe('prev')
    expect(resolveTourKeyAction('ArrowRight')).toBe('next')
    expect(resolveTourKeyAction('Escape')).toBe('exit')
    expect(resolveTourKeyAction('Enter')).toBeNull()
    expect(resolveTourKeyAction(' ')).toBeNull()
    expect(resolveTourKeyAction('a')).toBeNull()
  })

  it('resolves located / locating / missing phases with deterministic elapsed time', () => {
    expect(resolveTargetPresence(true, 99999)).toBe('located')
    expect(resolveTargetPresence(false, 0)).toBe('locating')
    expect(resolveTargetPresence(false, TOUR_TARGET_GRACE_MS - 1)).toBe('locating')
    expect(resolveTargetPresence(false, TOUR_TARGET_GRACE_MS)).toBe('missing')
    expect(resolveTargetPresence(false, -100)).toBe('locating')
    expect(resolveTargetPresence(false, Number.NaN)).toBe('locating')
    expect(resolveTargetPresence(false, 5, 0)).toBe('missing')
  })

  it('tracks auto action pending window and stops as soon as diff appears', () => {
    const start = 1000
    expect(isAutoActionPending(null, false, start + 10)).toBe(false)
    expect(isAutoActionPending(start, false, start)).toBe(true)
    expect(
      isAutoActionPending(start, false, start + TOUR_AUTO_ACTION_TIMEOUT_MS - 1),
    ).toBe(true)
    expect(
      isAutoActionPending(start, false, start + TOUR_AUTO_ACTION_TIMEOUT_MS),
    ).toBe(false)
    expect(isAutoActionPending(start, true, start + 100)).toBe(false)
  })

  it('labels primary next button for normal, missing and last states', () => {
    expect(getNextButtonLabel(activeState(0), 'located')).toBe('下一步')
    expect(getNextButtonLabel(activeState(0), 'locating')).toBe('下一步')
    expect(getNextButtonLabel(activeState(0), 'missing')).toBe('跳过此步')
    expect(getNextButtonLabel(activeState(5), 'located')).toBe('完成导览')
    expect(getNextButtonLabel(activeState(5), 'missing')).toBe('跳过并结束')
  })
})

describe('spotlight and bubble viewport geometry', () => {
  it('computes union rects ignoring empty or non-finite boxes', () => {
    expect(unionRects([])).toBeNull()
    expect(unionRects([{ x: 1, y: 1, width: 0, height: 10 }])).toBeNull()
    expect(
      unionRects([
        { x: 10, y: 20, width: 30, height: 40 },
        { x: 5, y: 50, width: 40, height: 20 },
        { x: Number.NaN, y: 0, width: 10, height: 10 },
      ]),
    ).toEqual({ x: 5, y: 20, width: 40, height: 50 })
  })

  it('pads and clamps spotlight cutout inside viewport margins', () => {
    const viewport = { width: 1280, height: 800 }
    const cutout = computeSpotlightCutout(
      { x: 100, y: 200, width: 300, height: 120 },
      viewport,
      8,
      12,
    )
    expect(cutout).toEqual({ x: 92, y: 192, width: 316, height: 136 })

    const nearEdge = computeSpotlightCutout(
      { x: 0, y: 790, width: 1280, height: 20 },
      viewport,
      8,
      12,
    )
    expect(nearEdge).not.toBeNull()
    if (nearEdge) {
      expect(nearEdge.x).toBeGreaterThanOrEqual(12)
      expect(nearEdge.y).toBeGreaterThanOrEqual(12)
      expect(nearEdge.x + nearEdge.width).toBeLessThanOrEqual(1280 - 12)
      expect(nearEdge.y + nearEdge.height).toBeLessThanOrEqual(800 - 12)
    }

    expect(computeSpotlightCutout(null, viewport)).toBeNull()
    expect(
      computeSpotlightCutout({ x: 10, y: 10, width: 0, height: 10 }, viewport),
    ).toBeNull()
    expect(
      computeSpotlightCutout({ x: 10, y: 10, width: 50, height: 50 }, { width: 10, height: 10 }),
    ).toBeNull()
  })

  it('builds blockers covering exactly the area outside cutout and letting cutout clicks pass', () => {
    const viewport = { width: 1000, height: 800 }
    const fullBlockers = computeMaskBlockers(null, viewport)
    expect(fullBlockers).toEqual([{ x: 0, y: 0, width: 1000, height: 800 }])

    const cutout: TourRect = { x: 200, y: 150, width: 400, height: 300 }
    const blockers = computeMaskBlockers(cutout, viewport)
    expect(blockers).toHaveLength(4)

    const blockerArea = blockers.reduce((sum, r) => sum + r.width * r.height, 0)
    expect(blockerArea).toBe(viewport.width * viewport.height - cutout.width * cutout.height)

    function coveredByBlocker(px: number, py: number): boolean {
      return blockers.some(
        (b) => px >= b.x && px <= b.x + b.width && py >= b.y && py <= b.y + b.height,
      )
    }
    expect(coveredByBlocker(400, 300)).toBe(false)
    for (let y = 10; y < viewport.height; y += 37) {
      for (let x = 10; x < viewport.width; x += 41) {
        const inside =
          x > cutout.x &&
          x < cutout.x + cutout.width &&
          y > cutout.y &&
          y < cutout.y + cutout.height
        expect(coveredByBlocker(x, y)).toBe(!inside)
      }
    }

    const edgeBlockers = computeMaskBlockers({ x: 0, y: 0, width: 500, height: 800 }, viewport)
    expect(edgeBlockers.length).toBeLessThan(4)
    expect(computeMaskBlockers(cutout, { width: 0, height: 0 })).toEqual([])
  })

  it('places bubble below target by default without overlapping it', () => {
    const layout = computeBubbleLayout(
      { x: 200, y: 80, width: 600, height: 120 },
      { width: 360, height: 200 },
      { width: 1280, height: 800 },
    )
    expect(layout.placement).toBe('bottom')
    expect(layout.y).toBeGreaterThanOrEqual(80 + 120)
    expect(layout.x).toBeGreaterThanOrEqual(12)
    expect(layout.x + 360).toBeLessThanOrEqual(1280 - 12)
  })

  it('flips bubble away from target near bottom edge and clamps near right edge', () => {
    const nearBottom = computeBubbleLayout(
      { x: 100, y: 540, width: 500, height: 240 },
      { width: 360, height: 200 },
      { width: 1280, height: 800 },
    )
    expect(nearBottom.placement).toBe('top')
    expect(nearBottom.y + 200).toBeLessThanOrEqual(540)
    expect(nearBottom.y).toBeGreaterThanOrEqual(12)

    const nearRight = computeBubbleLayout(
      { x: 1100, y: 300, width: 160, height: 100 },
      { width: 360, height: 200 },
      { width: 1280, height: 800 },
    )
    expect(nearRight.x + 360).toBeLessThanOrEqual(1280 - 12)
    expect(nearRight.y).toBeGreaterThanOrEqual(12)
  })

  it('keeps bubble inside viewport even when target fills the viewport or size is oversized', () => {
    const viewport = { width: 1280, height: 800 }
    const layout = computeBubbleLayout(
      { x: -100, y: -100, width: 1600, height: 1100 },
      { width: 360, height: 220 },
      viewport,
    )
    expect(layout.x).toBeGreaterThanOrEqual(12)
    expect(layout.y).toBeGreaterThanOrEqual(12)
    expect(layout.x + 360).toBeLessThanOrEqual(1280 - 12)
    expect(layout.y + 220).toBeLessThanOrEqual(800 - 12)

    const oversizedBubble = computeBubbleLayout(
      null,
      { width: 2000, height: 2000 },
      { width: 500, height: 400 },
    )
    expect(oversizedBubble.placement).toBe('center')
    expect(oversizedBubble.x).toBeGreaterThanOrEqual(0)
    expect(oversizedBubble.y).toBeGreaterThanOrEqual(0)

    expect(computeBubbleLayout(null, { width: 300, height: 100 }, { width: 0, height: 0 })).toEqual({
      x: 0,
      y: 0,
      placement: 'center',
    })
  })

  it('compares rects and rect lists with sub-pixel tolerance', () => {
    const a: TourRect = { x: 10, y: 10, width: 100, height: 50 }
    expect(rectsEqual(a, { x: 10.1, y: 10.1, width: 100, height: 50 })).toBe(true)
    expect(rectsEqual(a, { x: 20, y: 10, width: 100, height: 50 })).toBe(false)
    expect(rectsEqual(a, null)).toBe(false)
    expect(rectListEquals([a], [{ x: 10.1, y: 10, width: 100, height: 50 }])).toBe(true)
    expect(rectListEquals([a], [])).toBe(false)
  })
})

describe('tour bubble contrast in light and dark themes (WCAG AA >= 4.5:1)', () => {
  it('meets 4.5:1 for all bubble text and button foreground/background pairs', () => {
    for (const theme of ['light', 'dark'] as const) {
      const t = THEME_TOKENS[theme]
      const amberTintPanel = blendOver('#F59E0B', 0.08, t.panel)
      const pairs: Array<[string, string, string]> = [
        ['bubble title ink on panel', t.ink, t.panel],
        ['bubble body muted on panel', t.muted, t.panel],
        ['progress accentSoft on panel', t.accentSoft, t.panel],
        ['exit muted on panel', t.muted, t.panel],
        ['primary button white on accent', '#FFFFFF', t.accent],
        ['locating hint muted on inset', t.muted, t.inset],
        ['missing hint amber200 on amber tint over panel', t.amber200, amberTintPanel],
        ['manual status emerald200 on panel', t.emerald200, t.panel],
        ['ghost button muted-ink on panel', t.ink, t.panel],
      ]
      for (const [label, fg, bg] of pairs) {
        const ratio = contrastRatio(fg, bg)
        expect(
          ratio,
          `[${theme}] ${label} (${fg} on ${bg}) = ${ratio.toFixed(2)}`,
        ).toBeGreaterThanOrEqual(4.5)
      }
      expect(contrastRatio(t.accent, t.panel)).toBeGreaterThanOrEqual(3)
    }
  })
})
