<script setup lang="ts">
import { computed } from 'vue'
import InfoTip from '@/components/InfoTip.vue'
import { formatExercisePrescription, getPlanStatusLabel } from '@/components/dashboardFormatters'
import type { WorkoutPlanDay } from '@/services/types'
import { canStartWorkoutFlow } from '@/vision/workoutFlowMachine'

const props = defineProps<{
  plan: WorkoutPlanDay | null
  isLoading: boolean
  errorMessage: string | null
  isStarting?: boolean
}>()

const emit = defineEmits<{
  start: []
  retry: []
}>()

const canStart = computed(() => canStartWorkoutFlow(props.plan))
const startDisabled = computed(() => !canStart.value || props.isLoading || Boolean(props.isStarting))

const statusBadgeClass = computed(() => {
  const status = props.plan?.status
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
</script>

<template>
  <section
    class="linear-card stagger-card rounded-xl px-4 py-3.5"
    :style="{ '--stagger-index': 0 }"
    aria-label="今日课表快捷入口"
  >
    <div v-if="isLoading && !plan" class="flex items-center gap-2 text-xs text-linear-muted">
      <span
        class="h-3 w-3 animate-spin rounded-full border border-current border-t-transparent"
        aria-hidden="true"
      />
      <span>正在读取今日课表…</span>
    </div>

    <div
      v-else-if="errorMessage && !plan"
      class="flex flex-wrap items-center justify-between gap-2 text-xs text-linear-muted"
    >
      <span>今日课表读取失败：{{ errorMessage }}</span>
      <button
        type="button"
        class="linear-btn-ghost rounded-lg px-3 py-1.5 text-xs font-medium"
        @click="emit('retry')"
      >
        重新加载今日课表
      </button>
    </div>

    <template v-else-if="plan">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="min-w-0 space-y-2">
          <div class="flex flex-wrap items-center gap-2">
            <h2 class="text-[13px] font-semibold text-linear-ink">今日课表</h2>
            <span class="text-[13px] font-medium text-linear-ink">{{ plan.title }}</span>
            <span
              class="rounded-md border px-2 py-0.5 text-[11px] font-medium"
              :class="statusBadgeClass"
            >
              {{ getPlanStatusLabel(plan.status) }}
            </span>
            <InfoTip
              text="按今日课表动作顺序与组数串行开练：视觉动作自动启动端侧纠偏，辅助动作切换计时引导卡，每组结束后根据力竭拐点、RPE 与质量分自适应安排组间休息。"
              label="查看课表连贯开练说明"
            />
          </div>

          <div class="flex flex-wrap items-center gap-1.5 text-[11px] text-linear-muted">
            <span class="font-mono tabular-nums">{{ plan.exercises.length }} 个动作</span>
            <span aria-hidden="true">·</span>
            <span class="font-mono tabular-nums">{{ plan.estimated_duration_min }} 分钟</span>
            <template v-if="plan.exercises.length > 0">
              <span aria-hidden="true">·</span>
              <span
                v-for="ex in plan.exercises"
                :key="ex.exercise_code"
                class="rounded-md border px-1.5 py-0.5"
                :class="
                  ex.vision_supported
                    ? 'border-linear-accent/35 bg-linear-accent/[0.08] text-indigo-200'
                    : 'border-tint/[0.08] bg-tint/[0.03] text-linear-muted'
                "
              >
                {{ ex.name }} {{ formatExercisePrescription(ex) }}
              </span>
            </template>
          </div>
        </div>

        <button
          type="button"
          class="linear-btn-primary shrink-0 rounded-lg px-3.5 py-1.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-45"
          :disabled="startDisabled"
          :title="!canStart ? '今日为休息日或暂无可执行动作' : undefined"
          @click="emit('start')"
        >
          {{ isStarting ? '正在进入连贯训练…' : '按今日课表连贯开练' }}
        </button>
      </div>

      <p v-if="!canStart" class="mt-2 text-[11px] text-linear-subtle">
        今日为休息日或暂无可执行动作，可在下方自由选择单个动作开练。
      </p>
    </template>
  </section>
</template>
