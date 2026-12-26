import { apiRequest } from './httpClient'
import type { HealthResponse } from './types'

export function getHealth(): Promise<HealthResponse> {
  return apiRequest<HealthResponse>('/health')
}
