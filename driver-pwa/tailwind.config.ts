import type { Config } from 'tailwindcss'

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg:        '#09090b',
        surface:   '#18181b',
        card:      '#1c1c1f',
        border:    '#27272a',
        // Status colors
        empty:     '#52525b',
        loaded:    '#3B82F6',
        pickup:    '#F59E0B',
        delivery:  '#10B981',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['GeistMono', 'ui-monospace', 'monospace'],
      },
    },
  },
  plugins: [],
}

export default config
