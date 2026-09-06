import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        // CSS-variable driven — responds to .dark class on <html>
        bg:      "rgb(var(--bg) / <alpha-value>)",
        surface: "rgb(var(--surface) / <alpha-value>)",
        raised:  "rgb(var(--raised) / <alpha-value>)",
        card:    "rgb(var(--card) / <alpha-value>)",
        border:  "rgb(var(--border) / <alpha-value>)",
        subtle:  "rgb(var(--subtle) / <alpha-value>)",

        // Text
        "t-primary": "rgb(var(--t-primary) / <alpha-value>)",
        "t-muted":   "rgb(var(--t-muted)   / <alpha-value>)",
        "t-subtle":  "rgb(var(--t-subtle)  / <alpha-value>)",

        // Brand accent — fixed regardless of theme
        cyan:      "#06B6D4",
        "cyan-dim":"#0891b2",

        // AI accent
        ai:      "#8B5CF6",
        "ai-dim":"#7C3AED",

        // Status palette
        available: "#10B981",
        "on-load": "#3B82F6",
        "at-point":"#8B5CF6",
        idle:      "#F59E0B",
        critical:  "#EF4444",
      },
      fontFamily: {
        // Must match globals.css. `sans` previously named Inter, which was
        // never loaded, so every font-sans utility silently fell back.
        sans: ["IBM Plex Sans", "Segoe UI", "system-ui", "sans-serif"],
        mono: ["IBM Plex Mono", "Consolas", "ui-monospace", "monospace"],
      },
      borderRadius: {
        sm: "4px",
        DEFAULT: "6px",
        md: "8px",
        lg: "10px",
        xl: "14px",
      },
      animation: {
        "pulse-soft": "pulse-soft 2.5s ease-in-out infinite",
        "fade-in":    "fade-in 0.2s ease",
        "slide-in":   "slide-in 0.25s cubic-bezier(0.4,0,0.2,1)",
      },
      keyframes: {
        "pulse-soft": {
          "0%,100%": { opacity: "1" },
          "50%":     { opacity: "0.4" },
        },
        "fade-in": {
          from: { opacity: "0", transform: "translateY(4px)" },
          to:   { opacity: "1", transform: "translateY(0)" },
        },
        "slide-in": {
          from: { transform: "translateX(-100%)" },
          to:   { transform: "translateX(0)" },
        },
      },
    },
  },
  plugins: [],
};
export default config;
