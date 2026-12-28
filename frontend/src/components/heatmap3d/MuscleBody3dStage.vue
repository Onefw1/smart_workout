<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  MuscleBody3dScene,
  type MuscleRenderState,
} from '@/components/heatmap3d/muscleBody3dScene'
import type { MuscleFatigueItem, MuscleGroupKey, MuscleViewSide } from '@/services/types'
import { useThemeStore } from '@/stores/themeStore'

const themeStore = useThemeStore()

const props = defineProps<{
  muscles: MuscleFatigueItem[]
  selectedMuscleKey: MuscleGroupKey
  hoveredMuscleKey: MuscleGroupKey | null
}>()

const emit = defineEmits<{
  hover: [key: MuscleGroupKey | null]
  select: [key: MuscleGroupKey]
  fallback: [reason: 'webgl_unavailable' | 'init_failed']
}>()

const containerRef = ref<HTMLDivElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)
const isPointerOverMuscle = ref(false)
const activeFaceHint = ref<MuscleViewSide>('front')

let sceneInstance: MuscleBody3dScene | null = null
let resizeObserver: ResizeObserver | null = null
let hoverRafId: number | null = null
let pendingPointerEvent: { clientX: number; clientY: number } | null = null
let pointerDownPos: { x: number; y: number } | null = null

const CLICK_DRAG_THRESHOLD_PX = 4

function detectWebGlSupport(): boolean {
  try {
    const probeCanvas = document.createElement('canvas')
    const gl =
      probeCanvas.getContext('webgl2') ||
      probeCanvas.getContext('webgl') ||
      probeCanvas.getContext('experimental-webgl')
    if (!gl) {
      return false
    }
    if ('getExtension' in gl && typeof gl.getExtension === 'function') {
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    }
    return true
  } catch {
    return false
  }
}

function getNormalizedDeviceCoords(clientX: number, clientY: number): { x: number; y: number } | null {
  const canvas = canvasRef.value
  if (!canvas) {
    return null
  }
  const rect = canvas.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) {
    return null
  }
  const x = ((clientX - rect.left) / rect.width) * 2 - 1
  const y = -(((clientY - rect.top) / rect.height) * 2 - 1)
  return { x, y }
}

function buildStateMap(): Map<MuscleGroupKey, MuscleRenderState> {
  const map = new Map<MuscleGroupKey, MuscleRenderState>()
  for (const item of props.muscles) {
    map.set(item.muscle_key, {
      level: item.level,
      hovered: props.hoveredMuscleKey === item.muscle_key,
      selected: props.selectedMuscleKey === item.muscle_key,
    })
  }
  return map
}

function syncMuscleStates(): void {
  sceneInstance?.applyMuscleStates(buildStateMap())
}

function focusSelectedMuscleSide(key: MuscleGroupKey): void {
  const found = props.muscles.find((item) => item.muscle_key === key)
  if (!found || !sceneInstance) {
    return
  }
  activeFaceHint.value = found.view_side
  sceneInstance.focusViewSide(found.view_side)
}

function onFocusSideButton(side: MuscleViewSide): void {
  activeFaceHint.value = side
  sceneInstance?.focusViewSide(side)
}

function flushHoverPick(): void {
  hoverRafId = null
  if (!sceneInstance || !pendingPointerEvent) {
    return
  }
  const coords = getNormalizedDeviceCoords(pendingPointerEvent.clientX, pendingPointerEvent.clientY)
  pendingPointerEvent = null
  if (!coords) {
    return
  }
  const hitKey = sceneInstance.pickMuscle(coords.x, coords.y)
  isPointerOverMuscle.value = hitKey !== null
  if (hitKey !== props.hoveredMuscleKey) {
    emit('hover', hitKey)
  }
}

function onPointerMove(event: PointerEvent): void {
  pendingPointerEvent = { clientX: event.clientX, clientY: event.clientY }
  if (hoverRafId === null) {
    hoverRafId = requestAnimationFrame(flushHoverPick)
  }
}

function onPointerLeave(): void {
  pendingPointerEvent = null
  if (hoverRafId !== null) {
    cancelAnimationFrame(hoverRafId)
    hoverRafId = null
  }
  isPointerOverMuscle.value = false
  if (props.hoveredMuscleKey !== null) {
    emit('hover', null)
  }
}

function onPointerDown(event: PointerEvent): void {
  pointerDownPos = { x: event.clientX, y: event.clientY }
}

function onPointerUp(event: PointerEvent): void {
  if (!pointerDownPos || !sceneInstance) {
    pointerDownPos = null
    return
  }
  const dx = event.clientX - pointerDownPos.x
  const dy = event.clientY - pointerDownPos.y
  pointerDownPos = null
  if (Math.hypot(dx, dy) >= CLICK_DRAG_THRESHOLD_PX) {
    return
  }
  const coords = getNormalizedDeviceCoords(event.clientX, event.clientY)
  if (!coords) {
    return
  }
  const hitKey = sceneInstance.pickMuscle(coords.x, coords.y)
  if (hitKey) {
    emit('select', hitKey)
  }
}

watch(
  [() => props.muscles, () => props.selectedMuscleKey, () => props.hoveredMuscleKey],
  () => {
    syncMuscleStates()
  },
  { deep: true },
)

watch(
  () => props.selectedMuscleKey,
  (nextKey) => {
    focusSelectedMuscleSide(nextKey)
  },
)

watch(
  () => themeStore.theme,
  (nextTheme) => {
    sceneInstance?.applyTheme(nextTheme)
  },
)

onMounted(() => {
  if (!detectWebGlSupport()) {
    emit('fallback', 'webgl_unavailable')
    return
  }

  const canvas = canvasRef.value
  const container = containerRef.value
  if (!canvas || !container) {
    emit('fallback', 'init_failed')
    return
  }

  const reducedMotion =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false

  try {
    sceneInstance = new MuscleBody3dScene(canvas, {
      reducedMotion,
      theme: themeStore.theme,
    })
  } catch {
    sceneInstance = null
    emit('fallback', 'init_failed')
    return
  }

  const initialRect = container.getBoundingClientRect()
  if (initialRect.width > 0 && initialRect.height > 0) {
    sceneInstance.resize(initialRect.width, initialRect.height)
  }

  syncMuscleStates()
  focusSelectedMuscleSide(props.selectedMuscleKey)

  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (!entry || !sceneInstance) {
        return
      }
      sceneInstance.resize(entry.contentRect.width, entry.contentRect.height)
    })
    resizeObserver.observe(container)
  }
})

onBeforeUnmount(() => {
  if (hoverRafId !== null) {
    cancelAnimationFrame(hoverRafId)
    hoverRafId = null
  }
  pendingPointerEvent = null
  pointerDownPos = null

  resizeObserver?.disconnect()
  resizeObserver = null

  sceneInstance?.dispose()
  sceneInstance = null
})
</script>

<template>
  <div ref="containerRef" class="relative h-[368px] w-full select-none pt-3">
    <canvas
      ref="canvasRef"
      role="img"
      aria-label="人体 3D 肌群疲劳热力图，可拖拽旋转"
      class="block h-full w-full touch-none outline-none"
      :class="isPointerOverMuscle ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'"
      @pointermove="onPointerMove"
      @pointerleave="onPointerLeave"
      @pointerdown="onPointerDown"
      @pointerup="onPointerUp"
    />

    <!-- Bottom-right compact view controls & hint -->
    <div
      class="pointer-events-auto absolute bottom-1 right-1 flex flex-wrap items-center gap-2"
    >
      <span class="hidden text-[10px] text-linear-subtle sm:inline">拖拽旋转 · 滚轮缩放</span>
      <div
        class="inline-flex overflow-hidden rounded-md border border-tint/[0.08] bg-linear-panel/90 text-[10px] backdrop-blur"
      >
        <button
          type="button"
          class="px-2 py-1 font-medium transition-colors"
          :class="
            activeFaceHint === 'front'
              ? 'bg-linear-accent/25 text-indigo-100'
              : 'text-linear-muted hover:bg-tint/[0.05] hover:text-linear-ink'
          "
          @click="onFocusSideButton('front')"
        >
          正面
        </button>
        <button
          type="button"
          class="border-l border-tint/[0.08] px-2 py-1 font-medium transition-colors"
          :class="
            activeFaceHint === 'back'
              ? 'bg-linear-accent/25 text-indigo-100'
              : 'text-linear-muted hover:bg-tint/[0.05] hover:text-linear-ink'
          "
          @click="onFocusSideButton('back')"
        >
          背面
        </button>
      </div>
    </div>
  </div>
</template>
