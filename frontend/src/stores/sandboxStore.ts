import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import {
  listSandboxPersonas,
  resetSandboxPersona,
  switchSandboxPersona,
} from '@/services/sandboxApi'
import { getHealth } from '@/services/systemApi'
import type { HealthResponse, PersonaKey, PersonaProfile } from '@/services/types'

export const useSandboxStore = defineStore('sandbox', () => {
  const activePersonaKey = ref<PersonaKey>('normal_trainee')
  const personas = ref<PersonaProfile[]>([])
  const health = ref<HealthResponse | null>(null)
  const initialized = ref(false)
  const isLoading = ref(false)
  const isResetting = ref(false)
  const lastFeedback = ref<string | null>(null)
  const errorMessage = ref<string | null>(null)
  const revisionTick = ref(0)
  const resetTick = ref(0)

  const activePersona = computed<PersonaProfile | null>(() => {
    return (
      personas.value.find((item) => item.persona_key === activePersonaKey.value) ??
      personas.value[0] ??
      null
    )
  })

  async function refreshPersonas(): Promise<void> {
    const data = await listSandboxPersonas()
    activePersonaKey.value = data.active_persona_key
    personas.value = data.personas
  }

  async function initialize(): Promise<void> {
    isLoading.value = true
    errorMessage.value = null
    try {
      const [healthData, personaData] = await Promise.all([getHealth(), listSandboxPersonas()])
      const previousKey = activePersonaKey.value
      health.value = healthData
      activePersonaKey.value = personaData.active_persona_key
      personas.value = personaData.personas
      initialized.value = true
      if (previousKey !== personaData.active_persona_key) {
        revisionTick.value += 1
      }
    } catch (err) {
      errorMessage.value =
        err instanceof Error ? err.message : '无法连接后端服务，请确认 FastAPI 服务已启动。'
    } finally {
      isLoading.value = false
    }
  }

  async function selectPersona(personaKey: PersonaKey): Promise<void> {
    if (personaKey === activePersonaKey.value || isLoading.value || isResetting.value) {
      return
    }
    isLoading.value = true
    errorMessage.value = null
    lastFeedback.value = null
    try {
      const switched = await switchSandboxPersona(personaKey)
      await refreshPersonas()
      revisionTick.value += 1
      lastFeedback.value = `已切换至「${switched.active_persona.display_name}」，全站数据已同步刷新`
    } catch (err) {
      errorMessage.value = err instanceof Error ? err.message : '切换沙盒角色失败。'
    } finally {
      isLoading.value = false
    }
  }

  async function togglePersona(): Promise<void> {
    const nextKey: PersonaKey =
      activePersonaKey.value === 'normal_trainee' ? 'overtrained_alert' : 'normal_trainee'
    await selectPersona(nextKey)
  }

  async function resetActivePersona(): Promise<void> {
    if (isResetting.value || isLoading.value) {
      return
    }
    isResetting.value = true
    errorMessage.value = null
    lastFeedback.value = null
    try {
      const res = await resetSandboxPersona(activePersonaKey.value)
      await refreshPersonas()
      revisionTick.value += 1
      resetTick.value += 1
      lastFeedback.value = `已重置演示数据（${res.elapsed_ms} ms），准备度已还原至 ${res.restored_readiness_score} 分`
    } catch (err) {
      errorMessage.value = err instanceof Error ? err.message : '重置演示数据失败。'
    } finally {
      isResetting.value = false
    }
  }

  async function notifyExternalMutation(): Promise<void> {
    try {
      await refreshPersonas()
    } catch (err) {
      errorMessage.value = err instanceof Error ? err.message : '刷新角色状态失败。'
    } finally {
      revisionTick.value += 1
    }
  }

  function clearFeedback(): void {
    lastFeedback.value = null
    errorMessage.value = null
  }

  return {
    activePersonaKey,
    activePersona,
    personas,
    health,
    initialized,
    isLoading,
    isResetting,
    lastFeedback,
    errorMessage,
    revisionTick,
    resetTick,
    initialize,
    refreshPersonas,
    selectPersona,
    togglePersona,
    resetActivePersona,
    notifyExternalMutation,
    clearFeedback,
  }
})
