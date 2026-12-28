import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  BODY_3D_PALETTES,
  CHART_PALETTES,
  DEFAULT_THEME,
  POSE_HUD_PALETTES,
  THEME_STORAGE_KEY,
  THEME_TOKENS,
  blendOver,
  contrastRatio,
  getBody3dPalette,
  getChartPalette,
  getPoseHudPalette,
  normalizeTheme,
  oppositeTheme,
  type ThemeTokenSet,
} from '@/components/themeTokens'
import { useThemeStore } from '@/stores/themeStore'

class MemoryStorage {
  private readonly map = new Map<string, string>()
  getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) ?? null) : null
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value))
  }
  removeItem(key: string): void {
    this.map.delete(key)
  }
  clear(): void {
    this.map.clear()
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null
  }
  get length(): number {
    return this.map.size
  }
}

function createFakeDocument() {
  const classes = new Set<string>()
  const root = {
    classList: {
      toggle(name: string, force?: boolean): boolean {
        if (force === undefined) {
          if (classes.has(name)) {
            classes.delete(name)
            return false
          }
          classes.add(name)
          return true
        }
        if (force) {
          classes.add(name)
        } else {
          classes.delete(name)
        }
        return force
      },
      contains(name: string): boolean {
        return classes.has(name)
      },
    },
    dataset: {} as Record<string, string>,
    style: {} as Record<string, string>,
  }
  return { root, classes }
}

const ATHLETIC = {
  emerald: '#22C55E',
  amber: '#F59E0B',
  crimson: '#F43F5E',
  cyan: '#06B6D4',
}

function tokenPairsForContrast(theme: 'light' | 'dark'): Array<[string, string, string]> {
  const t = THEME_TOKENS[theme]
  const pairs: Array<[string, string, string]> = []
  const surfaces = ['canvas', 'panel', 'surface', 'elevated', 'hover', 'inset'] as const
  const bodyTexts = ['ink', 'muted', 'subtle'] as const
  for (const fg of bodyTexts) {
    for (const bg of surfaces) {
      pairs.push([`${fg} on ${bg}`, t[fg], t[bg]])
    }
  }
  for (const bg of ['canvas', 'panel', 'surface'] as const) {
    pairs.push([`accentSoft on ${bg}`, t.accentSoft, t[bg]])
  }
  pairs.push(['white on accent', '#FFFFFF', t.accent])
  const statuses = [
    'emerald100',
    'emerald200',
    'emerald300',
    'amber100',
    'amber200',
    'amber300',
    'rose50',
    'rose100',
    'rose200',
    'rose300',
    'indigo100',
    'indigo200',
    'cyan200',
    'cyan300',
  ] as const
  for (const fg of statuses) {
    for (const bg of ['canvas', 'panel'] as const) {
      pairs.push([`${fg} on ${bg}`, t[fg], t[bg]])
    }
  }
  // Status text over its tinted badge surface (e.g. bg-athletic-emerald/[0.08])
  pairs.push(['emerald200 on emerald tint', t.emerald200, blendOver(ATHLETIC.emerald, 0.08, t.panel)])
  pairs.push(['amber200 on amber tint', t.amber200, blendOver(ATHLETIC.amber, 0.08, t.panel)])
  pairs.push(['rose200 on crimson tint', t.rose200, blendOver(ATHLETIC.crimson, 0.08, t.panel)])
  pairs.push(['indigo200 on accent tint', t.indigo200, blendOver(t.accent, 0.12, t.panel)])
  pairs.push(['cyan200 on cyan tint', t.cyan200, blendOver(ATHLETIC.cyan, 0.08, t.panel)])
  return pairs
}

function camelToKebab(name: string): string {
  return name
    .replace(/([a-z])([A-Z])/g, '$1-$2')
    .replace(/([a-z])(\d)/g, '$1-$2')
    .toLowerCase()
}

function rgbChannelsToHex(channels: string): string {
  const parts = channels.trim().split(/\s+/).map(Number)
  return `#${parts.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`
}

function parseCssBlock(css: string, selector: string): Record<string, string> {
  const start = css.indexOf(selector)
  const open = css.indexOf('{', start)
  const close = css.indexOf('}', open)
  const body = css.slice(open + 1, close)
  const result: Record<string, string> = {}
  for (const match of body.matchAll(/--c-([a-z0-9-]+):\s*([0-9 ]+);/g)) {
    const name = match[1]
    const value = match[2]
    if (name && value) {
      result[name] = rgbChannelsToHex(value)
    }
  }
  return result
}

describe('Theme tokens, palettes and store (AC-NFR-06)', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('exposes light as the default theme and normalizes unknown values', () => {
    expect(DEFAULT_THEME).toBe('light')
    expect(normalizeTheme(null)).toBe('light')
    expect(normalizeTheme('dark')).toBe('dark')
    expect(normalizeTheme('light')).toBe('light')
    expect(normalizeTheme('sepia')).toBe('light')
    expect(oppositeTheme('light')).toBe('dark')
    expect(oppositeTheme('dark')).toBe('light')
  })

  it('keeps themeTokens.ts free of DOM / Vue / Pinia / chart / three imports', () => {
    const source = readFileSync(
      resolve(__dirname, '../src/components/themeTokens.ts'),
      'utf-8',
    )
    const forbidden = [
      /\bwindow\b/,
      /\bdocument\b/,
      /\blocalStorage\b/,
      /from\s+['"]vue['"]/,
      /from\s+['"]pinia['"]/,
      /from\s+['"]echarts['"]/,
      /from\s+['"]three['"]/,
    ]
    for (const pattern of forbidden) {
      expect(source, `themeTokens.ts must not reference ${pattern}`).not.toMatch(pattern)
    }
  })

  it('mirrors every TypeScript token in style.css for both light and dark themes', () => {
    const css = readFileSync(resolve(__dirname, '../src/style.css'), 'utf-8')
    const lightCss = parseCssBlock(css, ':root {')
    const darkCss = parseCssBlock(css, 'html.dark {')
    for (const theme of ['light', 'dark'] as const) {
      const cssMap = theme === 'light' ? lightCss : darkCss
      const tokens = THEME_TOKENS[theme]
      for (const key of Object.keys(tokens) as Array<keyof ThemeTokenSet>) {
        const kebab = camelToKebab(key)
        expect(cssMap[kebab], `style.css missing --c-${kebab} for ${theme}`).toBe(tokens[key])
      }
    }
  })

  it('meets WCAG AA 4.5:1 for text and status tokens in both themes', () => {
    for (const theme of ['light', 'dark'] as const) {
      for (const [label, fg, bg] of tokenPairsForContrast(theme)) {
        const ratio = contrastRatio(fg, bg)
        expect(ratio, `[${theme}] ${label} (${fg} on ${bg}) = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5)
      }
    }
  })

  it('defaults to light, toggles instantly to dark and persists to localStorage', () => {
    const storage = new MemoryStorage()
    const fakeDoc = createFakeDocument()
    vi.stubGlobal('localStorage', storage)
    vi.stubGlobal('document', { documentElement: fakeDoc.root })

    const store = useThemeStore()
    expect(store.theme).toBe('light')
    expect(store.isDark).toBe(false)
    expect(store.themeRevision).toBe(0)
    expect(fakeDoc.classes.has('dark')).toBe(false)

    store.toggleTheme()
    expect(store.theme).toBe('dark')
    expect(store.isDark).toBe(true)
    expect(store.themeRevision).toBe(1)
    expect(storage.getItem(THEME_STORAGE_KEY)).toBe('dark')
    expect(fakeDoc.classes.has('dark')).toBe(true)
    expect(fakeDoc.root.dataset.theme).toBe('dark')

    store.toggleTheme()
    expect(store.theme).toBe('light')
    expect(store.themeRevision).toBe(2)
    expect(storage.getItem(THEME_STORAGE_KEY)).toBe('light')
    expect(fakeDoc.classes.has('dark')).toBe(false)

    store.setTheme('light')
    expect(store.themeRevision).toBe(2)
  })

  it('restores persisted theme on init and ignores invalid stored values', () => {
    const storage = new MemoryStorage()
    const fakeDoc = createFakeDocument()
    vi.stubGlobal('localStorage', storage)
    vi.stubGlobal('document', { documentElement: fakeDoc.root })

    storage.setItem(THEME_STORAGE_KEY, 'dark')
    setActivePinia(createPinia())
    const store = useThemeStore()
    store.initTheme()
    expect(store.theme).toBe('dark')
    expect(fakeDoc.classes.has('dark')).toBe(true)

    storage.setItem(THEME_STORAGE_KEY, 'not-a-theme')
    setActivePinia(createPinia())
    const fallbackStore = useThemeStore()
    fallbackStore.initTheme()
    expect(fallbackStore.theme).toBe('light')
    expect(fakeDoc.classes.has('dark')).toBe(false)
  })

  it('returns complete, distinct chart / HUD / 3D palettes per theme', () => {
    for (const theme of ['light', 'dark'] as const) {
      const chart = getChartPalette(theme)
      const values = Object.values(chart)
      expect(values.length).toBeGreaterThanOrEqual(30)
      expect(values.every((v) => typeof v === 'string' && v.length > 0)).toBe(true)

      const hud = getPoseHudPalette(theme)
      expect(hud.pillBg.length).toBeGreaterThan(0)
      expect(hud.snapshotBadgeText).toMatch(/^#[0-9A-Fa-f]{6}$/)

      const body3d = getBody3dPalette(theme)
      expect(body3d.exposure).toBeGreaterThan(0)
      expect(body3d.bodyColor).toBeGreaterThan(0)
    }

    expect(CHART_PALETTES.light.tooltipBg).toBe('#FFFFFF')
    expect(CHART_PALETTES.dark.tooltipBg).toBe('#111215')
    expect(CHART_PALETTES.light.axisText).not.toBe(CHART_PALETTES.dark.axisText)
    expect(CHART_PALETTES.light.qualityLine).not.toBe(CHART_PALETTES.dark.qualityLine)
    expect(POSE_HUD_PALETTES.light.pillBg).not.toBe(POSE_HUD_PALETTES.dark.pillBg)
    expect(BODY_3D_PALETTES.light.bodyColor).not.toBe(BODY_3D_PALETTES.dark.bodyColor)
    expect(BODY_3D_PALETTES.light.exposure).not.toBe(BODY_3D_PALETTES.dark.exposure)
  })
})
