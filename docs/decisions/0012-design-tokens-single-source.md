# ADR-0012 — Design tokens are the single source of colour

**Status:** accepted · **Date:** 2026 (mobile build)

## Context
1,300+ raw hex literals had accumulated across the mobile apps — no dark
theme, no accessibility ladder, no way to restyle per white-label tenant.

## Decision
A codemod migrated every literal to `colors.*` tokens (dispatch:
`src/constants/theme.ts`; driver: `lib/theme.ts`, mirrored). No raw hex in
components. The text ladder is WCAG 4.5:1 on the near-black background.

## Consequences
Fleet-wide restyling is a token-file change. The rule is foundational —
regressing it re-scatters the literals the codemod just collected.

## References
AGENTS.md mobile design-system rules.
