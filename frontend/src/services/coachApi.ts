import { apiRequest, type RequestOptions } from './httpClient'
import type { CoachChatRequest, CoachChatResponse } from './types'

export type ApiCallOverrides = Pick<RequestOptions, 'signal' | 'fetchImpl' | 'baseUrl'>

export function sendCoachChat(
  payload: CoachChatRequest,
  overrides: ApiCallOverrides = {},
): Promise<CoachChatResponse> {
  return apiRequest<CoachChatResponse>('/api/v1/coach/chat', {
    ...overrides,
    method: 'POST',
    body: payload,
  })
}
