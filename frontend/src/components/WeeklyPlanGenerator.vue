<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import GuideSourceList from '@/components/GuideSourceList.vue'
import InfoTip from '@/components/InfoTip.vue'
import {
  formatExercisePrescription,
  formatFallbackReason,
} from '@/components/dashboardFormatters'
import {
  PRIMARY_GOAL_LABELS,
  WEEKLY_CUSTOM_GOAL_MAX_LENGTH,
  buildWeeklyCustomGoalPayload,
  classifyGuardrailNotes,
  extractFirstHttpUrl,
  getWeeklyDayActionMeta,
  normalizePastedNoteUrl,
  summarizeWeeklyPlanProposal,
} from '@/components/profileFormatters'
import {
  adoptWeeklyPlanProposal,
  discardWeeklyPlanProposal,
  generateWeeklyPlan,
} from '@/services/plansApi'
import type {
  PersonaKey,
  PrimaryGoal,
  WeeklyPlanDayDiff,
  WeeklyPlanGenerateRequest,
  WeeklyPlanGenerateResponse,
  WeeklyPlanProposalAdoptResponse,
  WeeklyPlanProposalDiscardResponse,
  WorkoutPlanDay,
} from '@/services/types'

const props = defineProps<{
  personaKey: PersonaKey
  profile: {
    custom_goal_note: string | null
    search_provider_configured: boolean
    primary_goal: string
  } | null
  profileDirty?: boolean
}>()

const emit = defineEmits<{
  adopted: [response: WeeklyPlanProposalAdoptResponse]
  discarded: [response: WeeklyPlanProposalDiscardResponse]
}>()

const enableOnlineSearch = ref(true)
const customGoalInput = ref('')
const pastedUrl1 = ref('')
const pastedUrl2 = ref('')
const pastedUrl3 = ref('')
const pastedNoteText = ref('')

const isGenerating = ref(false)
const generateError = ref<string | null>(null)
const proposal = ref<WeeklyPlanGenerateResponse | null>(null)

const isAdopting = ref(false)
const isDiscarding = ref(false)
const actionError = ref<string | null>(null)
const actionFeedback = ref<string | null>(null)
const finalizedStatus = ref<'adopted' | 'discarded' | null>(null)

const profileGoalNote = computed(() => (props.profile?.custom_goal_note ?? '').trim())

const profileGoalLabel = computed(() => {
  const goal = props.profile?.primary_goal
  if (!goal) {
    return '未设置'
  }
  return PRIMARY_GOAL_LABELS[goal as PrimaryGoal] ?? goal
})

const hasTemporaryPreference = computed(() => customGoalInput.value.trim().length > 0)

const composedCustomGoal = computed(() =>
  buildWeeklyCustomGoalPayload(props.profile?.custom_goal_note ?? null, customGoalInput.value),
)

const effectiveGoalPreview = computed(() => composedCustomGoal.value ?? profileGoalNote.value)

const effectiveGoalLength = computed(() => effectiveGoalPreview.value.length)

const collectedUrls = computed(() =>
  [pastedUrl1.value, pastedUrl2.value, pastedUrl3.value]
    .map((item) => normalizePastedNoteUrl(item))
    .filter((item): item is string => item !== null),
)

const urlValidationError = computed(() => {
  const nonEmptyRaw = [pastedUrl1.value, pastedUrl2.value, pastedUrl3.value]
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
  if (nonEmptyRaw.some((raw) => extractFirstHttpUrl(raw) === null)) {
    return '未从粘贴内容中识别到 http(s) 链接，请粘贴小红书链接或改用下方正文粘贴'
  }
  if (collectedUrls.value.length > 3) {
    return '最多粘贴 3 条小红书公开笔记链接'
  }
  const invalid = collectedUrls.value.find((url) => url.length < 10 || url.length > 500)
  return invalid ? '每条小红书笔记链接长度需为 10–500 字符' : null
})

const searchProviderHint = computed(() =>
  props.profile?.search_provider_configured
    ? '已配置在线搜索服务，开启后优先检索公开攻略'
    : '未配置搜索密钥，将自动降级至搜索摘要、粘贴正文或精选攻略库',
)

const GENERATION_WAIT_STEPS = [
  { key: 'discover', label: '攻略发现', hint: '检索公开攻略与粘贴内容', startMs: 0 },
  { key: 'ssr_parse', label: '公开页面解析', hint: '解析公开笔记正文', startMs: 1200 },
  { key: 'llm_synthesize', label: '大模型结构化提纯', hint: '汇总 7 天分化与要点', startMs: 2600 },
  { key: 'align_guardrail', label: '动作对齐与护栏', hint: '对齐标准目录并安全复核', startMs: 8500 },
] as const

const elapsedMs = ref(0)
let elapsedTimer: ReturnType<typeof setInterval> | null = null
let generationStartedAt = 0

const activeWaitStepIndex = computed(() => {
  let active = 0
  for (let idx = 0; idx < GENERATION_WAIT_STEPS.length; idx += 1) {
    const step = GENERATION_WAIT_STEPS[idx]
    if (step && elapsedMs.value >= step.startMs) {
      active = idx
    }
  }
  return active
})

const proposalSummary = computed(() =>
  proposal.value ? summarizeWeeklyPlanProposal(proposal.value) : null,
)

const guardrailBreakdown = computed(() =>
  classifyGuardrailNotes(proposal.value?.guardrail_notes ?? []),
)

const hasHistoricalGuardrailNotes = computed(
  () => guardrailBreakdown.value.historicalNotes.length > 0,
)

const hasStructureGuardrailNotes = computed(
  () => guardrailBreakdown.value.structureNotes.length > 0,
)

const showSafetyGuardrailBadge = computed(() => {
  if (!proposal.value?.guardrail_triggered) {
    return false
  }
  if (guardrailBreakdown.value.safetyNotes.length > 0) {
    return true
  }
  return !hasHistoricalGuardrailNotes.value && !hasStructureGuardrailNotes.value
})

function stopElapsedTimer(): void {
  if (elapsedTimer !== null) {
    clearInterval(elapsedTimer)
    elapsedTimer = null
  }
}

function startElapsedTimer(): void {
  stopElapsedTimer()
  generationStartedAt = Date.now()
  elapsedMs.value = 0
  elapsedTimer = setInterval(() => {
    elapsedMs.value = Date.now() - generationStartedAt
  }, 200)
}

onBeforeUnmount(stopElapsedTimer)

function resetAll(): void {
  stopElapsedTimer()
  elapsedMs.value = 0
  proposal.value = null
  finalizedStatus.value = null
  generateError.value = null
  actionError.value = null
  actionFeedback.value = null
  isAdopting.value = false
  isDiscarding.value = false
}

watch(
  () => props.personaKey,
  () => {
    resetAll()
    customGoalInput.value = ''
    pastedUrl1.value = ''
    pastedUrl2.value = ''
    pastedUrl3.value = ''
    pastedNoteText.value = ''
  },
)

function getAfterDay(dayOfWeek: number): WorkoutPlanDay | null {
  return proposal.value?.after_week.find((day) => day.day_of_week === dayOfWeek) ?? null
}

function isFinalized(): boolean {
  return finalizedStatus.value !== null
}

async function onGenerate(): Promise<void> {
  if (isGenerating.value) {
    return
  }
  generateError.value = null
  actionError.value = null
  if (urlValidationError.value) {
    generateError.value = urlValidationError.value
    return
  }
  if (effectiveGoalLength.value > WEEKLY_CUSTOM_GOAL_MAX_LENGTH) {
    generateError.value =
      `合并后的目标说明（画像自定义目标 + 本次临时偏好）共 ${effectiveGoalLength.value} 字，` +
      `超过 ${WEEKLY_CUSTOM_GOAL_MAX_LENGTH} 字上限，请精简临时偏好`
    return
  }
  if (pastedNoteText.value.length > 4000) {
    generateError.value = '粘贴的笔记正文不能超过 4000 字'
    return
  }

  const payload: WeeklyPlanGenerateRequest = {
    persona_key: props.personaKey,
    // Blank temporary preference -> null so backend auto-inherits the saved profile goal note.
    custom_goal_input: composedCustomGoal.value,
    enable_online_search: enableOnlineSearch.value,
    pasted_note_urls: collectedUrls.value,
    pasted_note_text: pastedNoteText.value.trim() ? pastedNoteText.value.trim() : null,
  }

  isGenerating.value = true
  startElapsedTimer()
  try {
    const generated = await generateWeeklyPlan(payload)
    proposal.value = generated
    finalizedStatus.value = null
    actionFeedback.value = null
  } catch (err) {
    generateError.value = err instanceof Error ? err.message : '生成 7 天周计划失败，请稍后重试'
  } finally {
    stopElapsedTimer()
    elapsedMs.value = 0
    isGenerating.value = false
  }
}

async function onAdopt(): Promise<void> {
  if (!proposal.value || isAdopting.value || isDiscarding.value || isFinalized()) {
    return
  }
  actionError.value = null
  actionFeedback.value = null
  isAdopting.value = true
  try {
    const response = await adoptWeeklyPlanProposal(proposal.value.proposal_id, props.personaKey)
    finalizedStatus.value = 'adopted'
    actionFeedback.value =
      `已采纳此周计划：更新 ${response.updated_days_count} 天课表，自动保留已完成历史天 ` +
      `${response.preserved_completed_days} 天，已写入审计日志 #${response.audit_revision_id}`
    emit('adopted', response)
  } catch (err) {
    actionError.value = err instanceof Error ? err.message : '采纳周计划失败，请稍后重试'
  } finally {
    isAdopting.value = false
  }
}

async function onDiscard(): Promise<void> {
  if (!proposal.value || isAdopting.value || isDiscarding.value || isFinalized()) {
    return
  }
  actionError.value = null
  actionFeedback.value = null
  isDiscarding.value = true
  try {
    const response = await discardWeeklyPlanProposal(proposal.value.proposal_id, props.personaKey)
    finalizedStatus.value = 'discarded'
    actionFeedback.value = `已放弃草案 #${response.proposal_id}：${response.message}`
    emit('discarded', response)
  } catch (err) {
    actionError.value = err instanceof Error ? err.message : '放弃周计划失败，请稍后重试'
  } finally {
    isDiscarding.value = false
  }
}

function diffCardClass(diff: WeeklyPlanDayDiff): string {
  return getWeeklyDayActionMeta(diff.day_action).cardClass
}
</script>

<template>
  <section class="linear-card overflow-hidden rounded-xl" aria-label="小红书攻略提纯与 7 天周计划生成">
    <!-- Header -->
    <div
      class="flex flex-wrap items-center justify-between gap-3 border-b border-tint/[0.06] bg-linear-canvas/60 px-4 py-3.5 lg:px-5"
    >
      <div class="flex flex-wrap items-center gap-1.5">
        <h3 class="text-[15px] font-semibold tracking-[-0.015em] text-linear-ink">
          小红书攻略提纯与 7 天周计划生成
        </h3>
        <InfoTip
          text="结合个人画像、目标与可选攻略内容生成 7 天计划草案；采纳时自动保留已完成历史训练日，放弃则不改动原计划。"
          label="查看周计划生成说明"
        />
      </div>
    </div>

    <div class="space-y-4 p-4 lg:p-5">
      <!-- Input form -->
      <div class="linear-subcard space-y-4 rounded-xl p-4">
        <!-- Online search toggle -->
        <div class="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            role="switch"
            :aria-checked="enableOnlineSearch"
            class="inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-all"
            :class="
              enableOnlineSearch
                ? 'border-athletic-emerald/45 bg-athletic-emerald/[0.1] text-emerald-200'
                : 'border-tint/[0.08] bg-linear-canvas text-linear-muted hover:text-linear-ink'
            "
            @click="enableOnlineSearch = !enableOnlineSearch"
          >
            <span
              class="relative h-4 w-7 rounded-full transition-colors"
              :class="enableOnlineSearch ? 'bg-athletic-emerald' : 'bg-tint/[0.12]'"
            >
              <span
                class="absolute top-0.5 h-3 w-3 rounded-full border border-tint/[0.15] bg-white shadow transition-all"
                :class="enableOnlineSearch ? 'left-3.5' : 'left-0.5'"
              />
            </span>
            启用在线检索
            <span class="font-mono text-[10px] opacity-80">
              {{ enableOnlineSearch ? '已开启' : '已关闭' }}
            </span>
          </button>
          <span class="font-mono text-[10px] text-linear-subtle">{{ searchProviderHint }}</span>
        </div>

        <!-- Inherited profile goal summary -->
        <div
          class="rounded-lg border border-athletic-emerald/25 bg-athletic-emerald/[0.04] px-3 py-2.5 text-[11px] leading-relaxed"
          data-testid="profile-goal-inheritance-summary"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="font-medium text-emerald-200">将沿用上方画像目标</span>
            <span class="font-mono text-[10px] text-linear-subtle">
              主目标 · {{ profileGoalLabel }}
            </span>
          </div>
          <p v-if="profileGoalNote" class="mt-1 text-linear-muted">
            画像自定义目标说明：<span class="text-linear-ink">{{ profileGoalNote }}</span>
          </p>
          <p v-else class="mt-1 text-linear-muted">
            上方画像未填写自定义目标说明，将按主目标与长期保护约束编排。
          </p>
          <p v-if="hasTemporaryPreference" class="mt-1 text-amber-200/90">
            本次临时追加偏好：{{ customGoalInput.trim() }}
          </p>
        </div>

        <!-- Temporary preference input (narrowed semantics, never overlaps profile goal) -->
        <label class="block space-y-1.5">
          <span class="flex items-center justify-between text-[11px] text-linear-muted">
            <span class="flex flex-wrap items-center gap-1.5">
              <span>本次临时追加偏好（选填，留空自动沿用上方画像目标）</span>
              <InfoTip
                text="留空时自动沿用上方已保存的画像目标；填写后仅作为本次临时偏好与画像目标合并使用，不会改写画像。"
                label="查看临时偏好说明"
              />
            </span>
            <span
              class="font-mono text-[10px]"
              :class="
                effectiveGoalLength > WEEKLY_CUSTOM_GOAL_MAX_LENGTH
                  ? 'text-rose-300'
                  : 'text-linear-subtle'
              "
            >
              {{ effectiveGoalLength }} / {{ WEEKLY_CUSTOM_GOAL_MAX_LENGTH }}
            </span>
          </span>
          <input
            v-model="customGoalInput"
            type="text"
            :maxlength="WEEKLY_CUSTOM_GOAL_MAX_LENGTH"
            placeholder="仅填本次临时偏好，例如：本周想重点强化臀腿与核心，避免跳跃扰民"
            class="w-full rounded-lg border border-tint/[0.08] bg-linear-canvas px-3 py-2 text-xs text-linear-ink placeholder-linear-subtle transition-colors focus:border-linear-accent/70 focus:outline-none"
          />
        </label>

        <!-- Pasted URLs + text -->
        <div class="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <div class="space-y-2">
            <span class="flex flex-wrap items-center gap-1.5 text-[11px] text-linear-muted">
              <span>可选粘贴小红书公开笔记链接（最多 3 条）</span>
              <InfoTip
                text="公开笔记页仅使用标准 HTTP GET 解析 SSR 正文，遇登录墙或访问限制自动降级，不绕过平台限制。"
                label="查看链接解析说明"
              />
            </span>
            <input
              v-model="pastedUrl1"
              type="url"
              maxlength="500"
              placeholder="链接 1：https://www.xiaohongshu.com/explore/..."
              class="w-full rounded-lg border border-tint/[0.08] bg-linear-canvas px-3 py-2 text-xs text-linear-ink placeholder-linear-subtle transition-colors focus:border-linear-accent/70 focus:outline-none"
            />
            <input
              v-model="pastedUrl2"
              type="url"
              maxlength="500"
              placeholder="链接 2（可选）"
              class="w-full rounded-lg border border-tint/[0.08] bg-linear-canvas px-3 py-2 text-xs text-linear-ink placeholder-linear-subtle transition-colors focus:border-linear-accent/70 focus:outline-none"
            />
            <input
              v-model="pastedUrl3"
              type="url"
              maxlength="500"
              placeholder="链接 3（可选）"
              class="w-full rounded-lg border border-tint/[0.08] bg-linear-canvas px-3 py-2 text-xs text-linear-ink placeholder-linear-subtle transition-colors focus:border-linear-accent/70 focus:outline-none"
            />
            <p v-if="urlValidationError" class="text-[11px] text-rose-300">
              {{ urlValidationError }}
            </p>
            <p v-else class="text-[10px] text-linear-subtle">
              支持直接粘贴整段小红书分享文案（自动提取其中 http(s) 链接）；若 SSR 遇登录墙，可继续粘贴下方正文或配置 XHS_COOKIE。
            </p>
          </div>

          <label class="block space-y-1.5">
            <span class="flex items-center justify-between text-[11px] text-linear-muted">
              <span>或直接粘贴小红书攻略正文（可选）</span>
              <span class="font-mono text-[10px] text-linear-subtle">
                {{ pastedNoteText.length }} / 4000
              </span>
            </span>
            <textarea
              v-model="pastedNoteText"
              rows="6"
              maxlength="4000"
              placeholder="把小红书笔记正文粘贴到这里（如：居家无器械 4 天分化，臀桥 4×15、跪姿俯卧撑 3×10、平板支撑 3×40 秒，注意膝盖不适避免深蹲……）"
              class="h-[156px] w-full resize-none rounded-lg border border-tint/[0.08] bg-linear-canvas px-3 py-2 text-xs leading-relaxed text-linear-ink placeholder-linear-subtle transition-colors focus:border-linear-accent/70 focus:outline-none"
            />
          </label>
        </div>

        <!-- Generate action -->
        <div class="flex flex-wrap items-center justify-between gap-3 border-t border-tint/[0.06] pt-3">
          <div class="min-w-0 flex-1 space-y-1">
            <p v-if="generateError" class="text-xs text-rose-300">{{ generateError }}</p>
          </div>
          <div class="flex shrink-0 flex-wrap items-center justify-end gap-2">
            <span
              v-if="profileDirty"
              role="alert"
              class="rounded-md border border-athletic-amber/35 bg-athletic-amber/[0.08] px-2.5 py-1.5 text-[11px] font-medium leading-snug text-amber-200"
            >
              上方个人画像有未保存修改，建议先保存画像再生成
            </span>
            <InfoTip
              text="检索与页面解析总超时 ≤ 4.0 秒，模型提纯 ≤ 8.0 秒；任一环节异常自动回退确定性规则引擎与精选攻略库，流程不中断。"
              label="查看生成超时与降级说明"
              align="right"
            />
            <button
              type="button"
              :disabled="isGenerating || isAdopting || isDiscarding"
              class="linear-btn-primary shrink-0 rounded-lg px-4 py-2 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-45"
              @click="onGenerate"
            >
              {{ isGenerating ? '四阶段流水线执行中...' : '生成 7 天专属计划' }}
            </button>
          </div>
        </div>
      </div>

      <!-- Four-stage waiting hint (client-side estimated progress; real timings shown after response) -->
      <div
        v-if="isGenerating"
        class="rounded-xl border border-linear-accent/30 bg-linear-canvas/80 p-4"
        role="status"
        aria-live="polite"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2 text-xs text-indigo-200">
            <span
              class="h-3 w-3 animate-spin rounded-full border-2 border-linear-accent-soft border-t-transparent"
              aria-hidden="true"
            />
            <span class="font-medium">四阶段编排流水线执行中</span>
            <span class="font-mono text-[11px] tabular-nums text-linear-muted">
              已等待 {{ (elapsedMs / 1000).toFixed(1) }} s
            </span>
          </div>
          <span class="font-mono text-[10px] text-linear-subtle">
            预计 3–10 秒 · 真实阶段耗时以结果为准
          </span>
        </div>

        <div class="mt-3 h-1 overflow-hidden rounded-full bg-tint/[0.06]" aria-hidden="true">
          <div
            class="waiting-progress h-full w-1/3 rounded-full bg-gradient-to-r from-transparent via-linear-accent-soft to-transparent"
          />
        </div>

        <div class="mt-3 grid grid-cols-2 gap-2 xl:grid-cols-4">
          <div
            v-for="(step, idx) in GENERATION_WAIT_STEPS"
            :key="step.key"
            class="rounded-lg border p-2.5 transition-colors"
            :class="
              idx === activeWaitStepIndex
                ? 'border-linear-accent/55 bg-linear-accent/[0.1]'
                : 'border-tint/[0.06] bg-tint/[0.015]'
            "
          >
            <div class="flex items-center justify-between gap-1">
              <span
                class="font-mono text-[10px]"
                :class="idx === activeWaitStepIndex ? 'text-indigo-200' : 'text-linear-subtle'"
              >
                0{{ idx + 1 }}
              </span>
              <span
                class="rounded border px-1 py-0.5 text-[9px]"
                :class="
                  idx === activeWaitStepIndex
                    ? 'border-linear-accent/45 bg-linear-accent/20 text-indigo-100'
                    : 'border-tint/[0.07] bg-tint/[0.03] text-linear-subtle'
                "
              >
                {{ idx === activeWaitStepIndex ? '预计进行中' : idx < activeWaitStepIndex ? '预计已过' : '等待' }}
              </span>
            </div>
            <p
              class="mt-1.5 text-[11px] font-medium"
              :class="idx === activeWaitStepIndex ? 'text-linear-accent-soft' : 'text-linear-muted'"
            >
              {{ step.label }}
            </p>
            <p class="mt-0.5 text-[10px] text-linear-subtle">{{ step.hint }}</p>
          </div>
        </div>

        <p class="mt-2.5 text-[11px] leading-relaxed text-linear-subtle">
          阶段时间为前端预估，完成后以真实耗时与状态为准。
        </p>
        <p v-if="elapsedMs >= 20000" class="mt-1 text-[11px] text-amber-200">
          已等待超过 20 秒，网络可能较慢；若后端触发超时，将自动切换确定性规则引擎兜底并正常返回，不会中断。
        </p>
      </div>

      <!-- Generated proposal -->
      <template v-if="proposal">
        <!-- Orchestration summary -->
        <div class="rounded-xl border border-linear-accent/30 bg-linear-canvas/70 p-4">
          <div class="flex flex-wrap items-center justify-between gap-2.5">
            <div class="flex flex-wrap items-center gap-2">
              <span
                class="rounded-md border px-2 py-0.5 text-[11px] font-medium"
                :class="
                  proposal.is_fallback
                    ? 'border-athletic-amber/35 bg-athletic-amber/[0.09] text-amber-200'
                    : 'border-linear-accent/45 bg-linear-accent/[0.14] text-indigo-200'
                "
              >
                {{ proposal.is_fallback ? '规则引擎兜底' : '智能提纯' }}
              </span>
              <span
                v-if="showSafetyGuardrailBadge"
                class="rounded-md border border-athletic-crimson/40 bg-athletic-crimson/[0.1] px-2 py-0.5 text-[11px] font-medium text-rose-200"
              >
                安全护栏已介入修正
              </span>
              <span
                v-if="hasHistoricalGuardrailNotes"
                class="rounded-md border border-athletic-emerald/40 bg-athletic-emerald/[0.09] px-2 py-0.5 text-[11px] font-medium text-emerald-200"
              >
                历史日保护 · 自动保留 {{ guardrailBreakdown.historicalNotes.length }} 天
              </span>
              <span
                v-if="hasStructureGuardrailNotes"
                class="rounded-md border border-athletic-amber/40 bg-athletic-amber/[0.09] px-2 py-0.5 text-[11px] font-medium text-amber-200"
              >
                计划结构已校准
              </span>
              <span
                v-if="finalizedStatus === 'adopted'"
                class="rounded-md border border-athletic-emerald/40 bg-athletic-emerald/[0.1] px-2 py-0.5 text-[11px] font-medium text-emerald-200"
              >
                草案已采纳
              </span>
              <span
                v-if="finalizedStatus === 'discarded'"
                class="rounded-md border border-tint/[0.12] bg-tint/[0.04] px-2 py-0.5 text-[11px] font-medium text-linear-muted"
              >
                草案已放弃
              </span>
              <span class="font-mono text-[11px] text-linear-subtle">
                草案 #{{ proposal.proposal_id }} · {{ proposal.latency_ms }} ms · 自动保留已完成
                {{ proposal.preserved_completed_days }} 天
              </span>
            </div>
          </div>

          <div
            v-if="proposal.is_fallback"
            class="mt-2.5 rounded-lg border border-athletic-amber/30 bg-athletic-amber/[0.07] px-3 py-2 text-xs text-amber-100/90"
          >
            <span class="font-medium text-amber-200">降级提示：</span>
            {{ formatFallbackReason(proposal.fallback_reason, 8.0) }}
          </div>

          <div
            v-if="guardrailBreakdown.safetyNotes.length > 0"
            class="mt-2 rounded-lg border border-athletic-crimson/35 bg-athletic-crimson/[0.07] px-3 py-2 text-xs text-rose-100/90"
          >
            <p class="font-medium text-rose-200">确定性安全护栏说明：</p>
            <ul class="mt-1 list-inside list-disc space-y-0.5">
              <li v-for="note in guardrailBreakdown.safetyNotes" :key="note">{{ note }}</li>
            </ul>
          </div>

          <div
            v-if="hasHistoricalGuardrailNotes"
            class="mt-2 rounded-lg border border-athletic-emerald/30 bg-athletic-emerald/[0.05] px-3 py-2 text-xs text-emerald-100/90"
          >
            <p class="font-medium text-emerald-200">
              已完成历史训练日保护（{{ guardrailBreakdown.historicalNotes.length }} 天）：原课表已自动保留，不会被新方案覆盖。
            </p>
            <ul class="mt-1 list-inside list-disc space-y-0.5 text-emerald-100/80">
              <li v-for="note in guardrailBreakdown.historicalNotes" :key="note">{{ note }}</li>
            </ul>
          </div>

          <div
            v-if="hasStructureGuardrailNotes"
            class="mt-2 rounded-lg border border-athletic-amber/30 bg-athletic-amber/[0.06] px-3 py-2 text-xs text-amber-100/90"
          >
            <p class="font-medium text-amber-200">计划结构确定性校准：</p>
            <ul class="mt-1 list-inside list-disc space-y-0.5">
              <li v-for="note in guardrailBreakdown.structureNotes" :key="note">{{ note }}</li>
            </ul>
          </div>

          <!-- Weekly summary strip (frontend-derived from after_week & day_diffs) -->
          <div
            v-if="proposalSummary"
            class="mt-3 grid grid-cols-2 gap-2.5 border-t border-tint/[0.06] pt-3 sm:grid-cols-4"
            aria-label="周计划汇总条"
          >
            <div class="linear-inset rounded-lg px-3 py-2.5">
              <p class="text-[10px] text-linear-subtle">训练日 / 休息日</p>
              <p class="mt-1 font-mono text-sm font-semibold tabular-nums text-linear-ink">
                {{ proposalSummary.trainingDays }}
                <span class="text-[11px] font-normal text-linear-muted">天训练</span>
                <span class="mx-1 text-linear-subtle">·</span>
                {{ proposalSummary.restDays }}
                <span class="text-[11px] font-normal text-linear-muted">天休息</span>
              </p>
            </div>
            <div class="linear-inset rounded-lg px-3 py-2.5">
              <p class="text-[10px] text-linear-subtle">整周预计时长</p>
              <p class="mt-1 font-mono text-sm font-semibold tabular-nums text-linear-ink">
                {{ proposalSummary.totalDurationMin }}
                <span class="text-[11px] font-normal text-linear-muted">分钟</span>
              </p>
            </div>
            <div class="linear-inset rounded-lg px-3 py-2.5">
              <p class="text-[10px] text-linear-subtle">整周总容量</p>
              <p class="mt-1 font-mono text-sm font-semibold tabular-nums text-linear-ink">
                {{ proposalSummary.totalVolumeScore.toFixed(0) }}
                <span class="text-[11px] font-normal text-linear-muted">负荷分</span>
              </p>
            </div>
            <div class="linear-inset rounded-lg px-3 py-2.5">
              <p class="text-[10px] text-linear-subtle">历史已完成保留</p>
              <p class="mt-1 font-mono text-sm font-semibold tabular-nums text-emerald-300">
                {{ proposalSummary.preservedDays }}
                <span class="text-[11px] font-normal text-linear-muted">天</span>
              </p>
              <p class="mt-0.5 font-mono text-[10px] tabular-nums text-linear-subtle">
                待更新 {{ proposalSummary.updatedDays }} 天 · 共 {{ proposalSummary.exerciseCount }} 个动作
              </p>
            </div>
          </div>
        </div>

        <!-- Pipeline + guides + alignments -->
        <GuideSourceList
          :stages="proposal.pipeline_stages"
          :guides="proposal.source_guides"
          :insights="proposal.extracted_insights"
        />

        <!-- 7-day diff view -->
        <div class="linear-subcard rounded-xl p-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h4 class="text-[13px] font-semibold text-linear-ink">
              7 天周计划草案对比视图
            </h4>
            <div class="flex flex-wrap items-center gap-1.5 text-[10px]">
              <span class="rounded border border-athletic-emerald/35 bg-athletic-emerald/[0.08] px-1.5 py-0.5 text-emerald-200">
                已完成（自动保留）
              </span>
              <span class="rounded border border-linear-accent/45 bg-linear-accent/[0.12] px-1.5 py-0.5 text-indigo-200">
                待更新
              </span>
              <span class="rounded border border-tint/[0.08] bg-tint/[0.03] px-1.5 py-0.5 text-linear-muted">
                保持不变
              </span>
            </div>
          </div>

          <div class="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-7">
            <div
              v-for="diff in proposal.day_diffs"
              :key="diff.plan_date"
              class="flex flex-col rounded-lg border p-3"
              :class="diffCardClass(diff)"
            >
              <div class="flex items-start justify-between gap-1.5">
                <div>
                  <p class="text-xs font-semibold text-linear-ink">{{ diff.day_label }}</p>
                  <p class="font-mono text-[10px] text-linear-subtle">{{ diff.plan_date.slice(5) }}</p>
                </div>
                <span
                  class="shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-medium"
                  :class="getWeeklyDayActionMeta(diff.day_action).badgeClass"
                >
                  {{ getWeeklyDayActionMeta(diff.day_action).shortLabel }}
                </span>
              </div>

              <div class="mt-2.5 space-y-1.5">
                <div class="rounded-md border border-tint/[0.05] bg-linear-canvas/60 px-2 py-1.5">
                  <p class="text-[9px] font-medium text-linear-subtle">原计划</p>
                  <p
                    class="mt-0.5 text-[11px] leading-snug"
                    :class="
                      diff.day_action === 'updated'
                        ? 'text-linear-muted line-through'
                        : 'text-linear-ink/85'
                    "
                  >
                    {{ diff.before_title }}
                  </p>
                  <p class="mt-0.5 font-mono text-[10px] text-linear-subtle">
                    {{ diff.before_duration_min }} 分钟
                  </p>
                </div>
                <div
                  class="rounded-md border px-2 py-1.5"
                  :class="
                    diff.day_action === 'preserved_completed'
                      ? 'border-athletic-emerald/25 bg-athletic-emerald/[0.05]'
                      : 'border-tint/[0.06] bg-linear-surface'
                  "
                >
                  <p
                    class="font-mono text-[9px]"
                    :class="
                      diff.day_action === 'preserved_completed'
                        ? 'text-emerald-300'
                        : 'text-linear-subtle'
                    "
                  >
                    {{ diff.day_action === 'preserved_completed' ? '自动保留原课表' : '新计划' }}
                  </p>
                  <p class="mt-0.5 text-[11px] font-medium leading-snug text-linear-ink">
                    {{ diff.after_title }}
                  </p>
                  <p class="mt-0.5 font-mono text-[10px] text-emerald-300">
                    {{ diff.after_duration_min }} 分钟
                  </p>
                </div>
              </div>

              <div
                v-if="diff.day_action !== 'preserved_completed' && getAfterDay(diff.day_of_week)?.exercises?.length"
                class="mt-2 space-y-1 border-t border-tint/[0.06] pt-2"
              >
                <div
                  v-for="ex in getAfterDay(diff.day_of_week)?.exercises ?? []"
                  :key="ex.exercise_code"
                  class="rounded border border-tint/[0.05] bg-linear-canvas/60 px-1.5 py-1 text-[10px]"
                >
                  <div class="flex items-center justify-between gap-1">
                    <span class="truncate text-linear-ink">{{ ex.name }}</span>
                    <span
                      v-if="ex.vision_supported"
                      class="shrink-0 rounded border border-linear-accent/40 bg-linear-accent/15 px-1 text-[9px] text-indigo-200"
                    >
                      视觉
                    </span>
                  </div>
                  <p class="mt-0.5 font-mono text-[9px] text-linear-subtle">
                    {{ formatExercisePrescription(ex) }}
                  </p>
                </div>
              </div>

              <p class="mt-2 border-t border-tint/[0.06] pt-2 text-[10px] leading-relaxed text-linear-muted">
                {{ diff.summary }}
              </p>
            </div>
          </div>
        </div>

        <!-- Adopt / Discard action bar -->
        <div
          class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-tint/[0.07] bg-linear-canvas/70 px-4 py-3"
        >
          <div class="min-w-0 flex-1 space-y-1">
            <p v-if="actionError" class="text-xs text-rose-300">{{ actionError }}</p>
            <p v-else-if="actionFeedback" class="text-xs text-emerald-300">{{ actionFeedback }}</p>
            <p v-else class="text-xs text-linear-subtle">
              采纳后仅覆盖待更新日并写入审计日志，已完成训练日自动保留；放弃不产生改动。
            </p>
          </div>
          <div class="flex items-center gap-2">
            <button
              type="button"
              :disabled="isAdopting || isDiscarding || isFinalized()"
              class="linear-btn-ghost rounded-lg px-3.5 py-1.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-45"
              @click="onDiscard"
            >
              {{ isDiscarding ? '放弃中...' : '放弃' }}
            </button>
            <button
              type="button"
              :disabled="isAdopting || isDiscarding || isFinalized()"
              class="linear-btn-primary rounded-lg px-4 py-1.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-45"
              @click="onAdopt"
            >
              {{ isAdopting ? '采纳应用中...' : '采纳此周计划' }}
            </button>
          </div>
        </div>
      </template>
    </div>
  </section>
</template>

<style scoped>
.waiting-progress {
  animation: waiting-sweep 1.4s ease-in-out infinite;
}

@keyframes waiting-sweep {
  0% {
    transform: translateX(-120%);
  }
  100% {
    transform: translateX(320%);
  }
}

@media (prefers-reduced-motion: reduce) {
  .waiting-progress {
    animation: none;
    transform: translateX(100%);
  }
}
</style>
