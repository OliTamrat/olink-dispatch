import type { Config } from 'tailwindcss'

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg:      '#F0EBE3',   // warm cream page background
        surface: '#FFFFFF',   // white card surface
        card:    '#FFFFFF',
        border:  '#E4DDD5',   // warm divider
        accent:  '#F97316',   // orange primary
        // Status
        empty:    '#71717A',
        loaded:   '#2563EB',
        pickup:   '#F97316',
        delivery: '#16A34A',
      },
      fontFamily: {
        sans: ['-apple-system', 'BlinkMacSystemFont', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['ui-monospace', 'monospace'],
      },
    },
  },
  plugins: [],
}

export default config
