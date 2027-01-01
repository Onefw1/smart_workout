<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import InfoTip from '@/components/InfoTip.vue'
import { VoiceCoachSpeaker } from '@/vision/speechSpeaker'
import type { AdaptiveRestPlan, WorkoutFlowRecord, WorkoutFlowStep } from '@/vision/workoutFlowMachine'

const props = defineProps<{
  restPlan: AdaptiveRestPlan
  previousRecord: WorkoutFlowRecord | null
  nextStep: WorkoutFlowStep | null
  nextTargetReps: number | null
  reductionApplied: boolean
  voiceMuted: boolean
}>()

const emit = defineEmits<{
  complete: []
  'apply-reduction': [reps: number]
}>()

const REST_RULE_TIP =
  '基准组间休息 60 秒：检出力竭拐点 +30 秒，RPE ≥ 9 +20 秒，单组质量分 < 75 +15 秒，全程高分稳定（≥ 90 分且无力竭拐点、RPE ≤ 6）-15 秒，最终钳位在 30–120 秒；触发拐点或高 RPE 时，下一组同动作建议按 85% 减量且不低于 4 次。'

const initialSec = Math.max(1, Math.round(props.restPlan.restSec))
const remainingSec = ref(initialSec)
const totalSec = ref(initialSec)
const finished = ref(false)

const speaker = new VoiceCoachSpeaker()
let timerId: ReturnType<typeof setInterval> | null = null

const formattedClock = computed(() => {
  const safe = Math.max(0, remainingSec.value)
  const mins = Math.floor(safe / 60)
  const secs = safe % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
})

const progressPercent = computed(() => {
  if (totalSec.value <= 0) return 0
  return Math.max(0, Math.min(100, (remainingSec.value / totalSec.value) * 100))
})

const previousScoreText = computed(() => {
  const score = props.previousRecord?.qualityScore ?? null
  return score === null ? '--' : score.toFixed(1)
})

const previousInflectionText = computed(() => {
  const record = props.previousRecord
  if (!record) return '--'
  if (!record.visionSupported) return '辅助动作不适用'
  if (!record.hasInflection) return '未出现'
  const rep = record.inflectionRepIndex
  return rep !== null ? `已出现（第 ${rep} 次）` : '已出现'
})

const reasonTags = computed(() =>
  props.restPlan.reasonTags.length > 0
    ? props.restPlan.reasonTags
    : ['按基准休息时长，无额外调整'],
)

const deltaLabel = computed(() => {
  const delta = props.restPlan.deltaSec
  if (delta > 0) return `+${delta} 秒`
  if (delta < 0) return `${delta} 秒`
  return '基准'
})

const suggestedNextReps = computed(() => props.restPlan.suggestedNextReps)

const canAdoptReduction = computed(() => {
  const suggested = suggestedNextReps.value
  const target = props.nextTargetReps
  if (suggested === null || target === null) return false
  if (props.reductionApplied) return false
  return suggested < target
})

const adoptButtonLabel = computed(() => {
  const suggested = suggestedNextReps.value
  if (suggested === null) return ''
  if (props.reductionApplied) return `已采纳下组减量（${suggested} 次）`
  const target = props.nextTargetReps ?? suggested
  return `采纳下组减量（${target} 次 → ${suggested} 次）`
})

const nextStepSummary = computed(() => {
  const step = props.nextStep
  if (!step) return '本节课全部组次已完成'
  const target = props.nextTargetReps ?? step.targetReps
  return `${step.exerciseName} · 第 ${step.setNumber}/${step.totalSets} 组 · 目标 ${target} 次`
})

function clearTimer(): void {
  if (timerId !== null) {
    clearInterval(timerId)
    timerId = null
  }
}

function finishRest(): void {
  if (finished.value) return
  finished.value = true
  clearTimer()
  emit('complete')
}

function tick(): void {
  if (remainingSec.value <= 0) {
    finishRest()
    return
  }
  remainingSec.value -= 1
  if (remainingSec.value === 3) {
    speaker.notify('flow-rest-last3', '还有 3 秒，准备开始下一组', Date.now())
  }
  if (remainingSec.value <= 0) {
    finishRest()
  }
}

function extendRest(): void {
  if (finished.value) return
  remainingSec.value += 15
  totalSec.value += 15
}

function skipRest(): void {
  remainingSec.value = 0
  finishRest()
}

function applyReduction(): void {
  const suggested = suggestedNextReps.value
  if (suggested === null || !canAdoptReduction.value) return
  emit('apply-reduction', suggested)
}

watch(
  () => props.voiceMuted,
  (muted) => {
    speaker.setMuted(muted)
  },
)

speaker.setMuted(props.voiceMuted)

onMounted(() => {
  speaker.notify('flow-rest-start', `进入组间休息，共 ${initialSec} 秒，调整呼吸`, Date.now())
  timerId = setInterval(tick, 1000)
})

onBeforeUnmount(() => {
  clearTimer()
  speaker.reset()
})
</script>

<template>
  <section
    class="linear-card stagger-card flex flex-col gap-4 rounded-xl p-5"
    :style="{ '--stagger-index': 1 }"
    aria-label="组间休息倒计时"
    aria-live="polite"
  >
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="flex flex-wrap items-center gap-2">
        <h2 class="text-[15px] font-semibold tracking-[-0.015em] text-linear-ink">
          组间自适应休息
        </h2>
        <span
          class="rounded-md border border-athletic-amber/40 bg-athletic-amber/[0.1] px-2 py-0.5 text-[11px] font-medium text-amber-200"
        >
          动态休息 {{ restPlan.restSec }} 秒
        </span>
        <InfoTip :text="REST_RULE_TIP" label="查看自适应组间休息规则说明" />
      </div>
      <span class="font-mono text-xs tabular-nums text-linear-muted">
        较基准 {{ deltaLabel }}
      </span>
    </div>

    <div class="grid grid-cols-1 gap-4 lg:grid-cols-12">
      <!-- Countdown main panel -->
      <div
        class="flex flex-col items-center justify-center gap-3 rounded-xl border border-tint/[0.08] bg-linear-panel px-4 py-6 lg:col-span-5"
      >
        <p class="text-xs text-linear-subtle">休息倒计时</p>
        <p
          class="font-mono text-6xl font-semibold leading-none tabular-nums text-linear-ink"
          data-testid="rest-countdown"
        >
          {{ formattedClock }}
        </p>
        <div class="h-1.5 w-full max-w-[220px] overflow-hidden rounded-full bg-tint/[0.08]">
          <div
            class="h-full rounded-full bg-linear-accent-soft transition-all duration-300"
            :style="{ width: `${progressPercent}%` }"
          />
        </div>
        <div class="flex flex-wrap items-center justify-center gap-2 pt-1">
          <button
            type="button"
            class="linear-btn-ghost rounded-lg px-3 py-1.5 text-xs font-medium"
            :disabled="finished"
            @click="extendRest"
          >
            +15 秒
          </button>
          <button
            type="button"
            class="linear-btn-primary rounded-lg px-3 py-1.5 text-xs font-medium"
            :disabled="finished"
            @click="skipRest"
          >
            跳过休息立即开练
          </button>
        </div>
        <p v-if="finished" class="text-[11px] text-emerald-300">休息结束，正在切换到下一组…</p>
      </div>

      <!-- Previous set + rationale + next preview -->
      <div class="space-y-3 lg:col-span-7">
        <div class="rounded-xl border border-tint/[0.07] bg-linear-panel p-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <p class="text-xs font-medium text-linear-ink">
              上一组复盘
              <span v-if="previousRecord" class="ml-1 font-normal text-linear-subtle">
                {{ previousRecord.exerciseName }} · 第 {{ previousRecord.setNumber }}/{{
                  previousRecord.totalSets
                }}
                组
              </span>
            </p>
            <span class="font-mono text-[11px] tabular-nums text-linear-subtle">
              有效 {{ previousRecord?.actualReps ?? 0 }} 次
            </span>
          </div>

          <div class="mt-3 grid grid-cols-2 gap-2.5">
            <div class="linear-subcard rounded-lg px-3 py-2.5">
              <p class="text-[11px] text-linear-subtle">综合分</p>
              <p class="mt-0.5 font-mono text-2xl font-semibold tabular-nums text-linear-ink">
                {{ previousScoreText }}
              </p>
            </div>
            <div class="linear-subcard rounded-lg px-3 py-2.5">
              <p class="text-[11px] text-linear-subtle">力竭拐点</p>
              <p
                class="mt-1 text-sm font-medium"
                :class="
                  previousRecord?.hasInflection
                    ? 'text-rose-300'
                    : previousRecord?.visionSupported
                      ? 'text-emerald-300'
                      : 'text-linear-muted'
                "
              >
                {{ previousInflectionText }}
              </p>
            </div>
          </div>
        </div>

        <!-- Adaptive rationale tags -->
        <div class="rounded-xl border border-tint/[0.07] bg-linear-panel p-4">
          <div class="flex flex-wrap items-center gap-1.5">
            <p class="text-xs font-medium text-linear-ink">自适应推理</p>
            <InfoTip :text="REST_RULE_TIP" label="查看自适应组间休息规则说明" />
          </div>
          <div class="mt-2.5 flex flex-wrap gap-1.5">
            <span
              v-for="tag in reasonTags"
              :key="tag"
              class="rounded-md border border-linear-accent/35 bg-linear-accent/[0.1] px-2 py-1 text-[11px] font-medium text-indigo-200"
            >
              {{ tag }}
            </span>
          </div>
          <p v-if="restPlan.reductionNote" class="mt-2.5 text-[11px] leading-relaxed text-amber-200">
            {{ restPlan.reductionNote }}
          </p>
        </div>

        <!-- Next set preview + reduction adopt -->
        <div class="rounded-xl border border-tint/[0.07] bg-linear-panel p-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <p class="text-xs font-medium text-linear-ink">下一组预告</p>
            <span
              v-if="nextStep"
              class="rounded-md border px-2 py-0.5 text-[11px] font-medium"
              :class="
                nextStep.visionSupported
                  ? 'border-athletic-emerald/35 bg-athletic-emerald/[0.08] text-emerald-200'
                  : 'border-athletic-amber/35 bg-athletic-amber/[0.08] text-amber-200'
              "
            >
              {{ nextStep.visionSupported ? '视觉纠偏组' : '辅助动作组' }}
            </span>
          </div>
          <p class="mt-1.5 text-sm font-medium text-linear-ink">{{ nextStepSummary }}</p>
          <div v-if="suggestedNextReps !== null" class="mt-3">
            <button
              type="button"
              class="rounded-lg px-3 py-1.5 text-xs font-medium"
              :class="
                reductionApplied
                  ? 'border border-athletic-emerald/40 bg-athletic-emerald/[0.1] text-emerald-200'
                  : 'linear-btn-primary'
              "
              :disabled="!canAdoptReduction"
              @click="applyReduction"
            >
              {{ adoptButtonLabel }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>
