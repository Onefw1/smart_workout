import { apiRequest, type RequestOptions } from './httpClient'
import type {
  PersonaKey,
  UserProfileResponse,
  UserProfileUpdateRequest,
} from './types'

export type ApiCallOverrides = Pick<RequestOptions, 'signal' | 'fetchImpl' | 'baseUrl'>

export function getUserProfile(
  personaKey?: PersonaKey,
  overrides: ApiCallOverrides = {},
): Promise<UserProfileResponse> {
  return apiRequest<UserProfileResponse>('/api/v1/profile', {
    ...overrides,
    query: personaKey ? { persona_key: personaKey } : undefined,
  })
}

export function updateUserProfile(
  payload: UserProfileUpdateRequest,
  overrides: ApiCallOverrides = {},
): Promise<UserProfileResponse> {
  return apiRequest<UserProfileResponse>('/api/v1/profile', {
    ...overrides,
    method: 'PUT',
    body: payload,
  })
}
