import { apiRequest } from './httpClient'
import type {
  PersonaKey,
  SessionCreateRequest,
  SessionListResponse,
  SessionReviewDetail,
} from './types'

export function createTrainingSession(
  payload: SessionCreateRequest,
): Promise<SessionReviewDetail> {
  return apiRequest<SessionReviewDetail>('/api/v1/sessions', {
    method: 'POST',
    body: payload,
  })
}

export function listTrainingSessions(
  personaKey?: PersonaKey,
  limit = 20,
): Promise<SessionListResponse> {
  return apiRequest<SessionListResponse>('/api/v1/sessions', {
    query: {
      persona_key: personaKey,
      limit,
    },
  })
}

export function getSessionReviewDetail(
  sessionId: number,
  personaKey?: PersonaKey,
): Promise<SessionReviewDetail> {
  return apiRequest<SessionReviewDetail>(`/api/v1/sessions/${sessionId}`, {
    query: {
      persona_key: personaKey,
    },
  })
}
