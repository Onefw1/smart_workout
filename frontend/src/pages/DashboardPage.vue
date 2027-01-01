<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import AdaptReasoningStream from '@/components/AdaptReasoningStream.vue'
import MuscleHeatmapSvg from '@/components/MuscleHeatmapSvg.vue'
import PlanDiffCard from '@/components/PlanDiffCard.vue'
import ReadinessKpiStrip from '@/components/ReadinessKpiStrip.vue'
import StateCapsuleSelector from '@/components/StateCapsuleSelector.vue'
import {
  MUSCLE_NAME_MAP,
  formatExercisePrescription,
  getPlanStatusLabel,
  selectDefaultMuscleKey,
  toggleConstraintSelection,
} from '@/components/dashboardFormatters'
import { getDashboardOverview, getFatigueHeatmap } from '@/services/dashboardApi'
import {
  adaptWorkoutPlan,
  adoptPlanRevision,
  discardPlanRevision,
  getWeeklyPlan,
} from '@/services/plansApi'
import type {
  DashboardOverviewResponse,
  FatigueHeatmapResponse,
  MuscleGroupKey,
  PlanAdaptResponse,
  StateConstraintKey,
  WeeklyPlanResponse,
} from '@/services/types'
import { useProfileStore } from '@/stores/profileStore'
import { useSandboxStore } from '@/stores/sandboxStore'
import { useTrainerStore } from '@/stores/trainerStore'
import { canStartWorkoutFlow } from '@/vision/workoutFlowMachine'

const router = useRouter()
const profileStore = useProfileStore()
const sandboxStore = useSandboxStore()
const trainerStore = useTrainerStore()

const inheritedConstraints = computed<StateConstraintKey[]>(() => {
  const profile = profileStore.getProfile(sandboxStore.activePersonaKey)
  return profile?.derived_constraints ?? []
})

const overview = ref<DashboardOverviewResponse | null>(null)
const heatmap = ref<FatigueHeatmapResponse | null>(null)
const weeklyPlan = ref<WeeklyPlanResponse | null>(null)
const selectedMuscleKey = ref<MuscleGroupKey>('quads')

const simulationOffsetHours = ref<number>(0)
const previewTodayPlan = ref<boolean>(false)
const isSimulatingHeatmap = ref(false)
const simulationError = ref<string | null>(null)

const isLoadingDashboard = ref(false)
const loadError = ref<string | null>(null)

const selectedConstraints = ref<StateConstraintKey[]>([])
const customNote = ref('')
const activeProposal = ref<PlanAdaptResponse | null>(null)
const isAdapting = ref(false)
const isAdopting = ref(false)
const isDiscarding = ref(false)
const adaptError = ref<string | null>(null)
const actionFeedback = ref<string | null>(null)

const adaptStreamVisible = ref(false)
const adaptStreamKey = ref(0)
const adaptStreamStartedAt = ref(0)
const adaptStreamResponse = ref<PlanAdaptResponse | null>(null)
const adaptStreamError = ref<string | null>(null)

function resetAdaptStream(): void {
  adaptStreamVisible.value = false
  adaptStreamResponse.value = null
  adaptStreamError.value = null
}

// 调优请求失败由 AdaptReasoningStream 内部展示错误与重试；采纳/放弃失败仍走此横幅
const showStandaloneAdaptError = computed(
  () => Boolean(adaptError.value) && !(adaptStreamVisible.value && adaptStreamError.value !== null),
)

let dashboardRequestSeq = 0
let heatmapSimSeq = 0
let adaptRequestSeq = 0
let simDebounceTimer: ReturnType<typeof setTimeout> | null = null
let heatmapAbortController: AbortController | null = null

const TIMELINE_DEBOUNCE_MS = 120

function cancelPendingHeatmapSimulation(): void {
  if (simDebounceTimer !== null) {
    clearTimeout(simDebounceTimer)
    simDebounceTimer = null
  }
  if (heatmapAbortController) {
    heatmapAbortController.abort()
    heatmapAbortController = null
  }
}

async function fetchSimulatedHeatmap(): Promise<void> {
  if (simDebounceTimer !== null) {
    clearTimeout(simDebounceTimer)
    simDebounceTimer = null
  }
  if (heatmapAbortController) {
    heatmapAbortController.abort()
  }
  const controller = new AbortController()
  heatmapAbortController = controller
  const seq = ++heatmapSimSeq
  const personaKey = sandboxStore.activePersonaKey
  const offsetHours = simulationOffsetHours.value
  const preview = previewTodayPlan.value

  isSimulatingHeatmap.value = true
  simulationError.value = null

  try {
    const heatmapRes = await getFatigueHeatmap(personaKey, {
      offsetHours,
      previewTodayPlan: preview,
      signal: controller.signal,
    })

    if (seq !== heatmapSimSeq) {
      return
    }
    heatmap.value = heatmapRes
  } catch (err) {
    if (controller.signal.aborted || seq !== heatmapSimSeq) {
      return
    }
    simulationError.value =
      err instanceof Error ? err.message : '更新 72h 疲劳推演数据失败，请稍后重试。'
  } finally {
    if (seq === heatmapSimSeq) {
      isSimulatingHeatmap.value = false
      if (heatmapAbortController === controller) {
        heatmapAbortController = null
      }
    }
  }
}

function onSliderOffsetChange(nextHours: number): void {
  simulationOffsetHours.value = nextHours
  if (simDebounceTimer !== null) {
    clearTimeout(simDebounceTimer)
  }
  simDebounceTimer = setTimeout(() => {
    simDebounceTimer = null
    void fetchSimulatedHeatmap()
  }, TIMELINE_DEBOUNCE_MS)
}

function onSelectPresetHours(nextHours: number): void {
  if (simulationOffsetHours.value === nextHours && simDebounceTimer === null) {
    return
  }
  simulationOffsetHours.value = nextHours
  void fetchSimulatedHeatmap()
}

function onTogglePreviewTodayPlan(enabled: boolean): void {
  previewTodayPlan.value = enabled
  void fetchSimulatedHeatmap()
}

function onResetSimulation(): void {
  if (
    simulationOffsetHours.value === 0 &&
    !previewTodayPlan.value &&
    simDebounceTimer === null
  ) {
    return
  }
  simulationOffsetHours.value = 0
  previewTodayPlan.value = false
  void fetchSimulatedHeatmap()
}

const todayPlanStatusClass = computed(() => {
  const status = overview.value?.today_plan.status
  if (status === 'adjusted') {
    return 'border-linear-accent/45 bg-linear-accent/[0.12] text-indigo-200'
  }
  if (status === 'completed') {
    return 'border-athletic-emerald/35 bg-athletic-emerald/[0.08] text-emerald-200'
  }
  if (status === 'rest') {
    return 'border-tint/[0.08] bg-tint/[0.03] text-linear-muted'
  }
  return 'border-tint/[0.1] bg-tint/[0.04] text-linear-ink'
})

async function loadDashboardData(preserveMuscleSelection = false): Promise<void> {
  const seq = ++dashboardRequestSeq
  const simSeq = ++heatmapSimSeq
  cancelPendingHeatmapSimulation()
  isSimulatingHeatmap.value = false
  simulationError.value = null

  const personaKey = sandboxStore.activePersonaKey
  const heatmapOptions =
    preserveMuscleSelection && (simulationOffsetHours.value > 0 || previewTodayPlan.value)
      ? {
          offsetHours: simulationOffsetHours.value,
          previewTodayPlan: previewTodayPlan.value,
        }
      : {}

  isLoadingDashboard.value = true
  loadError.value = null

  try {
    const [overviewRes, heatmapRes, weeklyRes] = await Promise.all([
      getDashboardOverview(personaKey),
      getFatigueHeatmap(personaKey, heatmapOptions),
      getWeeklyPlan(personaKey).catch(() => null),
      profileStore.fetchProfile(personaKey),
    ])

    if (seq !== dashboardRequestSeq) {
      return
    }

    overview.value = overviewRes
    if (simSeq === heatmapSimSeq) {
      heatmap.value = heatmapRes
    }
    weeklyPlan.value = weeklyRes

    if (!preserveMuscleSelection) {
      selectedMuscleKey.value = selectDefaultMuscleKey(heatmapRes.muscles)
    }
  } catch (err) {
    if (seq !== dashboardRequestSeq) {
      return
    }
    loadError.value =
      err instanceof Error ? err.message : '加载状态总览数据失败，请检查后端服务。'
  } finally {
    if (seq === dashboardRequestSeq) {
      isLoadingDashboard.value = false
    }
  }
}

async function silentlyDiscardDraft(revisionId: number): Promise<void> {
  try {
    await discardPlanRevision(revisionId, sandboxStore.activePersonaKey)
  } catch {
    // Non-blocking cleanup when user supersedes a preview draft
  }
}

async function requestPlanAdaptation(): Promise<void> {
  if (selectedConstraints.value.length === 0) {
    return
  }

  const previousRevisionId = activeProposal.value?.revision_id ?? null
  const seq = ++adaptRequestSeq
  isAdapting.value = true
  adaptError.value = null
  actionFeedback.value = null
  // 连续点击时递增 adaptStreamKey 强制替换旧步骤流，并重置为本次请求的初始状态
  adaptStreamVisible.value = true
  adaptStreamKey.value = seq
  adaptStreamStartedAt.value = Date.now()
  adaptStreamResponse.value = null
  adaptStreamError.value = null

  if (previousRevisionId !== null) {
    void silentlyDiscardDraft(previousRevisionId)
  }

  try {
    const trimmedNote = customNote.value.trim()
    const response = await adaptWorkoutPlan({
      persona_key: sandboxStore.activePersonaKey,
      plan_date: overview.value?.today_plan.plan_date ?? null,
      constraints: [...selectedConstraints.value],
      custom_note: trimmedNote.length > 0 ? trimmedNote : null,
    })

    if (seq !== adaptRequestSeq) {
      void silentlyDiscardDraft(response.revision_id)
      return
    }
    activeProposal.value = response
    adaptStreamResponse.value = response
  } catch (err) {
    if (seq !== adaptRequestSeq) {
      return
    }
    const message = err instanceof Error ? err.message : '课表动态重排失败，请稍后重试。'
    adaptError.value = message
    adaptStreamError.value = message
  } finally {
    if (seq === adaptRequestSeq) {
      isAdapting.value = false
    }
  }
}

async function onToggleConstraint(key: StateConstraintKey): Promise<void> {
  const next = toggleConstraintSelection(selectedConstraints.value, key)
  selectedConstraints.value = next
  adaptError.value = null
  actionFeedback.value = null

  if (next.length === 0) {
    adaptRequestSeq += 1
    isAdapting.value = false
    resetAdaptStream()
    if (activeProposal.value) {
      const toDiscard = activeProposal.value.revision_id
      activeProposal.value = null
      await silentlyDiscardDraft(toDiscard)
    }
    return
  }

  await requestPlanAdaptation()
}

async function onSubmitCustomNote(): Promise<void> {
  if (selectedConstraints.value.length === 0) {
    return
  }
  await requestPlanAdaptation()
}

async function onResetSelection(): Promise<void> {
  adaptRequestSeq += 1
  isAdapting.value = false
  resetAdaptStream()
  selectedConstraints.value = []
  customNote.value = ''
  adaptError.value = null

  if (activeProposal.value) {
    const revisionId = activeProposal.value.revision_id
    activeProposal.value = null
    await silentlyDiscardDraft(revisionId)
  }
}

async function onAdoptProposal(): Promise<void> {
  if (!activeProposal.value || isAdopting.value || isDiscarding.value) {
    return
  }

  isAdopting.value = true
  adaptError.value = null
  actionFeedback.value = null
  const revisionId = activeProposal.value.revision_id

  try {
    const res = await adoptPlanRevision(revisionId, sandboxStore.activePersonaKey)
    if (overview.value) {
      overview.value = {
        ...overview.value,
        today_plan: res.updated_plan,
      }
    }
    activeProposal.value = null
    resetAdaptStream()
    selectedConstraints.value = []
    customNote.value = ''
    actionFeedback.value = `已采纳课表调优方案（#${res.revision_id}），当日/周课表已同步更新并写入审计日志。`
    await Promise.all([loadDashboardData(true), sandboxStore.refreshPersonas()])
  } catch (err) {
    adaptError.value = err instanceof Error ? err.message : '采纳课表方案失败，请稍后重试。'
  } finally {
    isAdopting.value = false
  }
}

async function onDiscardProposal(): Promise<void> {
  if (!activeProposal.value || isDiscarding.value || isAdopting.value) {
    return
  }

  isDiscarding.value = true
  adaptError.value = null
  const revisionId = activeProposal.value.revision_id

  try {
    await discardPlanRevision(revisionId, sandboxStore.activePersonaKey)
    activeProposal.value = null
    resetAdaptStream()
    selectedConstraints.value = []
    customNote.value = ''
    actionFeedback.value = '已放弃本次调优草案，原今日课表与审计日志保持不变。'
  } catch (err) {
    adaptError.value = err instanceof Error ? err.message : '放弃草案失败，请稍后重试。'
  } finally {
    isDiscarding.value = false
  }
}

function onLaunchTrainer(): void {
  const plan = overview.value?.today_plan
  if (!plan || !plan.can_launch_trainer || !plan.default_vision_exercise) {
    return
  }
  const matched = plan.exercises.find((ex) => ex.exercise_code === plan.default_vision_exercise)
  trainerStore.setExercisePreset(
    plan.default_vision_exercise,
    matched?.reps && matched.reps > 0 ? matched.reps : 12,
    plan.plan_id,
  )
  void router.push({
    name: 'trainer',
    query: { exercise: plan.default_vision_exercise },
  })
}

const canStartTodayFlow = computed(() => canStartWorkoutFlow(overview.value?.today_plan))

function onLaunchWorkoutFlow(): void {
  const plan = overview.value?.today_plan
  if (!plan || !canStartWorkoutFlow(plan)) return
  const started = trainerStore.startWorkoutFlow(sandboxStore.activePersonaKey, plan)
  if (!started) return
  void router.push({
    name: 'trainer',
    query: { mode: 'workout' },
  })
}

watch(
  [() => sandboxStore.activePersonaKey, () => sandboxStore.revisionTick],
  () => {
    adaptRequestSeq += 1
    heatmapSimSeq += 1
    cancelPendingHeatmapSimulation()
    simulationOffsetHours.value = 0
    previewTodayPlan.value = false
    isSimulatingHeatmap.value = false
    simulationError.value = null
    isAdapting.value = false
    activeProposal.value = null
    resetAdaptStream()
    selectedConstraints.value = []
    customNote.value = ''
    adaptError.value = null
    actionFeedback.value = null
    void loadDashboardData(false)
  },
)

onMounted(() => {
  void loadDashboardData(false)
})

onBeforeUnmount(() => {
  cancelPendingHeatmapSimulation()
})
</script>

<template>
  <section class="mx-auto max-w-[1480px] space-y-5">
    <!-- Error State -->
    <div
      v-if="loadError"
      class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-athletic-crimson/35 bg-athletic-crimson/[0.08] p-4 text-xs text-rose-100"
    >
      <div>
        <p class="font-semibold text-rose-200">无法加载实时状态</p>
        <p class="mt-0.5 text-rose-200/80">{{ loadError }}</p>
      </div>
      <button
        type="button"
        class="rounded-lg border border-athletic-crimson/45 bg-athletic-crimson/20 px-3.5 py-1.5 text-xs font-medium text-rose-100 transition hover:bg-athletic-crimson/30"
        @click="loadDashboardData(false)"
      >
        重新加载
      </button>
    </div>

    <!-- Skeleton Loading State (initial load only, mirrors final card layout) -->
    <div
      v-else-if="isLoadingDashboard && !overview"
      class="space-y-5"
      role="status"
      aria-label="状态总览数据加载中"
      aria-busy="true"
    >
      <div class="space-y-5" aria-hidden="true">
        <!-- 1. KPI Strip skeleton (matches ReadinessKpiStrip) -->
        <div class="grid grid-cols-1 gap-3.5 xl:grid-cols-3">
          <div
            class="flex items-center gap-4 rounded-xl border border-tint/[0.07] bg-linear-surface p-4"
          >
            <div class="skeleton-block h-24 w-24 shrink-0 rounded-full" />
            <div class="min-w-0 flex-1 space-y-2.5">
              <div class="flex items-center justify-between gap-2">
                <div class="skeleton-block h-4 w-28" />
                <div class="skeleton-block h-5 w-14 rounded-md" />
              </div>
              <div class="skeleton-block h-3 w-full" />
              <div class="skeleton-block h-3 w-4/5" />
              <div class="flex gap-1.5 pt-1">
                <div class="skeleton-block h-5 w-14 rounded" />
                <div class="skeleton-block h-5 w-16 rounded" />
                <div class="skeleton-block h-5 w-14 rounded" />
              </div>
            </div>
          </div>

          <div
            class="flex flex-col justify-between rounded-xl border border-tint/[0.07] bg-linear-surface p-4"
          >
            <div class="flex items-center justify-between gap-3">
              <div class="skeleton-block h-4 w-32" />
              <div class="skeleton-block h-5 w-28 rounded-md" />
            </div>
            <div class="mt-3 flex items-baseline gap-2">
              <div class="skeleton-block h-8 w-28" />
              <div class="skeleton-block h-3 w-24" />
            </div>
            <div class="mt-3 space-y-2.5">
              <div class="skeleton-block h-1.5 w-full rounded-full" />
              <div class="flex items-center justify-between gap-2">
                <div class="skeleton-block h-3 w-20" />
                <div class="skeleton-block h-3 w-32" />
              </div>
            </div>
          </div>

          <div
            class="flex flex-col justify-between rounded-xl border border-tint/[0.07] bg-linear-surface p-4"
          >
            <div class="flex items-center justify-between gap-3">
              <div class="skeleton-block h-4 w-32" />
              <div class="skeleton-block h-5 w-20 rounded-md" />
            </div>
            <div class="mt-2.5 space-y-2">
              <div class="skeleton-block h-3 w-full" />
              <div class="skeleton-block h-3 w-3/4" />
            </div>
            <div class="skeleton-block mt-3 h-9 w-full rounded-lg" />
          </div>
        </div>

        <!-- 2. Heatmap section skeleton (matches MuscleHeatmapSvg) -->
        <div class="rounded-xl border border-tint/[0.07] bg-linear-surface p-4 lg:p-5">
          <div
            class="flex flex-wrap items-center justify-between gap-3 border-b border-tint/[0.06] pb-3.5"
          >
            <div class="skeleton-block h-4 w-44" />
            <div class="flex items-center gap-3">
              <div class="skeleton-block hidden h-3 w-40 sm:block" />
              <div class="skeleton-block h-7 w-24 rounded-md" />
            </div>
          </div>

          <div class="mt-3.5 rounded-xl border border-tint/[0.06] bg-linear-panel/80 p-3.5">
            <div class="flex flex-wrap items-center justify-between gap-2.5">
              <div class="flex items-center gap-2">
                <div class="skeleton-block h-2 w-2 rounded-full" />
                <div class="skeleton-block h-3.5 w-36" />
                <div class="skeleton-block h-5 w-28 rounded" />
              </div>
            </div>
            <div
              class="mt-3 grid grid-cols-1 items-center gap-3 border-t border-tint/[0.06] pt-3 lg:grid-cols-12"
            >
              <div class="space-y-2 lg:col-span-8">
                <div class="skeleton-block h-4 w-64 max-w-full" />
                <div class="skeleton-block h-2 w-full rounded-full" />
              </div>
              <div class="rounded-lg border border-tint/[0.06] p-2 lg:col-span-4">
                <div class="flex items-center justify-between gap-2">
                  <div class="space-y-1.5">
                    <div class="skeleton-block h-3 w-24" />
                    <div class="skeleton-block h-2.5 w-36 max-w-full" />
                  </div>
                  <div class="skeleton-block h-5 w-9 shrink-0 rounded-full" />
                </div>
              </div>
            </div>
          </div>

          <div class="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div class="rounded-xl border border-tint/[0.06] bg-linear-panel/80 p-4 lg:col-span-7">
              <div class="grid grid-cols-2 gap-3 pt-1">
                <div v-for="side in 2" :key="side" class="flex flex-col items-center">
                  <div class="skeleton-block mb-2 h-5 w-20 rounded-md" />
                  <div class="skeleton-block h-[340px] w-full max-w-[180px] rounded-[56px]" />
                </div>
              </div>
            </div>

            <div class="linear-subcard flex flex-col justify-between rounded-xl p-4 lg:col-span-5">
              <div class="space-y-3.5">
                <div class="flex items-start justify-between gap-3">
                  <div class="skeleton-block h-5 w-24" />
                  <div class="skeleton-block h-5 w-16 rounded-md" />
                </div>
                <div class="linear-inset rounded-lg p-3.5">
                  <div class="flex items-center justify-between gap-2">
                    <div class="skeleton-block h-3 w-28" />
                    <div class="skeleton-block h-7 w-16" />
                  </div>
                  <div class="skeleton-block mt-3 h-2 w-full rounded-full" />
                </div>
                <div class="space-y-2.5">
                  <div class="skeleton-block h-3 w-24" />
                  <div v-for="row in 4" :key="row" class="flex items-center justify-between gap-2">
                    <div class="skeleton-block h-3.5 w-28" />
                    <div class="skeleton-block h-3.5 w-20" />
                  </div>
                </div>
                <div class="skeleton-block h-20 w-full rounded-lg" />
              </div>
              <div class="mt-4 flex gap-2 border-t border-tint/[0.06] pt-3">
                <div class="skeleton-block h-6 w-20 rounded-md" />
                <div class="skeleton-block h-6 w-20 rounded-md" />
              </div>
            </div>
          </div>
        </div>

        <!-- 3. Today Plan + State Capsules 12-column grid skeleton -->
        <div class="grid grid-cols-1 gap-4 xl:grid-cols-12">
          <div
            class="flex flex-col justify-between rounded-xl border border-tint/[0.07] bg-linear-surface p-4 xl:col-span-5"
          >
            <div class="space-y-3.5">
              <div
                class="flex items-start justify-between gap-2 border-b border-tint/[0.06] pb-3"
              >
                <div class="space-y-1.5">
                  <div class="skeleton-block h-3 w-24" />
                  <div class="skeleton-block h-4 w-40" />
                </div>
                <div class="skeleton-block h-6 w-28 rounded-md" />
              </div>
              <div class="grid grid-cols-3 gap-2">
                <div
                  v-for="stat in 3"
                  :key="stat"
                  class="linear-subcard space-y-1.5 rounded-lg px-3 py-2"
                >
                  <div class="skeleton-block h-3 w-12" />
                  <div class="skeleton-block h-5 w-14" />
                </div>
              </div>
              <div class="space-y-2 rounded-lg border border-tint/[0.06] p-2">
                <div
                  v-for="row in 4"
                  :key="row"
                  class="flex items-center justify-between gap-3 rounded-md px-2 py-1.5"
                >
                  <div class="space-y-1.5">
                    <div class="skeleton-block h-3.5 w-28" />
                    <div class="skeleton-block h-3 w-20" />
                  </div>
                  <div class="space-y-1.5">
                    <div class="skeleton-block ml-auto h-3 w-20" />
                    <div class="skeleton-block ml-auto h-3 w-14" />
                  </div>
                </div>
              </div>
            </div>
            <div
              class="mt-4 flex items-center justify-between gap-2 border-t border-tint/[0.06] pt-3"
            >
              <div class="skeleton-block h-3 w-36" />
              <div class="skeleton-block h-8 w-28 rounded-lg" />
            </div>
          </div>

          <div
            class="space-y-4 rounded-xl border border-tint/[0.07] bg-linear-surface p-4 xl:col-span-7"
          >
            <div class="space-y-3">
              <div class="skeleton-block h-4 w-32" />
              <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                <div
                  v-for="capsule in 6"
                  :key="capsule"
                  class="skeleton-block h-[72px] rounded-lg"
                />
              </div>
              <div class="skeleton-block h-20 w-full rounded-lg" />
            </div>
            <div class="skeleton-block h-20 w-full rounded-lg border border-dashed border-tint/[0.09]" />
          </div>
        </div>
      </div>
    </div>

    <!-- Main Dashboard Content -->
    <template v-else-if="overview && heatmap">
      <!-- 1. 顶部核心指标条 -->
      <ReadinessKpiStrip
        data-tour="dashboard-kpi"
        :overview="overview"
        :weekly-plan="weeklyPlan"
      />

      <!-- 2. 近 72 小时交互式人体肌群疲劳热力图（前后双视图 + 72h 推演与课表预演） -->
      <MuscleHeatmapSvg
        data-tour="dashboard-heatmap"
        class="stagger-card"
        :style="{ '--stagger-index': 3 }"
        :muscles="heatmap.muscles"
        :selected-muscle-key="selectedMuscleKey"
        :today-plan="overview.today_plan"
        :calculated-at="heatmap.calculated_at"
        :offset-hours="simulationOffsetHours"
        :preview-today-plan="previewTodayPlan"
        :preview-applied="heatmap.preview_applied"
        :baseline-readiness-score="heatmap.readiness_score"
        :simulated-readiness-score="heatmap.simulated_readiness_score"
        :simulated-readiness-level="heatmap.simulated_readiness_level"
        :simulated-readiness-label="heatmap.simulated_readiness_label"
        :readiness-delta="heatmap.readiness_delta"
        :is-simulating="isSimulatingHeatmap"
        :simulation-error="simulationError"
        @select="selectedMuscleKey = $event"
        @update:offset-hours="onSliderOffsetChange"
        @select-preset-hours="onSelectPresetHours"
        @update:preview-today-plan="onTogglePreviewTodayPlan"
        @reset-simulation="onResetSimulation"
      />

      <!-- 3. 今日训练课表 + 快捷状态胶囊与自适应 Diff 视图 -->
      <div class="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <!-- Left: Today Plan Summary Card (Linear Issue-List Aesthetics) -->
        <article
          data-tour="today-plan-card"
          class="linear-card stagger-card flex flex-col justify-between rounded-xl p-4 xl:col-span-5"
          :style="{ '--stagger-index': 4 }"
        >
          <div class="space-y-3.5">
            <div
              class="flex flex-wrap items-start justify-between gap-2 border-b border-tint/[0.06] pb-3"
            >
              <div class="min-w-0">
                <p class="font-mono text-[11px] text-linear-subtle">
                  {{ overview.today_plan.plan_date }}
                </p>
                <h2 class="mt-0.5 text-[15px] font-semibold tracking-[-0.015em] text-linear-ink">
                  {{ overview.today_plan.title }}
                </h2>
              </div>
              <div class="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                <RouterLink
                  to="/plan"
                  class="rounded-md border border-tint/[0.08] bg-tint/[0.03] px-2 py-1 text-[11px] font-medium text-linear-muted transition hover:border-linear-accent/45 hover:text-indigo-200"
                >
                  规划整周课表 →
                </RouterLink>
                <span
                  class="rounded-md border px-2 py-0.5 text-[11px] font-medium"
                  :class="todayPlanStatusClass"
                >
                  {{ getPlanStatusLabel(overview.today_plan.status) }}
                </span>
              </div>
            </div>

            <div class="grid grid-cols-3 gap-2">
              <div class="linear-subcard rounded-lg px-3 py-2">
                <p class="text-[11px] text-linear-subtle">预计耗时</p>
                <p class="mt-0.5 font-mono text-base font-semibold tabular-nums text-linear-ink">
                  {{ overview.today_plan.estimated_duration_min }}m
                </p>
              </div>
              <div class="linear-subcard rounded-lg px-3 py-2">
                <p class="text-[11px] text-linear-subtle">今日容量</p>
                <p
                  class="mt-0.5 font-mono text-base font-semibold tabular-nums text-linear-accent-soft"
                >
                  {{ overview.today_plan.total_volume_score.toFixed(1) }}
                </p>
              </div>
              <div class="linear-subcard rounded-lg px-3 py-2">
                <p class="text-[11px] text-linear-subtle">动作数量</p>
                <p class="mt-0.5 font-mono text-base font-semibold tabular-nums text-emerald-300">
                  {{ overview.today_plan.exercises.length }} 项
                </p>
              </div>
            </div>

            <!-- Exercises Linear List -->
            <div class="divide-y divide-tint/[0.05] overflow-hidden rounded-lg border border-tint/[0.06] bg-linear-panel">
              <div
                v-for="ex in overview.today_plan.exercises"
                :key="ex.exercise_code"
                class="flex items-center justify-between gap-3 px-3 py-2.5 transition-colors hover:bg-tint/[0.025]"
              >
                <div class="min-w-0">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <span class="text-[13px] font-medium text-linear-ink">{{ ex.name }}</span>
                    <span
                      v-if="ex.vision_supported"
                      class="rounded border border-linear-accent/40 bg-linear-accent/[0.12] px-1.5 py-0.5 text-[10px] font-medium text-indigo-200"
                    >
                      视觉纠偏
                    </span>
                    <span
                      v-if="ex.knee_load === 'high'"
                      class="rounded border border-athletic-amber/35 bg-athletic-amber/[0.08] px-1.5 py-0.5 text-[10px] font-medium text-amber-200"
                    >
                      高膝压
                    </span>
                  </div>
                  <p class="mt-0.5 text-[11px] text-linear-subtle">
                    主肌群：{{ ex.primary_muscles.map((m) => MUSCLE_NAME_MAP[m]).join('、') }}
                  </p>
                </div>

                <div class="shrink-0 text-right font-mono tabular-nums">
                  <p class="text-xs font-medium text-linear-ink">
                    {{ formatExercisePrescription(ex) }}
                  </p>
                  <p class="text-[11px] text-linear-subtle">{{ ex.estimated_min }} 分钟</p>
                </div>
              </div>
            </div>
          </div>

          <div
            class="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-tint/[0.06] pt-3"
          >
            <span class="text-[11px] text-linear-subtle">
              {{
                overview.today_plan.can_launch_trainer
                  ? '今日包含端侧视觉纠偏动作'
                  : '当前课表以低负荷恢复动作组成'
              }}
            </span>
            <div class="flex flex-wrap items-center gap-2">
              <button
                v-if="overview.today_plan.can_launch_trainer"
                type="button"
                class="linear-btn-ghost rounded-lg px-3 py-1.5 text-xs font-medium"
                @click="onLaunchTrainer"
              >
                前往实时纠偏
              </button>
              <button
                type="button"
                data-tour="workout-flow-entry"
                class="linear-btn-primary rounded-lg px-3.5 py-1.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-45"
                :disabled="!canStartTodayFlow"
                :title="!canStartTodayFlow ? '今日为休息日或暂无可执行动作' : undefined"
                @click="onLaunchWorkoutFlow"
              >
                按今日课表连贯开练
              </button>
            </div>
          </div>
        </article>

        <!-- Right: State Capsules + Expandable Diff Card -->
        <div
          class="linear-card stagger-card space-y-4 rounded-xl p-4 xl:col-span-7"
          :style="{ '--stagger-index': 5 }"
        >
          <StateCapsuleSelector
            data-tour="state-capsule"
            :selected-constraints="selectedConstraints"
            :derived-constraints="inheritedConstraints"
            :custom-note="customNote"
            :is-adapting="isAdapting"
            :has-active-proposal="Boolean(activeProposal)"
            :disabled="isAdopting || isDiscarding"
            @toggle-constraint="onToggleConstraint"
            @update:custom-note="customNote = $event"
            @submit-custom="onSubmitCustomNote"
            @reset-selection="onResetSelection"
          />

          <!-- Feedback / Error Banners -->
          <div
            v-if="actionFeedback"
            class="flex items-center gap-2 rounded-lg border border-athletic-emerald/35 bg-athletic-emerald/[0.08] px-3.5 py-2 text-xs text-emerald-200"
          >
            <span class="h-1.5 w-1.5 shrink-0 rounded-full bg-athletic-emerald" />
            <span>{{ actionFeedback }}</span>
          </div>

          <div
            v-if="showStandaloneAdaptError"
            class="flex items-center gap-2 rounded-lg border border-athletic-crimson/35 bg-athletic-crimson/[0.08] px-3.5 py-2 text-xs text-rose-200"
          >
            <span class="h-1.5 w-1.5 shrink-0 rounded-full bg-athletic-crimson" />
            <span>{{ adaptError }}</span>
          </div>

          <!-- Reasoning Stream: pending steps / real source + typed rationale / failure + retry -->
          <AdaptReasoningStream
            v-if="adaptStreamVisible"
            :key="adaptStreamKey"
            :started-at="adaptStreamStartedAt"
            :is-adapting="isAdapting"
            :response="adaptStreamResponse"
            :error="adaptStreamError"
            @retry="requestPlanAdaptation"
          />

          <!-- Smoothly Expandable Diff Comparison Card -->
          <Transition name="diff-expand">
            <PlanDiffCard
              v-if="activeProposal && !isAdapting"
              data-tour="plan-diff"
              :proposal="activeProposal"
              :is-adopting="isAdopting"
              :is-discarding="isDiscarding"
              :hide-reasoning-banner="adaptStreamResponse === activeProposal"
              @adopt="onAdoptProposal"
              @discard="onDiscardProposal"
            />
          </Transition>

          <!-- Idle Hint when no capsule selected -->
          <div
            v-if="!activeProposal && !isAdapting && !adaptStreamVisible"
            class="rounded-lg border border-dashed border-tint/[0.09] bg-linear-canvas/40 px-4 py-6 text-center text-xs text-linear-subtle"
          >
            选择上方状态胶囊，预览调整前后课表对比与推理依据。
          </div>
        </div>
      </div>

      <!-- 4. 运动安全声明（NG-07 非医疗诊断边界） -->
      <footer
        class="rounded-lg border border-tint/[0.05] bg-tint/[0.015] px-4 py-2.5 text-[11px] leading-relaxed text-linear-subtle"
      >
        <span class="font-medium text-linear-muted">运动安全提示：</span>
        {{ overview.safety_disclaimer }}
      </footer>
    </template>
  </section>
</template>

<style scoped>
.diff-expand-enter-active,
.diff-expand-leave-active {
  transition: all 0.24s cubic-bezier(0.16, 1, 0.3, 1);
}

.diff-expand-enter-from,
.diff-expand-leave-to {
  opacity: 0;
  transform: translateY(-6px) scale(0.99);
}

@media (prefers-reduced-motion: reduce) {
  .diff-expand-enter-active,
  .diff-expand-leave-active {
    transition: none;
  }

  .diff-expand-enter-from,
  .diff-expand-leave-to {
    opacity: 1;
    transform: none;
  }
}
</style>
