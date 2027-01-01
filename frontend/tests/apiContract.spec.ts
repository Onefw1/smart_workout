import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import yaml from 'js-yaml'
import { describe, expect, it } from 'vitest'
import { ApiClientError, apiRequest } from '@/services/httpClient'
import {
  BMI_CATEGORIES,
  COACH_CITATION_KINDS,
  COACH_INTENTS,
  CHRONIC_INJURY_KEYS,
  DIFF_CHANGE_TYPES,
  EQUIPMENT_KEYS,
  ERROR_CODES,
  FALLBACK_REASONS,
  FATIGUE_LEVELS,
  FITNESS_LEVELS,
  FORM_ERROR_CODES,
  GUIDE_SOURCE_TYPES,
  INFLECTION_REASONS,
  INPUT_SOURCES,
  KNEE_LOAD_LEVELS,
  MUSCLE_GROUP_KEYS,
  MUSCLE_VIEW_SIDES,
  ORCHESTRATION_SOURCES,
  PERSONA_KEYS,
  PIPELINE_STAGE_KEYS,
  PIPELINE_STAGE_STATUSES,
  PLAN_DAY_STATUSES,
  PLAN_EXERCISE_CODES,
  PRIMARY_GOALS,
  PROFILE_GENDERS,
  READINESS_LEVELS,
  REVISION_STATUSES,
  RISK_ALERT_SEVERITIES,
  RISK_ALERT_TYPES,
  STATE_CONSTRAINT_KEYS,
  VISION_EXERCISE_CODES,
  WEEKLY_DAY_ACTIONS,
} from '@/services/types'

interface OpenApiParameter {
  name?: string
  in?: string
  schema?: {
    type?: string
    minimum?: number
    maximum?: number
    default?: unknown
    maxItems?: number
    maxLength?: number
  }
}

interface OpenApiOperation {
  operationId?: string
  tags?: string[]
  parameters?: OpenApiParameter[]
  requestBody?: {
    required?: boolean
    content?: Record<string, { schema?: { $ref?: string } }>
  }
  responses?: Record<string, unknown>
}

interface OpenApiSchema {
  enum?: string[]
  required?: string[]
  properties?: Record<string, Record<string, unknown>>
  minItems?: number
  maxItems?: number
  items?: { $ref?: string }
}

interface OpenApiSpec {
  info?: { version?: string }
  tags?: Array<{ name: string; description?: string }>
  paths: Record<
    string,
    {
      get?: OpenApiOperation
      put?: OpenApiOperation
      post?: OpenApiOperation
    }
  >
  components: {
    schemas: Record<string, OpenApiSchema>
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
      ['ProfileGender', PROFILE_GENDERS],
      ['FitnessLevel', FITNESS_LEVELS],
      ['PrimaryGoal', PRIMARY_GOALS],
      ['EquipmentKey', EQUIPMENT_KEYS],
      ['ChronicInjuryKey', CHRONIC_INJURY_KEYS],
      ['GuideSourceType', GUIDE_SOURCE_TYPES],
      ['PipelineStageStatus', PIPELINE_STAGE_STATUSES],
      ['WeeklyDayAction', WEEKLY_DAY_ACTIONS],
      ['CoachIntent', COACH_INTENTS],
      ['CoachCitationKind', COACH_CITATION_KINDS],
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

  it('defines v1.3.0 profile, avatar and weekly plan generation contract fields and routes', () => {
    const schemaPath = resolve(__dirname, '../../docs/contracts/api-schema.yaml')
    const spec = yaml.load(readFileSync(schemaPath, 'utf-8')) as OpenApiSpec
    const schemas = spec.components.schemas

    // Inline BmiCategory enum on UserProfileResponse.bmi_category
    const profileResp = schemas.UserProfileResponse
    expect(profileResp?.properties?.bmi_category?.enum).toEqual([...BMI_CATEGORIES])
    for (const field of [
      'persona_key',
      'display_name',
      'avatar_data',
      'gender',
      'age',
      'height_cm',
      'weight_kg',
      'bmi',
      'bmi_category',
      'fitness_level',
      'primary_goal',
      'custom_goal_note',
      'weekly_training_days',
      'session_duration_min',
      'available_equipment',
      'chronic_injuries',
      'derived_constraints',
      'search_provider_configured',
      'updated_at',
    ]) {
      expect(profileResp?.required, `UserProfileResponse missing ${field}`).toContain(field)
      expect(profileResp?.properties, `UserProfileResponse missing property ${field}`).toHaveProperty(field)
    }

    const profileUpdate = schemas.UserProfileUpdateRequest
    for (const field of ['display_name', 'gender', 'age', 'height_cm', 'weight_kg', 'fitness_level']) {
      expect(profileUpdate?.required).toContain(field)
    }
    expect(profileUpdate?.properties).toHaveProperty('avatar_data')
    expect(profileUpdate?.properties).toHaveProperty('custom_goal_note')

    const generateReq = schemas.WeeklyPlanGenerateRequest
    expect(generateReq?.properties).toHaveProperty('enable_online_search')
    expect(generateReq?.properties?.pasted_note_urls?.maxItems).toBe(3)
    expect(generateReq?.properties?.pasted_note_text?.maxLength).toBe(4000)
    expect(generateReq?.properties?.custom_goal_input?.maxLength).toBe(300)

    const generateResp = schemas.WeeklyPlanGenerateResponse
    for (const field of [
      'proposal_id',
      'orchestration_source',
      'fallback_reason',
      'pipeline_stages',
      'source_guides',
      'extracted_insights',
      'before_week',
      'after_week',
      'day_diffs',
      'preserved_completed_days',
      'latency_ms',
    ]) {
      expect(generateResp?.required, `WeeklyPlanGenerateResponse missing ${field}`).toContain(field)
      expect(generateResp?.properties).toHaveProperty(field)
    }
    expect(generateResp?.properties?.pipeline_stages?.minItems).toBe(4)
    expect(generateResp?.properties?.day_diffs?.minItems).toBe(7)
    expect(schemas.PipelineStageTrace?.properties?.stage_key?.enum).toEqual([...PIPELINE_STAGE_KEYS])

    const adoptResp = schemas.WeeklyPlanProposalAdoptResponse
    for (const field of [
      'proposal_id',
      'status',
      'adopted_at',
      'updated_days_count',
      'preserved_completed_days',
      'audit_revision_id',
      'weekly_plan',
    ]) {
      expect(adoptResp?.required).toContain(field)
    }
    const discardResp = schemas.WeeklyPlanProposalDiscardResponse
    for (const field of ['proposal_id', 'status', 'message']) {
      expect(discardResp?.required).toContain(field)
    }

    // Routes
    expect(spec.paths['/api/v1/profile']?.get?.operationId).toBe('getUserProfile')
    expect(spec.paths['/api/v1/profile']?.put?.operationId).toBe('updateUserProfile')
    expect(spec.paths['/api/v1/plans/generate-weekly']?.post?.operationId).toBe('generateWeeklyPlan')
    expect(spec.paths['/api/v1/plans/weekly-proposals/{proposal_id}/adopt']?.post?.operationId).toBe(
      'adoptWeeklyPlanProposal',
    )
    expect(spec.paths['/api/v1/plans/weekly-proposals/{proposal_id}/discard']?.post?.operationId).toBe(
      'discardWeeklyPlanProposal',
    )
  })

  it('defines realtime camera composite recording upload, playback and session metadata contract', () => {
    const schemaPath = resolve(__dirname, '../../docs/contracts/api-schema.yaml')
    const spec = yaml.load(readFileSync(schemaPath, 'utf-8')) as OpenApiSpec
    const schemas = spec.components.schemas

    const recordingPath = spec.paths['/api/v1/sessions/{session_id}/recording']
    expect(recordingPath?.post?.operationId).toBe('uploadSessionRecording')
    expect(recordingPath?.get?.operationId).toBe('getSessionRecording')

    const uploadContent = recordingPath?.post?.requestBody?.content ?? {}
    expect(uploadContent).toHaveProperty('video/webm')
    expect(uploadContent).toHaveProperty('video/mp4')
    const durationParam = (recordingPath?.post?.parameters ?? []).find(
      (param) => param.name === 'duration_ms',
    )
    expect(durationParam?.in).toBe('query')
    expect(durationParam?.schema?.minimum).toBe(100)
    expect(durationParam?.schema?.maximum).toBe(600000)

    const detail = schemas.SessionReviewDetail
    for (const field of [
      'has_recording',
      'recording_mime_type',
      'recording_size_bytes',
      'recording_duration_ms',
    ]) {
      expect(detail?.required, `SessionReviewDetail missing ${field}`).toContain(field)
      expect(detail?.properties, `SessionReviewDetail missing property ${field}`).toHaveProperty(
        field,
      )
    }
    expect(schemas.ErrorCode?.enum).toContain('RECORDING_LIMIT_EXCEEDED')
  })

  it('defines v1.5.0 Coach Copilot chat contract fields, enums and route', () => {
    const schemaPath = resolve(__dirname, '../../docs/contracts/api-schema.yaml')
    const spec = yaml.load(readFileSync(schemaPath, 'utf-8')) as OpenApiSpec
    const schemas = spec.components.schemas

    expect(spec.info?.version).toBe('1.6.0')
    expect(spec.tags?.some((tag) => tag.name === 'Coach')).toBe(true)

    const chatOp = spec.paths['/api/v1/coach/chat']?.post
    expect(chatOp?.operationId).toBe('chatWithCoach')
    expect(chatOp?.tags).toContain('Coach')
    expect(chatOp?.requestBody?.required).toBe(true)
    expect(chatOp?.requestBody?.content?.['application/json']?.schema?.$ref).toBe(
      '#/components/schemas/CoachChatRequest',
    )

    const requestSchema = schemas.CoachChatRequest
    expect(requestSchema?.required).toEqual(expect.arrayContaining(['persona_key', 'message']))
    expect(requestSchema?.properties?.message?.maxLength).toBe(500)
    expect(requestSchema?.properties?.message?.minLength).toBe(1)
    expect(requestSchema?.properties?.history).toHaveProperty('items')
    expect(requestSchema?.properties).toHaveProperty('current_route')

    const historySchema = schemas.CoachHistoryTurn
    expect(historySchema?.required).toEqual(expect.arrayContaining(['role', 'content']))
    expect(historySchema?.properties?.role).toEqual({ type: 'string', enum: ['user', 'assistant'] })

    const citationSchema = schemas.CoachEvidenceCitation
    expect(citationSchema?.required).toEqual(
      expect.arrayContaining(['kind', 'label', 'value', 'target_route', 'target_session_id']),
    )
    expect(citationSchema?.properties?.kind?.$ref).toBe('#/components/schemas/CoachCitationKind')

    const adaptSchema = schemas.CoachAdaptSuggestion
    expect(adaptSchema?.required).toEqual(
      expect.arrayContaining(['detected_constraints', 'custom_note', 'proposal']),
    )

    const responseSchema = schemas.CoachChatResponse
    for (const field of [
      'persona_key',
      'reply',
      'intent',
      'orchestration_source',
      'fallback_reason',
      'latency_ms',
      'citations',
      'suggested_adapt',
      'follow_up_prompts',
    ]) {
      expect(responseSchema?.required, `CoachChatResponse missing ${field}`).toContain(field)
      expect(responseSchema?.properties).toHaveProperty(field)
    }
    expect(responseSchema?.properties?.intent?.$ref).toBe('#/components/schemas/CoachIntent')
    expect(responseSchema?.properties?.follow_up_prompts?.minItems).toBe(2)
    expect(responseSchema?.properties?.follow_up_prompts?.maxItems).toBe(3)
    expect(schemas.CoachIntent?.enum).toEqual([...COACH_INTENTS])
    expect(schemas.CoachCitationKind?.enum).toEqual([...COACH_CITATION_KINDS])
  })

  it('defines v1.6.0 optional rep timing offsets on RepMetricInput and RepMetricDetail', () => {
    const schemaPath = resolve(__dirname, '../../docs/contracts/api-schema.yaml')
    const spec = yaml.load(readFileSync(schemaPath, 'utf-8')) as OpenApiSpec
    const schemas = spec.components.schemas

    expect(spec.info?.version).toBe('1.6.0')
    for (const schemaName of ['RepMetricInput', 'RepMetricDetail'] as const) {
      const schema = schemas[schemaName]
      expect(schema?.properties, `${schemaName} missing properties`).toBeDefined()
      expect(schema?.required ?? []).not.toContain('start_offset_ms')
      expect(schema?.required ?? []).not.toContain('end_offset_ms')
      for (const field of ['start_offset_ms', 'end_offset_ms']) {
        const property = schema?.properties?.[field]
        expect(property, `${schemaName} missing ${field}`).toBeDefined()
        expect(property?.type).toEqual(['integer', 'null'])
        expect(property?.minimum).toBe(0)
        expect(property?.default).toBeNull()
      }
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
