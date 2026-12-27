<script setup lang="ts">
import { STATE_CAPSULE_DEFINITIONS } from '@/components/dashboardFormatters'
import type { StateConstraintKey } from '@/services/types'

const props = defineProps<{
  selectedConstraints: StateConstraintKey[]
  customNote: string
  isAdapting: boolean
  hasActiveProposal: boolean
  disabled?: boolean
}>()

const emit = defineEmits<{
  'toggle-constraint': [key: StateConstraintKey]
  'update:customNote': [value: string]
  'submit-custom': []
  'reset-selection': []
}>()

function isSelected(key: StateConstraintKey): boolean {
  return props.selectedConstraints.includes(key)
}

function onCustomInput(event: Event): void {
  const target = event.target as HTMLInputElement
  emit('update:customNote', target.value)
}
</script>

<template>
  <div class="space-y-3.5">
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div>
        <p class="linear-kicker font-mono">Adaptive Constraint Capsules</p>
        <h3 class="mt-0.5 text-[14px] font-semibold tracking-[-0.015em] text-linear-ink">
          快捷状态胶囊 · 一键动态重排今日课表
        </h3>
        <p class="mt-0.5 text-xs text-linear-muted">
          支持单选或多选组合；点击胶囊立即向后端请求实时重排与安全护栏复核，并展开 Diff 对比卡片。
        </p>
      </div>

      <button
        v-if="selectedConstraints.length > 0 || hasActiveProposal"
        type="button"
        :disabled="isAdapting || disabled"
        class="linear-btn-ghost rounded-md px-2.5 py-1 text-xs font-medium disabled:opacity-45"
        @click="emit('reset-selection')"
      >
        重置胶囊
      </button>
    </div>

    <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
      <button
        v-for="capsule in STATE_CAPSULE_DEFINITIONS"
        :key="capsule.key"
        type="button"
        :aria-pressed="isSelected(capsule.key)"
        :disabled="disabled"
        class="group flex flex-col items-start rounded-lg border p-3 text-left transition-all disabled:cursor-not-allowed disabled:opacity-55"
        :class="
          isSelected(capsule.key)
            ? 'border-linear-accent/65 bg-linear-accent/[0.12] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
            : 'border-white/[0.07] bg-linear-panel hover:border-white/[0.14] hover:bg-linear-elevated'
        "
        @click="emit('toggle-constraint', capsule.key)"
      >
        <div class="flex w-full items-center justify-between gap-2">
          <span
            class="flex items-center gap-1.5 text-[13px] font-medium"
            :class="isSelected(capsule.key) ? 'text-white' : 'text-linear-ink'"
          >
            <span
              class="h-1.5 w-1.5 rounded-full transition-colors"
              :class="
                isSelected(capsule.key)
                  ? 'bg-linear-accent-soft'
                  : 'bg-white/20 group-hover:bg-white/40'
              "
            />
            {{ capsule.label }}
          </span>
          <span
            class="rounded border px-1.5 py-0.5 text-[10px] font-medium"
            :class="
              isSelected(capsule.key)
                ? 'border-linear-accent/45 bg-linear-accent/20 text-indigo-100'
                : 'border-white/[0.07] bg-white/[0.03] text-linear-subtle'
            "
          >
            {{ isSelected(capsule.key) ? '已启用' : capsule.badge }}
          </span>
        </div>
        <p class="mt-1.5 text-[11px] leading-relaxed text-linear-muted">
          {{ capsule.shortHint }}
        </p>
      </button>
    </div>

    <!-- Optional Custom Constraint Note -->
    <form
      class="flex flex-col gap-2 sm:flex-row sm:items-center"
      @submit.prevent="emit('submit-custom')"
    >
      <input
        type="text"
        maxlength="200"
        :value="customNote"
        :disabled="disabled || isAdapting"
        placeholder="可选补充状态说明（例如：左膝下楼轻微酸胀，优先核心与上肢恢复）"
        class="w-full flex-1 rounded-lg border border-white/[0.08] bg-linear-canvas px-3 py-2 text-xs text-linear-ink placeholder-linear-subtle transition-colors focus:border-linear-accent/70 focus:outline-none disabled:opacity-55"
        @input="onCustomInput"
      />
      <button
        type="submit"
        :disabled="selectedConstraints.length === 0 || isAdapting || disabled"
        class="linear-btn-primary shrink-0 rounded-lg px-3.5 py-2 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-40"
      >
        {{ isAdapting ? '重排计算中...' : '按当前组合重排' }}
      </button>
    </form>
  </div>
</template>
