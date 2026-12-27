<script setup lang="ts">
import { computed } from 'vue'
import {
  STATE_CAPSULE_DEFINITIONS,
  isProfileInheritedConstraint,
} from '@/components/dashboardFormatters'
import { getLongTermConstraintMeta } from '@/components/profileFormatters'
import type { StateConstraintKey } from '@/services/types'

const props = withDefaults(
  defineProps<{
    selectedConstraints: StateConstraintKey[]
    customNote: string
    isAdapting: boolean
    hasActiveProposal: boolean
    derivedConstraints?: StateConstraintKey[]
    disabled?: boolean
  }>(),
  {
    derivedConstraints: () => [],
    disabled: false,
  },
)

const emit = defineEmits<{
  'toggle-constraint': [key: StateConstraintKey]
  'update:customNote': [value: string]
  'submit-custom': []
  'reset-selection': []
}>()

const inheritedConstraints = computed<StateConstraintKey[]>(() => props.derivedConstraints ?? [])

const inheritedSummary = computed(() =>
  inheritedConstraints.value.map((key) => getLongTermConstraintMeta(key).label).join('、'),
)

function isSelected(key: StateConstraintKey): boolean {
  return props.selectedConstraints.includes(key)
}

function isInherited(key: StateConstraintKey): boolean {
  return isProfileInheritedConstraint(key, inheritedConstraints.value)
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

    <!-- Profile-derived long-term protection strip -->
    <div
      class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-athletic-emerald/25 bg-athletic-emerald/[0.05] px-3 py-2"
      data-testid="inherited-profile-constraints"
    >
      <div class="flex min-w-0 flex-wrap items-center gap-1.5 text-[11px]">
        <span class="h-1.5 w-1.5 shrink-0 rounded-full bg-athletic-emerald" />
        <span class="font-medium text-emerald-200">已自动继承个人画像长期保护</span>
        <span v-if="inheritedConstraints.length > 0" class="text-linear-muted">
          · {{ inheritedConstraints.length }} 项常驻底线：{{ inheritedSummary }}
        </span>
        <span v-else class="text-linear-muted"> · 当前画像未设置长期保护约束</span>
      </div>
      <RouterLink
        to="/plan"
        class="shrink-0 rounded-md border border-athletic-emerald/30 bg-white/[0.02] px-2 py-0.5 text-[11px] font-medium text-emerald-200 transition hover:border-athletic-emerald/55 hover:bg-athletic-emerald/[0.1]"
      >
        前往 /plan 修改画像 →
      </RouterLink>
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
            : isInherited(capsule.key)
              ? 'border-athletic-emerald/30 bg-athletic-emerald/[0.035] hover:border-athletic-emerald/50 hover:bg-athletic-emerald/[0.07]'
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
                  : isInherited(capsule.key)
                    ? 'bg-athletic-emerald'
                    : 'bg-white/20 group-hover:bg-white/40'
              "
            />
            {{ capsule.label }}
          </span>
          <span class="flex shrink-0 flex-wrap items-center justify-end gap-1">
            <span
              v-if="isInherited(capsule.key)"
              class="rounded border border-athletic-emerald/40 bg-athletic-emerald/[0.1] px-1.5 py-0.5 text-[10px] font-medium text-emerald-200"
              title="来自个人画像长期保护约束，长期常驻生效"
            >
              画像常驻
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
          </span>
        </div>
        <p class="mt-1.5 text-[11px] leading-relaxed text-linear-muted">
          {{ capsule.shortHint }}
        </p>
        <p
          v-if="isInherited(capsule.key)"
          class="mt-1 text-[10px] leading-snug text-emerald-300/80"
        >
          长期保护底线 · 由个人画像自动继承，区别于今日临时胶囊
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
        placeholder="可选补充今日临时状态说明（例如：左膝下楼轻微酸胀，优先核心与上肢恢复）"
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
