import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import yaml from 'js-yaml'
import { describe, expect, it } from 'vitest'
import { ApiClientError, apiRequest } from '@/services/httpClient'
import {
  DIFF_CHANGE_TYPES,
  ERROR_CODES,
  FALLBACK_REASONS,
  FATIGUE_LEVELS,
  FORM_ERROR_CODES,
  INFLECTION_REASONS,
  INPUT_SOURCES,
  KNEE_LOAD_LEVELS,
  MUSCLE_GROUP_KEYS,
  MUSCLE_VIEW_SIDES,
  ORCHESTRATION_SOURCES,
  PERSONA_KEYS,
  PLAN_DAY_STATUSES,
  PLAN_EXERCISE_CODES,
  READINESS_LEVELS,
  REVISION_STATUSES,
  RISK_ALERT_SEVERITIES,
  RISK_ALERT_TYPES,
  STATE_CONSTRAINT_KEYS,
  VISION_EXERCISE_CODES,
} from '@/services/types'

interface OpenApiSpec {
  components: {
    schemas: Record<string, { enum?: string[] }>
  }
}

describe('API contract alignment (api-schema.yaml)', () => {
  it('matches every frozen enum constant against docs/contracts/api-schema.yaml', () => {
    const schemaPath = resolve(__dirname, '../../docs/contracts/api-schema.yaml')
    const spec = yaml.load(readFileSync(schemaPath, 'utf-8')) as OpenApiSpec
    const schemas = spec.components.schemas

    const mapping: Array<[string, readonly string[]]> = [
      ['PersonaKey', PERSONA_KEYS],
      ['MuscleGroupKey', MUSCLE_GROUP_KEYS],
      ['MuscleViewSide', MUSCLE_VIEW_SIDES],
      ['FatigueLevel', FATIGUE_LEVELS],
      ['ReadinessLevel', READINESS_LEVELS],
      ['StateConstraintKey', STATE_CONSTRAINT_KEYS],
      ['VisionExerciseCode', VISION_EXERCISE_CODES],
      ['PlanExerciseCode', PLAN_EXERCISE_CODES],
      ['KneeLoadLevel', KNEE_LOAD_LEVELS],
      ['FormErrorCode', FORM_ERROR_CODES],
      ['OrchestrationSource', ORCHESTRATION_SOURCES],
      ['FallbackReason', FALLBACK_REASONS],
      ['DiffChangeType', DIFF_CHANGE_TYPES],
      ['PlanDayStatus', PLAN_DAY_STATUSES],
      ['RevisionStatus', REVISION_STATUSES],
      ['InputSource', INPUT_SOURCES],
      ['InflectionReason', INFLECTION_REASONS],
      ['RiskAlertType', RISK_ALERT_TYPES],
      ['RiskAlertSeverity', RISK_ALERT_SEVERITIES],
      ['ErrorCode', ERROR_CODES],
    ]

    for (const [schemaName, tsValues] of mapping) {
      expect(schemas[schemaName]?.enum, `Missing enum in schema: ${schemaName}`).toBeDefined()
      expect([...tsValues]).toEqual(schemas[schemaName]?.enum)
    }
  })

  it('parses successful responses and ErrorResponse envelopes in httpClient', async () => {
    const okFetch = (async (input: string | URL | Request) => {
      expect(String(input)).toBe('http://localhost:8000/health?check=true')
      return new Response(
        JSON.stringify({
          status: 'ok',
          app_version: '1.0.0',
          database: 'ok',
          llm_mode: 'rule_only',
          timestamp: '2026-12-26T12:00:00Z',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }) as typeof fetch

    const health = await apiRequest<{ status: string }>('/health', {
      baseUrl: 'http://localhost:8000',
      query: { check: true },
      fetchImpl: okFetch,
    })
    expect(health.status).toBe('ok')

    const errFetch = (async () => {
      return new Response(
        JSON.stringify({
          error: {
            code: 'INVALID_PERSONA',
            message: '未找到指定的演示沙盒角色',
            details: { persona_key: 'bad' },
            request_id: 'req_20261226_abc123',
          },
        }),
        { status: 404, headers: { 'Content-Type': 'application/json' } },
      )
    }) as typeof fetch

    await expect(
      apiRequest('/api/v1/sandbox/switch', {
        method: 'POST',
        body: { persona_key: 'bad' },
        fetchImpl: errFetch,
      }),
    ).rejects.toMatchObject({
      name: 'ApiClientError',
      status: 404,
      code: 'INVALID_PERSONA',
      requestId: 'req_20261226_abc123',
    } satisfies Partial<ApiClientError>)
  })
})
