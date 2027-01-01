<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import InfoTip from '@/components/InfoTip.vue'
import PlanDiffCard from '@/components/PlanDiffCard.vue'
import {
  COACH_MESSAGE_MAX_LENGTH,
  buildCoachQuickPrompts,
  formatCoachFallbackReason,
  formatCoachIntentLabel,
  getCoachCitationBadgeClass,
  getCoachCitationKindLabel,
  getCoachSourceBadgeClass,
  getCoachSourceLabel,
  resolveCitationTarget,
} from '@/components/coachFormatters'
import type { CoachChatMessage } from '@/stores/coachStore'
import { useCoachStore } from '@/stores/coachStore'
import { useSandboxStore } from '@/stores/sandboxStore'
import type { CoachEvidenceCitation, PlanAdaptResponse } from '@/services/types'

const CONTEXT_INFO_TEXT =
  '对话会读取当前角色的近 72 小时肌群疲劳、综合准备度、最近复盘记录、周期风险与个人画像长期约束。'
  + '大模型未配置、超时或输出异常时会自动切换至确定性规则引擎兜底，所有回复仅作训练参考，不构成医疗诊断。'

const route = useRoute()
const router = useRouter()
const coachStore = useCoachStore()
const sandboxStore = useSandboxStore()

const draft = ref('')
const bodyRef = ref<HTMLElement | null>(null)
const textareaRef = ref<HTMLTextAreaElement | null>(null)
const pendingAction = ref<{ messageId: string; action: 'adopt' | 'discard' } | null>(null)

const messages = computed<CoachChatMessage[]>(() => coachStore.activeMessages)
const quickPrompts = computed(() =>
  buildCoachQuickPrompts(sandboxStore.activePersonaKey, route.path),
)
const activePersona = computed(() => sandboxStore.activePersona)
const canSend = computed(() => draft.value.trim().length > 0 && !coachStore.isLoading)

const readinessLabel = computed(() => {
  switch (activePersona.value?.readiness_level) {
    case 'overtrained':
      return '过劳预警'
    case 'moderate':
      return '适度疲劳'
    default:
      return '状态极佳'
  }
})

const readinessBadgeClass = computed(() => {
  switch (activePersona.value?.readiness_level) {
    case 'overtrained':
      return 'border-athletic-crimson/35 bg-athletic-crimson/[0.08] text-rose-200'
    case 'moderate':
      return 'border-athletic-amber/35 bg-athletic-amber/[0.08] text-amber-200'
    default:
      return 'border-athletic-emerald/35 bg-athletic-emerald/[0.08] text-emerald-200'
  }
})

function onDocumentKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && coachStore.drawerOpen) {
    coachStore.closeDrawer()
  }
}

onMounted(() => {
  document.addEventListener('keydown', onDocumentKeydown)
})

onBeforeUnmount(() => {
  document.removeEventListener('keydown', onDocumentKeydown)
})

function scrollToBottom(): void {
  void nextTick(() => {
    const el = bodyRef.value
    if (el) {
      el.scrollTop = el.scrollHeight
    }
  })
}

watch(
  () => coachStore.drawerOpen,
  (open) => {
    if (open) {
      scrollToBottom()
      void nextTick(() => textareaRef.value?.focus())
    }
  },
)

watch(
  () => [messages.value.length, coachStore.isLoading],
  () => {
    if (coachStore.drawerOpen) {
      scrollToBottom()
    }
  },
)

async function sendFromComposer(): Promise<void> {
  const content = draft.value.trim()
  if (!content || coachStore.isLoading) {
    return
  }
  draft.value = ''
  await coachStore.sendMessage(content, route.path)
}

async function sendQuickPrompt(prompt: string): Promise<void> {
  if (coachStore.isLoading) {
    return
  }
  await coachStore.sendMessage(prompt, route.path)
}

function onComposerKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault()
    void sendFromComposer()
  }
}

function proposalOf(message: CoachChatMessage): PlanAdaptResponse | null {
  return message.response?.suggested_adapt?.proposal ?? null
}

function jumpCitation(citation: CoachEvidenceCitation): void {
  const target = resolveCitationTarget(citation)
  void router.push(target)
  coachStore.closeDrawer()
}

async function onAdopt(message: CoachChatMessage): Promise<void> {
  if (pendingAction.value) {
    return
  }
  pendingAction.value = { messageId: message.id, action: 'adopt' }
  try {
    await coachStore.adoptSuggestion(message.id)
  } finally {
    pendingAction.value = null
  }
}

async function onDiscard(message: CoachChatMessage): Promise<void> {
  if (pendingAction.value) {
    return
  }
  pendingAction.value = { messageId: message.id, action: 'discard' }
  try {
    await coachStore.discardSuggestion(message.id)
  } finally {
    pendingAction.value = null
  }
}

function isAdopting(messageId: string): boolean {
  return pendingAction.value?.messageId === messageId && pendingAction.value.action === 'adopt'
}

function isDiscarding(messageId: string): boolean {
  return pendingAction.value?.messageId === messageId && pendingAction.value.action === 'discard'
}
</script>

<template>
  <Teleport to="body">
    <Transition name="coach-drawer-fade">
      <div
        v-if="coachStore.drawerOpen"
        class="fixed inset-0 z-50 flex justify-end"
        role="presentation"
      >
        <div
          class="absolute inset-0 bg-slate-950/45 backdrop-blur-[2px]"
          aria-hidden="true"
          @click="coachStore.closeDrawer()"
        />
        <aside
          id="coach-copilot-drawer"
          data-tour="coach-copilot-drawer"
          class="relative flex h-full w-full max-w-[460px] flex-col border-l border-tint/[0.1] bg-linear-panel shadow-2xl"
          role="dialog"
          aria-modal="true"
          aria-label="AI 运动教练"
        >
          <!-- Header -->
          <header class="flex items-start justify-between gap-3 border-b border-tint/[0.08] px-4 py-3.5">
            <div class="min-w-0">
              <div class="flex items-center gap-2">
                <span
                  class="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-linear-accent/15 text-[11px] font-semibold text-linear-accent-soft"
                  aria-hidden="true"
                >
                  教
                </span>
                <h2 class="text-sm font-semibold tracking-[-0.01em] text-linear-ink">
                  AI 运动教练
                </h2>
                <InfoTip
                  :text="CONTEXT_INFO_TEXT"
                  label="查看教练上下文与兜底说明"
                  align="right"
                />
              </div>
              <div class="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                <span class="text-linear-muted">
                  当前角色：{{ activePersona?.display_name ?? '未连接' }}
                </span>
                <span
                  v-if="activePersona"
                  class="rounded-md border px-1.5 py-0.5 font-mono tabular-nums"
                  :class="readinessBadgeClass"
                >
                  准备度 {{ activePersona.readiness_score.toFixed(1) }} · {{ readinessLabel }}
                </span>
              </div>
            </div>
            <button
              type="button"
              class="linear-btn-ghost flex h-7 w-7 shrink-0 items-center justify-center rounded-md"
              aria-label="关闭 AI 运动教练"
              title="关闭"
              @click="coachStore.closeDrawer()"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                class="h-3.5 w-3.5"
                aria-hidden="true"
              >
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </header>

          <!-- Messages -->
          <div ref="bodyRef" class="flex-1 space-y-4 overflow-y-auto px-4 py-4">
            <div
              v-if="messages.length === 0"
              class="flex h-full min-h-[240px] flex-col justify-center gap-3"
            >
              <p class="text-center text-sm font-medium text-linear-ink">
                向教练提问当前状态、最近复盘或课表调整
              </p>
              <p class="text-center text-xs leading-relaxed text-linear-muted">
                可以直接描述身体感受与时间限制，例如膝盖不适、睡眠不足或只有 15 分钟。
              </p>
              <div class="mt-1 flex flex-wrap justify-center gap-2">
                <button
                  v-for="prompt in quickPrompts"
                  :key="`empty-${prompt}`"
                  type="button"
                  data-coach-quick-prompt
                  :disabled="coachStore.isLoading"
                  class="rounded-full border border-tint/[0.12] bg-linear-canvas px-3 py-1.5 text-left text-[11px] text-linear-muted transition hover:border-linear-accent/50 hover:text-linear-ink disabled:cursor-not-allowed disabled:opacity-45"
                  @click="sendQuickPrompt(prompt)"
                >
                  {{ prompt }}
                </button>
              </div>
            </div>

            <template v-else>
              <div
                v-for="message in messages"
                :key="message.id"
                class="flex"
                :class="message.role === 'user' ? 'justify-end' : 'justify-start'"
              >
                <div
                  v-if="message.role === 'user'"
                  class="max-w-[85%] rounded-2xl rounded-br-md bg-linear-accent px-3.5 py-2.5 text-[13px] leading-relaxed text-white shadow-sm"
                >
                  <p class="whitespace-pre-line">{{ message.content }}</p>
                </div>

                <div
                  v-else
                  class="w-full max-w-[96%] rounded-2xl rounded-bl-md border border-tint/[0.08] bg-linear-surface px-3.5 py-3 shadow-sm"
                >
                  <div
                    v-if="message.response"
                    class="mb-2 flex flex-wrap items-center gap-1.5 text-[10px]"
                  >
                    <span
                      class="rounded-md border px-1.5 py-0.5 font-medium"
                      :class="getCoachSourceBadgeClass(message.response.orchestration_source)"
                    >
                      {{ getCoachSourceLabel(message.response.orchestration_source) }}
                    </span>
                    <span
                      class="rounded border border-tint/[0.08] bg-linear-canvas px-1.5 py-0.5 text-linear-muted"
                    >
                      {{ formatCoachIntentLabel(message.response.intent) }}
                    </span>
                    <span class="ml-auto font-mono tabular-nums text-linear-subtle">
                      {{ message.response.latency_ms }} ms
                    </span>
                  </div>

                  <div
                    v-if="message.response?.fallback_reason"
                    class="mb-2 rounded-lg border border-athletic-amber/30 bg-athletic-amber/[0.07] px-2.5 py-1.5 text-[11px] text-amber-100/90"
                  >
                    {{ formatCoachFallbackReason(message.response.fallback_reason) }}
                  </div>

                  <p
                    class="whitespace-pre-line text-[13px] leading-relaxed"
                    :class="message.isError ? 'text-rose-200' : 'text-linear-ink'"
                  >
                    {{ message.content }}
                  </p>

                  <!-- Clickable evidence citations -->
                  <div v-if="message.response && message.response.citations.length > 0" class="mt-2.5">
                    <p class="mb-1.5 text-[10px] font-medium text-linear-subtle">证据引用</p>
                    <div class="flex flex-wrap gap-1.5">
                      <button
                        v-for="(citation, idx) in message.response.citations"
                        :key="`${citation.kind}-${citation.label}-${idx}`"
                        type="button"
                        data-coach-citation
                        class="flex max-w-full flex-col items-start gap-0.5 rounded-lg border px-2 py-1 text-left text-[11px] leading-snug transition hover:brightness-110"
                        :class="getCoachCitationBadgeClass(citation.kind)"
                        :title="`前往查看：${citation.label}`"
                        @click="jumpCitation(citation)"
                      >
                        <span class="font-medium">
                          {{ getCoachCitationKindLabel(citation.kind) }} · {{ citation.label }}
                        </span>
                        <span class="opacity-90">{{ citation.value }}</span>
                      </button>
                    </div>
                  </div>

                  <!-- Natural-language plan adapt proposal rendered with shared PlanDiffCard -->
                  <div v-if="proposalOf(message)" class="mt-3">
                    <div
                      v-if="message.adaptStatus === 'adopted'"
                      class="rounded-lg border border-athletic-emerald/35 bg-athletic-emerald/[0.08] px-3 py-2 text-xs text-emerald-200"
                    >
                      已采纳此方案：今日课表已更新，审计日志已记录，相关页面数据同步刷新。
                    </div>
                    <div
                      v-else-if="message.adaptStatus === 'discarded'"
                      class="rounded-lg border border-tint/[0.12] bg-linear-canvas px-3 py-2 text-xs text-linear-muted"
                    >
                      已放弃此方案：原课表与审计日志保持不变。
                    </div>
                    <template v-else>
                      <div
                        v-if="message.adaptError"
                        class="mb-2 rounded-lg border border-athletic-crimson/35 bg-athletic-crimson/[0.08] px-3 py-2 text-xs text-rose-200"
                      >
                        {{ message.adaptError }}
                      </div>
                      <PlanDiffCard
                        :proposal="proposalOf(message)!"
                        :is-adopting="isAdopting(message.id)"
                        :is-discarding="isDiscarding(message.id)"
                        @adopt="onAdopt(message)"
                        @discard="onDiscard(message)"
                      />
                    </template>
                  </div>

                  <!-- Follow-up prompts -->
                  <div
                    v-if="message.response && message.response.follow_up_prompts.length > 0"
                    class="mt-2.5 flex flex-wrap gap-1.5"
                  >
                    <button
                      v-for="prompt in message.response.follow_up_prompts"
                      :key="`follow-${message.id}-${prompt}`"
                      type="button"
                      data-coach-follow-up
                      :disabled="coachStore.isLoading"
                      class="rounded-full border border-tint/[0.12] bg-linear-canvas px-2.5 py-1 text-[11px] text-linear-muted transition hover:border-linear-accent/50 hover:text-linear-ink disabled:cursor-not-allowed disabled:opacity-45"
                      @click="sendQuickPrompt(prompt)"
                    >
                      {{ prompt }}
                    </button>
                  </div>
                </div>
              </div>

              <div
                v-if="coachStore.isLoading"
                class="flex items-center gap-2 rounded-lg border border-tint/[0.08] bg-linear-canvas px-3 py-2 text-[11px] text-linear-muted"
                role="status"
              >
                <span class="h-1.5 w-1.5 animate-pulse rounded-full bg-linear-accent" />
                <span>教练正在结合实时数据思考…</span>
              </div>
            </template>
          </div>

          <!-- Composer -->
          <footer class="border-t border-tint/[0.08] bg-linear-canvas/60 px-4 py-3">
            <div v-if="messages.length > 0" class="mb-2.5 flex flex-wrap gap-1.5">
              <button
                v-for="prompt in quickPrompts"
                :key="`footer-${prompt}`"
                type="button"
                data-coach-quick-prompt
                :disabled="coachStore.isLoading"
                class="rounded-full border border-tint/[0.12] bg-linear-panel px-2.5 py-1 text-left text-[11px] text-linear-muted transition hover:border-linear-accent/50 hover:text-linear-ink disabled:cursor-not-allowed disabled:opacity-45"
                @click="sendQuickPrompt(prompt)"
              >
                {{ prompt }}
              </button>
            </div>
            <div
              v-if="coachStore.errorMessage"
              class="mb-2 rounded-lg border border-athletic-crimson/35 bg-athletic-crimson/[0.08] px-2.5 py-1.5 text-[11px] text-rose-200"
              role="alert"
            >
              {{ coachStore.errorMessage }}
            </div>
            <form class="flex items-end gap-2" @submit.prevent="sendFromComposer">
              <textarea
                ref="textareaRef"
                v-model="draft"
                rows="2"
                :maxlength="COACH_MESSAGE_MAX_LENGTH"
                placeholder="描述你的状态、动作疑问或调课诉求…"
                aria-label="向 AI 运动教练提问"
                class="min-h-[52px] flex-1 resize-none rounded-lg border border-tint/[0.14] bg-linear-panel px-3 py-2 text-[13px] leading-relaxed text-linear-ink placeholder:text-linear-subtle focus:border-linear-accent focus:outline-none focus:ring-2 focus:ring-linear-accent/25"
                @keydown="onComposerKeydown"
              />
              <button
                type="submit"
                :disabled="!canSend"
                class="linear-btn-primary h-[52px] shrink-0 rounded-lg px-3.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-45"
              >
                {{ coachStore.isLoading ? '思考中' : '发送' }}
              </button>
            </form>
            <p class="mt-1.5 text-[10px] text-linear-subtle">
              内容仅供训练参考，不构成医疗诊断 · {{ draft.length }}/{{ COACH_MESSAGE_MAX_LENGTH }}
            </p>
          </footer>
        </aside>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.coach-drawer-fade-enter-active,
.coach-drawer-fade-leave-active {
  transition: opacity 0.18s ease;
}

.coach-drawer-fade-enter-active aside,
.coach-drawer-fade-leave-active aside {
  transition: transform 0.22s ease;
}

.coach-drawer-fade-enter-from,
.coach-drawer-fade-leave-to {
  opacity: 0;
}

.coach-drawer-fade-enter-from aside,
.coach-drawer-fade-leave-to aside {
  transform: translateX(24px);
}
</style>
