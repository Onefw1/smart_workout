import { apiRequest, type RequestOptions } from './httpClient'
import type {
  DashboardOverviewResponse,
  FatigueHeatmapResponse,
  PersonaKey,
} from './types'

export type ApiCallOverrides = Pick<RequestOptions, 'signal' | 'fetchImpl' | 'baseUrl'>

export function getDashboardOverview(
  personaKey?: PersonaKey,
  overrides: ApiCallOverrides = {},
): Promise<DashboardOverviewResponse> {
  return apiRequest<DashboardOverviewResponse>('/api/v1/dashboard/overview', {
    ...overrides,
    query: personaKey ? { persona_key: personaKey } : undefined,
  })
}

export function getFatigueHeatmap(
  personaKey?: PersonaKey,
  overrides: ApiCallOverrides = {},
): Promise<FatigueHeatmapResponse> {
  return apiRequest<FatigueHeatmapResponse>('/api/v1/dashboard/fatigue-heatmap', {
    ...overrides,
    query: personaKey ? { persona_key: personaKey } : undefined,
  })
}
