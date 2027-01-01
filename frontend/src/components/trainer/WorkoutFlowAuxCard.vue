<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { WorkoutFlowStep } from '@/vision/workoutFlowMachine'

const props = defineProps<{
  step: WorkoutFlowStep
  targetReps: number
}>()

const emit = defineEmits<{
  complete: []
  skip: []
}>()

interface AuxGuide {
  points: string[]
}

const AUX_GUIDES: Readonly<Record<string, AuxGuide>> = {
  plank: {
    points: [
      '双肘位于肩正下方，前臂贴地稳定支撑。',
      '收紧腹部与臀部，保持肩、髋、踝呈一条直线。',
      '保持均匀呼吸，避免塌腰或翘臀代偿。',
    ],
  },
  band_row: {
    points: [
      '双脚踩稳弹力带，挺胸沉肩，不要耸肩。',
      '肩胛骨向后向下夹紧，肘部贴近躯干向后拉。',
      '缓慢回放，保持躯干稳定，避免后仰借力。',
    ],
  },
  bird_dog: {
    points: [
      '四点跪姿，手腕位于肩正下方、膝盖位于髋正下方。',
      '对侧手脚缓慢伸展至与躯干平行，骨盆保持水平不翻转。',
      '收紧核心停留 1–2 秒后缓慢收回，再换另一侧。',
    ],
  },
  wall_pushup: {
    points: [
      '双手略宽于肩撑墙，身体从头到脚保持一条直线。',
      '屈肘让胸口靠近墙面，肘部与躯干约呈 45°。',
      '推回起始位时呼气，全程收紧核心。',
    ],
  },
  calf_raise: {
    points: [
      '双脚与髋同宽站立，缓慢踮起脚尖至最高点。',
      '顶峰停留约 1 秒，感受小腿肌群收缩。',
      '控制下放速度，避免弹震借力。',
    ],
  },
  dynamic_stretch: {
    points: [
      '动作缓慢流畅，在无痛范围内逐步加大活动幅度。',
      '配合均匀呼吸，不憋气、不做弹震式拉伸。',
      '兼顾髋部、大腿前后侧与肩背，保持身体放松。',
    ],
  },
}

const DEFAULT_GUIDE: AuxGuide = {
  points: [
    '保持核心稳定与均匀呼吸，按自身状态控制节奏。',
    '动作全程缓慢可控，出现不适立即停止。',
    '避免借力与代偿，完成本组后进入组间休息。',
  ],
}

const guide = computed(() => AUX_GUIDES[props.step.exerciseCode] ?? DEFAULT_GUIDE)

const initialSec = computed(() => {
  const duration = Math.round(props.step.durationSec)
  return duration > 0 ? Math.min(600, duration) : 45
})

const remainingSec = ref(initialSec.value)
let timerId: ReturnType<typeof setInterval> | null = null

const formattedClock = computed(() => {
  const safe = Math.max(0, remainingSec.value)
  const mins = Math.floor(safe / 60)
  const secs = safe % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
})

const timerDone = computed(() => remainingSec.value <= 0)

function clearTimer(): void {
  if (timerId !== null) {
    clearInterval(timerId)
    timerId = null
  }
}

function handleComplete(): void {
  emit('complete')
}

function handleSkip(): void {
  emit('skip')
}

onMounted(() => {
  timerId = setInterval(() => {
    if (remainingSec.value <= 0) {
      clearTimer()
      return
    }
    remainingSec.value -= 1
    if (remainingSec.value <= 0) {
      clearTimer()
    }
  }, 1000)
})

onBeforeUnmount(() => {
  clearTimer()
})
</script>

<template>
  <section
    class="linear-card stagger-card flex flex-col gap-4 rounded-xl p-5"
    :style="{ '--stagger-index': 1 }"
    aria-label="辅助动作引导卡"
  >
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="flex flex-wrap items-center gap-2">
        <h2 class="text-[15px] font-semibold tracking-[-0.015em] text-linear-ink">
          {{ step.exerciseName }}
        </h2>
        <span
          class="rounded-md border border-athletic-amber/40 bg-athletic-amber/[0.1] px-2 py-0.5 text-[11px] font-medium text-amber-200"
        >
          辅助动作 · 计时完成
        </span>
      </div>
      <span class="font-mono text-xs tabular-nums text-linear-muted">
        动作 {{ step.exerciseIndex }}/{{ step.totalExercises }} · 第 {{ step.setNumber }}/{{
          step.totalSets
        }}
        组
      </span>
    </div>

    <div class="grid grid-cols-1 gap-4 lg:grid-cols-12">
      <div
        class="flex flex-col items-center justify-center gap-3 rounded-xl border border-tint/[0.08] bg-linear-panel px-4 py-6 lg:col-span-5"
      >
        <p class="text-xs text-linear-subtle">建议坚持时长</p>
        <p
          class="font-mono text-6xl font-semibold leading-none tabular-nums text-linear-ink"
          data-testid="aux-countdown"
        >
          {{ formattedClock }}
        </p>
        <p class="text-[11px] text-linear-subtle">
          {{
            timerDone
              ? '计时完成，可点击「完成本组进入休息」继续'
              : `按本动作预计时长 ${initialSec} 秒倒计时`
          }}
        </p>
        <div class="flex flex-wrap items-center justify-center gap-2 pt-1">
          <button
            type="button"
            class="linear-btn-primary rounded-lg px-3.5 py-1.5 text-xs font-medium"
            @click="handleComplete"
          >
            完成本组进入休息
          </button>
          <button
            type="button"
            class="linear-btn-ghost rounded-lg px-3.5 py-1.5 text-xs font-medium"
            @click="handleSkip"
          >
            跳过本组
          </button>
        </div>
      </div>

      <div class="space-y-3 lg:col-span-7">
        <div class="rounded-xl border border-tint/[0.07] bg-linear-panel p-4">
          <p class="text-xs font-medium text-linear-ink">动作要点</p>
          <ul class="mt-2.5 space-y-2">
            <li
              v-for="(point, idx) in guide.points"
              :key="idx"
              class="flex gap-2 text-xs leading-relaxed text-linear-muted"
            >
              <span class="font-mono text-[11px] text-linear-accent-soft">{{ idx + 1 }}.</span>
              <span>{{ point }}</span>
            </li>
          </ul>
        </div>

        <div class="rounded-xl border border-tint/[0.07] bg-linear-panel p-4">
          <p class="text-xs font-medium text-linear-ink">本组安排</p>
          <div class="mt-2 grid grid-cols-2 gap-2.5 text-xs">
            <div class="linear-subcard rounded-lg px-3 py-2.5">
              <p class="text-[11px] text-linear-subtle">目标次数</p>
              <p class="mt-0.5 font-mono text-base font-semibold tabular-nums text-linear-ink">
                {{ targetReps }} 次
              </p>
            </div>
            <div class="linear-subcard rounded-lg px-3 py-2.5">
              <p class="text-[11px] text-linear-subtle">预计时长</p>
              <p class="mt-0.5 font-mono text-base font-semibold tabular-nums text-linear-ink">
                {{ initialSec }} 秒
              </p>
            </div>
          </div>
          <p class="mt-2.5 text-[11px] leading-relaxed text-linear-subtle">
            本动作不参与端侧视觉计次；完成后进入自适应组间休息，若下一组为视觉动作将自动重启视觉引擎并切换目标动作与次数。
          </p>
        </div>
      </div>
    </div>
  </section>
</template>
