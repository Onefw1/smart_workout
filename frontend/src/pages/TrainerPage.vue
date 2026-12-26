<script setup lang="ts">
import { useSandboxStore } from '@/stores/sandboxStore'

const sandboxStore = useSandboxStore()
</script>

<template>
  <section class="space-y-4">
    <div class="rounded-2xl border border-obsidian-700 bg-obsidian-850 p-6">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="text-base font-semibold text-slate-50">AI Trainer 实时视觉纠偏工作台（切片 1 占位路由）</h2>
        <span class="rounded-full border border-athletic-cyan/40 bg-athletic-cyan/10 px-3 py-1 font-mono text-xs text-athletic-sky">
          Active: {{ sandboxStore.activePersonaKey }}
        </span>
      </div>
      <p class="mt-3 text-sm text-slate-300">
        端侧 MediaPipe Pose 推理、纯 TS 深蹲/俯卧撑生物力学状态机、语义化变色骨骼、动态角度扇形、Web Speech 语音纠偏与离屏 Canvas 异常抓拍将在视觉切片实现。
      </p>
    </div>
  </section>
</template>
