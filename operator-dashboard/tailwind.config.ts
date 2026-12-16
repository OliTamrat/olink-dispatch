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

        // The one accent (ADR-0017): lilac on Blue Hour, deep lilac on Daylight.
        // `cyan` and `ai` are the historical names the pages use for it.
        accent:      "rgb(var(--accent) / <alpha-value>)",
        "accent-ink":"rgb(var(--accent-ink) / <alpha-value>)",
        cyan:        "rgb(var(--accent) / <alpha-value>)",
        "cyan-dim":  "rgb(var(--accent) / <alpha-value>)",
        ai:          "rgb(var(--accent) / <alpha-value>)",
        "ai-dim":    "rgb(var(--accent) / <alpha-value>)",

        // Status palette — theme-aware, same meaning everywhere
        success:   "rgb(var(--success) / <alpha-value>)",
        warning:   "rgb(var(--warning) / <alpha-value>)",
        danger:    "rgb(var(--error) / <alpha-value>)",
        info:      "rgb(var(--info) / <alpha-value>)",
        available: "rgb(var(--success) / <alpha-value>)",
        "on-load": "rgb(var(--accent) / <alpha-value>)",
        "at-point":"rgb(var(--warning) / <alpha-value>)",
        idle:      "rgb(var(--warning) / <alpha-value>)",
        critical:  "rgb(var(--error) / <alpha-value>)",
      },
      fontFamily: {
        // Dispatch kit (redesign v5), loaded by next/font in app/layout.tsx.
        sans: ["var(--font-sans)", "Segoe UI", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "Consolas", "ui-monospace", "monospace"],
        display: ["var(--font-sans)", "Segoe UI", "system-ui", "sans-serif"],
      },
      borderRadius: {
        sm: "6px",
        DEFAULT: "8px",
        md: "10px",
        lg: "12px",
        xl: "16px",
      },
      animation: {
        "pulse-soft": "pulse-soft 2.5s ease-in-out infinite",
        "fade-in":    "fade-in 0.2s ease",
        "slide-in":   "slide-in 0.25s cubic-bezier(0.4,0,0.2,1)",
        "panel-in":   "panel-in 0.3s cubic-bezier(.32,.72,0,1)",
        "backdrop-in": "backdrop-in 0.2s ease",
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
        "panel-in": {
          from: { transform: "translateX(calc(100% + 16px))" },
          to:   { transform: "translateX(0)" },
        },
        "backdrop-in": {
          from: { opacity: "0" },
          to:   { opacity: "1" },
        },
      },
    },
  },
  plugins: [],
};
export default config;
