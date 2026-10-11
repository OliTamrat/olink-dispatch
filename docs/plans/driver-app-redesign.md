# Driver app redesign (Olink Driver) — build plan

Owner: driver-app agent · Reviewer: Oli · Rules: ADR-0017 (Blue Hour),
ADR-0020 (phone-first, AI grounding), CLAUDE.md. Sibling plan:
`dispatch-app-redesign.md` (built in parallel by another agent).

## Who it is for
A driver in a truck cab, often in sunlight, gloves on, one hand, English or
Spanish. Three jobs: **know where to go next, tell dispatch what happened,
know what I'll get paid.** Everything else (fuel cards, CDL, insurance,
settings) is one level down and already built.

## What is wrong today (from the 2026-10-11 screen check)
- Home is map-first, but the sheet's first snap carries a load header, two
  stop rows, pipeline dots, HOS card and stats: too much at once.
- The status button is a plain tap with a confirm dialog; easy to mis-tap,
  slow to use.
- Text sizes are web-like (13–15 for things a driver must read).
- No sense of "my day" or "my week": the driver has to piece it together.
- Nothing changes when the truck is moving (a driver should not be reading
  a dense sheet at 60 mph).

## Target design

### 1. Home = map + one next step (the Uber driver pattern)
- Full-bleed map, route line to the **next stop only**, the truck as a puck.
- Sheet, 3 snaps:
  - **Peek (~22%)**: next stop name (city, 22 pt), "Pickup by 8:00 AM ·
    42 mi · 51 min", and one **slide-to-confirm** bar for the next status
    ("Slide: arrived at pickup"). Slide, not tap, so pockets and bumps
    can't change a load. Haptic on success, undo toast for 10 s.
  - **Half**: both stops with Navigate / Call buttons (48 px), HOS one-line
    ("Drive 6:12 left · Shift 9:40 left"), documents row (BOL, POD).
  - **Full**: the whole load detail (reuse `load/[id]` content).
- No load: the sheet says "No load right now" with Online/Offline toggle
  and "Dispatch will text you" — no empty stats.
- **Driving mode**: when GPS speed > 8 mph for 20 s, collapse to peek,
  hide everything except next stop, ETA and a big "Call dispatch" (voice
  is safer than reading). Expand again when stopped. (FMCSA hand-held
  rule; this is also a selling point to carriers.)

### 2. Day brief (AI, grounded) — top of Loads tab and a morning push
- "Good morning, Ayele. One pickup today: Baltimore, MD at 8:00 AM, 420 mi
  to Columbus. Your drive clock is full. Rain on I-70 after 2 PM."
- Facts come only from: the assigned load(s), HOS endpoint, driver GPS,
  National Weather Service alerts on the route (free, api.weather.gov).
  The model writes sentences around facts it is given; numbers are never
  generated (ADR-0020). Spanish when the app is Spanish.
- Backend: `GET /driver/brief?period=day|week` → `{text, points[], sources,
  generated_at}`, cached per driver per period, built by the daily job at
  5 AM local and on pull-to-refresh. Reuse the classifier model client.

### 3. Loads tab
- Day brief card, then **Next** (assigned, not started), **Now** (active),
  **Done** (folds into "Delivered this week · 4 ›").
- Rows: two lines — route (18 pt) + pay; date/time + miles. No chip when the
  section already says the status.

### 4. Pay tab
- Hero: **this week's estimated pay** (serif, the one headline number), with
  "Pays Monday Oct 13".
- Week-over-week line ("▲ $310 vs last week"), computed in the API.
- Weekly brief one-liner (from the same `/driver/brief?period=week`).
- Settlements list (existing), PDF share (existing `payStatement.ts` — do
  NOT fork it; ADR-0016 sync test).

### 5. Fuel tab
- Keep; restyle to the type scale. Big "Log fuel" button at the bottom;
  receipt photo first (camera), then the numbers.

### 6. Account
- Keep all screens (built and translated in PR #31). Only restyle.

### Type scale (driver)
Body 17 · secondary 15 · next-stop title 22 · peek ETA 17 semibold ·
buttons 18 bold, 56 px tall · nothing below 13. Contrast ≥ 7:1 for anything
read in the cab.

## Build order (each a PR, screenshots EN + ES at 390×844 in the PR body)
1. Type scale + spacing tokens in `lib/theme.ts` / `components/ui.tsx`
   (mirror the dispatch values; tokens stay the single source, ADR-0012).
2. Home peek/half/full rework + slide-to-confirm + undo.
3. Driving mode.
4. Loads tab sections + rows.
5. Pay tab hero + week-over-week (API: add `prev_week_net` to an existing
   driver endpoint or a small `GET /driver/pay/summary`).
6. Day/week brief: API + card + morning push (behind a carrier setting,
   default on).

## Boundaries (to avoid colliding with the dispatch agent)
- Touch: `mobile/apps/driver/**`, `api/src/routes/driver_api.py`, new
  `api/src/services/driver_brief.py`, driver tests.
- Do not touch: `mobile/apps/dispatch/**`, `operator-dashboard/**`,
  operator routes. Shared files (`payStatement.ts`, theme mirrors,
  `api/src/services/daily_jobs.py`): change only with a note in the PR, and
  rebase on main before merging.
- Driver routes are never billing-gated (ADR-0009). No new auth paths.

## Done means
- `npx tsc --noEmit` clean; API `pytest`, `ruff`, `mypy --strict` clean.
- Every new string in `locales/en.json` and `locales/es.json` (with accents).
- Screens checked at 390×844 in EN and ES, no overflow, no truncated labels.
- Expo SDK 56 stays (ADR-0011); new native deps via `npx expo install`.
