import { describe, expect, it } from 'vitest'
import { ApiClientError } from '@/services/httpClient'
import { getUserProfile, updateUserProfile } from '@/services/profileApi'
import type { UserProfileResponse, UserProfileUpdateRequest } from '@/services/types'

function makeProfile(overrides: Partial<UserProfileResponse> = {}): UserProfileResponse {
  return {
    persona_key: 'normal_trainee',
    display_name: '正常训练者',
    avatar_data: 'preset:emerald_bolt',
    gender: 'male',
    age: 26,
    height_cm: 175,
    weight_kg: 70,
    bmi: 22.9,
    bmi_category: '正常',
    fitness_level: 'intermediate',
    primary_goal: 'fat_loss',
    custom_goal_note: '工作日高效居家力量',
    weekly_training_days: 4,
    session_duration_min: 35,
    available_equipment: ['bodyweight', 'dumbbells', 'resistance_band', 'yoga_mat'],
    chronic_injuries: [],
    derived_constraints: [],
    search_provider_configured: false,
    updated_at: '2026-12-27T08:00:00Z',
    ...overrides,
  }
}

describe('profileApi (GET/PUT /api/v1/profile)', () => {
  it('fetches profile with persona_key query and parses response', async () => {
    const calls: string[] = []
    const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      calls.push(String(input))
      expect(init?.method ?? 'GET').toBe('GET')
      return new Response(JSON.stringify(makeProfile()), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }) as typeof fetch

    const profile = await getUserProfile('normal_trainee', {
      baseUrl: 'http://localhost:8000',
      fetchImpl: mockFetch,
    })

    expect(calls).toEqual(['http://localhost:8000/api/v1/profile?persona_key=normal_trainee'])
    expect(profile.avatar_data).toBe('preset:emerald_bolt')
    expect(profile.bmi).toBe(22.9)
    expect(profile.bmi_category).toBe('正常')
    expect(profile.derived_constraints).toEqual([])
    expect(profile.search_provider_configured).toBe(false)
  })

  it('omits persona_key query when not provided', async () => {
    const calls: string[] = []
    const mockFetch = (async (input: string | URL | Request) => {
      calls.push(String(input))
      return new Response(JSON.stringify(makeProfile({ persona_key: 'overtrained_alert' })), {
        status: 200,
      })
    }) as typeof fetch

    await getUserProfile(undefined, {
      baseUrl: 'http://localhost:8000',
      fetchImpl: mockFetch,
    })
    expect(calls[0]).toBe('http://localhost:8000/api/v1/profile')
  })

  it('updates profile via PUT with exact v1.3 payload contract', async () => {
    const payload: UserProfileUpdateRequest = {
      persona_key: 'normal_trainee',
      display_name: '正常训练者 Pro',
      avatar_data: 'preset:crimson_core',
      gender: 'male',
      age: 27,
      height_cm: 180,
      weight_kg: 75,
      fitness_level: 'intermediate',
      primary_goal: 'muscle_gain',
      custom_goal_note: '增肌期，每周 4 练',
      weekly_training_days: 4,
      session_duration_min: 45,
      available_equipment: ['bodyweight', 'yoga_mat'],
      chronic_injuries: ['knee'],
    }
    let capturedUrl = ''
    let capturedMethod = ''
    let capturedBody: unknown = null
    const updatedProfile = makeProfile({
      display_name: payload.display_name,
      avatar_data: payload.avatar_data ?? null,
      gender: payload.gender,
      age: payload.age,
      height_cm: payload.height_cm,
      weight_kg: payload.weight_kg,
      primary_goal: payload.primary_goal,
      custom_goal_note: payload.custom_goal_note ?? null,
      weekly_training_days: payload.weekly_training_days,
      session_duration_min: payload.session_duration_min,
      available_equipment: payload.available_equipment,
      chronic_injuries: ['knee'],
      derived_constraints: ['knee_discomfort', 'no_equipment'],
      updated_at: '2026-12-27T08:30:00Z',
    })

    const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      capturedUrl = String(input)
      capturedMethod = init?.method ?? 'GET'
      capturedBody = JSON.parse(String(init?.body))
      return new Response(JSON.stringify(updatedProfile), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }) as typeof fetch

    const result = await updateUserProfile(payload, {
      baseUrl: 'http://localhost:8000',
      fetchImpl: mockFetch,
    })

    expect(capturedUrl).toBe('http://localhost:8000/api/v1/profile')
    expect(capturedMethod).toBe('PUT')
    expect(capturedBody).toEqual(payload)
    expect(result.derived_constraints).toEqual(['knee_discomfort', 'no_equipment'])
    expect(result.avatar_data).toBe('preset:crimson_core')
  })

  it('surfaces 422 VALIDATION_ERROR envelopes as ApiClientError', async () => {
    const mockFetch = (async () =>
      new Response(
        JSON.stringify({
          error: {
            code: 'VALIDATION_ERROR',
            message: '个人画像参数校验失败',
            details: { field: 'avatar_data' },
            request_id: 'req_20261227_validation',
          },
        }),
        { status: 422, headers: { 'Content-Type': 'application/json' } },
      )) as typeof fetch

    await expect(
      updateUserProfile(
        {
          persona_key: 'normal_trainee',
          display_name: '正常训练者',
          avatar_data: 'data:image/gif;base64,AAAA',
          gender: 'male',
          age: 26,
          height_cm: 175,
          weight_kg: 70,
          fitness_level: 'intermediate',
          primary_goal: 'fat_loss',
          custom_goal_note: null,
          weekly_training_days: 4,
          session_duration_min: 35,
          available_equipment: ['bodyweight'],
          chronic_injuries: [],
        },
        { baseUrl: 'http://localhost:8000', fetchImpl: mockFetch },
      ),
    ).rejects.toMatchObject({
      name: 'ApiClientError',
      status: 422,
      code: 'VALIDATION_ERROR',
      requestId: 'req_20261227_validation',
    } satisfies Partial<ApiClientError>)
  })
})
