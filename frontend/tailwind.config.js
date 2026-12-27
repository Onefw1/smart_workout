/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{vue,ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // Linear-inspired neutral carbon dark surfaces (replaces blue-tinted slate)
        obsidian: {
          950: '#08090A',
          900: '#0F1012',
          850: '#141518',
          800: '#1A1C20',
          700: '#26282E',
        },
        linear: {
          canvas: '#08090A',
          panel: '#0F1012',
          surface: '#141518',
          elevated: '#191B1F',
          hover: '#1F2127',
          accent: '#5E6AD2',
          'accent-hover': '#6E7BF2',
          'accent-soft': '#828FFF',
          ink: '#F7F8F8',
          muted: '#8A8F98',
          subtle: '#62666D',
        },
        athletic: {
          emerald: '#22C55E',
          amber: '#F59E0B',
          crimson: '#F43F5E',
          cyan: '#06B6D4',
          sky: '#38BDF8',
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
        'linear-card': 'inset 0 1px 0 0 rgba(255, 255, 255, 0.05), 0 1px 2px rgba(0, 0, 0, 0.45)',
        'linear-elevated':
          'inset 0 1px 0 0 rgba(255, 255, 255, 0.07), 0 8px 30px rgba(0, 0, 0, 0.55)',
        'linear-btn': 'inset 0 1px 0 0 rgba(255, 255, 255, 0.18), 0 1px 2px rgba(0, 0, 0, 0.5)',
      },
    },
  },
  plugins: [],
}
