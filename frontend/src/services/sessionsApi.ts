import { apiRequest, buildApiUrl } from './httpClient'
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

export interface UploadSessionRecordingOptions {
  personaKey?: PersonaKey
  durationMs: number
  baseUrl?: string
  fetchImpl?: typeof fetch
}

function normalizeRecordingMimeType(blobType: string): 'video/webm' | 'video/mp4' {
  const base = blobType.split(';')[0]?.trim().toLowerCase()
  return base === 'video/mp4' ? 'video/mp4' : 'video/webm'
}

export function uploadSessionRecording(
  sessionId: number,
  recording: Blob,
  options: UploadSessionRecordingOptions,
): Promise<SessionReviewDetail> {
  const mimeType = normalizeRecordingMimeType(recording.type)
  return apiRequest<SessionReviewDetail>(`/api/v1/sessions/${sessionId}/recording`, {
    method: 'POST',
    query: {
      persona_key: options.personaKey,
      duration_ms: Math.max(100, Math.round(options.durationMs)),
    },
    rawBody: recording,
    headers: { 'Content-Type': mimeType },
    baseUrl: options.baseUrl,
    fetchImpl: options.fetchImpl,
  })
}

export function getSessionRecordingUrl(
  sessionId: number,
  personaKey?: PersonaKey,
  baseUrl?: string,
): string {
  return buildApiUrl(
    `/api/v1/sessions/${sessionId}/recording`,
    { persona_key: personaKey },
    baseUrl,
  )
}
