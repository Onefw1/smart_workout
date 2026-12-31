import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  COACH_HISTORY_LIMIT,
  buildCoachHistoryTurns,
  buildCoachQuickPrompts,
  formatCoachFallbackReason,
  formatCoachIntentLabel,
  getCoachCitationBadgeClass,
  getCoachCitationKindLabel,
  getCoachSourceBadgeClass,
  getCoachSourceLabel,
  resolveCitationTarget,
} from '@/components/coachFormatters'
import { useCoachStore } from '@/stores/coachStore'
import { useSandboxStore } from '@/stores/sandboxStore'
import type {
  CoachChatResponse,
  CoachEvidenceCitation,
  PlanAdaptResponse,
  PersonaKey,
} from '@/services/types'

const mocks = vi.hoisted(() => ({
  sendCoachChat: vi.fn(),
  adoptPlanRevision: vi.fn(),
  discardPlanRevision: vi.fn(),
  listSandboxPersonas: vi.fn(),
}))

vi.mock('@/services/coachApi', () => ({ sendCoachChat: mocks.sendCoachChat }))
vi.mock('@/services/plansApi', () => ({
  adoptPlanRevision: mocks.adoptPlanRevision,
  discardPlanRevision: mocks.discardPlanRevision,
}))
vi.mock('@/services/sandboxApi', () => ({
  listSandboxPersonas: mocks.listSandboxPersonas,
  switchSandboxPersona: vi.fn(),
  resetSandboxPersona: vi.fn(),
}))

function readFile(relativePath: string): string {
  return readFileSync(resolve(__dirname, '..', relativePath), 'utf-8')
}

function makeProposal(revisionId = 55): PlanAdaptResponse {
  return {
    revision_id: revisionId,
    persona_key: 'normal_trainee',
    plan_date: '2026-12-31',
    status: 'proposed',
    constraints: ['time_15min'],
    custom_note: '今天只有 15 分钟帮我压缩课表',
    orchestration_source: 'rule_fallback',
    fallback_reason: 'api_key_missing',
    is_fallback: true,
    guardrail_triggered: false,
    guardrail_notes: [],
    latency_ms: 12,
    reasoning_tags: ['[15分钟压缩]', '[规则引擎兜底]'],
    explanation: '已压缩训练时长至 15 分钟内。',
    physiological_snapshot: {
      calculated_at: '2026-12-31T10:00:00Z',
      readiness_score: 85,
      readiness_level: 'optimal',
      red_muscles: [],
      amber_muscles: [],
    },
    before_plan: {
      title: '原课表',
      estimated_duration_min: 35,
      total_volume_score: 180,
      target_muscles: ['quads'],
      exercises: [],
    },
    after_plan: {
      title: '15分钟高效课表',
      estimated_duration_min: 15,
      total_volume_score: 90,
      target_muscles: ['quads'],
      exercises: [],
    },
    diff_items: [],
    duration_delta_min: -20,
    volume_delta_pct: -50,
    created_at: '2026-12-31T10:00:00Z',
  }
}

function makeCitation(overrides: Partial<CoachEvidenceCitation> = {}): CoachEvidenceCitation {
  return {
    kind: 'readiness',
    label: '综合准备度',
    value: '86.4 分 · 状态极佳',
    target_route: '/',
    target_session_id: null,
    ...overrides,
  }
}

function makeResponse(overrides: Partial<CoachChatResponse> = {}): CoachChatResponse {
  return {
    persona_key: 'normal_trainee',
    reply: '你最近一次复盘综合评分 88.0 分，最高频代偿为塌腰。',
    intent: 'qa_diagnosis',
    orchestration_source: 'rule_fallback',
    fallback_reason: 'api_key_missing',
    latency_ms: 18,
    citations: [makeCitation()],
    suggested_adapt: null,
    follow_up_prompts: ['最近一次训练怎么纠正？', '我现在的准备度如何？'],
    ...overrides,
  }
}

function setupStore(personaKey: PersonaKey = 'normal_trainee') {
  setActivePinia(createPinia())
  const sandbox = useSandboxStore()
  sandbox.activePersonaKey = personaKey
  const coach = useCoachStore()
  return { sandbox, coach }
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.sendCoachChat.mockResolvedValue(makeResponse())
  mocks.adoptPlanRevision.mockResolvedValue({
    revision_id: 55,
    status: 'adopted',
    adopted_at: '2026-12-31T10:05:00Z',
    updated_plan: {},
  })
  mocks.discardPlanRevision.mockResolvedValue({ revision_id: 55, status: 'discarded' })
  mocks.listSandboxPersonas.mockResolvedValue({
    active_persona_key: 'normal_trainee',
    personas: [
      {
        persona_key: 'normal_trainee',
        display_name: '正常训练者',
        description: '',
        fitness_level: 'intermediate',
        is_active: true,
        readiness_score: 86.4,
        readiness_level: 'optimal',
        red_muscle_count: 0,
      },
      {
        persona_key: 'overtrained_alert',
        display_name: '连续过劳预警者',
        description: '',
        fitness_level: 'advanced',
        is_active: false,
        readiness_score: 28.4,
        readiness_level: 'overtrained',
        red_muscle_count: 3,
      },
    ],
  })
})

describe('coach quick prompts and formatters', () => {
  it('returns 3-4 pure Chinese prompts tailored to persona and current route', () => {
    const overtrainedHome = buildCoachQuickPrompts('overtrained_alert', '/')
    expect(overtrainedHome.length).toBeGreaterThanOrEqual(3)
    expect(overtrainedHome.length).toBeLessThanOrEqual(4)
    expect(overtrainedHome).toContain('我为什么触发了过劳预警？')
    expect(overtrainedHome).toContain('帮我把今天课表调成低冲击恢复')

    const normalHome = buildCoachQuickPrompts('normal_trainee', '/')
    expect(normalHome).toContain('分析我最近一次训练的代偿原因')
    expect(normalHome).toContain('今天只有 15 分钟帮我压缩课表')
    expect(normalHome.every((prompt) => !/[A-Za-z]/.test(prompt))).toBe(true)
    expect(new Set(normalHome).size).toBe(normalHome.length)

    const reviewPrompts = buildCoachQuickPrompts('normal_trainee', '/review?sessionId=7')
    expect(reviewPrompts[0]).toContain('最近一次训练')
    expect(reviewPrompts.length).toBeLessThanOrEqual(4)

    const analyticsPrompts = buildCoachQuickPrompts('overtrained_alert', '/analytics')
    expect(analyticsPrompts.length).toBeGreaterThanOrEqual(3)
    expect(analyticsPrompts[0]).toContain('周期')
    expect(analyticsPrompts).toContain('我为什么触发了过劳预警？')

    for (const route of ['/', '/review', '/analytics', '/plan', '/trainer']) {
      for (const persona of ['normal_trainee', 'overtrained_alert'] as const) {
        const prompts = buildCoachQuickPrompts(persona, route)
        expect(prompts.length).toBeGreaterThanOrEqual(3)
        expect(prompts.length).toBeLessThanOrEqual(4)
      }
    }
  })

  it('trims history to the latest 6 turns and drops error bubbles', () => {
    const messages = Array.from({ length: 8 }, (_, idx) => ({
      role: idx % 2 === 0 ? ('user' as const) : ('assistant' as const),
      content: `第 ${idx + 1} 轮`,
    }))
    const turns = buildCoachHistoryTurns(messages)
    expect(turns).toHaveLength(COACH_HISTORY_LIMIT)
    expect(turns[0]).toEqual({ role: 'user', content: '第 3 轮' })
    expect(turns[5]).toEqual({ role: 'assistant', content: '第 8 轮' })

    const filtered = buildCoachHistoryTurns([
      { role: 'user', content: '有效提问' },
      { role: 'assistant', content: '错误提示', isError: true },
      { role: 'assistant', content: '   ' },
      { role: 'assistant', content: '有效回复' },
    ])
    expect(filtered).toEqual([
      { role: 'user', content: '有效提问' },
      { role: 'assistant', content: '有效回复' },
    ])
  })

  it('formats source badges, fallback reasons, citation kinds and navigation targets', () => {
    expect(getCoachSourceLabel('llm')).toBe('大模型回复')
    expect(getCoachSourceLabel('rule_fallback')).toBe('规则引擎兜底')
    expect(getCoachSourceBadgeClass('llm')).not.toBe(getCoachSourceBadgeClass('rule_fallback'))
    expect(formatCoachFallbackReason('api_key_missing')).toContain('未配置大模型密钥')
    expect(formatCoachFallbackReason('timeout')).toContain('3.9s')
    expect(formatCoachFallbackReason('invalid_json')).toContain('非法 JSON')
    expect(formatCoachIntentLabel('plan_adapt_request')).toBe('课表重排')
    expect(getCoachCitationKindLabel('muscle_fatigue')).toBe('肌群疲劳')
    expect(getCoachCitationBadgeClass('readiness')).toContain('border')

    expect(
      resolveCitationTarget(
        makeCitation({ kind: 'session_review', target_route: '/review', target_session_id: 42 }),
      ),
    ).toEqual({ path: '/review', query: { sessionId: '42' } })
    expect(resolveCitationTarget(makeCitation({ target_route: '/analytics' }))).toEqual({
      path: '/analytics',
    })
  })
})

describe('coachApi sendCoachChat', () => {
  it('posts the contract payload to /api/v1/coach/chat and parses the response', async () => {
    const payload = {
      persona_key: 'normal_trainee' as const,
      message: '分析我最近一次训练的代偿原因',
      history: [{ role: 'user' as const, content: '你好' }],
      current_route: '/review',
    }
    const fetchImpl = vi.fn(async () => {
      return new Response(JSON.stringify(makeResponse()), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }) as unknown as typeof fetch

    const actualApi = await vi.importActual<typeof import('@/services/coachApi')>(
      '@/services/coachApi',
    )
    const response = await actualApi.sendCoachChat(payload, {
      baseUrl: 'http://localhost:8000',
      fetchImpl,
    })
    expect(response.reply).toContain('综合评分')
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    const [url, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [
      string,
      RequestInit,
    ]
    expect(url).toBe('http://localhost:8000/api/v1/coach/chat')
    expect(init.method).toBe('POST')
    expect(JSON.parse(String(init.body))).toEqual(payload)
  })
})

describe('coachStore conversation isolation and sandbox tick semantics', () => {
  it('keeps conversations isolated per persona, keeps history on revisionTick and clears on resetTick', async () => {
    const { sandbox, coach } = setupStore('normal_trainee')
    await coach.sendMessage('分析我最近一次训练的代偿原因', '/review')
    expect(coach.getMessages('normal_trainee')).toHaveLength(2)
    expect(coach.getMessages('normal_trainee')[1]?.content).toContain('综合评分')
    expect(mocks.sendCoachChat).toHaveBeenLastCalledWith({
      persona_key: 'normal_trainee',
      message: '分析我最近一次训练的代偿原因',
      history: [],
      current_route: '/review',
    })

    sandbox.activePersonaKey = 'overtrained_alert'
    mocks.sendCoachChat.mockResolvedValueOnce(
      makeResponse({
        persona_key: 'overtrained_alert',
        reply: '当前 ACWR 1.87，触发过劳风险预警。',
        intent: 'trend_risk',
      }),
    )
    await coach.sendMessage('我为什么触发了过劳预警？', '/analytics')
    expect(coach.getMessages('overtrained_alert')).toHaveLength(2)
    expect(coach.getMessages('normal_trainee')).toHaveLength(2)
    expect(mocks.sendCoachChat).toHaveBeenLastCalledWith(
      expect.objectContaining({ persona_key: 'overtrained_alert', history: [] }),
    )

    // revisionTick must not clear conversations (adoption refresh in chat).
    const revisionBefore = sandbox.revisionTick
    sandbox.revisionTick = revisionBefore + 1
    await Promise.resolve()
    expect(coach.getMessages('overtrained_alert')).toHaveLength(2)
    expect(coach.getMessages('normal_trainee')).toHaveLength(2)

    // resetTick clears only the active persona conversation.
    sandbox.resetTick += 1
    await Promise.resolve()
    expect(coach.getMessages('overtrained_alert')).toHaveLength(0)
    expect(coach.getMessages('normal_trainee')).toHaveLength(2)
  })

  it('sends at most the latest 6 history turns and guards blank input / duplicate submit', async () => {
    const { coach } = setupStore('normal_trainee')
    for (let i = 0; i < 4; i += 1) {
      await coach.sendMessage(`第 ${i + 1} 个问题`)
    }
    await coach.sendMessage('第五个问题')
    const lastCall = mocks.sendCoachChat.mock.calls.at(-1)?.[0] as {
      history: Array<{ role: string; content: string }>
      message: string
    }
    expect(lastCall.message).toBe('第五个问题')
    expect(lastCall.history).toHaveLength(6)
    expect(lastCall.history[0]?.content).toBe('第 2 个问题')

    const callCount = mocks.sendCoachChat.mock.calls.length
    expect(await coach.sendMessage('   ')).toBeNull()
    expect(mocks.sendCoachChat).toHaveBeenCalledTimes(callCount)

    let resolvePending: (value: CoachChatResponse) => void = () => undefined
    mocks.sendCoachChat.mockImplementationOnce(
      () =>
        new Promise<CoachChatResponse>((resolve) => {
          resolvePending = resolve
        }),
    )
    const first = coach.sendMessage('当前问题')
    expect(coach.isLoading).toBe(true)
    expect(await coach.sendMessage('重复提交')).toBeNull()
    expect(mocks.sendCoachChat).toHaveBeenCalledTimes(callCount + 1)
    resolvePending(makeResponse())
    await first
    expect(coach.isLoading).toBe(false)
  })

  it('handles API errors with a Chinese error message and error bubble', async () => {
    const { coach } = setupStore('normal_trainee')
    mocks.sendCoachChat.mockRejectedValueOnce(new Error('网络不可达'))
    const result = await coach.sendMessage('我现在的准备度如何？')
    expect(result).toBeNull()
    expect(coach.errorMessage).toContain('教练服务暂时不可用')
    const messages = coach.getMessages('normal_trainee')
    expect(messages).toHaveLength(2)
    expect(messages[1]?.isError).toBe(true)
    expect(coach.isLoading).toBe(false)
  })

  it('adopts a suggested plan via existing revision API and refreshes sandbox without resetting chat', async () => {
    const { sandbox, coach } = setupStore('normal_trainee')
    const proposal = makeProposal(55)
    mocks.sendCoachChat.mockResolvedValueOnce(
      makeResponse({
        intent: 'plan_adapt_request',
        reply: '已生成待确认的 15 分钟课表方案。',
        suggested_adapt: {
          detected_constraints: ['time_15min'],
          custom_note: '今天只有 15 分钟帮我压缩课表',
          proposal,
        },
      }),
    )
    await coach.sendMessage('今天只有 15 分钟帮我压缩课表', '/')
    const assistant = coach.getMessages('normal_trainee')[1]
    expect(assistant?.adaptStatus).toBe('pending')

    const revisionBefore = sandbox.revisionTick
    const resetBefore = sandbox.resetTick
    const adopted = await coach.adoptSuggestion(assistant?.id ?? '')
    expect(adopted).toBe(true)
    expect(mocks.adoptPlanRevision).toHaveBeenCalledWith(55, 'normal_trainee')
    expect(mocks.listSandboxPersonas).toHaveBeenCalledTimes(1)
    expect(sandbox.revisionTick).toBe(revisionBefore + 1)
    expect(sandbox.resetTick).toBe(resetBefore)
    expect(coach.getMessages('normal_trainee')).toHaveLength(2)
    expect(coach.getMessages('normal_trainee')[1]?.adaptStatus).toBe('adopted')

    // Already adopted: repeated adoption is a no-op.
    expect(await coach.adoptSuggestion(assistant?.id ?? '')).toBe(false)
  })

  it('discards a suggested plan without triggering sandbox refresh', async () => {
    const { sandbox, coach } = setupStore('normal_trainee')
    mocks.sendCoachChat.mockResolvedValueOnce(
      makeResponse({
        intent: 'plan_adapt_request',
        reply: '已生成待确认的 15 分钟课表方案。',
        suggested_adapt: {
          detected_constraints: ['time_15min'],
          custom_note: '今天只有 15 分钟帮我压缩课表',
          proposal: makeProposal(66),
        },
      }),
    )
    await coach.sendMessage('今天只有 15 分钟帮我压缩课表')
    const assistant = coach.getMessages('normal_trainee')[1]
    const revisionBefore = sandbox.revisionTick
    const discarded = await coach.discardSuggestion(assistant?.id ?? '')
    expect(discarded).toBe(true)
    expect(mocks.discardPlanRevision).toHaveBeenCalledWith(66, 'normal_trainee')
    expect(sandbox.revisionTick).toBe(revisionBefore)
    expect(mocks.listSandboxPersonas).not.toHaveBeenCalled()
    expect(coach.getMessages('normal_trainee')[1]?.adaptStatus).toBe('discarded')
  })

  it('records adoption failures without clearing the proposal state', async () => {
    const { coach } = setupStore('normal_trainee')
    mocks.sendCoachChat.mockResolvedValueOnce(
      makeResponse({
        intent: 'plan_adapt_request',
        suggested_adapt: {
          detected_constraints: ['time_15min'],
          custom_note: '压缩',
          proposal: makeProposal(77),
        },
      }),
    )
    await coach.sendMessage('今天只有 15 分钟帮我压缩课表')
    const assistant = coach.getMessages('normal_trainee')[1]
    mocks.adoptPlanRevision.mockRejectedValueOnce(new Error('草案已处理'))
    const result = await coach.adoptSuggestion(assistant?.id ?? '')
    expect(result).toBe(false)
    const updated = coach.getMessages('normal_trainee')[1]
    expect(updated?.adaptStatus).toBe('error')
    expect(updated?.adaptError).toContain('草案已处理')
  })
})

describe('Coach Copilot UI wiring and pure module boundaries', () => {
  it('mounts the drawer in AppShell and exposes the AI 教练 entry in TopSandboxBar', () => {
    const shell = readFile('src/components/AppShell.vue')
    expect(shell).toContain("import CoachCopilotDrawer from '@/components/CoachCopilotDrawer.vue'")
    expect(shell).toContain('<CoachCopilotDrawer />')

    const topBar = readFile('src/components/TopSandboxBar.vue')
    expect(topBar).toContain('AI 教练')
    expect(topBar).toContain('useCoachStore')
    expect(topBar).toContain('coachStore.toggleDrawer()')
    expect(topBar).toContain('aria-expanded')
  })

  it('drawer reuses PlanDiffCard and InfoTip with citation, follow-up and escape wiring', () => {
    const drawer = readFile('src/components/CoachCopilotDrawer.vue')
    expect(drawer).toContain("import PlanDiffCard from '@/components/PlanDiffCard.vue'")
    expect(drawer).toContain("import InfoTip from '@/components/InfoTip.vue'")
    expect(drawer).toContain('<PlanDiffCard')
    expect(drawer).toContain('<InfoTip')
    expect(drawer).toContain('getCoachSourceLabel')
    expect(drawer).toContain('formatCoachFallbackReason')
    expect(drawer).toContain('data-coach-quick-prompt')
    expect(drawer).toContain('data-coach-citation')
    expect(drawer).toContain('data-coach-follow-up')
    expect(drawer).toContain("event.key === 'Escape'")
    expect(drawer).toContain('@click="coachStore.closeDrawer()"')
    expect(drawer).toContain('@click="jumpCitation(citation)"')
    expect(drawer).toContain('coachStore.adoptSuggestion')
    expect(drawer).toContain('coachStore.discardSuggestion')
    expect(drawer).toContain('buildCoachQuickPrompts')
    expect(drawer).not.toContain('window.print')
  })

  it('keeps coachFormatters pure TS and reflects reset-only clearing in sandbox store', () => {
    const formatters = readFile('src/components/coachFormatters.ts')
    expect(formatters).not.toContain('document')
    expect(formatters).not.toContain('window')
    expect(formatters).not.toContain("from 'vue'")
    expect(formatters).not.toContain("from 'pinia'")

    const storeSource = readFile('src/stores/coachStore.ts')
    expect(storeSource).toContain('sandboxStore.resetTick')
    expect(storeSource).toContain('conversationsByPersona')
    expect(storeSource).toContain('adoptPlanRevision')
    expect(storeSource).toContain('discardPlanRevision')
    expect(storeSource).toContain('sandboxStore.notifyExternalMutation()')

    const sandboxSource = readFile('src/stores/sandboxStore.ts')
    const notifyBlock = sandboxSource.slice(
      sandboxSource.indexOf('async function notifyExternalMutation'),
      sandboxSource.indexOf('function clearFeedback'),
    )
    expect(notifyBlock).toContain('refreshPersonas()')
    expect(notifyBlock).toContain('revisionTick.value += 1')
    expect(notifyBlock).not.toContain('resetTick')
  })
})
