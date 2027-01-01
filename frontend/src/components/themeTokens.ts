// Pure TypeScript theme tokens, palettes and WCAG contrast helpers.
// Zero DOM / Vue / Pinia dependencies so it can be unit-tested in Node.
// Neutral surface tokens mirror the CSS variables in src/style.css.

export type ThemeMode = 'light' | 'dark'

export const DEFAULT_THEME: ThemeMode = 'light'
export const THEME_STORAGE_KEY = 'sfc:theme'

export function normalizeTheme(raw: unknown): ThemeMode {
  return raw === 'dark' ? 'dark' : DEFAULT_THEME
}

export function oppositeTheme(theme: ThemeMode): ThemeMode {
  return theme === 'dark' ? 'light' : 'dark'
}

export interface ThemeTokenSet {
  canvas: string
  panel: string
  surface: string
  elevated: string
  hover: string
  inset: string
  ink: string
  muted: string
  subtle: string
  accent: string
  accentHover: string
  accentSoft: string
  accentBright: string
  onAccent: string
  tint: string
  emerald100: string
  emerald200: string
  emerald300: string
  amber100: string
  amber200: string
  amber300: string
  rose50: string
  rose100: string
  rose200: string
  rose300: string
  indigo100: string
  indigo200: string
  cyan200: string
  cyan300: string
}

export const THEME_TOKENS: Record<ThemeMode, ThemeTokenSet> = {
  light: {
    canvas: '#F7F7F8',
    panel: '#FFFFFF',
    surface: '#FFFFFF',
    elevated: '#FFFFFF',
    hover: '#EEF0F3',
    inset: '#F4F4F6',
    ink: '#17181C',
    muted: '#575D68',
    subtle: '#5E6572',
    accent: '#5863CE',
    accentHover: '#4A55BE',
    accentSoft: '#4651BE',
    accentBright: '#5E6AD2',
    onAccent: '#FFFFFF',
    tint: '#0F172A',
    emerald100: '#064E3B',
    emerald200: '#065F46',
    emerald300: '#047857',
    amber100: '#78350F',
    amber200: '#92400E',
    amber300: '#B45309',
    rose50: '#881337',
    rose100: '#9F1239',
    rose200: '#BE123C',
    rose300: '#D1193F',
    indigo100: '#3730A3',
    indigo200: '#4338CA',
    cyan200: '#155E75',
    cyan300: '#0E7490',
  },
  dark: {
    canvas: '#08090A',
    panel: '#0F1012',
    surface: '#141518',
    elevated: '#191B1F',
    hover: '#1F2127',
    inset: '#0A0B0D',
    ink: '#F7F8F8',
    muted: '#9BA1AB',
    subtle: '#888E98',
    accent: '#5E6AD2',
    accentHover: '#6E7BF2',
    accentSoft: '#828FFF',
    accentBright: '#606CD6',
    onAccent: '#FFFFFF',
    tint: '#FFFFFF',
    emerald100: '#D1FAE5',
    emerald200: '#A7F3D0',
    emerald300: '#6EE7B7',
    amber100: '#FEF3C7',
    amber200: '#FDE68A',
    amber300: '#FCD34D',
    rose50: '#FFF1F2',
    rose100: '#FFE4E6',
    rose200: '#FECDD3',
    rose300: '#FDA4AF',
    indigo100: '#E0E7FF',
    indigo200: '#C7D2FE',
    cyan200: '#A5F3FC',
    cyan300: '#67E8F9',
  },
}

export function hexToRgb(hex: string): [number, number, number] {
  const normalized = hex.replace('#', '')
  const value = normalized.length === 3
    ? normalized.split('').map((c) => c + c).join('')
    : normalized
  const parsed = Number.parseInt(value, 16)
  return [(parsed >> 16) & 255, (parsed >> 8) & 255, parsed & 255]
}

function channelToLinear(channel: number): number {
  const scaled = channel / 255
  return scaled <= 0.03928 ? scaled / 12.92 : Math.pow((scaled + 0.055) / 1.055, 2.4)
}

export function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex)
  return 0.2126 * channelToLinear(r) + 0.7152 * channelToLinear(g) + 0.0722 * channelToLinear(b)
}

export function contrastRatio(foreground: string, background: string): number {
  const l1 = relativeLuminance(foreground)
  const l2 = relativeLuminance(background)
  const lighter = Math.max(l1, l2)
  const darker = Math.min(l1, l2)
  return (lighter + 0.05) / (darker + 0.05)
}

/** Composites `foreground` at `alpha` over an opaque `background`, returning a hex color. */
export function blendOver(foreground: string, alpha: number, background: string): string {
  const fg = hexToRgb(foreground)
  const bg = hexToRgb(background)
  const mixed = fg.map((channel, idx) => {
    const base = bg[idx] ?? 0
    return Math.round(channel * alpha + base * (1 - alpha))
  })
  return `#${mixed.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`
}

export interface ChartPalette {
  tooltipBg: string
  tooltipBorder: string
  tooltipText: string
  axisText: string
  axisName: string
  axisLine: string
  splitLine: string
  legendText: string
  accentLine: string
  accentSoft: string
  accentDotRing: string
  accentAreaTop: string
  accentAreaBottom: string
  forecastAreaFill: string
  qualityLine: string
  qualityDotRing: string
  qualityAreaTop: string
  qualityAreaBottom: string
  amberLine: string
  readinessDotRing: string
  roseLine: string
  markLineColor: string
  markLineLabelText: string
  markLineLabelBg: string
  markLineLabelBorder: string
  scorePointSelectedRing: string
  scorePointErrorRing: string
  scorePointOkRing: string
  barSelectedFill: string
  barSelectedBorder: string
  barMutedFill: string
  barMutedBorder: string
  barErrorFill: string
  barErrorBorder: string
  riskOvertrainingItem: string
  riskOvertrainingLabel: string
  riskPlateauItem: string
  riskPlateauLabel: string
  tooltipTagForecast: string
  tooltipTagHistory: string
  tooltipTagError: string
  tooltipTagOk: string
  tooltipErrorText: string
  tooltipValueAccent: string
  tooltipValueQuality: string
  tooltipValueReadiness: string
  comparisonLine: string
  comparisonLabelText: string
}

export const CHART_PALETTES: Record<ThemeMode, ChartPalette> = {
  light: {
    tooltipBg: '#FFFFFF',
    tooltipBorder: 'rgba(15, 23, 42, 0.12)',
    tooltipText: '#17181C',
    axisText: '#575D68',
    axisName: '#5E6572',
    axisLine: 'rgba(15, 23, 42, 0.18)',
    splitLine: 'rgba(15, 23, 42, 0.08)',
    legendText: '#575D68',
    accentLine: '#5E6AD2',
    accentSoft: '#4651BE',
    accentDotRing: '#FFFFFF',
    accentAreaTop: 'rgba(94, 106, 210, 0.18)',
    accentAreaBottom: 'rgba(94, 106, 210, 0)',
    forecastAreaFill: 'rgba(94, 106, 210, 0.05)',
    qualityLine: '#16A34A',
    qualityDotRing: '#FFFFFF',
    qualityAreaTop: 'rgba(22, 163, 74, 0.14)',
    qualityAreaBottom: 'rgba(22, 163, 74, 0)',
    amberLine: '#D97706',
    readinessDotRing: '#FFFFFF',
    roseLine: '#E11D48',
    markLineColor: 'rgba(15, 23, 42, 0.35)',
    markLineLabelText: '#3F4654',
    markLineLabelBg: 'rgba(255, 255, 255, 0.96)',
    markLineLabelBorder: 'rgba(15, 23, 42, 0.14)',
    scorePointSelectedRing: '#17181C',
    scorePointErrorRing: '#9F1239',
    scorePointOkRing: '#065F46',
    barSelectedFill: 'rgba(94, 106, 210, 0.32)',
    barSelectedBorder: '#4651BE',
    barMutedFill: 'rgba(94, 106, 210, 0.16)',
    barMutedBorder: 'rgba(70, 81, 190, 0.45)',
    barErrorFill: 'rgba(225, 29, 72, 0.16)',
    barErrorBorder: '#BE123C',
    riskOvertrainingItem: '#E11D48',
    riskOvertrainingLabel: '#FFF1F2',
    riskPlateauItem: '#D97706',
    riskPlateauLabel: '#0F172A',
    tooltipTagForecast: '#4651BE',
    tooltipTagHistory: '#15803D',
    tooltipTagError: '#9F1239',
    tooltipTagOk: '#15803D',
    tooltipErrorText: '#9F1239',
    tooltipValueAccent: '#4651BE',
    tooltipValueQuality: '#15803D',
    tooltipValueReadiness: '#B45309',
    comparisonLine: '#6D28D9',
    comparisonLabelText: '#FFFFFF',
  },
  dark: {
    tooltipBg: '#111215',
    tooltipBorder: 'rgba(255, 255, 255, 0.12)',
    tooltipText: '#F7F8F8',
    axisText: '#8A8F98',
    axisName: '#62666D',
    axisLine: 'rgba(255, 255, 255, 0.1)',
    splitLine: 'rgba(255, 255, 255, 0.05)',
    legendText: '#8A8F98',
    accentLine: '#7481EC',
    accentSoft: '#828FFF',
    accentDotRing: '#0F1012',
    accentAreaTop: 'rgba(94, 106, 210, 0.22)',
    accentAreaBottom: 'rgba(94, 106, 210, 0)',
    forecastAreaFill: 'rgba(94, 106, 210, 0.06)',
    qualityLine: '#22C55E',
    qualityDotRing: '#0F172A',
    qualityAreaTop: 'rgba(34, 197, 94, 0.16)',
    qualityAreaBottom: 'rgba(34, 197, 94, 0)',
    amberLine: '#F59E0B',
    readinessDotRing: '#0F172A',
    roseLine: '#F43F5E',
    markLineColor: '#62666D',
    markLineLabelText: '#D0D6E0',
    markLineLabelBg: 'rgba(15, 16, 18, 0.94)',
    markLineLabelBorder: 'rgba(255, 255, 255, 0.12)',
    scorePointSelectedRing: '#F8FAFC',
    scorePointErrorRing: '#FDA4AF',
    scorePointOkRing: '#86EFAC',
    barSelectedFill: 'rgba(94, 106, 210, 0.55)',
    barSelectedBorder: '#828FFF',
    barMutedFill: 'rgba(94, 106, 210, 0.22)',
    barMutedBorder: 'rgba(130, 143, 255, 0.55)',
    barErrorFill: 'rgba(244, 63, 94, 0.24)',
    barErrorBorder: '#FB7185',
    riskOvertrainingItem: '#F43F5E',
    riskOvertrainingLabel: '#FFF1F2',
    riskPlateauItem: '#F59E0B',
    riskPlateauLabel: '#0F172A',
    tooltipTagForecast: '#828FFF',
    tooltipTagHistory: '#4ADE80',
    tooltipTagError: '#FDA4AF',
    tooltipTagOk: '#4ADE80',
    tooltipErrorText: '#FDA4AF',
    tooltipValueAccent: '#828FFF',
    tooltipValueQuality: '#4ADE80',
    tooltipValueReadiness: '#FBBF24',
    comparisonLine: '#A78BFA',
    comparisonLabelText: '#0F1012',
  },
}

export function getChartPalette(theme: ThemeMode): ChartPalette {
  return CHART_PALETTES[theme]
}

/**
 * Canvas 2D HUD palette used by the live trainer overlay and archived
 * snapshots. Bone colors stay identical in both themes because they are drawn
 * over video frames; only the glass pill / caption surfaces follow the theme.
 */
export interface PoseHudPalette {
  pillBg: string
  pillTextOk: string
  pillTextError: string
  jointCore: string
  snapshotBadgeBg: string
  snapshotBadgeText: string
  snapshotBadgeStroke: string
}

export const POSE_HUD_PALETTES: Record<ThemeMode, PoseHudPalette> = {
  light: {
    pillBg: 'rgba(255, 255, 255, 0.92)',
    pillTextOk: '#065F46',
    pillTextError: '#9F1239',
    jointCore: '#FFFFFF',
    snapshotBadgeBg: 'rgba(255, 255, 255, 0.94)',
    snapshotBadgeText: '#17181C',
    snapshotBadgeStroke: 'rgba(225, 29, 72, 0.85)',
  },
  dark: {
    pillBg: 'rgba(9, 13, 22, 0.84)',
    pillTextOk: '#DCFCE7',
    pillTextError: '#FFE4E6',
    jointCore: '#090D16',
    snapshotBadgeBg: 'rgba(9, 13, 22, 0.88)',
    snapshotBadgeText: '#F8FAFC',
    snapshotBadgeStroke: 'rgba(244, 63, 94, 0.85)',
  },
}

export function getPoseHudPalette(theme: ThemeMode): PoseHudPalette {
  return POSE_HUD_PALETTES[theme]
}

/** Lighting / material palette for the three.js muscle heatmap scene. */
export interface Body3dPalette {
  hemiSky: number
  hemiGround: number
  hemiIntensity: number
  keyColor: number
  keyIntensity: number
  fillColor: number
  fillIntensity: number
  rimColor: number
  rimIntensity: number
  exposure: number
  bodyColor: number
  bodyRoughness: number
  bodyMetalness: number
  wireColor: number
  wireOpacity: number
  pedestalInnerColor: number
  pedestalInnerOpacity: number
  pedestalOuterColor: number
  pedestalOuterOpacity: number
}

export const BODY_3D_PALETTES: Record<ThemeMode, Body3dPalette> = {
  light: {
    hemiSky: 0xffffff,
    hemiGround: 0xd9dee8,
    hemiIntensity: 1.05,
    keyColor: 0xffffff,
    keyIntensity: 1.15,
    fillColor: 0xf1f5ff,
    fillIntensity: 0.4,
    rimColor: 0x6366f1,
    rimIntensity: 0.7,
    exposure: 1.0,
    bodyColor: 0xcfd5e0,
    bodyRoughness: 0.62,
    bodyMetalness: 0.08,
    wireColor: 0x475569,
    wireOpacity: 0.2,
    pedestalInnerColor: 0x5863ce,
    pedestalInnerOpacity: 0.32,
    pedestalOuterColor: 0x64748b,
    pedestalOuterOpacity: 0.25,
  },
  dark: {
    hemiSky: 0xdbeafe,
    hemiGround: 0x17191e,
    hemiIntensity: 1.15,
    keyColor: 0xf8fafc,
    keyIntensity: 1.35,
    fillColor: 0xe0e7ff,
    fillIntensity: 0.55,
    rimColor: 0x818cf8,
    rimIntensity: 1.6,
    exposure: 1.08,
    bodyColor: 0x1e2129,
    bodyRoughness: 0.78,
    bodyMetalness: 0.22,
    wireColor: 0x475569,
    wireOpacity: 0.08,
    pedestalInnerColor: 0x6366f1,
    pedestalInnerOpacity: 0.28,
    pedestalOuterColor: 0x94a3b8,
    pedestalOuterOpacity: 0.14,
  },
}

export function getBody3dPalette(theme: ThemeMode): Body3dPalette {
  return BODY_3D_PALETTES[theme]
}
