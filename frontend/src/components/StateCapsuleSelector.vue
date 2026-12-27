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
  <div class="space-y-4">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div>
        <p class="text-xs font-mono uppercase tracking-[0.16em] text-athletic-cyan">
          Adaptive Constraint Capsules
        </p>
        <h3 class="mt-0.5 text-sm font-semibold text-slate-100">
          快捷状态胶囊 · 一键动态重排今日课表
        </h3>
        <p class="mt-0.5 text-xs text-slate-400">
          支持单选或多选组合；点击胶囊立即向后端请求实时重排与安全护栏复核，并展开 Diff 对比卡片。
        </p>
      </div>

      <button
        v-if="selectedConstraints.length > 0 || hasActiveProposal"
        type="button"
        :disabled="isAdapting || disabled"
        class="rounded-lg border border-obsidian-700 bg-obsidian-900 px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-slate-500 hover:text-white disabled:opacity-50"
        @click="emit('reset-selection')"
      >
        重置状态胶囊
      </button>
    </div>

    <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
      <button
        v-for="capsule in STATE_CAPSULE_DEFINITIONS"
        :key="capsule.key"
        type="button"
        :aria-pressed="isSelected(capsule.key)"
        :disabled="disabled"
        class="group flex flex-col items-start rounded-xl border p-3.5 text-left transition-all disabled:cursor-not-allowed disabled:opacity-60"
        :class="
          isSelected(capsule.key)
            ? 'border-athletic-cyan bg-athletic-cyan/15 shadow-[0_0_20px_rgba(6,182,212,0.16)]'
            : 'border-obsidian-700 bg-obsidian-900/90 hover:border-athletic-cyan/50 hover:bg-obsidian-800'
        "
        @click="emit('toggle-constraint', capsule.key)"
      >
        <div class="flex w-full items-center justify-between gap-2">
          <span
            class="text-sm font-semibold"
            :class="isSelected(capsule.key) ? 'text-white' : 'text-slate-100'"
          >
            {{ capsule.label }}
          </span>
          <span
            class="rounded-full border px-2 py-0.5 text-[10px] font-medium"
            :class="
              isSelected(capsule.key)
                ? 'border-athletic-cyan/60 bg-athletic-cyan/20 text-cyan-100'
                : 'border-obsidian-700 bg-obsidian-850 text-slate-400'
            "
          >
            {{ isSelected(capsule.key) ? '已启用' : capsule.badge }}
          </span>
        </div>
        <p class="mt-1.5 text-xs leading-relaxed text-slate-300">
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
        class="w-full flex-1 rounded-xl border border-obsidian-700 bg-obsidian-950 px-3.5 py-2 text-xs text-slate-100 placeholder-slate-500 focus:border-athletic-cyan focus:outline-none disabled:opacity-60"
        @input="onCustomInput"
      />
      <button
        type="submit"
        :disabled="selectedConstraints.length === 0 || isAdapting || disabled"
        class="shrink-0 rounded-xl border border-athletic-cyan/50 bg-athletic-cyan/15 px-4 py-2 text-xs font-semibold text-cyan-100 transition-colors hover:bg-athletic-cyan/25 disabled:cursor-not-allowed disabled:opacity-45"
      >
        {{ isAdapting ? '重排计算中...' : '按当前组合重排' }}
      </button>
    </form>
  </div>
</template>
