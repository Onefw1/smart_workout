<script setup lang="ts">
import { useSandboxStore } from '@/stores/sandboxStore'

const sandboxStore = useSandboxStore()
</script>

<template>
  <section class="space-y-4">
    <div class="rounded-2xl border border-obsidian-700 bg-obsidian-850 p-6">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="text-base font-semibold text-slate-50">Analytics &amp; Plan 周期趋势与追溯（切片 1 占位路由）</h2>
        <span class="rounded-full border border-athletic-emerald/40 bg-athletic-emerald/10 px-3 py-1 font-mono text-xs text-emerald-200">
          Active: {{ sandboxStore.activePersonaKey }}
        </span>
      </div>
      <p class="mt-3 text-sm text-slate-300">
        近 4 周实测 + 未来 2 周确定性虚线预测 ECharts 5 看板、平台期/过劳风险预警、7 天周训练课表与可展开智能调优审计日志将在周期分析切片实现。
      </p>
    </div>
  </section>
</template>
