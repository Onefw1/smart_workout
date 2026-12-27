import { ref } from 'vue'
import { defineStore } from 'pinia'
import { getUserProfile } from '@/services/profileApi'
import type { PersonaKey, UserProfileResponse } from '@/services/types'

export const useProfileStore = defineStore('profile', () => {
  const profileByPersona = ref<Partial<Record<PersonaKey, UserProfileResponse>>>({})
  const isLoading = ref(false)
  const errorMessage = ref<string | null>(null)
  let pendingRequests = 0

  async function fetchProfile(personaKey: PersonaKey): Promise<UserProfileResponse | null> {
    pendingRequests += 1
    isLoading.value = true
    errorMessage.value = null
    try {
      const profile = await getUserProfile(personaKey)
      profileByPersona.value = { ...profileByPersona.value, [personaKey]: profile }
      return profile
    } catch (err) {
      errorMessage.value = err instanceof Error ? err.message : '加载个人画像失败'
      return null
    } finally {
      pendingRequests = Math.max(0, pendingRequests - 1)
      isLoading.value = pendingRequests > 0
    }
  }

  function applyProfile(profile: UserProfileResponse): void {
    profileByPersona.value = { ...profileByPersona.value, [profile.persona_key]: profile }
  }

  function getProfile(personaKey: PersonaKey): UserProfileResponse | null {
    return profileByPersona.value[personaKey] ?? null
  }

  function clearError(): void {
    errorMessage.value = null
  }

  return {
    profileByPersona,
    isLoading,
    errorMessage,
    fetchProfile,
    applyProfile,
    getProfile,
    clearError,
  }
})
