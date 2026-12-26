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
  const isLoading = ref(false)
  const isResetting = ref(false)
  const lastFeedback = ref<string | null>(null)
  const errorMessage = ref<string | null>(null)
  const revisionTick = ref(0)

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
      health.value = healthData
      activePersonaKey.value = personaData.active_persona_key
      personas.value = personaData.personas
    } catch (err) {
      errorMessage.value =
        err instanceof Error ? err.message : '无法连接后端服务，请确认 FastAPI 服务已启动。'
    } finally {
      isLoading.value = false
    }
  }

  async function selectPersona(personaKey: PersonaKey): Promise<void> {
    if (personaKey === activePersonaKey.value || isLoading.value) {
      return
    }
    isLoading.value = true
    errorMessage.value = null
    lastFeedback.value = null
    try {
      await switchSandboxPersona(personaKey)
      await refreshPersonas()
      revisionTick.value += 1
    } catch (err) {
      errorMessage.value = err instanceof Error ? err.message : '切换沙盒角色失败。'
    } finally {
      isLoading.value = false
    }
  }

  async function resetActivePersona(): Promise<void> {
    if (isResetting.value) {
      return
    }
    isResetting.value = true
    errorMessage.value = null
    lastFeedback.value = null
    try {
      const res = await resetSandboxPersona(activePersonaKey.value)
      await refreshPersonas()
      revisionTick.value += 1
      lastFeedback.value = `已重置演示数据（${res.elapsed_ms} ms），准备度已还原至 ${res.restored_readiness_score} 分`
    } catch (err) {
      errorMessage.value = err instanceof Error ? err.message : '重置演示数据失败。'
    } finally {
      isResetting.value = false
    }
  }

  return {
    activePersonaKey,
    activePersona,
    personas,
    health,
    isLoading,
    isResetting,
    lastFeedback,
    errorMessage,
    revisionTick,
    initialize,
    refreshPersonas,
    selectPersona,
    resetActivePersona,
  }
})
