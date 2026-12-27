<script setup lang="ts">
import { computed, watch } from 'vue'
import { useRoute } from 'vue-router'
import { resolveAvatarImageSrc } from '@/components/profileFormatters'
import { useProfileStore } from '@/stores/profileStore'
import { useSandboxStore } from '@/stores/sandboxStore'
import type { PersonaKey } from '@/services/types'

const route = useRoute()
const sandboxStore = useSandboxStore()
const profileStore = useProfileStore()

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

const pageTitle = computed(() => String(route.meta.title ?? 'smart-fitness-coach'))
const shortLabel = computed(() => String(route.meta.shortLabel ?? 'Workspace'))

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
</script>

<template>
  <header
    class="sticky top-0 z-20 flex min-h-[52px] flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] bg-linear-panel/85 px-5 py-2 backdrop-blur-md lg:px-7"
  >
    <!-- Left Breadcrumb -->
    <div class="flex min-w-0 items-center gap-2">
      <span class="hidden text-xs font-medium text-linear-subtle sm:inline">
        Demo Sandbox
      </span>
      <span class="hidden text-xs text-white/20 sm:inline">/</span>
      <span class="hidden font-mono text-[11px] text-linear-muted md:inline">
        {{ shortLabel }}
      </span>
      <span class="hidden text-xs text-white/20 md:inline">/</span>
      <h1 class="truncate text-[13px] font-semibold tracking-[-0.015em] text-linear-ink">
        {{ pageTitle }}
      </h1>
    </div>

    <!-- Right Controls -->
    <div class="flex flex-wrap items-center gap-2">
      <!-- Active Persona Avatar (synced with profile archive) -->
      <div
        v-if="sandboxStore.activePersona"
        class="flex items-center gap-1.5 rounded-lg border border-white/[0.07] bg-linear-canvas px-1.5 py-1"
        :title="`当前激活角色头像 · ${activeProfile?.display_name ?? sandboxStore.activePersona.display_name}`"
      >
        <img
          :src="activeAvatarSrc"
          :alt="`${activeProfile?.display_name ?? sandboxStore.activePersona.display_name} 头像`"
          class="h-6 w-6 shrink-0 rounded-md border border-white/[0.1] object-cover"
        />
        <span class="hidden max-w-[120px] truncate text-[11px] font-medium text-linear-muted xl:inline">
          {{ activeProfile?.display_name ?? sandboxStore.activePersona.display_name }}
        </span>
      </div>

      <!-- Segmented Persona Switcher -->
      <div
        class="inline-flex items-center rounded-lg border border-white/[0.07] bg-linear-canvas p-0.5"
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
              ? 'bg-linear-hover text-linear-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] ring-1 ring-white/[0.1]'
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

        <span
          v-if="sandboxStore.personas.length === 0"
          class="px-2.5 py-1 text-xs text-linear-muted"
        >
          {{ sandboxStore.isLoading ? '加载角色中...' : '后端未连接' }}
        </span>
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
