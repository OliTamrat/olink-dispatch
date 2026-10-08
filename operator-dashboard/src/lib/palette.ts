/**
 * Theme colours for JavaScript (ADR-0017).
 *
 * Status maps, inline styles and charts used to hard-code hex values, so they
 * ignored the light/dark theme and the brand. These resolve to the CSS
 * variables in globals.css instead, which also work in SVG fill/stroke.
 */
export const tone = {
  accent:  'rgb(var(--accent))',
  success: 'rgb(var(--success))',
  warning: 'rgb(var(--warning))',
  error:   'rgb(var(--error))',
  info:    'rgb(var(--info))',
  muted:   'rgb(var(--t-subtle))',
  faint:   'rgb(var(--subtle))',
  border:  'rgb(var(--border))',
  text:    'rgb(var(--t-primary))',
} as const

/** The same colour at an opacity: works for tone values and plain hex. */
export function alpha(color: string, a: number): string {
  const m = color.match(/^rgb\((var\(--[\w-]+\))\)$/)
  if (m) return `rgb(${m[1]} / ${a})`
  if (/^#[0-9a-f]{6}$/i.test(color)) return color + Math.round(a * 255).toString(16).padStart(2, '0')
  return color
}
