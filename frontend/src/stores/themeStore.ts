import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import {
  DEFAULT_THEME,
  THEME_STORAGE_KEY,
  normalizeTheme,
  oppositeTheme,
  type ThemeMode,
} from '@/components/themeTokens'

function readStoredTheme(): ThemeMode {
  try {
    if (typeof localStorage === 'undefined') {
      return DEFAULT_THEME
    }
    return normalizeTheme(localStorage.getItem(THEME_STORAGE_KEY))
  } catch {
    return DEFAULT_THEME
  }
}

function persistTheme(theme: ThemeMode): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(THEME_STORAGE_KEY, theme)
    }
  } catch {
    // Storage may be unavailable (private mode); theme still works for the session.
  }
}

function applyThemeToDocument(theme: ThemeMode): void {
  if (typeof document === 'undefined') {
    return
  }
  const root = document.documentElement
  root.classList.toggle('dark', theme === 'dark')
  root.dataset.theme = theme
  root.style.colorScheme = theme
}

export const useThemeStore = defineStore('theme', () => {
  const theme = ref<ThemeMode>(readStoredTheme())
  const themeRevision = ref(0)
  const isDark = computed(() => theme.value === 'dark')

  function setTheme(next: ThemeMode): void {
    const normalized = normalizeTheme(next)
    if (normalized !== theme.value) {
      theme.value = normalized
      themeRevision.value += 1
    }
    persistTheme(normalized)
    applyThemeToDocument(normalized)
  }

  function toggleTheme(): void {
    setTheme(oppositeTheme(theme.value))
  }

  function initTheme(): void {
    theme.value = readStoredTheme()
    applyThemeToDocument(theme.value)
  }

  return { theme, isDark, themeRevision, setTheme, toggleTheme, initTheme }
})
