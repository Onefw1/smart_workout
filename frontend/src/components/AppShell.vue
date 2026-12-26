<script setup lang="ts">
import { onMounted } from 'vue'
import SideNavRail from '@/components/SideNavRail.vue'
import TopSandboxBar from '@/components/TopSandboxBar.vue'
import { useSandboxStore } from '@/stores/sandboxStore'

const sandboxStore = useSandboxStore()

onMounted(() => {
  void sandboxStore.initialize()
})
</script>

<template>
  <div class="flex min-h-screen w-full overflow-x-hidden bg-obsidian-950 text-slate-100">
    <SideNavRail />

    <div class="flex min-w-0 flex-1 flex-col">
      <TopSandboxBar />

      <div
        v-if="sandboxStore.errorMessage"
        class="mx-6 mt-4 rounded-xl border border-athletic-crimson/50 bg-athletic-crimson/10 px-4 py-2.5 text-xs text-rose-200"
      >
        {{ sandboxStore.errorMessage }}
      </div>

      <div
        v-if="sandboxStore.lastFeedback"
        class="mx-6 mt-4 rounded-xl border border-athletic-emerald/40 bg-athletic-emerald/10 px-4 py-2.5 text-xs text-emerald-200"
      >
        {{ sandboxStore.lastFeedback }}
      </div>

      <main class="min-w-0 flex-1 p-6">
        <slot />
      </main>
    </div>
  </div>
</template>
