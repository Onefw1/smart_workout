<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useSandboxStore } from '@/stores/sandboxStore'
import type { PersonaKey } from '@/services/types'

const route = useRoute()
const sandboxStore = useSandboxStore()

const pageTitle = computed(() => String(route.meta.title ?? 'smart-fitness-coach'))

const readinessBadgeClass = computed(() => {
  const level = sandboxStore.activePersona?.readiness_level
  if (level === 'overtrained') {
    return 'border-athletic-crimson/50 bg-athletic-crimson/15 text-rose-200'
  }
  if (level === 'moderate') {
    return 'border-athletic-amber/50 bg-athletic-amber/15 text-amber-200'
  }
  return 'border-athletic-emerald/50 bg-athletic-emerald/15 text-emerald-200'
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
    class="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-4 border-b border-obsidian-700 bg-obsidian-900/90 px-6 py-3 backdrop-blur-md"
  >
    <div class="flex min-w-0 items-center gap-4">
      <div class="min-w-0">
        <p class="text-[11px] font-mono uppercase tracking-[0.18em] text-athletic-sky">
          smart-fitness-coach · Demo Sandbox
        </p>
        <h1 class="truncate text-lg font-semibold tracking-tight text-slate-50">
          {{ pageTitle }}
        </h1>
      </div>

      <div
        v-if="sandboxStore.health"
        class="hidden items-center gap-2 rounded-full border border-obsidian-700 bg-obsidian-850 px-3 py-1 text-xs text-slate-300 xl:flex"
      >
        <span
          class="h-2 w-2 rounded-full"
          :class="
            sandboxStore.health.status === 'ok' ? 'bg-athletic-emerald' : 'bg-athletic-crimson'
          "
        />
        <span>API {{ sandboxStore.health.status.toUpperCase() }}</span>
        <span class="text-slate-600">|</span>
        <span class="font-mono text-slate-200">
          {{ sandboxStore.health.llm_mode === 'hybrid_llm' ? 'Hybrid LLM' : 'Rule Fallback' }}
        </span>
      </div>
    </div>

    <div class="flex flex-wrap items-center gap-2.5">
      <div
        class="inline-flex items-center rounded-xl border border-obsidian-700 bg-obsidian-950/90 p-1"
        role="group"
        aria-label="演示沙盒角色切换"
      >
        <button
          v-for="persona in sandboxStore.personas"
          :key="persona.persona_key"
          type="button"
          :aria-pressed="persona.persona_key === sandboxStore.activePersonaKey"
          :disabled="sandboxStore.isLoading || sandboxStore.isResetting"
          class="flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition-all disabled:opacity-60"
          :class="
            persona.persona_key === sandboxStore.activePersonaKey
              ? persona.persona_key === 'overtrained_alert'
                ? 'bg-athletic-crimson/20 text-rose-100 shadow-sm ring-1 ring-athletic-crimson/60'
                : 'bg-athletic-emerald/20 text-emerald-100 shadow-sm ring-1 ring-athletic-emerald/60'
              : 'text-slate-400 hover:bg-obsidian-800 hover:text-slate-100'
          "
          @click="onSelectPersona(persona.persona_key)"
        >
          <span
            class="h-2 w-2 rounded-full"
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
          class="px-3 py-1.5 text-xs text-slate-400"
        >
          {{ sandboxStore.isLoading ? '正在加载沙盒角色...' : '后端未连接' }}
        </span>
      </div>

      <div
        v-if="sandboxStore.activePersona"
        class="hidden items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-mono lg:flex"
        :class="readinessBadgeClass"
      >
        <span>准备度 {{ Math.round(sandboxStore.activePersona.readiness_score) }}</span>
        <span class="opacity-50">·</span>
        <span>红区 {{ sandboxStore.activePersona.red_muscle_count }}</span>
      </div>

      <button
        type="button"
        :disabled="
          sandboxStore.isLoading || sandboxStore.isResetting || sandboxStore.personas.length === 0
        "
        class="rounded-lg border border-obsidian-700 bg-obsidian-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-athletic-cyan/50 hover:bg-obsidian-700 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
        @click="onResetSandbox"
      >
        {{ sandboxStore.isResetting ? '重置中...' : '重置演示数据' }}
      </button>
    </div>
  </header>
</template>
