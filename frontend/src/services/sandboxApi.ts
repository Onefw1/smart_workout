import { apiRequest } from './httpClient'
import type {
  PersonaActionRequest,
  PersonaKey,
  PersonaListResponse,
  PersonaSwitchResponse,
  SandboxResetResponse,
} from './types'

export function listSandboxPersonas(): Promise<PersonaListResponse> {
  return apiRequest<PersonaListResponse>('/api/v1/sandbox/personas')
}

export function switchSandboxPersona(personaKey: PersonaKey): Promise<PersonaSwitchResponse> {
  const payload: PersonaActionRequest = { persona_key: personaKey }
  return apiRequest<PersonaSwitchResponse>('/api/v1/sandbox/switch', {
    method: 'POST',
    body: payload,
  })
}

export function resetSandboxPersona(personaKey: PersonaKey): Promise<SandboxResetResponse> {
  const payload: PersonaActionRequest = { persona_key: personaKey }
  return apiRequest<SandboxResetResponse>('/api/v1/sandbox/reset', {
    method: 'POST',
    body: payload,
  })
}
