# ADR-0017 — "Blue Hour" brand direction for the apps

**Status:** accepted · **Date:** 2026-10-08 · **Builds on:** ADR-0012 (design tokens are the single source of colour)

## Context
After using build 1.1.0 (4) on a phone, the owner judged the look below
industry standard: electric violet on every control, cards nested inside cards
(one load filled a third of the screen), bold type everywhere, and loud
uppercase status pills. The owner pointed to two of their own products, Kintale and
Kinfolio, as the style to follow without copying their colours. A brand board
("Olink Blue Hour") was reviewed and approved on 2026-10-08.

## Decision
- **Palette:** cool blue-black ink (`#0A0B0E`), one violet accent, softer
  status colours. `brand` (`#6E56CF`) is the fill behind white text (5.4:1);
  `brandLight` lilac (`#B9A8FF`) is the accent for text, icons and the selected
  state. Status colours are light; text on a status fill goes through
  `onColor()`, and red fills under white text use `errorStrong`.
- **Type:** Geist for all body text (applied by `AppText`), Newsreader serif
  (`fonts.display`) only for screen titles and the one total a screen is
  about. Mono for IDs comes with the component work.
- **Rollout in four releasable steps:** (1) token and font values, (2) shared
  list row, status, button and initials parts, (3) navigation: Home,
  Approvals, Loads, Fleet, More, (4) icon, wordmark and store images. The web
  dashboard follows after its own move onto tokens; it still has about 200
  hard-coded colours.
- Ships as app version 1.2, after 1.1.0 is through App Review.

## Consequences
- Step 1 is a value swap because no screen uses raw colours (ADR-0012); white
  on the new status colours had to be fixed where it was used.
- `scripts/store_screenshots.py` uses Geist and the new background.
- Store screenshots must be retaken once steps 2 and 3 land.
