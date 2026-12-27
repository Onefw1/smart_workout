import { describe, expect, it } from 'vitest'
import { ApiClientError } from '@/services/httpClient'
import {
  adoptWeeklyPlanProposal,
  discardWeeklyPlanProposal,
  generateWeeklyPlan,
} from '@/services/plansApi'
import type {
  WeeklyPlanGenerateRequest,
  WeeklyPlanGenerateResponse,
  WeeklyPlanProposalAdoptResponse,
  WeeklyPlanProposalDiscardResponse,
  WorkoutPlanDay,
} from '@/services/types'

const DAY_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'] as const

const sampleWeekDays: WorkoutPlanDay[] = Array.from(
  { length: 7 },
  (_, idx): WorkoutPlanDay => ({
    plan_id: idx + 1,
    plan_date: `2026-12-${String(21 + idx).padStart(2, '0')}`,
    day_of_week: idx + 1,
    day_label: DAY_LABELS[idx] ?? '周一',
    title: idx === 0 ? '已完成历史训练日' : `第 ${idx + 1} 天计划`,
    status: idx === 0 ? 'completed' : 'upcoming',
    estimated_duration_min: 35,
    total_volume_score: 92.5,
    target_muscles: ['quads'],
    exercises: [],
    can_launch_trainer: false,
    default_vision_exercise: null,
  }),
)

const sampleGenerateResponse: WeeklyPlanGenerateResponse = {
  proposal_id: 77,
  persona_key: 'normal_trainee',
  status: 'proposed',
  orchestration_source: 'llm',
  fallback_reason: null,
  is_fallback: false,
  guardrail_triggered: false,
  guardrail_notes: [],
  pipeline_stages: [
    {
      stage_key: 'discover',
      label: '攻略发现',
      status: 'ok',
      duration_ms: 320,
      detail: '检索到 2 篇公开笔记',
    },
    {
      stage_key: 'ssr_parse',
      label: '公开 SSR 解析',
      status: 'ok',
      duration_ms: 540,
      detail: '成功解析 1 篇 SSR 正文',
    },
    {
      stage_key: 'llm_synthesize',
      label: 'LLM 结构化提纯',
      status: 'ok',
      duration_ms: 2100,
      detail: '生成 7 天分化策略',
    },
    {
      stage_key: 'align_guardrail',
      label: '动作对齐与安全护栏',
      status: 'ok',
      duration_ms: 80,
      detail: '全部动作对齐并保留 1 个已完成历史天',
    },
  ],
  source_guides: [
    {
      guide_id: 'guide_user_1',
      title: '居家无器械臀腿与核心 4 天分化',
      source_type: 'user_pasted',
      url: null,
      author_label: '用户粘贴正文',
      excerpt: '臀桥、跪姿俯卧撑与平板支撑循环训练。',
      key_points: ['膝盖不适避免深蹲', '臀桥顶峰停 1 秒'],
    },
  ],
  extracted_insights: {
    split_summary: '推拉腿 + 核心恢复四天分化',
    search_query: '居家 减脂 无器械 4 天分化',
    key_takeaways: ['优先复合动作与稳定节奏'],
    pitfalls: ['避免连续两天高膝压深蹲'],
    exercise_alignments: [
      {
        raw_name: '哑铃二头弯举',
        matched_code: 'bicep_curl',
        standard_name: '哑铃弯举',
        vision_supported: true,
        target_muscles: ['triceps'],
        alignment_note: '已对齐标准动作目录',
      },
    ],
  },
  before_week: sampleWeekDays,
  after_week: sampleWeekDays,
  day_diffs: sampleWeekDays.map((day, idx) => ({
    plan_date: day.plan_date,
    day_of_week: day.day_of_week,
    day_label: day.day_label,
    day_action: idx === 0 ? 'preserved_completed' : 'updated',
    before_title: day.title,
    after_title: idx === 0 ? day.title : `新方案 · ${day.title}`,
    before_duration_min: 35,
    after_duration_min: 35,
    summary: idx === 0 ? '历史已完成，自动保留' : '按新方案覆盖更新',
  })),
  preserved_completed_days: 1,
  latency_ms: 3100,
  created_at: '2026-12-27T08:00:00Z',
}

describe('weekly plan generation API (FR-14)', () => {
  it('POST /api/v1/plans/generate-weekly with exact payload and parses 4-stage response', async () => {
    const payload: WeeklyPlanGenerateRequest = {
      persona_key: 'normal_trainee',
      custom_goal_input: '本周重点强化臀腿与核心',
      enable_online_search: false,
      pasted_note_urls: ['https://www.xiaohongshu.com/explore/abc1234567'],
      pasted_note_text: '居家无器械 4 天分化：臀桥 4×15，跪姿俯卧撑 3×10。',
    }
    let capturedUrl = ''
    let capturedMethod = ''
    let capturedBody: unknown = null

    const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      capturedUrl = String(input)
      capturedMethod = init?.method ?? 'GET'
      capturedBody = JSON.parse(String(init?.body))
      return new Response(JSON.stringify(sampleGenerateResponse), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }) as typeof fetch

    const response = await generateWeeklyPlan(payload, {
      baseUrl: 'http://localhost:8000',
      fetchImpl: mockFetch,
    })

    expect(capturedUrl).toBe('http://localhost:8000/api/v1/plans/generate-weekly')
    expect(capturedMethod).toBe('POST')
    expect(capturedBody).toEqual(payload)
    expect(response.proposal_id).toBe(77)
    expect(response.pipeline_stages).toHaveLength(4)
    expect(response.pipeline_stages.map((s) => s.stage_key)).toEqual([
      'discover',
      'ssr_parse',
      'llm_synthesize',
      'align_guardrail',
    ])
    expect(response.source_guides[0]?.source_type).toBe('user_pasted')
    expect(response.day_diffs[0]?.day_action).toBe('preserved_completed')
    expect(response.preserved_completed_days).toBe(1)
    expect(response.is_fallback).toBe(false)
  })

  it('adopts and discards weekly proposals with persona_key only payload', async () => {
    const calls: Array<{ url: string; method: string; body: unknown }> = []
    const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      const body = JSON.parse(String(init?.body))
      calls.push({ url, method, body })

      if (url.endsWith('/adopt')) {
        const adoptResponse: WeeklyPlanProposalAdoptResponse = {
          proposal_id: 77,
          persona_key: 'normal_trainee',
          status: 'adopted',
          adopted_at: '2026-12-27T08:05:00Z',
          updated_days_count: 6,
          preserved_completed_days: 1,
          audit_revision_id: 305,
          weekly_plan: {
            persona_key: 'normal_trainee',
            week_start_date: '2026-12-21',
            week_end_date: '2026-12-27',
            days: sampleWeekDays,
          },
        }
        return new Response(JSON.stringify(adoptResponse), { status: 200 })
      }

      const discardResponse: WeeklyPlanProposalDiscardResponse = {
        proposal_id: 77,
        status: 'discarded',
        message: '草案已标记放弃',
      }
      return new Response(JSON.stringify(discardResponse), { status: 200 })
    }) as typeof fetch

    const adopted = await adoptWeeklyPlanProposal(77, 'normal_trainee', {
      baseUrl: 'http://localhost:8000',
      fetchImpl: mockFetch,
    })
    const discarded = await discardWeeklyPlanProposal(77, 'normal_trainee', {
      baseUrl: 'http://localhost:8000',
      fetchImpl: mockFetch,
    })

    expect(adopted.status).toBe('adopted')
    expect(adopted.audit_revision_id).toBe(305)
    expect(adopted.preserved_completed_days).toBe(1)
    expect(discarded.status).toBe('discarded')
    expect(calls.map((c) => c.url)).toEqual([
      'http://localhost:8000/api/v1/plans/weekly-proposals/77/adopt',
      'http://localhost:8000/api/v1/plans/weekly-proposals/77/discard',
    ])
    expect(calls.every((c) => c.method === 'POST')).toBe(true)
    expect(calls.map((c) => c.body)).toEqual([
      { persona_key: 'normal_trainee' },
      { persona_key: 'normal_trainee' },
    ])
  })

  it('surfaces 409 REVISION_STATE_CONFLICT when adopting a finalized proposal again', async () => {
    const mockFetch = (async () =>
      new Response(
        JSON.stringify({
          error: {
            code: 'REVISION_STATE_CONFLICT',
            message: '该草案已处理，不能重复采纳',
            details: { proposal_id: 77, status: 'adopted' },
            request_id: 'req_20261227_conflict',
          },
        }),
        { status: 409, headers: { 'Content-Type': 'application/json' } },
      )) as typeof fetch

    await expect(
      adoptWeeklyPlanProposal(77, 'normal_trainee', {
        baseUrl: 'http://localhost:8000',
        fetchImpl: mockFetch,
      }),
    ).rejects.toMatchObject({
      name: 'ApiClientError',
      status: 409,
      code: 'REVISION_STATE_CONFLICT',
      requestId: 'req_20261227_conflict',
    } satisfies Partial<ApiClientError>)
  })
})
