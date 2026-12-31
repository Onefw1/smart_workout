<script setup lang="ts">
import { computed, watch } from 'vue'
import { useRoute } from 'vue-router'
import { resolveAvatarImageSrc } from '@/components/profileFormatters'
import { useCoachStore } from '@/stores/coachStore'
import { useProfileStore } from '@/stores/profileStore'
import { useSandboxStore } from '@/stores/sandboxStore'
import { useThemeStore } from '@/stores/themeStore'
import type { PersonaKey } from '@/services/types'

const emit = defineEmits<{
  'start-tour': []
}>()

const route = useRoute()
const sandboxStore = useSandboxStore()
const profileStore = useProfileStore()
const coachStore = useCoachStore()
const themeStore = useThemeStore()

const themeToggleLabel = computed(() =>
  themeStore.isDark ? '切换至亮色主题' : '切换至暗黑主题',
)

const activeProfile = computed(
  () => profileStore.profileByPersona[sandboxStore.activePersonaKey] ?? null,
)
const activeAvatarSrc = computed(() =>
  resolveAvatarImageSrc(activeProfile.value?.avatar_data ?? null),
)

watch(
  [() => sandboxStore.activePersonaKey, () => sandboxStore.revisionTick],
  ([personaKey]) => {
    void profileStore.fetchProfile(personaKey)
  },
  { immediate: true },
)

const pageTitle = computed(() => String(route.meta.title ?? '智能健身教练'))

const readinessDotClass = computed(() => {
  const level = sandboxStore.activePersona?.readiness_level
  if (level === 'overtrained') {
    return 'bg-athletic-crimson'
  }
  if (level === 'moderate') {
    return 'bg-athletic-amber'
  }
  return 'bg-athletic-emerald'
})

const readinessBadgeClass = computed(() => {
  const level = sandboxStore.activePersona?.readiness_level
  if (level === 'overtrained') {
    return 'border-athletic-crimson/35 bg-athletic-crimson/[0.08] text-rose-200'
  }
  if (level === 'moderate') {
    return 'border-athletic-amber/35 bg-athletic-amber/[0.08] text-amber-200'
  }
  return 'border-athletic-emerald/35 bg-athletic-emerald/[0.08] text-emerald-200'
})

function onSelectPersona(personaKey: PersonaKey): void {
  void sandboxStore.selectPersona(personaKey)
}

function onResetSandbox(): void {
  void sandboxStore.resetActivePersona()
}

function onStartTour(): void {
  emit('start-tour')
}
</script>

<template>
  <header
    class="sticky top-0 z-20 flex min-h-[52px] flex-wrap items-center justify-between gap-3 border-b border-tint/[0.06] bg-linear-panel/85 px-5 py-2 backdrop-blur-md lg:px-7"
  >
    <!-- Left Breadcrumb -->
    <div class="flex min-w-0 items-center gap-2">
      <span class="hidden text-xs font-medium text-linear-subtle sm:inline">
        演示沙盒
      </span>
      <span class="hidden text-xs text-tint/30 sm:inline">/</span>
      <h1 class="truncate text-[13px] font-semibold tracking-[-0.015em] text-linear-ink">
        {{ pageTitle }}
      </h1>
    </div>

    <!-- Right Controls -->
    <div class="flex flex-wrap items-center gap-2">
      <!-- Active Persona Avatar (synced with profile archive) -->
      <div
        v-if="sandboxStore.activePersona"
        class="flex items-center gap-1.5 rounded-lg border border-tint/[0.07] bg-linear-canvas px-1.5 py-1"
        :title="`当前激活角色头像 · ${activeProfile?.display_name ?? sandboxStore.activePersona.display_name}`"
      >
        <img
          :src="activeAvatarSrc"
          :alt="`${activeProfile?.display_name ?? sandboxStore.activePersona.display_name} 头像`"
          class="h-6 w-6 shrink-0 rounded-md border border-tint/[0.1] object-cover"
        />
        <span class="hidden max-w-[120px] truncate text-[11px] font-medium text-linear-muted xl:inline">
          {{ activeProfile?.display_name ?? sandboxStore.activePersona.display_name }}
        </span>
      </div>

      <!-- Segmented Persona Switcher -->
      <div
        class="inline-flex items-center rounded-lg border border-tint/[0.07] bg-linear-canvas p-0.5"
        role="group"
        aria-label="演示沙盒角色切换"
      >
        <button
          v-for="persona in sandboxStore.personas"
          :key="persona.persona_key"
          type="button"
          :aria-pressed="persona.persona_key === sandboxStore.activePersonaKey"
          :disabled="sandboxStore.isLoading || sandboxStore.isResetting"
          class="flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-all disabled:opacity-60"
          :class="
            persona.persona_key === sandboxStore.activePersonaKey
              ? 'bg-linear-hover text-linear-ink shadow-inset-highlight ring-1 ring-tint/[0.1]'
              : 'text-linear-muted hover:text-linear-ink'
          "
          @click="onSelectPersona(persona.persona_key)"
        >
          <span
            class="h-1.5 w-1.5 rounded-full"
            :class="
              persona.persona_key === 'overtrained_alert'
                ? 'bg-athletic-crimson'
                : 'bg-athletic-emerald'
            "
          />
          <span>{{ persona.display_name }}</span>
        </button>

        <div v-if="sandboxStore.personas.length === 0" class="flex items-center px-1 py-0.5">
          <div
            v-if="sandboxStore.isLoading"
            class="flex items-center gap-1"
            role="status"
            aria-label="演示角色加载中"
            aria-busy="true"
          >
            <span class="skeleton-block h-6 w-20" aria-hidden="true" />
            <span class="skeleton-block h-6 w-20" aria-hidden="true" />
          </div>
          <span v-else class="px-2 text-xs text-linear-muted">后端未连接</span>
        </div>
      </div>

      <!-- Compact Readiness Telemetry Pill -->
      <div
        v-if="sandboxStore.activePersona"
        class="hidden items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-[11px] tabular-nums lg:flex"
        :class="readinessBadgeClass"
      >
        <span class="h-1.5 w-1.5 rounded-full" :class="readinessDotClass" />
        <span>准备度 {{ Math.round(sandboxStore.activePersona.readiness_score) }}</span>
        <span class="opacity-40">·</span>
        <span>红区 {{ sandboxStore.activePersona.red_muscle_count }}</span>
      </div>

      <!-- AI Coach Copilot Entry -->
      <button
        type="button"
        data-tour="coach-copilot-button"
        :aria-expanded="coachStore.drawerOpen"
        aria-controls="coach-copilot-drawer"
        class="linear-btn-ghost flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium"
        :class="
          coachStore.drawerOpen
            ? 'border-linear-accent/60 bg-linear-accent/[0.12] text-linear-ink'
            : ''
        "
        title="呼出上下文感知 AI 运动教练"
        @click="coachStore.toggleDrawer()"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
          class="h-3.5 w-3.5"
          aria-hidden="true"
        >
          <path d="M12 3a7 7 0 0 0-7 7v4a3 3 0 0 0 3 3h1v-6H7v-1a5 5 0 0 1 10 0v1h-2v6h1a3 3 0 0 0 3-3v-4a7 7 0 0 0-7-7Z" />
        </svg>
        <span>AI 教练</span>
      </button>

      <!-- Theme Toggle (light default <-> dark) -->
      <button
        type="button"
        class="linear-btn-ghost flex h-7 w-7 items-center justify-center rounded-md"
        :aria-label="themeToggleLabel"
        :title="themeToggleLabel"
        @click="themeStore.toggleTheme()"
      >
        <svg
          v-if="themeStore.isDark"
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
          class="h-3.5 w-3.5"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
        </svg>
        <svg
          v-else
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
          class="h-3.5 w-3.5"
          aria-hidden="true"
        >
          <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
        </svg>
      </button>

      <!-- Demo Tour Entry -->
      <button
        type="button"
        data-tour="tour-entry-button"
        title="按预设脚本自动串联核心功能演示"
        class="linear-btn-ghost flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium"
        @click="onStartTour"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
          class="h-3.5 w-3.5"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="9" />
          <polygon points="10 8 16 12 10 16 10 8" />
        </svg>
        <span>演示导览</span>
      </button>

      <!-- Reset Ghost Button -->
      <button
        type="button"
        :disabled="
          sandboxStore.isLoading || sandboxStore.isResetting || sandboxStore.personas.length === 0
        "
        class="linear-btn-ghost rounded-md px-2.5 py-1 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-45"
        @click="onResetSandbox"
      >
        {{ sandboxStore.isResetting ? '重置中...' : '重置演示数据' }}
      </button>
    </div>
  </header>
</template>
