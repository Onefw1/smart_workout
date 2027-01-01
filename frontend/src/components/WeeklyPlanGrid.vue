<script setup lang="ts">
import { getPlanDayStatusBadgeClass } from '@/components/analyticsFormatters'
import {
  MUSCLE_NAME_MAP,
  formatExercisePrescription,
  getPlanStatusLabel,
} from '@/components/dashboardFormatters'
import type { VisionExerciseCode, WeeklyPlanResponse, WorkoutPlanDay } from '@/services/types'
import { getExerciseStrategy } from '@/vision'
import { canStartWorkoutFlow } from '@/vision/workoutFlowMachine'

defineProps<{
  weeklyPlan: WeeklyPlanResponse
}>()

const emit = defineEmits<{
  (e: 'launch-trainer', day: WorkoutPlanDay): void
  (e: 'launch-workout-flow', day: WorkoutPlanDay): void
}>()

const todayDateKey = (() => {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
})()

function isTodayCard(day: WorkoutPlanDay): boolean {
  if (day.status === 'scheduled_today' || day.status === 'adjusted') return true
  return day.status === 'rest' && day.plan_date === todayDateKey
}

function getLaunchExerciseLabel(code: VisionExerciseCode | null): string {
  return code ? getExerciseStrategy(code).shortName : '视觉训练'
}
</script>

<template>
  <article class="linear-card rounded-xl p-4 lg:p-5">
    <div
      class="flex flex-wrap items-center justify-between gap-3 border-b border-tint/[0.06] pb-3.5"
    >
      <div class="flex flex-wrap items-center gap-2">
        <h3 class="text-[15px] font-semibold tracking-[-0.015em] text-linear-ink">
          本周训练课表
        </h3>
        <span class="font-mono text-[11px] text-linear-subtle">
          {{ weeklyPlan.week_start_date }} 至 {{ weeklyPlan.week_end_date }}
        </span>
      </div>
      <RouterLink
        to="/plan"
        class="rounded-md border border-tint/[0.08] bg-tint/[0.03] px-2.5 py-1 text-[11px] font-medium text-linear-muted transition hover:border-linear-accent/45 hover:text-indigo-200"
      >
        重新规划整周 →
      </RouterLink>
    </div>

    <div class="mt-4 grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-7">
      <div
        v-for="day in weeklyPlan.days"
        :key="day.plan_id"
        class="relative flex flex-col justify-between rounded-lg border p-3 transition-colors"
        :class="
          isTodayCard(day)
            ? 'border-linear-accent/55 bg-linear-accent/[0.07] shadow-inset-highlight'
            : 'border-tint/[0.06] bg-linear-panel hover:border-tint/[0.11]'
        "
      >
        <div
          v-if="isTodayCard(day)"
          class="absolute inset-x-3 top-0 h-[2px] rounded-b-full bg-linear-accent-soft"
          aria-hidden="true"
        />

        <div class="space-y-2.5">
          <!-- Day Header -->
          <div class="flex items-start justify-between gap-1.5">
            <div>
              <p class="text-xs font-semibold text-linear-ink">{{ day.day_label }}</p>
              <p class="font-mono text-[10px] text-linear-subtle">{{ day.plan_date.slice(5) }}</p>
            </div>
            <span
              class="shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-medium"
              :class="getPlanDayStatusBadgeClass(day.status)"
            >
              {{ getPlanStatusLabel(day.status) }}
            </span>
          </div>

          <h4 class="text-xs font-medium leading-snug text-linear-ink">{{ day.title }}</h4>

          <!-- Target Muscles -->
          <div v-if="day.target_muscles.length > 0" class="flex flex-wrap gap-1">
            <span
              v-for="muscle in day.target_muscles"
              :key="muscle"
              class="rounded border border-tint/[0.06] bg-tint/[0.03] px-1.5 py-0.5 text-[10px] text-linear-muted"
            >
              {{ MUSCLE_NAME_MAP[muscle] }}
            </span>
          </div>

          <!-- Exercise List -->
          <div
            v-if="day.exercises.length > 0"
            class="space-y-1.5 border-t border-tint/[0.06] pt-2"
          >
            <div
              v-for="ex in day.exercises"
              :key="ex.exercise_code"
              class="rounded-md border border-tint/[0.05] bg-linear-canvas/70 px-2 py-1.5 text-[11px]"
            >
              <div class="flex items-center justify-between gap-1">
                <span class="truncate font-medium text-linear-ink">{{ ex.name }}</span>
                <span
                  v-if="ex.vision_supported"
                  class="shrink-0 rounded border border-linear-accent/40 bg-linear-accent/15 px-1 text-[9px] text-indigo-200"
                >
                  视觉
                </span>
              </div>
              <p class="mt-0.5 font-mono text-[10px] tabular-nums text-linear-subtle">
                {{ formatExercisePrescription(ex) }} · {{ ex.estimated_min }}m
              </p>
            </div>
          </div>
          <p v-else class="border-t border-tint/[0.06] pt-2 text-[11px] text-linear-subtle">
            完全休息，促进肌糖原与神经系统超量恢复。
          </p>
        </div>

        <!-- Footer: Duration + Quick Launch Button -->
        <div class="mt-3 space-y-2 border-t border-tint/[0.06] pt-2.5">
          <div
            class="flex items-center justify-between font-mono text-[10px] tabular-nums text-linear-subtle"
          >
            <span>{{ day.estimated_duration_min }} 分钟</span>
            <span>负荷 {{ day.total_volume_score.toFixed(0) }}</span>
          </div>

          <div v-if="isTodayCard(day)" class="space-y-1.5">
            <button
              v-if="day.can_launch_trainer"
              type="button"
              class="linear-btn-ghost w-full rounded-md px-2.5 py-1.5 text-[11px] font-medium"
              @click="emit('launch-trainer', day)"
            >
              一键开练 ({{ getLaunchExerciseLabel(day.default_vision_exercise) }})
            </button>
            <button
              type="button"
              class="linear-btn-primary w-full rounded-md px-2.5 py-1.5 text-[11px] font-medium disabled:cursor-not-allowed disabled:opacity-45"
              :disabled="!canStartWorkoutFlow(day)"
              :title="!canStartWorkoutFlow(day) ? '当日为休息日或暂无可执行动作' : undefined"
              @click="emit('launch-workout-flow', day)"
            >
              按今日课表连贯开练
            </button>
          </div>
        </div>
      </div>
    </div>
  </article>
</template>
