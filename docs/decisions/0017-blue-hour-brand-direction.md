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

## Addendum — 2026-10-08, after the full rebuild
- **Typefaces.** Kintale pairs Instrument Serif with Schibsted Grotesk; Kinfolio
  pairs Playfair Display with Inter and IBM Plex Mono. Olink keeps the same
  *structure* (a serif for titles and totals, a grotesk for everything else, a
  mono for IDs and section labels) with its own faces: Newsreader, Geist and
  Geist Mono, on every surface (dispatch, driver, web).
- **Text contrast rule (owner's request).** Text is dark on light backgrounds
  and white on dark ones, with no faded greys for anything a person must read:
  mobile `textTertiary` ≥ 10.9:1 on the ink background; web `t-subtle` ≥ 14:1
  (dark) and ≥ 12:1 (light). Body text on the web is weight 450, secondary text
  470. Placeholders stay lighter (`--subtle`) so they never read as values.
  Do not fade text with opacity utilities.
- **Appearance.** Dark is the default everywhere; the web keeps a Dark / Light /
  System choice in the top bar.
- **Find loads** sits on Home (web and dispatch app) until the load board is
  connected; it also keeps its own page.
- **Sign-up** is a three-step flow (company, login, plan) so each step fits on
  one screen.
- Section headers keep the board's form: mono eyebrow over a serif title, with
  hairline borders between rows and around panels.
- **Colour carries meaning (owner-approved, 2026-10-08).** The first build used
  colour only as a 7px dot, so screens read as black and lilac. Now:
  status is a soft tinted chip (dot + word on a tint of its colour);
  each broker-email type has an icon tile — load offer lilac, check call and
  info request blue, document request amber, rate confirmation green,
  escalated coral; headline numbers take a colour only when they need
  attention (amber "need a driver" / "to approve", coral late), totals stay
  white. Meanings: green done/paid, amber waiting on you, coral late/failed,
  blue moving, grey planned/idle/off. Lilac is reserved for "do this next"
  (primary button, selected tab, links) and is never a status colour.
  Colour is always paired with a word, for colour-blind users and cab glare.
