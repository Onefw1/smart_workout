<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useId } from 'vue'

const props = withDefaults(
  defineProps<{
    text: string
    label?: string
    align?: 'left' | 'right'
  }>(),
  {
    label: '查看说明',
    align: 'left',
  },
)

const baseId = useId()
const tipId = computed(() => `info-tip-${baseId}`)

const rootRef = ref<HTMLSpanElement | null>(null)
const hovered = ref(false)
const focused = ref(false)
const pinned = ref(false)
const open = computed(() => hovered.value || focused.value || pinned.value)

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    pinned.value = false
    focused.value = false
  }
}

function onDocumentPointerDown(event: PointerEvent): void {
  if (!pinned.value) {
    return
  }
  const target = event.target as Node | null
  if (rootRef.value && target && !rootRef.value.contains(target)) {
    pinned.value = false
  }
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointerDown)
})
</script>

<template>
  <span
    ref="rootRef"
    class="relative inline-flex shrink-0 items-center align-middle"
    @mouseenter="hovered = true"
    @mouseleave="hovered = false"
    @keydown="onKeydown"
  >
    <button
      type="button"
      class="inline-flex h-[18px] w-[18px] items-center justify-center rounded-full border border-slate-300 bg-white text-[12px] font-medium leading-none text-slate-500 transition-colors hover:border-slate-400 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-linear-accent/50 dark:border-white/[0.16] dark:bg-white/[0.05] dark:text-slate-300 dark:hover:border-white/[0.3] dark:hover:text-white"
      :aria-label="props.label"
      :aria-expanded="open"
      :aria-describedby="open ? tipId : undefined"
      @focus="focused = true"
      @blur="focused = false"
      @click="pinned = !pinned"
    >
      <span aria-hidden="true">ⓘ</span>
    </button>

    <Transition name="info-tip-fade">
      <span
        v-if="open"
        :id="tipId"
        role="tooltip"
        class="pointer-events-none absolute top-full z-40 mt-1.5 w-64 max-w-[min(18rem,calc(100vw-2rem))] rounded-lg border border-slate-200 bg-white px-3 py-2 text-left text-[11px] font-normal normal-case leading-relaxed tracking-normal text-slate-700 shadow-lg shadow-slate-900/10 dark:border-white/[0.14] dark:bg-[#1A1C20] dark:text-slate-100 dark:shadow-black/50"
        :class="props.align === 'right' ? 'right-0' : 'left-0'"
      >
        {{ props.text }}
      </span>
    </Transition>
  </span>
</template>

<style scoped>
.info-tip-fade-enter-active,
.info-tip-fade-leave-active {
  transition:
    opacity 0.14s ease,
    transform 0.14s ease;
}

.info-tip-fade-enter-from,
.info-tip-fade-leave-to {
  opacity: 0;
  transform: translateY(-3px);
}
</style>
