import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  ADAPT_STEP_DEFINITIONS,
  DIFF_APPEAR_MS,
  GUARDRAIL_APPEAR_MS,
  ORCHESTRATION_APPEAR_MS,
  TYPEWRITER_DEFAULT_CHAR_MS,
  TYPEWRITER_MAX_CHAR_MS,
  TYPEWRITER_MIN_CHAR_MS,
  buildReasoningBasisItems,
  computeAdaptStepStates,
  computeTypewriterProgress,
  formatWaitedSeconds,
  getAdaptSourceMeta,
  getStepStatusMeta,
  resolveTypewriterCharMs,
} from '@/components/adaptReasoningSteps'
import {
  THEME_TOKENS,
  blendOver,
  contrastRatio,
} from '@/components/themeTokens'
import type {
  PlanAdaptResponse,
  PlanExerciseItem,
  PlanSnapshot,
} from '@/services/types'

const START_AT = 1_700_000_000_000

const SQUAT: PlanExerciseItem = {
  exercise_code: 'squat',
  name: '自重深蹲',
  sets: 3,
  reps: 12,
  duration_sec: 0,
  estimated_min: 8,
  volume_score: 36,
  knee_load: 'high',
  vision_supported: true,
  primary_muscles: ['quads'],
  secondary_muscles: ['glutes'],
}

const GLUTE_BRIDGE: PlanExerciseItem = {
  exercise_code: 'glute_bridge',
  name: '仰卧臀桥',
  sets: 3,
  reps: 12,
  duration_sec: 0,
  estimated_min: 6,
  volume_score: 22,
  knee_load: 'low',
  vision_supported: true,
  primary_muscles: ['glutes'],
  secondary_muscles: ['hamstrings'],
}

function makePlanSnapshot(title: string, exercises: PlanExerciseItem[]): PlanSnapshot {
  return {
    title,
    estimated_duration_min: exercises.reduce((sum, item) => sum + item.estimated_min, 0),
    total_volume_score: exercises.reduce((sum, item) => sum + item.volume_score, 0),
    target_muscles: ['quads', 'glutes'],
    exercises,
  }
}

function makeAdaptResponse(
  overrides: Partial<PlanAdaptResponse> = {},
): PlanAdaptResponse {
  return {
    revision_id: 42,
    persona_key: 'normal_trainee',
    plan_date: '2026-12-31',
    status: 'proposed',
    constraints: ['knee_discomfort', 'time_15min'],
    custom_note: null,
    orchestration_source: 'llm',
    fallback_reason: null,
    is_fallback: false,
    guardrail_triggered: false,
    guardrail_notes: [],
    latency_ms: 812,
    reasoning_tags: ['[膝盖微痛保护]', '[15分钟压缩]'],
    explanation: '已避开高膝压深蹲动作，并将总时长压缩至十五分钟以内。',
    physiological_snapshot: {
      calculated_at: '2026-12-31T08:00:00Z',
      readiness_score: 72.5,
      readiness_level: 'moderate',
      red_muscles: [],
      amber_muscles: [],
    },
    before_plan: makePlanSnapshot('下肢力量训练', [SQUAT]),
    after_plan: makePlanSnapshot('低膝压高效训练', [GLUTE_BRIDGE]),
    diff_items: [
      {
        change_type: 'replaced',
        before_exercise: SQUAT,
        after_exercise: GLUTE_BRIDGE,
        sets_delta: 0,
        reps_delta: 0,
        duration_delta_min: -2,
        reason_tag: '膝盖微痛保护',
        reason_detail: '膝盖不适约束触发，替换高膝压深蹲为低膝压臀桥。',
      },
    ],
    duration_delta_min: -2,
    volume_delta_pct: -38.9,
    created_at: '2026-12-31T08:00:01Z',
    ...overrides,
  }
}

function readSource(relativePath: string): string {
  return readFileSync(resolve(__dirname, '..', relativePath), 'utf-8')
}

describe('computeAdaptStepStates: sequential reveal and honesty guarantees', () => {
  it('defines the 5 steps in order with pure Chinese labels', () => {
    expect(ADAPT_STEP_DEFINITIONS.map((def) => def.label)).toEqual([
      '读取近 72 小时肌群疲劳',
      '匹配今日状态胶囊约束',
      '调用智能编排',
      '安全护栏校验',
      '生成课表差异',
    ])
    for (const def of ADAPT_STEP_DEFINITIONS) {
      expect(/[A-Za-z]/.test(def.label)).toBe(false)
    }
  })

  it('reveals steps one by one in order with at most one active step', () => {
    const initial = computeAdaptStepStates({
      startedAt: START_AT,
      now: START_AT,
      hasReturned: false,
      hasFailed: false,
    })
    expect(initial[0]).toMatchObject({ status: 'active', visible: true, statusText: '进行中' })
    for (let i = 1; i < initial.length; i += 1) {
      expect(initial[i]).toMatchObject({ status: 'pending', visible: false, statusText: '待执行' })
    }

    const boundaries: Array<[number, number]> = [
      [0, 0],
      [299, 0],
      [300, 1],
      [699, 1],
      [700, 2],
      [1199, 2],
      [GUARDRAIL_APPEAR_MS, 2],
      [DIFF_APPEAR_MS - 1, 2],
      [DIFF_APPEAR_MS, 2],
    ]
    expect(ORCHESTRATION_APPEAR_MS).toBe(700)

    for (const [elapsed, expectedActiveIndex] of boundaries) {
      const states = computeAdaptStepStates({
        startedAt: START_AT,
        now: START_AT + elapsed,
        hasReturned: false,
        hasFailed: false,
      })
      const actives = states.filter((step) => step.status === 'active')
      expect(actives.length).toBe(1)
      expect(states[expectedActiveIndex]?.status).toBe('active')
    }
  })

  it('never marks orchestration or the last two steps done before a real response (exhaustive sweep)', () => {
    for (let elapsed = 0; elapsed <= 30_000; elapsed += 23) {
      const states = computeAdaptStepStates({
        startedAt: START_AT,
        now: START_AT + elapsed,
        hasReturned: false,
        hasFailed: false,
      })

      expect(states).toHaveLength(5)
      // No step may display the wording "已完成" before the real response arrives
      expect(states.some((s) => s.statusText === '已完成')).toBe(false)
      // Local preparation steps that finished early show checkmark with "已就绪"
      for (const step of states.filter((s) => s.status === 'done')) {
        expect(step.statusText).toBe('已就绪')
      }
      // Steps 2, 3, 4 (calling orchestration, guardrail, diff) all require the response
      for (let i = 2; i < states.length; i += 1) {
        expect(states[i]?.status).not.toBe('done')
        expect(states[i]?.statusText).not.toBe('已完成')
      }
      // Last two specifically stay non-done and non-active before response
      expect(states[3]?.status).toBe('pending')
      expect(states[4]?.status).toBe('pending')

      // Monotonic pipeline order among visible steps: done* -> at most one active -> pending*
      const visibleStatuses = states.filter((s) => s.visible).map((s) => s.status)
      const rank: Record<string, number> = { done: 0, active: 1, pending: 2, error: 3 }
      for (let i = 1; i < visibleStatuses.length; i += 1) {
        expect(rank[visibleStatuses[i] ?? 'pending'] ?? 0).toBeGreaterThanOrEqual(
          rank[visibleStatuses[i - 1] ?? 'done'] ?? 0,
        )
      }
      // Steps never appear out of order (an invisible step never precedes a visible one)
      let sawInvisible = false
      for (const step of states) {
        if (!step.visible) {
          sawInvisible = true
        } else {
          expect(sawInvisible).toBe(false)
        }
      }
    }
  })

  it('marks all steps done only once hasReturned is true, even for ultra-fast rule fallback', () => {
    const fastReturn = computeAdaptStepStates({
      startedAt: START_AT,
      now: START_AT + 35,
      hasReturned: true,
      hasFailed: false,
    })
    expect(fastReturn.every((s) => s.visible && s.status === 'done' && s.statusText === '已完成')).toBe(
      true,
    )

    const slowReturn = computeAdaptStepStates({
      startedAt: START_AT,
      now: START_AT + 2950,
      hasReturned: true,
      hasFailed: false,
    })
    expect(slowReturn.every((s) => s.status === 'done')).toBe(true)
  })

  it('stops at the current failed step on error without marking last two steps done', () => {
    const earlyFail = computeAdaptStepStates({
      startedAt: START_AT,
      now: START_AT + 120,
      hasReturned: false,
      hasFailed: true,
    })
    expect(earlyFail[0]).toMatchObject({ status: 'error', visible: true, statusText: '失败' })
    for (let i = 1; i < earlyFail.length; i += 1) {
      expect(earlyFail[i]).toMatchObject({ status: 'pending', visible: false })
    }

    const midFail = computeAdaptStepStates({
      startedAt: START_AT,
      now: START_AT + 480,
      hasReturned: false,
      hasFailed: true,
    })
    expect(midFail[0]).toMatchObject({ status: 'done', visible: true })
    expect(midFail[1]).toMatchObject({ status: 'error', visible: true })
    for (let i = 2; i < midFail.length; i += 1) {
      expect(midFail[i]).toMatchObject({ status: 'pending', visible: false })
    }

    const lateFail = computeAdaptStepStates({
      startedAt: START_AT,
      now: START_AT + 3100,
      hasReturned: false,
      hasFailed: true,
    })
    expect(lateFail.slice(0, 2).every((s) => s.status === 'done' && s.visible)).toBe(true)
    expect(lateFail[2]).toMatchObject({ status: 'error', visible: true })
    expect(lateFail[3]).toMatchObject({ status: 'pending', visible: false })
    expect(lateFail[4]).toMatchObject({ status: 'pending', visible: false })

    // If both flags are ever set, failure takes precedence and nothing past failure is done
    const bothFlags = computeAdaptStepStates({
      startedAt: START_AT,
      now: START_AT + 900,
      hasReturned: true,
      hasFailed: true,
    })
    expect(bothFlags[2]?.status).toBe('error')
    expect(bothFlags[3]?.status).not.toBe('done')
    expect(bothFlags[4]?.status).not.toBe('done')
  })

  it('handles clock skew and non-finite timestamps safely', () => {
    const skewed = computeAdaptStepStates({
      startedAt: START_AT,
      now: START_AT - 500,
      hasReturned: false,
      hasFailed: false,
    })
    expect(skewed[0]?.status).toBe('active')
    expect(skewed[3]?.status).toBe('pending')

    const nonFinite = computeAdaptStepStates({
      startedAt: Number.NaN,
      now: Number.NaN,
      hasReturned: false,
      hasFailed: false,
    })
    expect(nonFinite[0]?.status).toBe('active')
    expect(nonFinite.every((s) => s.statusText.length > 0)).toBe(true)
  })
})

describe('computeTypewriterProgress: pure per-character typing at 12~20ms/char', () => {
  it('uses a default per-character interval inside [12, 20] ms and clamps custom values', () => {
    expect(TYPEWRITER_DEFAULT_CHAR_MS).toBeGreaterThanOrEqual(TYPEWRITER_MIN_CHAR_MS)
    expect(TYPEWRITER_DEFAULT_CHAR_MS).toBeLessThanOrEqual(TYPEWRITER_MAX_CHAR_MS)
    expect(TYPEWRITER_MIN_CHAR_MS).toBe(12)
    expect(TYPEWRITER_MAX_CHAR_MS).toBe(20)
    expect(resolveTypewriterCharMs(5)).toBe(12)
    expect(resolveTypewriterCharMs(99)).toBe(20)
    expect(resolveTypewriterCharMs(undefined)).toBe(TYPEWRITER_DEFAULT_CHAR_MS)
    expect(resolveTypewriterCharMs(Number.NaN)).toBe(TYPEWRITER_DEFAULT_CHAR_MS)
  })

  it('reveals characters at charMs and starts the next item only after the previous finishes', () => {
    const texts = ['ab', 'cde']
    const options = { charMs: 20, gapMs: 50 }

    const atZero = computeTypewriterProgress(texts, 0, options)
    expect(atZero.items[0]).toMatchObject({
      visibleText: 'a',
      visibleCount: 1,
      totalCount: 2,
      started: true,
      complete: false,
    })
    expect(atZero.items[1]).toMatchObject({ started: false, visibleText: '', visibleCount: 0 })
    expect(atZero.isAllComplete).toBe(false)

    const at19 = computeTypewriterProgress(texts, 19, options)
    expect(at19.items[0]?.visibleText).toBe('a')

    const at20 = computeTypewriterProgress(texts, 20, options)
    expect(at20.items[0]).toMatchObject({ visibleText: 'ab', complete: true })
    expect(at20.items[1]?.started).toBe(false)

    // Item 1 starts at startMs = 2*20 + 50 = 90ms
    const at89 = computeTypewriterProgress(texts, 89, options)
    expect(at89.items[1]?.started).toBe(false)
    const at90 = computeTypewriterProgress(texts, 90, options)
    expect(at90.items[1]).toMatchObject({ started: true, visibleText: 'c', complete: false })
    expect(at90.isAllComplete).toBe(false)

    // Total duration never completes before all characters have been scheduled
    expect(atZero.totalDurationMs).toBeGreaterThan(0)
    const atEnd = computeTypewriterProgress(texts, atZero.totalDurationMs, options)
    expect(atEnd.isAllComplete).toBe(true)
    expect(atEnd.items.map((i) => i.visibleText)).toEqual(['ab', 'cde'])

    // Sweep: never reveal item i+1 before item i is complete
    for (let t = 0; t <= atZero.totalDurationMs + 100; t += 7) {
      const res = computeTypewriterProgress(texts, t, options)
      expect(res.items[1]?.started ? res.items[0]?.complete : true).toBe(true)
    }
  })

  it('returns full text immediately when reducedMotion (or expand-all) is enabled', () => {
    const res = computeTypewriterProgress(['第一条依据', '第二条依据'], 0, {
      charMs: 20,
      reducedMotion: true,
    })
    expect(res.isAllComplete).toBe(true)
    expect(res.items.map((i) => i.visibleText)).toEqual(['第一条依据', '第二条依据'])
    expect(res.items.every((i) => i.complete)).toBe(true)
  })

  it('splits by Unicode code points without tearing surrogate pairs and handles empty input', () => {
    const text = '膝🙂保护'
    for (let t = 0; t <= 200; t += 10) {
      const res = computeTypewriterProgress([text], t, { charMs: 15 })
      const item = res.items[0]
      expect(item).toBeDefined()
      expect(item?.fullText.startsWith(item.visibleText)).toBe(true)
      expect(Array.from(item?.visibleText ?? '').length).toBe(item?.visibleCount)
    }

    const empty = computeTypewriterProgress([], 0)
    expect(empty.items).toEqual([])
    expect(empty.isAllComplete).toBe(true)
  })
})

describe('buildReasoningBasisItems, source badge and formatting helpers', () => {
  it('builds ordered structured items strictly from response fields without fabricating text', () => {
    const response = makeAdaptResponse({
      reasoning_tags: [' [膝盖微痛保护] ', '[15分钟压缩]', '[膝盖微痛保护]', '   '],
      guardrail_triggered: true,
      guardrail_notes: [' 已拦截红区高负荷深蹲 ', '', '已替换为低膝压动作'],
      explanation: '  综合说明：按膝盖约束与时长约束调整课表。  ',
    })
    const items = buildReasoningBasisItems(response)
    expect(items.map((i) => i.text)).toEqual([
      '[膝盖微痛保护]',
      '[15分钟压缩]',
      '已拦截红区高负荷深蹲',
      '已替换为低膝压动作',
      '综合说明：按膝盖约束与时长约束调整课表。',
    ])
    expect(items.map((i) => i.categoryLabel)).toEqual([
      '推理标签',
      '推理标签',
      '护栏修正',
      '护栏修正',
      '综合说明',
    ])
    expect(new Set(items.map((i) => i.key)).size).toBe(items.length)

    const allowedSourceStrings = new Set([
      ...response.reasoning_tags.map((s) => s.trim()),
      ...response.guardrail_notes.map((s) => s.trim()),
      response.explanation.trim(),
    ])
    for (const item of items) {
      expect(allowedSourceStrings.has(item.text)).toBe(true)
    }
  })

  it('handles empty optional fields gracefully', () => {
    const items = buildReasoningBasisItems(
      makeAdaptResponse({
        reasoning_tags: [],
        guardrail_notes: [],
        explanation: '   ',
      }),
    )
    expect(items).toEqual([])
  })

  it('maps orchestration_source to exact Chinese source badges', () => {
    expect(getAdaptSourceMeta('llm').label).toBe('大模型编排')
    expect(getAdaptSourceMeta('rule_fallback').label).toBe('规则引擎兜底')
  })

  it('formats waited seconds deterministically and getStepStatusMeta returns Chinese labels', () => {
    expect(formatWaitedSeconds(1234)).toBe('1.2')
    expect(formatWaitedSeconds(-50)).toBe('0.0')
    expect(formatWaitedSeconds(Number.NaN)).toBe('0.0')
    expect(getStepStatusMeta('done').statusText).toBe('已完成')
    expect(getStepStatusMeta('active').statusText).toBe('进行中')
    expect(getStepStatusMeta('pending').statusText).toBe('待执行')
    expect(getStepStatusMeta('error').statusText).toBe('失败')
  })
})

describe('WCAG AA >= 4.5:1 contrast for stream text & badge colors in both themes', () => {
  it('passes contrast for every step text token on canvas and panel surfaces', () => {
    const classToHex = (theme: 'light' | 'dark', className: string): string | null => {
      const t = THEME_TOKENS[theme]
      const map: Record<string, string> = {
        'text-linear-ink': t.ink,
        'text-linear-muted': t.muted,
        'text-linear-subtle': t.subtle,
        'text-linear-accent-soft': t.accentSoft,
        'text-emerald-300': t.emerald300,
        'text-rose-200': t.rose200,
        'text-indigo-200': t.indigo200,
        'text-amber-200': t.amber200,
      }
      return map[className] ?? null
    }

    for (const theme of ['light', 'dark'] as const) {
      const t = THEME_TOKENS[theme]
      const classesToCheck = new Set<string>()
      for (const status of ['done', 'active', 'pending', 'error'] as const) {
        const meta = getStepStatusMeta(status)
        classesToCheck.add(meta.labelClass)
        classesToCheck.add(meta.statusTextClass)
      }
      // Extra text classes used in template (labels, chips, timer, counts)
      classesToCheck.add('text-linear-muted')
      classesToCheck.add('text-indigo-200')
      classesToCheck.add('text-rose-200')

      for (const className of classesToCheck) {
        const hex = classToHex(theme, className)
        expect(hex, `missing hex mapping for ${className}`).not.toBeNull()
        for (const bg of [t.canvas, t.panel]) {
          const ratio = contrastRatio(hex ?? '#000000', bg)
          expect(ratio, `[${theme}] ${className} on ${bg} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5)
        }
      }

      // Source badges over their tinted backgrounds on both canvas and panel headers
      const llmBadgeBgCanvas = blendOver(t.accent, 0.12, t.canvas)
      const llmBadgeBgPanel = blendOver(t.accent, 0.12, t.panel)
      expect(contrastRatio(t.indigo200, llmBadgeBgCanvas)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(t.indigo200, llmBadgeBgPanel)).toBeGreaterThanOrEqual(4.5)

      const fallbackBadgeBgCanvas = blendOver('#F59E0B', 0.08, t.canvas)
      const fallbackBadgeBgPanel = blendOver('#F59E0B', 0.08, t.panel)
      expect(contrastRatio(t.amber200, fallbackBadgeBgCanvas)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(t.amber200, fallbackBadgeBgPanel)).toBeGreaterThanOrEqual(4.5)

      // Error alert box and guardrail badge text on crimson tint over panel / canvas
      expect(contrastRatio(t.rose200, blendOver('#F43F5E', 0.08, t.panel))).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(t.rose200, blendOver('#F43F5E', 0.08, t.canvas))).toBeGreaterThanOrEqual(4.5)
    }
  })
})

describe('Component wiring, purity and decoupling guards', () => {
  it('keeps adaptReasoningSteps.ts pure (no DOM, Vue, timers, implicit clocks or fetch)', () => {
    const source = readSource('src/components/adaptReasoningSteps.ts')
    const forbidden = [
      /\bwindow\b/,
      /\bdocument\b/,
      /\bDate\.now\b/,
      /\bperformance\.now\b/,
      /\bsetInterval\b/,
      /\brequestAnimationFrame\b/,
      /from\s+['"]vue['"]/,
      /\bfetch\s*\(/,
    ]
    for (const pattern of forbidden) {
      expect(source, `forbidden reference ${pattern} in adaptReasoningSteps.ts`).not.toMatch(pattern)
    }
  })

  it('wires AdaptReasoningStream.vue with InfoTip fallback reason, typewriter, retry and reduced motion', () => {
    const source = readSource('src/components/AdaptReasoningStream.vue')
    expect(source).toContain('computeAdaptStepStates')
    expect(source).toContain('computeTypewriterProgress')
    expect(source).toContain('buildReasoningBasisItems')
    expect(source).toContain('<InfoTip')
    expect(source).toContain('response.fallback_reason')
    expect(source).toContain('formatFallbackReason(response.fallback_reason)')
    expect(source).toContain('getAdaptSourceMeta(props.response.orchestration_source)')
    expect(source).toContain('emit(\'retry\')')
    expect(source).toContain('重试调优')
    expect(source).toContain('立即展开全部')
    expect(source).toContain('prefers-reduced-motion: reduce')
    expect(source).toContain('matchMedia')
    expect(source).not.toMatch(/\bfetch\s*\(/)
    // Visible Chinese labels contain no English decorative kickers
    expect(source).not.toContain('kicker')
  })

  it('wires DashboardPage.vue to replace old streams by key, preserve adaptRequestSeq and call requestPlanAdaptation on retry', () => {
    const source = readSource('src/pages/DashboardPage.vue')
    expect(source).toContain("import AdaptReasoningStream from '@/components/AdaptReasoningStream.vue'")
    expect(source).toContain(':key="adaptStreamKey"')
    expect(source).toContain('adaptStreamKey.value = seq')
    expect(source).toContain(':started-at="adaptStreamStartedAt"')
    expect(source).toContain(':response="adaptStreamResponse"')
    expect(source).toContain(':error="adaptStreamError"')
    expect(source).toContain('@retry="requestPlanAdaptation"')
    expect(source).toContain('if (seq !== adaptRequestSeq)')
    expect(source).toContain(':hide-reasoning-banner="adaptStreamResponse === activeProposal"')
    // Existing profile-constraint wiring asserted by other tests remains intact
    expect(source).toContain(':derived-constraints="inheritedConstraints"')
    expect(source).toContain('profileStore.fetchProfile(personaKey)')
  })

  it('keeps PlanDiffCard.vue backward compatible via default false hideReasoningBanner', () => {
    const source = readSource('src/components/PlanDiffCard.vue')
    expect(source).toContain('hideReasoningBanner?: boolean')
    expect(source).toContain('hideReasoningBanner: false')
    expect(source).toContain('v-if="!props.hideReasoningBanner"')
  })
})
