/** @type {import('tailwindcss').Config} */

// Theme tokens are CSS variables defined in src/style.css:
//   :root      -> light theme (default, Linear light neutral)
//   html.dark  -> dark theme (Linear graphite)
// Components keep using semantic classes (bg-linear-panel, text-emerald-200, ...);
// switching the `dark` class on <html> re-resolves every token in one frame.
const token = (name) => `rgb(var(--c-${name}) / <alpha-value>)`

export default {
  content: ['./index.html', './src/**/*.{vue,ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        obsidian: {
          950: '#08090A',
          900: '#0F1012',
          850: '#141518',
          800: '#1A1C20',
          700: '#26282E',
        },
        linear: {
          canvas: token('canvas'),
          panel: token('panel'),
          surface: token('surface'),
          elevated: token('elevated'),
          hover: token('hover'),
          inset: token('inset'),
          accent: token('accent'),
          'accent-hover': token('accent-hover'),
          'accent-soft': token('accent-soft'),
          ink: token('ink'),
          muted: token('muted'),
          subtle: token('subtle'),
        },
        // Overlay tint: white on dark surfaces, near-black on light surfaces.
        tint: token('tint'),
        athletic: {
          emerald: '#22C55E',
          amber: '#F59E0B',
          crimson: '#F43F5E',
          cyan: '#06B6D4',
          sky: '#38BDF8',
        },
        // Semantic status text shades are theme-aware: on dark they keep the
        // original bright Tailwind shades; on light they resolve to darker
        // shades that satisfy WCAG AA >= 4.5:1 on light surfaces.
        emerald: {
          100: token('emerald-100'),
          200: token('emerald-200'),
          300: token('emerald-300'),
        },
        amber: {
          100: token('amber-100'),
          200: token('amber-200'),
          300: token('amber-300'),
        },
        rose: {
          50: token('rose-50'),
          100: token('rose-100'),
          200: token('rose-200'),
          300: token('rose-300'),
        },
        indigo: {
          100: token('indigo-100'),
          200: token('indigo-200'),
        },
        cyan: {
          200: token('cyan-200'),
          300: token('cyan-300'),
        },
      },
      fontFamily: {
        sans: [
          'Inter',
          '-apple-system',
          'BlinkMacSystemFont',
          'Segoe UI',
          'PingFang SC',
          'Hiragino Sans GB',
          'Microsoft YaHei',
          'system-ui',
          'sans-serif',
        ],
        mono: [
          'JetBrains Mono',
          'SFMono-Regular',
          'Menlo',
          'Monaco',
          'Consolas',
          'ui-monospace',
          'monospace',
        ],
      },
      boxShadow: {
        'linear-card': 'var(--shadow-card)',
        'linear-elevated': 'var(--shadow-elevated)',
        'linear-btn': 'var(--shadow-btn)',
        frame: 'var(--shadow-frame)',
        'inset-highlight': 'var(--shadow-inset-highlight)',
      },
    },
  },
  plugins: [],
}
