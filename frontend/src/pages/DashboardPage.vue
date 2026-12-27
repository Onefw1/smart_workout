<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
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
import { useSandboxStore } from '@/stores/sandboxStore'
import { useTrainerStore } from '@/stores/trainerStore'

const router = useRouter()
const sandboxStore = useSandboxStore()
const trainerStore = useTrainerStore()

const overview = ref<DashboardOverviewResponse | null>(null)
const heatmap = ref<FatigueHeatmapResponse | null>(null)
const weeklyPlan = ref<WeeklyPlanResponse | null>(null)
const selectedMuscleKey = ref<MuscleGroupKey>('quads')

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

let dashboardRequestSeq = 0
let adaptRequestSeq = 0

const todayPlanStatusClass = computed(() => {
  const status = overview.value?.today_plan.status
  if (status === 'adjusted') {
    return 'border-athletic-cyan/50 bg-athletic-cyan/15 text-cyan-200'
  }
  if (status === 'completed') {
    return 'border-athletic-emerald/50 bg-athletic-emerald/15 text-emerald-200'
  }
  if (status === 'rest') {
    return 'border-obsidian-700 bg-obsidian-800 text-slate-300'
  }
  return 'border-athletic-sky/45 bg-athletic-sky/15 text-sky-200'
})

async function loadDashboardData(preserveMuscleSelection = false): Promise<void> {
  const seq = ++dashboardRequestSeq
  const personaKey = sandboxStore.activePersonaKey
  isLoadingDashboard.value = true
  loadError.value = null

  try {
    const [overviewRes, heatmapRes, weeklyRes] = await Promise.all([
      getDashboardOverview(personaKey),
      getFatigueHeatmap(personaKey),
      getWeeklyPlan(personaKey).catch(() => null),
    ])

    if (seq !== dashboardRequestSeq) {
      return
    }

    overview.value = overviewRes
    heatmap.value = heatmapRes
    weeklyPlan.value = weeklyRes

    if (!preserveMuscleSelection) {
      selectedMuscleKey.value = selectDefaultMuscleKey(heatmapRes.muscles)
    }
  } catch (err) {
    if (seq !== dashboardRequestSeq) {
      return
    }
    loadError.value =
      err instanceof Error ? err.message : '加载 Dashboard 状态数据失败，请检查后端服务。'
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
  } catch (err) {
    if (seq !== adaptRequestSeq) {
      return
    }
    adaptError.value = err instanceof Error ? err.message : '课表动态重排失败，请稍后重试。'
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

watch(
  [() => sandboxStore.activePersonaKey, () => sandboxStore.revisionTick],
  () => {
    adaptRequestSeq += 1
    isAdapting.value = false
    activeProposal.value = null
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
</script>

<template>
  <section class="mx-auto max-w-[1600px] space-y-6">
    <!-- Error State -->
    <div
      v-if="loadError"
      class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-athletic-crimson/60 bg-athletic-crimson/10 p-5 text-sm text-rose-100"
    >
      <div>
        <p class="font-semibold">无法加载 Dashboard 实时状态</p>
        <p class="mt-1 text-xs text-rose-200/90">{{ loadError }}</p>
      </div>
      <button
        type="button"
        class="rounded-xl border border-athletic-crimson/60 bg-athletic-crimson/20 px-4 py-2 text-xs font-semibold text-white hover:bg-athletic-crimson/30"
        @click="loadDashboardData(false)"
      >
        重新加载
      </button>
    </div>

    <!-- Skeleton Loading State (initial load only) -->
    <div v-else-if="isLoadingDashboard && !overview" class="space-y-6">
      <div class="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div
          v-for="idx in 3"
          :key="idx"
          class="h-40 animate-pulse rounded-2xl border border-obsidian-700 bg-obsidian-850"
        />
      </div>
      <div class="h-[440px] animate-pulse rounded-2xl border border-obsidian-700 bg-obsidian-850" />
    </div>

    <!-- Main Dashboard Content -->
    <template v-else-if="overview && heatmap">
      <!-- 1. 顶部核心指标条 -->
      <ReadinessKpiStrip :overview="overview" :weekly-plan="weeklyPlan" />

      <!-- 2. 近 72 小时交互式人体肌群疲劳热力图（前后双视图） -->
      <MuscleHeatmapSvg
        :muscles="heatmap.muscles"
        :selected-muscle-key="selectedMuscleKey"
        :today-plan="overview.today_plan"
        :calculated-at="heatmap.calculated_at"
        @select="selectedMuscleKey = $event"
      />

      <!-- 3. 今日训练课表 + 快捷状态胶囊与自适应 Diff 视图 -->
      <div class="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <!-- Left: Today Plan Summary Card -->
        <article
          class="flex flex-col justify-between rounded-2xl border border-obsidian-700 bg-obsidian-850 p-5 xl:col-span-5"
        >
          <div class="space-y-4">
            <div class="flex flex-wrap items-start justify-between gap-2 border-b border-obsidian-700 pb-3.5">
              <div>
                <p class="text-xs font-mono uppercase tracking-[0.16em] text-slate-400">
                  Today's Workout Plan · {{ overview.today_plan.plan_date }}
                </p>
                <h2 class="mt-1 text-base font-semibold text-slate-50">
                  {{ overview.today_plan.title }}
                </h2>
              </div>
              <span
                class="rounded-full border px-2.5 py-0.5 text-[11px] font-semibold"
                :class="todayPlanStatusClass"
              >
                {{ getPlanStatusLabel(overview.today_plan.status) }}
              </span>
            </div>

            <div class="grid grid-cols-3 gap-2.5 text-center">
              <div class="rounded-xl border border-obsidian-700/80 bg-obsidian-900 p-2.5">
                <p class="text-[11px] text-slate-400">预计耗时</p>
                <p class="mt-0.5 font-mono text-base font-bold text-slate-100">
                  {{ overview.today_plan.estimated_duration_min }}m
                </p>
              </div>
              <div class="rounded-xl border border-obsidian-700/80 bg-obsidian-900 p-2.5">
                <p class="text-[11px] text-slate-400">今日容量</p>
                <p class="mt-0.5 font-mono text-base font-bold text-athletic-sky">
                  {{ overview.today_plan.total_volume_score.toFixed(1) }}
                </p>
              </div>
              <div class="rounded-xl border border-obsidian-700/80 bg-obsidian-900 p-2.5">
                <p class="text-[11px] text-slate-400">动作数量</p>
                <p class="mt-0.5 font-mono text-base font-bold text-emerald-300">
                  {{ overview.today_plan.exercises.length }} 项
                </p>
              </div>
            </div>

            <!-- Exercises List -->
            <div class="space-y-2">
              <div
                v-for="ex in overview.today_plan.exercises"
                :key="ex.exercise_code"
                class="flex items-center justify-between gap-3 rounded-xl border border-obsidian-700/80 bg-obsidian-900/90 px-3.5 py-2.5"
              >
                <div class="min-w-0">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <span class="text-sm font-medium text-slate-100">{{ ex.name }}</span>
                    <span
                      v-if="ex.vision_supported"
                      class="rounded bg-athletic-cyan/20 px-1.5 py-0.5 text-[10px] font-medium text-cyan-200"
                    >
                      视觉纠偏
                    </span>
                    <span
                      v-if="ex.knee_load === 'high'"
                      class="rounded bg-athletic-amber/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-200"
                    >
                      高膝压
                    </span>
                  </div>
                  <p class="mt-0.5 text-[11px] text-slate-400">
                    主肌群：{{ ex.primary_muscles.map((m) => MUSCLE_NAME_MAP[m]).join('、') }}
                  </p>
                </div>

                <div class="shrink-0 text-right font-mono">
                  <p class="text-xs font-semibold text-slate-100">
                    {{ formatExercisePrescription(ex) }}
                  </p>
                  <p class="text-[11px] text-slate-400">{{ ex.estimated_min }} 分钟</p>
                </div>
              </div>
            </div>
          </div>

          <div class="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-obsidian-700 pt-3.5">
            <span class="text-[11px] text-slate-400">
              {{
                overview.today_plan.can_launch_trainer
                  ? '今日包含支持端侧 MediaPipe 纠偏的动作'
                  : '当前课表以低负荷恢复/无视觉动作组成'
              }}
            </span>
            <button
              v-if="overview.today_plan.can_launch_trainer"
              type="button"
              class="rounded-xl border border-athletic-emerald/55 bg-athletic-emerald/20 px-4 py-2 text-xs font-semibold text-emerald-100 transition-colors hover:bg-athletic-emerald/30"
              @click="onLaunchTrainer"
            >
              前往 AI Trainer 实时纠偏
            </button>
          </div>
        </article>

        <!-- Right: State Capsules + Expandable Diff Card -->
        <div class="space-y-4 rounded-2xl border border-obsidian-700 bg-obsidian-850 p-5 xl:col-span-7">
          <StateCapsuleSelector
            :selected-constraints="selectedConstraints"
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
            class="rounded-xl border border-athletic-emerald/45 bg-athletic-emerald/10 px-4 py-2.5 text-xs text-emerald-200"
          >
            {{ actionFeedback }}
          </div>

          <div
            v-if="adaptError"
            class="rounded-xl border border-athletic-crimson/55 bg-athletic-crimson/10 px-4 py-2.5 text-xs text-rose-200"
          >
            {{ adaptError }}
          </div>

          <!-- Adapting Loading State -->
          <div
            v-if="isAdapting"
            class="flex items-center gap-3 rounded-2xl border border-athletic-cyan/40 bg-obsidian-900/90 px-5 py-6 text-xs text-cyan-100"
          >
            <span
              class="h-4 w-4 animate-spin rounded-full border-2 border-athletic-cyan border-t-transparent"
            />
            <div>
              <p class="font-semibold">正在结合 72h 肌群疲劳分布与安全护栏实时重排课表...</p>
              <p class="mt-0.5 text-slate-400">
                上游大模型硬超时 ≤ 3.0s，异常时将自动切换确定性规则引擎无感兜底。
              </p>
            </div>
          </div>

          <!-- Smoothly Expandable Diff Comparison Card -->
          <Transition name="diff-expand">
            <PlanDiffCard
              v-if="activeProposal && !isAdapting"
              :proposal="activeProposal"
              :is-adopting="isAdopting"
              :is-discarding="isDiscarding"
              @adopt="onAdoptProposal"
              @discard="onDiscardProposal"
            />
          </Transition>

          <!-- Idle Hint when no capsule selected -->
          <div
            v-if="!activeProposal && !isAdapting"
            class="rounded-2xl border border-dashed border-obsidian-700 bg-obsidian-900/50 px-5 py-6 text-center text-xs text-slate-400"
          >
            点击上方任意状态胶囊（可多选组合），实时预览「原计划 vs 调整后」结构化 Diff 对比卡片与推理依据标签。
          </div>
        </div>
      </div>

      <!-- 4. 运动安全声明（NG-07 非医疗诊断边界） -->
      <footer
        class="rounded-xl border border-obsidian-700/70 bg-obsidian-900/60 px-4 py-3 text-[11px] leading-relaxed text-slate-400"
      >
        <span class="font-semibold text-slate-300">运动安全提示：</span>
        {{ overview.safety_disclaimer }}
      </footer>
    </template>
  </section>
</template>

<style scoped>
.diff-expand-enter-active,
.diff-expand-leave-active {
  transition: all 0.28s cubic-bezier(0.16, 1, 0.3, 1);
}

.diff-expand-enter-from,
.diff-expand-leave-to {
  opacity: 0;
  transform: translateY(-8px) scale(0.99);
}
</style>
