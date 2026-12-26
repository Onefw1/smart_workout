<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'

interface NavItem {
  name: string
  to: string
  label: string
  subLabel: string
  iconPath: string
}

const route = useRoute()

const navItems: NavItem[] = [
  {
    name: 'dashboard',
    to: '/',
    label: '总览',
    subLabel: 'Dashboard',
    iconPath:
      'M3.75 6A2.25 2.25 0 0 1 6 3.75h2.25A2.25 2.25 0 0 1 10.5 6v2.25a2.25 2.25 0 0 1-2.25 2.25H6a2.25 2.25 0 0 1-2.25-2.25V6ZM3.75 15.75A2.25 2.25 0 0 1 6 13.5h2.25a2.25 2.25 0 0 1 2.25 2.25V18a2.25 2.25 0 0 1-2.25 2.25H6A2.25 2.25 0 0 1 3.75 18v-2.25ZM13.5 6a2.25 2.25 0 0 1 2.25-2.25H18A2.25 2.25 0 0 1 20.25 6v2.25A2.25 2.25 0 0 1 18 10.5h-2.25a2.25 2.25 0 0 1-2.25-2.25V6ZM13.5 15.75a2.25 2.25 0 0 1 2.25-2.25H18a2.25 2.25 0 0 1 2.25 2.25V18A2.25 2.25 0 0 1 18 20.25h-2.25A2.25 2.25 0 0 1 13.5 18v-2.25Z',
  },
  {
    name: 'trainer',
    to: '/trainer',
    label: '纠偏',
    subLabel: 'AI Trainer',
    iconPath:
      'm15.75 10.5 4.72-4.72a.75.75 0 0 1 1.28.53v11.38a.75.75 0 0 1-1.28.53l-4.72-4.72M4.5 18.75h9a2.25 2.25 0 0 0 2.25-2.25v-9a2.25 2.25 0 0 0-2.25-2.25h-9A2.25 2.25 0 0 0 2.25 7.5v9a2.25 2.25 0 0 0 2.25 2.25Z',
  },
  {
    name: 'review',
    to: '/review',
    label: '复盘',
    subLabel: 'Review',
    iconPath:
      'M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 0 1 3 19.875v-6.75ZM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 0 1-1.125-1.125V8.625ZM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 0 1-1.125-1.125V4.125Z',
  },
  {
    name: 'analytics',
    to: '/analytics',
    label: '趋势',
    subLabel: 'Analytics',
    iconPath:
      'M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 0 1 2.25-2.25h13.5A2.25 2.25 0 0 1 21 7.5v11.25m-18 0A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75m-18 0v-7.5A2.25 2.25 0 0 1 5.25 9h13.5A2.25 2.25 0 0 1 21 11.25v7.5',
  },
]

const currentRouteName = computed(() => String(route.name ?? ''))
</script>

<template>
  <aside
    class="flex w-24 shrink-0 flex-col items-center border-r border-obsidian-700 bg-obsidian-900/90 py-5"
    aria-label="主导航栏"
  >
    <div
      class="mb-8 flex h-11 w-11 items-center justify-center rounded-xl border border-athletic-cyan/40 bg-athletic-cyan/15 text-athletic-sky shadow-lg shadow-athletic-cyan/10"
      title="smart-fitness-coach"
    >
      <span class="font-mono text-sm font-bold tracking-wider">SF</span>
    </div>

    <nav class="flex flex-1 flex-col gap-3">
      <RouterLink
        v-for="item in navItems"
        :key="item.name"
        :to="item.to"
        class="group flex w-20 flex-col items-center gap-1 rounded-xl border px-2 py-2.5 text-center transition-colors"
        :class="
          currentRouteName === item.name
            ? 'border-athletic-cyan/60 bg-athletic-cyan/15 text-slate-50'
            : 'border-transparent text-slate-400 hover:border-obsidian-700 hover:bg-obsidian-800/80 hover:text-slate-100'
        "
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          fill="none"
          viewBox="0 0 24 24"
          stroke-width="1.75"
          stroke="currentColor"
          class="h-5 w-5"
          :class="currentRouteName === item.name ? 'text-athletic-sky' : 'text-slate-400 group-hover:text-slate-200'"
        >
          <path stroke-linecap="round" stroke-linejoin="round" :d="item.iconPath" />
        </svg>
        <span class="text-xs font-medium leading-tight">{{ item.label }}</span>
        <span class="text-[10px] leading-none text-slate-400">{{ item.subLabel }}</span>
      </RouterLink>
    </nav>

    <div class="mt-auto rounded-lg border border-obsidian-700 bg-obsidian-850 px-2 py-1 text-[10px] font-mono text-slate-400">
      v1.0
    </div>
  </aside>
</template>
