import { apiRequest, type RequestOptions } from './httpClient'
import type {
  PersonaActionRequest,
  PersonaKey,
  PlanAdaptRequest,
  PlanAdaptResponse,
  PlanRevisionAdoptResponse,
  PlanRevisionDiscardResponse,
  WeeklyPlanResponse,
} from './types'

export type ApiCallOverrides = Pick<RequestOptions, 'signal' | 'fetchImpl' | 'baseUrl'>

export function adaptWorkoutPlan(
  payload: PlanAdaptRequest,
  overrides: ApiCallOverrides = {},
): Promise<PlanAdaptResponse> {
  return apiRequest<PlanAdaptResponse>('/api/v1/plans/adapt', {
    ...overrides,
    method: 'POST',
    body: payload,
  })
}

export function adoptPlanRevision(
  revisionId: number,
  personaKey: PersonaKey,
  overrides: ApiCallOverrides = {},
): Promise<PlanRevisionAdoptResponse> {
  const payload: PersonaActionRequest = { persona_key: personaKey }
  return apiRequest<PlanRevisionAdoptResponse>(`/api/v1/plans/revisions/${revisionId}/adopt`, {
    ...overrides,
    method: 'POST',
    body: payload,
  })
}

export function discardPlanRevision(
  revisionId: number,
  personaKey: PersonaKey,
  overrides: ApiCallOverrides = {},
): Promise<PlanRevisionDiscardResponse> {
  const payload: PersonaActionRequest = { persona_key: personaKey }
  return apiRequest<PlanRevisionDiscardResponse>(`/api/v1/plans/revisions/${revisionId}/discard`, {
    ...overrides,
    method: 'POST',
    body: payload,
  })
}

export function getWeeklyPlan(
  personaKey?: PersonaKey,
  overrides: ApiCallOverrides = {},
): Promise<WeeklyPlanResponse> {
  return apiRequest<WeeklyPlanResponse>('/api/v1/plans/weekly', {
    ...overrides,
    query: personaKey ? { persona_key: personaKey } : undefined,
  })
}
