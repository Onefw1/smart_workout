import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import {
  COACH_MESSAGE_MAX_LENGTH,
  buildCoachHistoryTurns,
} from '@/components/coachFormatters'
import { sendCoachChat } from '@/services/coachApi'
import { adoptPlanRevision, discardPlanRevision } from '@/services/plansApi'
import type {
  CoachChatResponse,
  PersonaKey,
  PlanAdaptResponse,
} from '@/services/types'
import { useSandboxStore } from '@/stores/sandboxStore'

export type CoachAdaptStatus = 'pending' | 'adopting' | 'adopted' | 'discarded' | 'error'

export interface CoachChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  response?: CoachChatResponse
  isError?: boolean
  errorMessage?: string | null
  adaptStatus?: CoachAdaptStatus
  adaptError?: string | null
}

let messageSequence = 0

function nextMessageId(prefix: string): string {
  messageSequence += 1
  return `${prefix}-${messageSequence}`
}

export const useCoachStore = defineStore('coach', () => {
  const sandboxStore = useSandboxStore()

  const conversationsByPersona = ref<Partial<Record<PersonaKey, CoachChatMessage[]>>>({})
  const drawerOpen = ref(false)
  const isLoading = ref(false)
  const errorMessage = ref<string | null>(null)

  const activeMessages = computed<CoachChatMessage[]>(() => {
    return conversationsByPersona.value[sandboxStore.activePersonaKey] ?? []
  })

  function getMessages(personaKey: PersonaKey): CoachChatMessage[] {
    return conversationsByPersona.value[personaKey] ?? []
  }

  function setMessages(personaKey: PersonaKey, messages: CoachChatMessage[]): void {
    conversationsByPersona.value = {
      ...conversationsByPersona.value,
      [personaKey]: messages,
    }
  }

  function appendMessage(personaKey: PersonaKey, message: CoachChatMessage): void {
    setMessages(personaKey, [...getMessages(personaKey), message])
  }

  function patchMessage(
    personaKey: PersonaKey,
    messageId: string,
    patch: Partial<CoachChatMessage>,
  ): void {
    setMessages(
      personaKey,
      getMessages(personaKey).map((message) =>
        message.id === messageId ? { ...message, ...patch } : message,
      ),
    )
  }

  function clearConversation(personaKey: PersonaKey): void {
    setMessages(personaKey, [])
  }

  function clearAllConversations(): void {
    conversationsByPersona.value = {}
  }

  function openDrawer(): void {
    drawerOpen.value = true
  }

  function closeDrawer(): void {
    drawerOpen.value = false
  }

  function toggleDrawer(): void {
    drawerOpen.value = !drawerOpen.value
  }

  function findProposal(message: CoachChatMessage): PlanAdaptResponse | null {
    return message.response?.suggested_adapt?.proposal ?? null
  }

  async function sendMessage(
    rawMessage: string,
    currentRoute?: string,
  ): Promise<CoachChatResponse | null> {
    const trimmed = rawMessage.trim()
    if (!trimmed || isLoading.value) {
      return null
    }
    if (trimmed.length > COACH_MESSAGE_MAX_LENGTH) {
      errorMessage.value = `单条提问不能超过 ${COACH_MESSAGE_MAX_LENGTH} 字`
      return null
    }

    errorMessage.value = null
    const personaKey = sandboxStore.activePersonaKey
    const history = buildCoachHistoryTurns(getMessages(personaKey))
    appendMessage(personaKey, {
      id: nextMessageId('coach-user'),
      role: 'user',
      content: trimmed,
    })

    isLoading.value = true
    try {
      const response = await sendCoachChat({
        persona_key: personaKey,
        message: trimmed,
        history,
        current_route: currentRoute ?? null,
      })
      const hasProposal =
        response.suggested_adapt !== null && response.suggested_adapt.proposal !== null
      appendMessage(personaKey, {
        id: nextMessageId('coach-assistant'),
        role: 'assistant',
        content: response.reply,
        response,
        adaptStatus: hasProposal ? 'pending' : undefined,
        adaptError: null,
      })
      return response
    } catch (err) {
      const detail = err instanceof Error ? err.message : '请确认后端服务已启动'
      errorMessage.value = `教练服务暂时不可用：${detail}`
      appendMessage(personaKey, {
        id: nextMessageId('coach-assistant'),
        role: 'assistant',
        content: '教练服务暂时不可用，请稍后重试。',
        isError: true,
        errorMessage: detail,
      })
      return null
    } finally {
      isLoading.value = false
    }
  }

  async function adoptSuggestion(
    messageId: string,
    personaKey: PersonaKey = sandboxStore.activePersonaKey,
  ): Promise<boolean> {
    const message = getMessages(personaKey).find((item) => item.id === messageId)
    const proposal = message ? findProposal(message) : null
    if (!message || !proposal) {
      return false
    }
    if (
      message.adaptStatus === 'adopting' ||
      message.adaptStatus === 'adopted' ||
      message.adaptStatus === 'discarded'
    ) {
      return false
    }

    patchMessage(personaKey, messageId, { adaptStatus: 'adopting', adaptError: null })
    try {
      await adoptPlanRevision(proposal.revision_id, personaKey)
      patchMessage(personaKey, messageId, { adaptStatus: 'adopted', adaptError: null })
      await sandboxStore.notifyExternalMutation()
      return true
    } catch (err) {
      const detail = err instanceof Error ? err.message : '采纳课表方案失败'
      patchMessage(personaKey, messageId, { adaptStatus: 'error', adaptError: detail })
      return false
    }
  }

  async function discardSuggestion(
    messageId: string,
    personaKey: PersonaKey = sandboxStore.activePersonaKey,
  ): Promise<boolean> {
    const message = getMessages(personaKey).find((item) => item.id === messageId)
    const proposal = message ? findProposal(message) : null
    if (!message || !proposal) {
      return false
    }
    if (
      message.adaptStatus === 'adopting' ||
      message.adaptStatus === 'adopted' ||
      message.adaptStatus === 'discarded'
    ) {
      return false
    }

    patchMessage(personaKey, messageId, { adaptStatus: 'adopting', adaptError: null })
    try {
      await discardPlanRevision(proposal.revision_id, personaKey)
      patchMessage(personaKey, messageId, { adaptStatus: 'discarded', adaptError: null })
      return true
    } catch (err) {
      const detail = err instanceof Error ? err.message : '放弃课表方案失败'
      patchMessage(personaKey, messageId, { adaptStatus: 'error', adaptError: detail })
      return false
    }
  }

  // Only a sandbox data reset clears the active persona conversation; revisionTick
  // increments are triggered by in-chat adoption refreshes and must preserve history.
  watch(
    () => sandboxStore.resetTick,
    () => {
      clearConversation(sandboxStore.activePersonaKey)
      errorMessage.value = null
    },
    { flush: 'sync' },
  )

  return {
    conversationsByPersona,
    drawerOpen,
    isLoading,
    errorMessage,
    activeMessages,
    getMessages,
    sendMessage,
    adoptSuggestion,
    discardSuggestion,
    clearConversation,
    clearAllConversations,
    openDrawer,
    closeDrawer,
    toggleDrawer,
  }
})
