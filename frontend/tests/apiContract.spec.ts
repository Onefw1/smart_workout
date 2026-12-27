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
  paths: Record<
    string,
    {
      get?: {
        parameters?: Array<{
          name?: string
          in?: string
          schema?: { type?: string; minimum?: number; maximum?: number; default?: unknown }
        }>
      }
    }
  >
  components: {
    schemas: Record<
      string,
      {
        enum?: string[]
        required?: string[]
        properties?: Record<string, unknown>
      }
    >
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

  it('defines fatigue-heatmap timeline simulation query params and response fields in OpenAPI', () => {
    const schemaPath = resolve(__dirname, '../../docs/contracts/api-schema.yaml')
    const spec = yaml.load(readFileSync(schemaPath, 'utf-8')) as OpenApiSpec

    const heatmapParams = spec.paths['/api/v1/dashboard/fatigue-heatmap']?.get?.parameters ?? []
    const offsetParam = heatmapParams.find((p) => p.name === 'offset_hours')
    const previewParam = heatmapParams.find((p) => p.name === 'preview_today_plan')

    expect(offsetParam).toBeDefined()
    expect(offsetParam?.in).toBe('query')
    expect(offsetParam?.schema?.type).toBe('integer')
    expect(offsetParam?.schema?.minimum).toBe(0)
    expect(offsetParam?.schema?.maximum).toBe(72)
    expect(offsetParam?.schema?.default).toBe(0)

    expect(previewParam).toBeDefined()
    expect(previewParam?.in).toBe('query')
    expect(previewParam?.schema?.type).toBe('boolean')
    expect(previewParam?.schema?.default).toBe(false)

    const muscleSchema = spec.components.schemas.MuscleFatigueItem
    expect(muscleSchema?.required).toContain('fatigue_delta')
    expect(muscleSchema?.properties).toHaveProperty('fatigue_delta')

    const heatmapSchema = spec.components.schemas.FatigueHeatmapResponse
    for (const field of [
      'offset_hours',
      'preview_today_plan',
      'preview_applied',
      'simulated_readiness_score',
      'simulated_readiness_level',
      'simulated_readiness_label',
      'readiness_delta',
    ]) {
      expect(heatmapSchema?.required, `Missing required field: ${field}`).toContain(field)
      expect(heatmapSchema?.properties, `Missing property: ${field}`).toHaveProperty(field)
    }

    // Verify expanded 6-item StateConstraintKey and session RPE contract fields
    expect([...STATE_CONSTRAINT_KEYS]).toEqual([
      'time_15min',
      'knee_discomfort',
      'poor_sleep',
      'shoulder_discomfort',
      'lower_back_tight',
      'no_equipment',
    ])
    expect(spec.components.schemas.SessionCreateRequest?.properties).toHaveProperty('rpe_score')
    for (const schemaName of ['SessionSummaryItem', 'SessionReviewDetail'] as const) {
      const target = spec.components.schemas[schemaName]
      expect(target?.required).toContain('rpe_score')
      expect(target?.required).toContain('rpe_calibration_factor')
      expect(target?.properties).toHaveProperty('rpe_score')
      expect(target?.properties).toHaveProperty('rpe_calibration_factor')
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
