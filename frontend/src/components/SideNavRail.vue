<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { MAIN_NAV_ITEMS } from '@/components/navConfig'
import { useSandboxStore } from '@/stores/sandboxStore'

const route = useRoute()
const sandboxStore = useSandboxStore()

const navItems = MAIN_NAV_ITEMS

const currentRouteName = computed(() => String(route.name ?? ''))
</script>

<template>
  <aside
    class="flex w-16 shrink-0 flex-col bg-linear-canvas px-2.5 py-4 lg:w-56 lg:px-3"
    aria-label="主导航栏"
  >
    <!-- Workspace Brand Header -->
    <div
      class="mb-5 flex items-center justify-center gap-2.5 rounded-lg px-1.5 py-1.5 lg:justify-between"
      title="smart-fitness-coach"
    >
      <div class="flex items-center gap-2.5 overflow-hidden">
        <div
          class="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-gradient-to-b from-linear-accent-hover to-linear-accent text-white shadow-linear-btn ring-1 ring-white/15"
        >
          <span class="font-mono text-[11px] font-bold tracking-tight">SF</span>
        </div>
        <div class="hidden min-w-0 lg:block">
          <p class="truncate text-[13px] font-semibold tracking-[-0.015em] text-linear-ink">
            Smart Fitness
          </p>
          <p class="truncate text-[10px] text-linear-subtle">Adaptive Coach</p>
        </div>
      </div>
      <span
        class="hidden rounded border border-white/[0.08] bg-white/[0.03] px-1.5 py-0.5 font-mono text-[10px] text-linear-muted lg:inline-block"
      >
        v1.0
      </span>
    </div>

    <!-- Section Label -->
    <p
      class="mb-1.5 hidden px-2 text-[10px] font-medium uppercase tracking-[0.08em] text-linear-subtle lg:block"
    >
      Workspace
    </p>

    <!-- Primary Navigation -->
    <nav class="flex flex-1 flex-col gap-0.5">
      <RouterLink
        v-for="item in navItems"
        :key="item.name"
        :to="item.to"
        :title="`${item.label} · ${item.subLabel}`"
        class="group relative flex items-center justify-center rounded-md px-2 py-1.5 text-[13px] font-medium transition-colors lg:justify-between"
        :class="
          currentRouteName === item.name
            ? 'bg-white/[0.07] text-linear-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] ring-1 ring-white/[0.08]'
            : 'text-linear-muted hover:bg-white/[0.04] hover:text-linear-ink'
        "
      >
        <span
          v-if="currentRouteName === item.name"
          class="absolute left-0 top-1.5 bottom-1.5 w-[2px] rounded-full bg-linear-accent-soft"
          aria-hidden="true"
        />

        <span class="flex min-w-0 items-center gap-2.5">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            stroke-width="1.65"
            stroke="currentColor"
            class="h-4 w-4 shrink-0 transition-colors"
            :class="
              currentRouteName === item.name
                ? 'text-linear-accent-soft'
                : 'text-linear-subtle group-hover:text-linear-ink'
            "
          >
            <path stroke-linecap="round" stroke-linejoin="round" :d="item.iconPath" />
          </svg>
          <span class="hidden truncate lg:inline">{{ item.label }}</span>
        </span>

        <span
          class="hidden rounded border border-white/[0.06] bg-white/[0.02] px-1 py-0.5 font-mono text-[10px] leading-none text-linear-subtle lg:inline-block"
          :class="currentRouteName === item.name ? 'border-white/[0.12] text-linear-muted' : ''"
        >
          {{ item.shortcut }}
        </span>
      </RouterLink>
    </nav>

    <!-- Bottom System Status Footer -->
    <div class="mt-auto space-y-2 border-t border-white/[0.06] pt-3">
      <div
        v-if="sandboxStore.health"
        class="hidden rounded-lg border border-white/[0.06] bg-white/[0.02] px-2.5 py-2 lg:block"
      >
        <div class="flex items-center justify-between text-[11px]">
          <span class="flex items-center gap-1.5 text-linear-muted">
            <span
              class="h-1.5 w-1.5 rounded-full"
              :class="
                sandboxStore.health.status === 'ok' ? 'bg-athletic-emerald' : 'bg-athletic-crimson'
              "
            />
            API {{ sandboxStore.health.status.toUpperCase() }}
          </span>
          <span class="font-mono text-[10px] text-linear-subtle">Local</span>
        </div>
        <p class="mt-1 truncate font-mono text-[10px] text-linear-muted">
          {{
            sandboxStore.health.llm_mode === 'hybrid_llm'
              ? 'Engine · Hybrid LLM'
              : 'Engine · Rule Fallback'
          }}
        </p>
      </div>

      <div
        class="flex items-center justify-center rounded-md border border-white/[0.06] bg-white/[0.02] px-2 py-1 font-mono text-[10px] text-linear-subtle lg:hidden"
      >
        v1.0
      </div>
    </div>
  </aside>
</template>
