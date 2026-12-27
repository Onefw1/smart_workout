<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  createNumericStepperController,
  type NumericStepperInputMode,
} from '@/components/numericStepper'

const props = withDefaults(
  defineProps<{
    modelValue: number
    min?: number
    max?: number
    step?: number
    precision?: number
    label?: string
    unit?: string
    disabled?: boolean
    inputMode?: NumericStepperInputMode
    ariaLabel?: string
    decrementAriaLabel?: string
    incrementAriaLabel?: string
    inputWidthClass?: string
    size?: 'sm' | 'md'
    id?: string
  }>(),
  {
    min: 0,
    max: 9999,
    step: 1,
    precision: undefined,
    label: undefined,
    unit: undefined,
    disabled: false,
    inputMode: undefined,
    ariaLabel: undefined,
    decrementAriaLabel: undefined,
    incrementAriaLabel: undefined,
    inputWidthClass: 'w-10',
    size: 'sm',
    id: undefined,
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: number]
  change: [value: number]
}>()

const controller = createNumericStepperController(
  props.modelValue,
  {
    min: props.min,
    max: props.max,
    step: props.step,
    precision: props.precision,
  },
  {
    disabled: props.disabled,
    inputMode: props.inputMode,
  },
)

const state = ref(controller.getState())

function syncViewState(): void {
  state.value = controller.getState()
}

function emitIfChanged(nextValue: number): void {
  if (nextValue !== props.modelValue) {
    emit('update:modelValue', nextValue)
    emit('change', nextValue)
  }
}

watch(
  () => [props.min, props.max, props.step, props.precision, props.disabled, props.inputMode] as const,
  ([min, max, step, precision, disabled, inputMode]) => {
    state.value = controller.updateConfig({ min, max, step, precision }, disabled, inputMode)
  },
)

watch(
  () => props.modelValue,
  (nextValue) => {
    state.value = controller.syncModelValue(nextValue)
  },
)

const resolvedAriaLabel = computed(() => props.ariaLabel ?? props.label ?? '数值输入')
const resolvedDecrementLabel = computed(
  () => props.decrementAriaLabel ?? (props.label ? `减少${props.label}` : '减少数值'),
)
const resolvedIncrementLabel = computed(
  () => props.incrementAriaLabel ?? (props.label ? `增加${props.label}` : '增加数值'),
)

const containerSizeClass = computed(() =>
  props.size === 'md' ? 'gap-2 px-3 py-1.5 text-sm' : 'gap-2 px-2.5 py-1 text-xs',
)

const buttonSizeClass = computed(() => (props.size === 'md' ? 'h-6 w-6 text-sm' : 'h-5 w-5 text-xs'))

const inputSizeClass = computed(() => (props.size === 'md' ? 'h-6 text-sm' : 'h-5 text-xs'))

function handleFocus(): void {
  state.value = controller.onFocus()
}

function handleInput(event: Event): void {
  const target = event.target as HTMLInputElement
  state.value = controller.onInput(target.value)
}

function handleCommit(): void {
  const result = controller.commit()
  syncViewState()
  emitIfChanged(result.value)
}

function handleCancel(): void {
  state.value = controller.onCancel()
}

function handleStep(direction: 1 | -1): void {
  const result = controller.step(direction)
  syncViewState()
  emitIfChanged(result.value)
}
</script>

<template>
  <div
    class="inline-flex items-center rounded-lg border border-slate-300 bg-white text-slate-900 shadow-sm transition-colors focus-within:border-linear-accent focus-within:ring-2 focus-within:ring-linear-accent/25 dark:border-white/[0.08] dark:bg-linear-panel dark:text-linear-ink dark:shadow-none dark:focus-within:border-linear-accent/70 dark:focus-within:ring-linear-accent/25"
    :class="[containerSizeClass, disabled ? 'opacity-60' : '']"
  >
    <span v-if="label" class="shrink-0 select-none text-slate-600 dark:text-linear-subtle">
      {{ label }}
    </span>

    <button
      type="button"
      class="flex shrink-0 items-center justify-center rounded border border-slate-300/90 bg-slate-100 text-slate-800 transition hover:bg-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-linear-accent/40 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-slate-100 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-linear-ink dark:hover:bg-white/[0.1] dark:disabled:hover:bg-white/[0.04]"
      :class="buttonSizeClass"
      :disabled="state.isDecrementDisabled"
      :aria-label="resolvedDecrementLabel"
      @click="handleStep(-1)"
    >
      −
    </button>

    <div class="inline-flex items-center gap-1">
      <input
        :id="id"
        type="text"
        role="spinbutton"
        autocomplete="off"
        spellcheck="false"
        :value="state.draftText"
        :inputmode="state.inputMode"
        :disabled="disabled"
        :aria-label="resolvedAriaLabel"
        :aria-valuenow="state.committedValue"
        :aria-valuemin="state.config.min"
        :aria-valuemax="state.config.max"
        class="numeric-stepper-input rounded bg-transparent px-1 text-center font-mono font-semibold tabular-nums text-slate-900 placeholder-slate-400 focus:outline-none disabled:cursor-not-allowed dark:text-white dark:placeholder-linear-subtle"
        :class="[inputWidthClass, inputSizeClass]"
        @focus="handleFocus"
        @input="handleInput"
        @blur="handleCommit"
        @keydown.enter.prevent="handleCommit"
        @keydown.escape.prevent="handleCancel"
        @keydown.up.prevent="handleStep(1)"
        @keydown.down.prevent="handleStep(-1)"
      />
      <span
        v-if="unit"
        class="shrink-0 select-none font-mono text-[11px] text-slate-500 dark:text-linear-subtle"
      >
        {{ unit }}
      </span>
    </div>

    <button
      type="button"
      class="flex shrink-0 items-center justify-center rounded border border-slate-300/90 bg-slate-100 text-slate-800 transition hover:bg-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-linear-accent/40 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-slate-100 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-linear-ink dark:hover:bg-white/[0.1] dark:disabled:hover:bg-white/[0.04]"
      :class="buttonSizeClass"
      :disabled="state.isIncrementDisabled"
      :aria-label="resolvedIncrementLabel"
      @click="handleStep(1)"
    >
      +
    </button>
  </div>
</template>

<style scoped>
.numeric-stepper-input {
  -moz-appearance: textfield;
  appearance: textfield;
}

.numeric-stepper-input::-webkit-outer-spin-button,
.numeric-stepper-input::-webkit-inner-spin-button {
  -webkit-appearance: none;
  margin: 0;
}
</style>
