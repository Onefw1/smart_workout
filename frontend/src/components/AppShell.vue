<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { RouterView } from 'vue-router'
import CoachCopilotDrawer from '@/components/CoachCopilotDrawer.vue'
import SideNavRail from '@/components/SideNavRail.vue'
import TopSandboxBar from '@/components/TopSandboxBar.vue'
import DemoTourOverlay from '@/components/tour/DemoTourOverlay.vue'
import { useSandboxStore } from '@/stores/sandboxStore'

const sandboxStore = useSandboxStore()
const isTourActive = ref(false)

function startDemoTour(): void {
  isTourActive.value = true
}

onMounted(() => {
  void sandboxStore.initialize()
})
</script>

<template>
  <div class="flex min-h-screen w-full overflow-x-hidden bg-linear-canvas text-linear-ink">
    <SideNavRail />

    <div
      class="relative flex min-w-0 flex-1 flex-col bg-linear-panel md:my-2 md:mr-2 md:overflow-hidden md:rounded-xl md:border md:border-tint/[0.07] md:shadow-frame"
    >
      <!-- Subtle Linear ambient top glow -->
      <div class="ambient-glow pointer-events-none absolute inset-x-0 top-0 h-44" aria-hidden="true" />

      <TopSandboxBar @start-tour="startDemoTour" />

      <div
        v-if="sandboxStore.errorMessage"
        class="relative z-10 mx-6 mt-3 flex items-center gap-2 rounded-lg border border-athletic-crimson/35 bg-athletic-crimson/[0.08] px-3.5 py-2 text-xs text-rose-200"
      >
        <span class="h-1.5 w-1.5 shrink-0 rounded-full bg-athletic-crimson" />
        <span>{{ sandboxStore.errorMessage }}</span>
      </div>

      <div
        v-if="sandboxStore.lastFeedback"
        class="relative z-10 mx-6 mt-3 flex items-center gap-2 rounded-lg border border-athletic-emerald/35 bg-athletic-emerald/[0.08] px-3.5 py-2 text-xs text-emerald-200"
      >
        <span class="h-1.5 w-1.5 shrink-0 rounded-full bg-athletic-emerald" />
        <span>{{ sandboxStore.lastFeedback }}</span>
      </div>

      <main class="relative z-10 min-w-0 flex-1 px-5 py-5 lg:px-7 lg:py-6">
        <RouterView v-slot="{ Component }">
          <Transition name="route-fade" mode="out-in">
            <component :is="Component" />
          </Transition>
        </RouterView>
      </main>
    </div>

    <CoachCopilotDrawer />
    <DemoTourOverlay v-model:active="isTourActive" />
  </div>
</template>
