<script setup lang="ts">
import { useSandboxStore } from '@/stores/sandboxStore'

const sandboxStore = useSandboxStore()
</script>

<template>
  <section class="space-y-4">
    <div class="rounded-2xl border border-obsidian-700 bg-obsidian-850 p-6">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="text-base font-semibold text-slate-50">Session Review 练后诊断复盘（切片 1 占位路由）</h2>
        <span class="rounded-full border border-athletic-amber/40 bg-athletic-amber/10 px-3 py-1 font-mono text-xs text-amber-200">
          Active: {{ sandboxStore.activePersonaKey }}
        </span>
      </div>
      <p class="mt-3 text-sm text-slate-300">
        单组综合诊断摘要、ECharts 5 逐次动作质量/耗时双指标时间轴、力竭拐点自动标红与异常抓拍快照联动对照将在复盘切片实现。
      </p>
    </div>
  </section>
</template>
