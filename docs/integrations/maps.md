# Maps (Leaflet + Google Distance Matrix)

- **Distance Matrix caps at 100 elements/second** — batch driver ETAs; a
  naive per-driver loop rate-limits at fleet sizes that demo fine.
- **Leaflet z-index bleeds**: always wrap map divs with
  `style={{ isolation: 'isolate' }}` — Leaflet's internal panes reach
  z-index 1000 and cover fixed headers and slide-outs. The dashboard's
  z-index ladder is documented in AGENTS.md's design-system block.
- Tailwind classes do not work inside Leaflet `divIcon` HTML (outside the
  React tree) — inject `@keyframes` via `document.head` with a guard id.
