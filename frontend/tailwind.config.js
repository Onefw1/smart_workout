/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{vue,ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        obsidian: {
          950: '#090D16',
          900: '#0F172A',
          850: '#111827',
          800: '#162032',
          700: '#1F2D42',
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
        sans: ['Inter', 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'Fira Code', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
    },
  },
  plugins: [],
}
