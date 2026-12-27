import { apiRequest, type RequestOptions } from './httpClient'
import type {
  DashboardOverviewResponse,
  FatigueHeatmapResponse,
  PersonaKey,
} from './types'

export type ApiCallOverrides = Pick<RequestOptions, 'signal' | 'fetchImpl' | 'baseUrl'>

export interface FatigueHeatmapRequestOptions extends ApiCallOverrides {
  offsetHours?: number
  previewTodayPlan?: boolean
}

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
  options: FatigueHeatmapRequestOptions = {},
): Promise<FatigueHeatmapResponse> {
  const { offsetHours, previewTodayPlan, ...overrides } = options
  const query: Record<string, string | number | boolean | undefined> = {}
  if (personaKey !== undefined) {
    query.persona_key = personaKey
  }
  if (offsetHours !== undefined) {
    query.offset_hours = offsetHours
  }
  if (previewTodayPlan !== undefined) {
    query.preview_today_plan = previewTodayPlan
  }
  return apiRequest<FatigueHeatmapResponse>('/api/v1/dashboard/fatigue-heatmap', {
    ...overrides,
    query: Object.keys(query).length > 0 ? query : undefined,
  })
}
