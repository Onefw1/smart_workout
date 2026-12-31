<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import UserProfileCard from '@/components/UserProfileCard.vue'
import WeeklyPlanGenerator from '@/components/WeeklyPlanGenerator.vue'
import { formatBmiValue } from '@/components/profileFormatters'
import type {
  UserProfileResponse,
  WeeklyPlanProposalAdoptResponse,
} from '@/services/types'
import { useProfileStore } from '@/stores/profileStore'
import { useSandboxStore } from '@/stores/sandboxStore'

const profileStore = useProfileStore()
const sandboxStore = useSandboxStore()

const pageFeedback = ref<string | null>(null)
const feedbackKind = ref<'profile_saved' | 'plan_adopted' | 'plan_discarded' | null>(null)
const profileDirty = ref(false)

const activeProfile = computed<UserProfileResponse | null>(
  () => profileStore.profileByPersona[sandboxStore.activePersonaKey] ?? null,
)

async function loadProfile(): Promise<void> {
  await profileStore.fetchProfile(sandboxStore.activePersonaKey)
}

function onProfileDirtyChange(dirty: boolean): void {
  profileDirty.value = dirty
}

function onProfileSaved(updated: UserProfileResponse): void {
  profileStore.applyProfile(updated)
  profileDirty.value = false
  feedbackKind.value = 'profile_saved'
  pageFeedback.value =
    `画像已保存 · 顶栏角色头像已同步 · BMI ${formatBmiValue(updated.bmi)}（${updated.bmi_category}）· ` +
    `长期保护约束 ${updated.derived_constraints.length} 项已在微调与周计划中生效`
}

function onPlanAdopted(response: WeeklyPlanProposalAdoptResponse): void {
  feedbackKind.value = 'plan_adopted'
  pageFeedback.value =
    `已采纳整周计划草案 #${response.proposal_id}：更新 ${response.updated_days_count} 天，` +
    `保留已完成历史天 ${response.preserved_completed_days} 天，审计记录 #${response.audit_revision_id} 已写入，` +
    '状态总览与周期趋势已同步。'
  // Notify other pages (Dashboard / 周期趋势) to reload their plan context.
  sandboxStore.revisionTick += 1
}

function onPlanDiscarded(): void {
  feedbackKind.value = 'plan_discarded'
  pageFeedback.value = '已放弃整周计划草案，原周课表与审计日志保持零变更。'
}

watch(
  [() => sandboxStore.activePersonaKey, () => sandboxStore.resetTick],
  () => {
    pageFeedback.value = null
    feedbackKind.value = null
    profileDirty.value = false
    void loadProfile()
  },
)

onMounted(() => {
  void loadProfile()
})
</script>

<template>
  <section class="mx-auto max-w-[1480px] space-y-5">
    <!-- Page Header -->
    <header
      class="linear-card stagger-card flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3.5"
      :style="{ '--stagger-index': 0 }"
    >
      <h2 class="text-[15px] font-semibold tracking-[-0.015em] text-linear-ink">
        个人画像与周计划
      </h2>
      <div class="flex flex-wrap items-center gap-2">
        <span
          v-if="activeProfile"
          class="rounded-md border border-tint/[0.08] bg-tint/[0.03] px-2.5 py-1 font-mono text-[11px] text-linear-muted"
        >
          BMI {{ formatBmiValue(activeProfile.bmi) }} · {{ activeProfile.bmi_category }}
        </span>
        <span
          v-if="activeProfile"
          class="rounded-md border px-2.5 py-1 font-mono text-[11px]"
          :class="
            activeProfile.search_provider_configured
              ? 'border-athletic-emerald/35 bg-athletic-emerald/[0.08] text-emerald-200'
              : 'border-tint/[0.08] bg-tint/[0.03] text-linear-muted'
          "
        >
          {{ activeProfile.search_provider_configured ? '在线搜索已配置' : '在线搜索未配置 · 兜底可用' }}
        </span>
      </div>
    </header>

    <!-- Global page feedback -->
    <div
      v-if="pageFeedback"
      class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-athletic-emerald/30 bg-athletic-emerald/[0.07] px-4 py-2.5 text-xs text-emerald-100"
    >
      <div class="flex min-w-0 flex-1 items-center gap-2">
        <span class="h-1.5 w-1.5 shrink-0 rounded-full bg-athletic-emerald" />
        <span>{{ pageFeedback }}</span>
      </div>
      <div
        v-if="feedbackKind === 'plan_adopted'"
        class="flex flex-wrap items-center gap-2"
        data-testid="plan-adopted-next-links"
      >
        <RouterLink
          to="/"
          class="rounded-md border border-athletic-emerald/40 bg-athletic-emerald/15 px-2.5 py-1 text-[11px] font-medium text-emerald-100 transition hover:bg-athletic-emerald/25"
        >
          前往状态总览查看今日课表
        </RouterLink>
        <RouterLink
          to="/analytics"
          class="rounded-md border border-tint/[0.12] bg-tint/[0.04] px-2.5 py-1 text-[11px] font-medium text-linear-ink transition hover:border-tint/[0.2] hover:bg-tint/[0.08]"
        >
          前往周期趋势查看周课表与审计
        </RouterLink>
      </div>
    </div>

    <!-- Error State -->
    <div
      v-if="profileStore.errorMessage && !activeProfile"
      class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-athletic-crimson/35 bg-athletic-crimson/[0.08] p-4 text-xs text-rose-100"
    >
      <span>{{ profileStore.errorMessage }}</span>
      <button
        type="button"
        class="rounded-md border border-athletic-crimson/45 bg-athletic-crimson/20 px-3 py-1 font-medium text-rose-100"
        @click="loadProfile"
      >
        重新加载
      </button>
    </div>

    <!-- Loading Skeleton (mirrors UserProfileCard and WeeklyPlanGenerator) -->
    <div
      v-else-if="profileStore.isLoading && !activeProfile"
      class="space-y-5"
      role="status"
      aria-label="个人画像数据加载中"
      aria-busy="true"
    >
      <div class="space-y-5" aria-hidden="true">
        <!-- UserProfileCard skeleton -->
        <div class="overflow-hidden rounded-xl border border-tint/[0.07] bg-linear-surface">
          <div
            class="flex flex-wrap items-center justify-between gap-3 border-b border-tint/[0.06] bg-linear-canvas/60 px-4 py-3.5 lg:px-5"
          >
            <div class="skeleton-block h-4 w-40" />
            <div class="skeleton-block h-5 w-24 rounded-md" />
          </div>

          <div class="space-y-5 p-4 lg:p-5">
            <div class="linear-subcard rounded-xl p-4">
              <div class="skeleton-block h-3.5 w-20" />
              <div class="mt-3.5 grid grid-cols-1 gap-4 lg:grid-cols-[auto_1fr]">
                <div class="flex items-center gap-4">
                  <div class="skeleton-block h-20 w-20 shrink-0 rounded-2xl" />
                  <div class="space-y-2">
                    <div class="skeleton-block h-3.5 w-24" />
                    <div class="skeleton-block h-3 w-28" />
                    <div class="skeleton-block h-6 w-24 rounded-md" />
                  </div>
                </div>
                <div class="grid grid-cols-3 gap-2 sm:grid-cols-6">
                  <div v-for="preset in 6" :key="preset" class="skeleton-block h-[70px] rounded-lg" />
                </div>
              </div>
            </div>

            <div class="grid grid-cols-1 gap-4 xl:grid-cols-2">
              <div class="linear-subcard space-y-4 rounded-xl p-4">
                <div class="flex items-center justify-between gap-2">
                  <div class="skeleton-block h-3.5 w-32" />
                  <div class="skeleton-block h-3 w-24" />
                </div>
                <div v-for="field in 5" :key="field" class="space-y-1.5">
                  <div class="skeleton-block h-3 w-16" />
                  <div class="skeleton-block h-9 w-full rounded-lg" />
                </div>
              </div>

              <div class="linear-subcard space-y-4 rounded-xl p-4">
                <div class="flex items-center justify-between gap-2">
                  <div class="skeleton-block h-3.5 w-32" />
                </div>
                <div v-for="field in 3" :key="field" class="space-y-1.5">
                  <div class="skeleton-block h-3 w-20" />
                  <div class="skeleton-block h-9 w-full rounded-lg" />
                </div>
                <div class="space-y-2">
                  <div class="skeleton-block h-3 w-24" />
                  <div class="flex flex-wrap gap-2">
                    <div v-for="tag in 6" :key="tag" class="skeleton-block h-7 w-16 rounded-md" />
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div
            class="flex flex-wrap items-center justify-between gap-3 border-t border-tint/[0.06] bg-linear-canvas/70 px-4 py-3 lg:px-5"
          >
            <div class="skeleton-block h-3 w-56 max-w-full" />
            <div class="flex items-center gap-2">
              <div class="skeleton-block h-8 w-20 rounded-lg" />
              <div class="skeleton-block h-8 w-24 rounded-lg" />
            </div>
          </div>
        </div>

        <!-- WeeklyPlanGenerator skeleton -->
        <div class="overflow-hidden rounded-xl border border-tint/[0.07] bg-linear-surface">
          <div
            class="flex flex-wrap items-center justify-between gap-3 border-b border-tint/[0.06] bg-linear-canvas/60 px-4 py-3.5 lg:px-5"
          >
            <div class="skeleton-block h-4 w-64 max-w-full" />
          </div>
          <div class="space-y-4 p-4 lg:p-5">
            <div class="linear-subcard space-y-4 rounded-xl p-4">
              <div class="flex flex-wrap items-center justify-between gap-3">
                <div class="skeleton-block h-8 w-36 rounded-lg" />
                <div class="skeleton-block h-3 w-40" />
              </div>
              <div class="space-y-2 rounded-lg border border-tint/[0.06] p-3">
                <div class="skeleton-block h-3 w-32" />
                <div class="skeleton-block h-3 w-64 max-w-full" />
              </div>
              <div class="space-y-1.5">
                <div class="skeleton-block h-3 w-48 max-w-full" />
                <div class="skeleton-block h-9 w-full rounded-lg" />
              </div>
              <div class="grid grid-cols-1 gap-3 lg:grid-cols-2">
                <div class="space-y-2">
                  <div class="skeleton-block h-3 w-52 max-w-full" />
                  <div class="skeleton-block h-9 w-full rounded-lg" />
                  <div class="skeleton-block h-9 w-full rounded-lg" />
                  <div class="skeleton-block h-9 w-full rounded-lg" />
                </div>
                <div class="space-y-1.5">
                  <div class="skeleton-block h-3 w-44 max-w-full" />
                  <div class="skeleton-block h-[156px] w-full rounded-lg" />
                </div>
              </div>
              <div
                class="flex flex-wrap items-center justify-between gap-3 border-t border-tint/[0.06] pt-3"
              >
                <div class="skeleton-block h-3 w-40" />
                <div class="skeleton-block h-9 w-36 rounded-lg" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <template v-else-if="activeProfile">
      <!-- Upstream: profile & avatar archive -->
      <UserProfileCard
        :key="`profile-${sandboxStore.activePersonaKey}-${sandboxStore.resetTick}`"
        class="stagger-card"
        :style="{ '--stagger-index': 1 }"
        :persona-key="sandboxStore.activePersonaKey"
        :profile="activeProfile"
        @saved="onProfileSaved"
        @dirty-change="onProfileDirtyChange"
      />

      <!-- Downstream: XHS guide extraction + 7-day plan generation -->
      <WeeklyPlanGenerator
        :key="`generator-${sandboxStore.activePersonaKey}-${sandboxStore.resetTick}`"
        data-tour="weekly-plan-generator"
        class="stagger-card"
        :style="{ '--stagger-index': 2 }"
        :persona-key="sandboxStore.activePersonaKey"
        :profile="activeProfile"
        :profile-dirty="profileDirty"
        @adopted="onPlanAdopted"
        @discarded="onPlanDiscarded"
      />
    </template>

    <!-- Fallback empty state -->
    <div
      v-else
      class="linear-card flex flex-wrap items-center justify-between gap-3 rounded-xl p-5 text-xs text-linear-muted"
    >
      <span>暂未加载到当前角色的个人画像数据，请确认后端服务已启动。</span>
      <button
        type="button"
        class="linear-btn-ghost rounded-md px-3 py-1.5 text-xs font-medium"
        @click="loadProfile"
      >
        重新加载画像
      </button>
    </div>
  </section>
</template>
