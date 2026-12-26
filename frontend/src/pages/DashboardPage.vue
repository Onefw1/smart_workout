<script setup lang="ts">
import { useSandboxStore } from '@/stores/sandboxStore'

const sandboxStore = useSandboxStore()
</script>

<template>
  <section class="space-y-6">
    <div class="grid gap-4 md:grid-cols-3">
      <div class="rounded-2xl border border-obsidian-700 bg-obsidian-850 p-5">
        <p class="text-xs font-mono uppercase tracking-wider text-slate-400">Active Persona</p>
        <p class="mt-2 text-xl font-semibold text-slate-50">
          {{ sandboxStore.activePersona?.display_name ?? '加载中...' }}
        </p>
        <p class="mt-1 text-xs text-slate-400">
          {{ sandboxStore.activePersona?.description ?? '等待后端沙盒角色初始化响应。' }}
        </p>
      </div>

      <div class="rounded-2xl border border-obsidian-700 bg-obsidian-850 p-5">
        <p class="text-xs font-mono uppercase tracking-wider text-slate-400">Baseline Readiness</p>
        <p
          class="mt-2 font-mono text-3xl font-bold"
          :class="
            sandboxStore.activePersona?.readiness_level === 'overtrained'
              ? 'text-athletic-crimson'
              : 'text-athletic-emerald'
          "
        >
          {{ sandboxStore.activePersona ? `${sandboxStore.activePersona.readiness_score} / 100` : '--' }}
        </p>
        <p class="mt-1 text-xs text-slate-400">
          红区肌群数：{{ sandboxStore.activePersona?.red_muscle_count ?? '--' }}（切片 2 接入 72h 衰减引擎）
        </p>
      </div>

      <div class="rounded-2xl border border-obsidian-700 bg-obsidian-850 p-5">
        <p class="text-xs font-mono uppercase tracking-wider text-slate-400">Orchestration Mode</p>
        <p class="mt-2 font-mono text-xl font-semibold text-athletic-sky">
          {{ sandboxStore.health?.llm_mode ?? 'checking...' }}
        </p>
        <p class="mt-1 text-xs text-slate-400">
          数据库状态：{{ sandboxStore.health?.database ?? '--' }} · 版本 {{ sandboxStore.health?.app_version ?? '--' }}
        </p>
      </div>
    </div>

    <div class="rounded-2xl border border-dashed border-obsidian-700 bg-obsidian-900/60 p-6">
      <h2 class="text-base font-semibold text-slate-100">Dashboard 智能状态总览（切片 1 占位工作区）</h2>
      <p class="mt-2 text-sm text-slate-300">
        本视图后续将在切片 2 承载综合准备度 KPI、10 肌群前后视图 SVG 72 小时疲劳热力图、快捷状态胶囊与课表变更 Diff 对比卡片。
      </p>
    </div>
  </section>
</template>
