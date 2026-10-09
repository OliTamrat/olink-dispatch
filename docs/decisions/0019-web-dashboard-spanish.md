# ADR-0019 — Web dashboard in English and Spanish: English text as the key, checked in CI

**Status:** accepted · **Date:** 2026-10-09

## Context
CLAUDE.md's localization scope says the operator dashboard is English +
Spanish (dispatchers are often Spanish-speaking). The driver app and the
dispatch app were translated; the web dashboard, where dispatchers spend the
day, was English only.

## Decision
- **`t('English text')`** from `src/lib/i18n.tsx`. The English string is the
  key; Spanish lives in `src/i18n/es/*.json` (one file per area so parallel
  work doesn't collide). Missing Spanish falls back to English, so a screen
  never shows a raw key. `{name}` placeholders; whole sentences, never glued
  fragments; separate keys for plurals.
- **`t()` is a plain function**, not a hook, so helpers like `fmtTime()` can
  use it. Switching language remounts the tree under `<I18nProvider>`. Never
  call it at module top level (it would freeze to English).
- **Language choice** per browser (`localStorage.olink_lang`), defaulting to
  the browser language; switch in the header (appearance menu / phone account
  menu), Settings → Account, and on the sign-in pages.
- **CI gate:** `scripts/check-i18n.mjs` fails on any `t('…')` without Spanish
  and on non-literal `t(x)` (allowed only with an `i18n-ok` comment over a
  fixed list whose labels are in the JSON).
- **Stays English:** everything sent to brokers (replies, bids, document
  emails), printed pay statements and stubs (`payStatement.ts`,
  `staffPayStub.ts`), data from the API, brand names, the marketing landing
  page and privacy policy.

## Consequences
- New UI strings go through `t()` with a Spanish entry, or CI fails.
- Server error text (`detail`) is still English; translating it needs error
  codes from the API.
