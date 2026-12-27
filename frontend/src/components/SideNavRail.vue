<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useSandboxStore } from '@/stores/sandboxStore'

interface NavItem {
  name: string
  to: string
  label: string
  subLabel: string
  shortcut: string
  iconPath: string
}

const route = useRoute()
const sandboxStore = useSandboxStore()

const navItems: NavItem[] = [
  {
    name: 'dashboard',
    to: '/',
    label: '状态总览',
    subLabel: 'Dashboard',
    shortcut: '1',
    iconPath:
      'M3.75 6A2.25 2.25 0 0 1 6 3.75h2.25A2.25 2.25 0 0 1 10.5 6v2.25a2.25 2.25 0 0 1-2.25 2.25H6a2.25 2.25 0 0 1-2.25-2.25V6ZM3.75 15.75A2.25 2.25 0 0 1 6 13.5h2.25a2.25 2.25 0 0 1 2.25 2.25V18a2.25 2.25 0 0 1-2.25 2.25H6A2.25 2.25 0 0 1 3.75 18v-2.25ZM13.5 6a2.25 2.25 0 0 1 2.25-2.25H18A2.25 2.25 0 0 1 20.25 6v2.25A2.25 2.25 0 0 1 18 10.5h-2.25a2.25 2.25 0 0 1-2.25-2.25V6ZM13.5 15.75a2.25 2.25 0 0 1 2.25-2.25H18a2.25 2.25 0 0 1 2.25 2.25V18A2.25 2.25 0 0 1 18 20.25h-2.25A2.25 2.25 0 0 1 13.5 18v-2.25Z',
  },
  {
    name: 'trainer',
    to: '/trainer',
    label: '实时纠偏',
    subLabel: 'AI Trainer',
    shortcut: '2',
    iconPath:
      'm15.75 10.5 4.72-4.72a.75.75 0 0 1 1.28.53v11.38a.75.75 0 0 1-1.28.53l-4.72-4.72M4.5 18.75h9a2.25 2.25 0 0 0 2.25-2.25v-9a2.25 2.25 0 0 0-2.25-2.25h-9A2.25 2.25 0 0 0 2.25 7.5v9a2.25 2.25 0 0 0 2.25 2.25Z',
  },
  {
    name: 'review',
    to: '/review',
    label: '练后复盘',
    subLabel: 'Review',
    shortcut: '3',
    iconPath:
      'M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 0 1 3 19.875v-6.75ZM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 0 1-1.125-1.125V8.625ZM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 0 1-1.125-1.125V4.125Z',
  },
  {
    name: 'analytics',
    to: '/analytics',
    label: '周期趋势',
    subLabel: 'Analytics',
    shortcut: '4',
    iconPath:
      'M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 0 1 2.25-2.25h13.5A2.25 2.25 0 0 1 21 7.5v11.25m-18 0A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75m-18 0v-7.5A2.25 2.25 0 0 1 5.25 9h13.5A2.25 2.25 0 0 1 21 11.25v7.5',
  },
  {
    name: 'profile-plan',
    to: '/plan',
    label: '画像与计划',
    subLabel: 'Profile & Plan',
    shortcut: '5',
    iconPath:
      'M15.75 6a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0ZM4.501 20.118a7.5 7.5 0 0 1 14.998 0A17.933 17.933 0 0 1 12 21.75c-2.676 0-5.216-.584-7.499-1.632ZM19.5 9.75h3m-1.5-1.5v3',
  },
]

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
