import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getDashboardOverview, getFatigueHeatmap } from '@/services/dashboardApi'
import {
  adaptWorkoutPlan,
  adoptPlanRevision,
  discardPlanRevision,
  getWeeklyPlan,
} from '@/services/plansApi'
import type {
  DashboardOverviewResponse,
  FatigueHeatmapResponse,
  PersonaListResponse,
  PlanAdaptResponse,
  PlanRevisionAdoptResponse,
  PlanRevisionDiscardResponse,
} from '@/services/types'

vi.mock('@/services/sandboxApi', () => ({
  listSandboxPersonas: vi.fn(),
  switchSandboxPersona: vi.fn(),
  resetSandboxPersona: vi.fn(),
}))

vi.mock('@/services/systemApi', () => ({
  getHealth: vi.fn(),
}))

import * as sandboxApi from '@/services/sandboxApi'
import * as systemApi from '@/services/systemApi'
import { useSandboxStore } from '@/stores/sandboxStore'

describe('Dashboard & Plans API services and Sandbox store switching', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('calls GET /api/v1/dashboard/overview and /fatigue-heatmap with persona_key query', async () => {
    const calls: string[] = []
    const mockFetch = (async (input: string | URL | Request) => {
      const url = String(input)
      calls.push(url)
      if (url.includes('/overview')) {
        const body: Partial<DashboardOverviewResponse> = {
          readiness_score: 86,
          readiness_level: 'optimal',
          readiness_label: '状态极佳',
        }
        return new Response(JSON.stringify(body), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      const body: Partial<FatigueHeatmapResponse> = {
        persona_key: 'overtrained_alert',
        window_hours: 72,
        readiness_score: 38.5,
        readiness_level: 'overtrained',
        muscles: [],
      }
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }) as typeof fetch

    const overview = await getDashboardOverview('normal_trainee', {
      baseUrl: 'http://localhost:8000',
      fetchImpl: mockFetch,
    })
    const heatmap = await getFatigueHeatmap('overtrained_alert', {
      baseUrl: 'http://localhost:8000',
      fetchImpl: mockFetch,
    })

    expect(calls[0]).toBe(
      'http://localhost:8000/api/v1/dashboard/overview?persona_key=normal_trainee',
    )
    expect(calls[1]).toBe(
      'http://localhost:8000/api/v1/dashboard/fatigue-heatmap?persona_key=overtrained_alert',
    )
    expect(overview.readiness_score).toBe(86)
    expect(heatmap.window_hours).toBe(72)
  })

  it('passes offset_hours and preview_today_plan query params in getFatigueHeatmap', async () => {
    const calls: string[] = []
    const mockFetch = (async (input: string | URL | Request) => {
      calls.push(String(input))
      const body: Partial<FatigueHeatmapResponse> = {
        persona_key: 'overtrained_alert',
        window_hours: 72,
        readiness_score: 42.0,
        readiness_level: 'overtrained',
        offset_hours: 48,
        preview_today_plan: true,
        preview_applied: true,
        simulated_readiness_score: 68.5,
        simulated_readiness_level: 'moderate',
        simulated_readiness_label: '适度疲劳',
        readiness_delta: 26.5,
        muscles: [],
      }
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }) as typeof fetch

    const simulated = await getFatigueHeatmap('overtrained_alert', {
      baseUrl: 'http://localhost:8000',
      fetchImpl: mockFetch,
      offsetHours: 48,
      previewTodayPlan: true,
    })

    expect(calls[0]).toBe(
      'http://localhost:8000/api/v1/dashboard/fatigue-heatmap?persona_key=overtrained_alert&offset_hours=48&preview_today_plan=true',
    )
    expect(simulated.offset_hours).toBe(48)
    expect(simulated.preview_today_plan).toBe(true)
    expect(simulated.preview_applied).toBe(true)
    expect(simulated.simulated_readiness_score).toBe(68.5)
    expect(simulated.simulated_readiness_label).toBe('适度疲劳')
    expect(simulated.readiness_delta).toBe(26.5)

    await getFatigueHeatmap('normal_trainee', {
      baseUrl: 'http://localhost:8000',
      fetchImpl: mockFetch,
      offsetHours: 0,
      previewTodayPlan: false,
    })
    expect(calls[1]).toBe(
      'http://localhost:8000/api/v1/dashboard/fatigue-heatmap?persona_key=normal_trainee&offset_hours=0&preview_today_plan=false',
    )
  })

  it('calls plan adaptation, adopt, discard, and weekly endpoints with exact contract payloads', async () => {
    const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'

      if (url.endsWith('/api/v1/plans/adapt') && method === 'POST') {
        const reqBody = JSON.parse(String(init?.body)) as {
          persona_key: string
          constraints: string[]
          custom_note: string | null
        }
        expect(reqBody.persona_key).toBe('normal_trainee')
        expect(reqBody.constraints).toEqual(['time_15min', 'knee_discomfort'])
        expect(reqBody.custom_note).toBe('右膝轻微酸胀')

        const resp: Partial<PlanAdaptResponse> = {
          revision_id: 42,
          orchestration_source: 'rule_fallback',
          fallback_reason: 'api_key_missing',
          is_fallback: true,
          guardrail_triggered: false,
          reasoning_tags: ['[15分钟压缩]', '[膝盖微痛保护]', '[规则引擎兜底]'],
          duration_delta_min: -20,
          volume_delta_pct: -38.5,
        }
        return new Response(JSON.stringify(resp), { status: 200 })
      }

      if (url.endsWith('/api/v1/plans/revisions/42/adopt') && method === 'POST') {
        expect(JSON.parse(String(init?.body))).toEqual({ persona_key: 'normal_trainee' })
        const resp: Partial<PlanRevisionAdoptResponse> = {
          revision_id: 42,
          status: 'adopted',
          adopted_at: '2026-12-26T12:05:00Z',
        }
        return new Response(JSON.stringify(resp), { status: 200 })
      }

      if (url.endsWith('/api/v1/plans/revisions/43/discard') && method === 'POST') {
        expect(JSON.parse(String(init?.body))).toEqual({ persona_key: 'normal_trainee' })
        const resp: PlanRevisionDiscardResponse = {
          revision_id: 43,
          status: 'discarded',
        }
        return new Response(JSON.stringify(resp), { status: 200 })
      }

      if (url.includes('/api/v1/plans/weekly') && method === 'GET') {
        return new Response(
          JSON.stringify({
            persona_key: 'normal_trainee',
            week_start_date: '2026-12-21',
            week_end_date: '2026-12-27',
            days: [],
          }),
          { status: 200 },
        )
      }

      return new Response(null, { status: 404 })
    }) as typeof fetch

    const adapted = await adaptWorkoutPlan(
      {
        persona_key: 'normal_trainee',
        constraints: ['time_15min', 'knee_discomfort'],
        custom_note: '右膝轻微酸胀',
      },
      { baseUrl: 'http://localhost:8000', fetchImpl: mockFetch },
    )
    expect(adapted.revision_id).toBe(42)
    expect(adapted.is_fallback).toBe(true)

    const adopted = await adoptPlanRevision(42, 'normal_trainee', {
      baseUrl: 'http://localhost:8000',
      fetchImpl: mockFetch,
    })
    expect(adopted.status).toBe('adopted')

    const discarded = await discardPlanRevision(43, 'normal_trainee', {
      baseUrl: 'http://localhost:8000',
      fetchImpl: mockFetch,
    })
    expect(discarded.status).toBe('discarded')

    const weekly = await getWeeklyPlan('normal_trainee', {
      baseUrl: 'http://localhost:8000',
      fetchImpl: mockFetch,
    })
    expect(weekly.persona_key).toBe('normal_trainee')
  })

  it('switches and resets sandbox persona in store and bumps revisionTick for live page refresh', async () => {
    const initialList: PersonaListResponse = {
      active_persona_key: 'normal_trainee',
      personas: [
        {
          persona_key: 'normal_trainee',
          display_name: '正常训练者',
          description: '状态稳定',
          fitness_level: 'intermediate',
          is_active: true,
          readiness_score: 86,
          readiness_level: 'optimal',
          red_muscle_count: 0,
        },
        {
          persona_key: 'overtrained_alert',
          display_name: '连续过劳预警者',
          description: '下肢高负荷红区',
          fitness_level: 'intermediate',
          is_active: false,
          readiness_score: 36,
          readiness_level: 'overtrained',
          red_muscle_count: 3,
        },
      ],
    }

    const switchedList: PersonaListResponse = {
      active_persona_key: 'overtrained_alert',
      personas: [
        { ...initialList.personas[0]!, is_active: false },
        { ...initialList.personas[1]!, is_active: true },
      ],
    }

    vi.mocked(systemApi.getHealth).mockResolvedValue({
      status: 'ok',
      app_version: '1.0.0',
      database: 'ok',
      llm_mode: 'rule_only',
      timestamp: '2026-12-26T12:00:00Z',
    })
    vi.mocked(sandboxApi.listSandboxPersonas)
      .mockResolvedValueOnce(initialList)
      .mockResolvedValueOnce(switchedList)
      .mockResolvedValueOnce(switchedList)
    vi.mocked(sandboxApi.switchSandboxPersona).mockResolvedValue({
      active_persona: switchedList.personas[1]!,
      switched_at: '2026-12-26T12:01:00Z',
    })
    vi.mocked(sandboxApi.resetSandboxPersona).mockResolvedValue({
      persona_key: 'overtrained_alert',
      reset_completed_at: '2026-12-26T12:02:00Z',
      elapsed_ms: 48,
      restored_readiness_score: 36,
      restored_session_count: 3,
      restored_audit_log_count: 2,
    })

    const store = useSandboxStore()
    await store.initialize()
    expect(store.initialized).toBe(true)
    expect(store.activePersonaKey).toBe('normal_trainee')
    expect(store.revisionTick).toBe(0)

    await store.togglePersona()
    expect(store.activePersonaKey).toBe('overtrained_alert')
    expect(store.activePersona?.red_muscle_count).toBe(3)
    expect(store.revisionTick).toBe(1)

    await store.resetActivePersona()
    expect(store.revisionTick).toBe(2)
    expect(store.lastFeedback).toContain('48 ms')
  })
})
