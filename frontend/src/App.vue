<script setup lang="ts">
import AppShell from '@/components/AppShell.vue'
import { useThemeStore } from '@/stores/themeStore'

const themeStore = useThemeStore()
themeStore.initTheme()
</script>

<template>
  <AppShell>
    <RouterView />
  </AppShell>
</template>
