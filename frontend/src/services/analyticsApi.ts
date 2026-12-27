import { apiRequest, type RequestOptions } from './httpClient'
import type { AnalyticsTrendsResponse, AuditLogListResponse, PersonaKey } from './types'

export type ApiCallOverrides = Pick<RequestOptions, 'signal' | 'fetchImpl' | 'baseUrl'>

export function getAnalyticsTrends(
  personaKey?: PersonaKey,
  overrides: ApiCallOverrides = {},
): Promise<AnalyticsTrendsResponse> {
  return apiRequest<AnalyticsTrendsResponse>('/api/v1/analytics/trends', {
    ...overrides,
    query: personaKey ? { persona_key: personaKey } : undefined,
  })
}

export function getPlanAuditLogs(
  personaKey?: PersonaKey,
  limit = 20,
  overrides: ApiCallOverrides = {},
): Promise<AuditLogListResponse> {
  return apiRequest<AuditLogListResponse>('/api/v1/analytics/audit-logs', {
    ...overrides,
    query: {
      ...(personaKey ? { persona_key: personaKey } : {}),
      limit,
    },
  })
}
