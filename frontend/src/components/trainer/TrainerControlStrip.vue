<script setup lang="ts">
import { computed, ref } from 'vue'
import InfoTip from '@/components/InfoTip.vue'
import { EXERCISE_STRATEGY_LIST, getExerciseStrategy, type VisionExerciseCode } from '@/vision'
import type { VideoSourceMode } from '@/vision/poseRunner'

const props = defineProps<{
  exerciseCode: VisionExerciseCode
  sourceMode: VideoSourceMode
  uploadedFileName: string | null
  showTrail: boolean
  showGhostGuide: boolean
  /** When true, flow-controlled actions/source are locked while the visual HUD stays usable. */
  flowLocked?: boolean
}>()

const emit = defineEmits<{
  'select-exercise': [exerciseCode: VisionExerciseCode]
  'switch-sandbox-preset': []
  'switch-camera': []
  'upload-local-video': [file: File]
  'reset-set': []
  'toggle-trail': []
  'toggle-ghost-guide': []
}>()

const fileInputRef = ref<HTMLInputElement | null>(null)
const activeStrategy = computed(() => getExerciseStrategy(props.exerciseCode))

function switchToSandboxPreset(): void {
  if (props.flowLocked) return
  emit('switch-sandbox-preset')
}

function switchToCamera(): void {
  if (props.flowLocked) return
  emit('switch-camera')
}

function triggerLocalVideoPicker(): void {
  if (props.flowLocked) return
  fileInputRef.value?.click()
}

function handleLocalVideoChange(event: Event): void {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  emit('upload-local-video', file)
  input.value = ''
}

function handleResetSet(): void {
  emit('reset-set')
}

function switchExercise(nextExercise: VisionExerciseCode): void {
  if (props.flowLocked) return
  emit('select-exercise', nextExercise)
}

function toggleTrail(): void {
  emit('toggle-trail')
}

function toggleGhostGuide(): void {
  emit('toggle-ghost-guide')
}

defineExpose({ triggerLocalVideoPicker })
</script>

<template>
  <div class="linear-card space-y-3 rounded-xl px-4 py-3.5">
    <div class="flex flex-wrap items-center justify-between gap-2.5">
      <div class="flex flex-wrap items-center gap-2">
        <h2 class="text-[13px] font-semibold text-linear-ink">训练动作与机位</h2>
        <span
          v-if="flowLocked"
          class="rounded-md border border-athletic-amber/40 bg-athletic-amber/[0.1] px-2 py-0.5 text-[11px] font-medium text-amber-200"
          title="连贯课表模式下由今日课表自动切换动作、目标次数与视频输入源"
        >
          课表联动中
        </span>
        <span
          class="rounded-md border border-linear-accent/35 bg-linear-accent/[0.1] px-2 py-0.5 text-[11px] font-medium text-indigo-200"
        >
          推荐机位：{{ activeStrategy.recommendedViewLabel }}
        </span>
        <InfoTip :text="activeStrategy.cameraHint" label="查看拍摄机位建议" />
      </div>

      <!-- Target Reps Stepper & Input Source Switcher -->
      <div class="flex flex-wrap items-center gap-2">
        <slot name="target-reps" />

        <div
          class="inline-flex rounded-lg border border-tint/[0.07] bg-linear-canvas p-0.5"
          role="group"
          aria-label="视频输入源切换"
          data-tour="sandbox-source"
        >
          <button
            type="button"
            :disabled="flowLocked"
            class="rounded-md px-2.5 py-1 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-45"
            :class="
              sourceMode === 'sandbox_preset'
                ? 'bg-linear-accent/20 text-indigo-100 ring-1 ring-linear-accent/45'
                : 'text-linear-muted hover:text-linear-ink'
            "
            :title="flowLocked ? '课表联动中，视频输入源由课表流程自动管理' : undefined"
            @click="switchToSandboxPreset"
          >
            沙盒预录视频流
          </button>
          <button
            type="button"
            :disabled="flowLocked"
            class="rounded-md px-2.5 py-1 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-45"
            :class="
              sourceMode === 'camera'
                ? 'bg-linear-accent/20 text-indigo-100 ring-1 ring-linear-accent/45'
                : 'text-linear-muted hover:text-linear-ink'
            "
            :title="flowLocked ? '课表联动中，视频输入源由课表流程自动管理' : undefined"
            @click="switchToCamera"
          >
            实时摄像头流
          </button>
        </div>

        <input
          ref="fileInputRef"
          type="file"
          accept="video/*"
          class="hidden"
          @change="handleLocalVideoChange"
        />
        <button
          type="button"
          class="linear-btn-ghost rounded-md px-2.5 py-1.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-45"
          :disabled="flowLocked"
          :title="flowLocked ? '课表联动中，视频输入源由课表流程自动管理' : undefined"
          @click="triggerLocalVideoPicker"
        >
          {{ uploadedFileName ? `本地视频: ${uploadedFileName.slice(0, 14)}` : '上传本地视频' }}
        </button>

        <button
          type="button"
          class="linear-btn-ghost rounded-md px-2.5 py-1.5 text-xs font-medium"
          @click="handleResetSet"
        >
          重置本组
        </button>
      </div>
    </div>

    <!-- Lab-grade HUD Overlay Toggles -->
    <div data-tour="trainer-hud-toggles" class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex flex-wrap items-center gap-2">
        <span class="text-[13px] font-semibold text-linear-ink">画面叠加层</span>
        <div
          class="inline-flex rounded-lg border border-tint/[0.07] bg-linear-canvas p-0.5"
          role="group"
          aria-label="画面叠加层开关"
        >
          <button
            type="button"
            :aria-pressed="showTrail"
            class="rounded-md px-2.5 py-1 text-xs font-medium transition"
            :class="
              showTrail
                ? 'bg-linear-accent/20 text-indigo-100 ring-1 ring-linear-accent/45'
                : 'text-linear-muted hover:text-linear-ink'
            "
            @click="toggleTrail"
          >
            发力轨迹
          </button>
          <button
            type="button"
            :aria-pressed="showGhostGuide"
            class="rounded-md px-2.5 py-1 text-xs font-medium transition"
            :class="
              showGhostGuide
                ? 'bg-linear-accent/20 text-indigo-100 ring-1 ring-linear-accent/45'
                : 'text-linear-muted hover:text-linear-ink'
            "
            @click="toggleGhostGuide"
          >
            幽灵参考线
          </button>
        </div>
        <InfoTip
          text="发力轨迹：青蓝为离心下放、绿色为向心发力、靛蓝为极值停顿、珊瑚红为代偿报错。幽灵参考线：按当前身体尺度实时投影的达标深度、安全倾角与身体直线基准，越界时边界转为珊瑚红。"
          label="查看轨迹颜色与幽灵参考线说明"
        />
      </div>
    </div>

    <!-- 6-Movement Strategy Selector Grid -->
    <div
      class="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6"
      role="group"
      aria-label="训练动作切换"
    >
      <button
        v-for="item in EXERCISE_STRATEGY_LIST"
        :key="item.code"
        type="button"
        :disabled="flowLocked"
        :aria-pressed="exerciseCode === item.code"
        class="flex flex-col justify-between rounded-lg border px-3 py-2 text-left transition disabled:cursor-not-allowed"
        :class="
          exerciseCode === item.code
            ? 'border-linear-accent/60 bg-linear-accent/[0.14] text-linear-ink shadow-inset-highlight'
            : 'border-tint/[0.06] bg-linear-panel text-linear-muted hover:border-tint/[0.12] hover:bg-linear-hover hover:text-linear-ink'
        "
        :title="flowLocked ? '连贯课表模式下由今日课表自动切换动作' : undefined"
        @click="switchExercise(item.code)"
      >
        <div class="flex items-center justify-between gap-1.5">
          <span class="truncate text-xs font-semibold text-linear-ink">{{ item.name }}</span>
          <span
            class="shrink-0 rounded border px-1.5 py-0.5 text-[10px]"
            :class="
              exerciseCode === item.code
                ? 'border-linear-accent/45 bg-linear-canvas/70 text-indigo-200'
                : 'border-tint/[0.07] bg-linear-canvas/60 text-linear-subtle'
            "
          >
            {{ item.recommendedView === 'side' ? '侧面' : '正面/斜侧' }}
          </span>
        </div>

        <div class="mt-1.5 flex flex-wrap gap-1">
          <span
            v-for="tag in item.targetMuscleTags.slice(0, 2)"
            :key="tag"
            class="rounded border border-tint/[0.06] bg-tint/[0.03] px-1.5 py-0.5 text-[10px] text-linear-muted"
          >
            {{ tag }}
          </span>
        </div>
      </button>
    </div>
  </div>
</template>
