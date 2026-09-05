# App Store Screenshot Capture Runbook
Olink Dispatch & Olink Driver — real simulator captures

Run this on a Mac. Windows cannot run the iOS Simulator.

## Status context (audited 2026-09-05)

Production binaries for BOTH apps are already built and already uploaded to App
Store Connect (Driver ASC 6783196792, Dispatch ASC 6785361186 — latest uploads
Jul 27 2026, both `FINISHED`). Screenshots are the outstanding gap, not builds.

Do NOT trigger new production builds to "fix" a missing screenshot.

Caution for anyone auditing build history: **Dispatch has two Expo projects.**
`@olink/olink-dispatch-mobile` (`db36fddc…`) is what the monorepo points at and
has preview builds only; the 7 production/STORE builds live on the older
`@olink/olink-dispatch` (`93dd3123…`). Running `eas build:list` from the monorepo
shows an empty production list and looks like "no build was ever made" — that
conclusion is false.

## 0. Prerequisites

- macOS with Xcode installed (Simulator ships with it)
- Node 22.x, `npm i -g eas-cli`
- Repo cloned: `git clone <olink-dispatch remote> && cd olink-dispatch/mobile && npm ci`

Required simulator devices (install via Xcode > Settings > Components if missing):

| Device | Screen | Required size | Needed for |
|---|---|---|---|
| iPhone 17 Pro Max (or 16 Pro Max) | 6.9" | 1320x2868 | **Required by Apple** |
| iPad Pro 13-inch (M4) | 13" | 2064x2752 | Only if `supportsTablet: true` stays on |

Apple accepts the 6.9" set as the single required iPhone size — it auto-scales down to
smaller iPhones. You do NOT need 6.5"/5.5" sets any more.

## 1. Decide on iPad support FIRST

Both apps currently ship `ios.supportsTablet: true`:
- `mobile/apps/driver/app.json`
- `mobile/apps/dispatch/app.config.ts`

That makes the listing iPad-compatible, which means App Store Connect will
**require a full iPad screenshot set** and App Review will judge the iPad layout.
Neither app has an iPad-tuned layout.

Recommended: set `supportsTablet: false` in both, iPhone-only listings, no iPad
screenshots needed. If you want iPad later it can be added in a future version.

## 2. Boot the simulator

```bash
xcrun simctl list devices          # find the exact device name
xcrun simctl boot "iPhone 17 Pro Max"
open -a Simulator
```

Set a clean status bar (full battery, full signal, 9:41) — Apple's own convention:

```bash
xcrun simctl status_bar "iPhone 17 Pro Max" override \
  --time "9:41" --batteryState charged --batteryLevel 100 \
  --cellularMode active --cellularBars 4 --wifiMode active --wifiBars 3
```

## 3. Run each app against the LIVE API

Screenshots must show real data, so point at production Cloud Run, not localhost.

```bash
cd olink-dispatch/mobile/apps/driver     # then repeat for ../dispatch
npx expo run:ios --device "iPhone 17 Pro Max"
```

Log in with the review demo accounts:

- **Driver**  — phone `+15005550006`, OTP `482926`
- **Dispatch** — `nehmtrucking@gmail.com` / `NehimDispatch2026!`

## 4. Capture

```bash
mkdir -p docs/screenshots/driver docs/screenshots/dispatch
xcrun simctl io booted screenshot docs/screenshots/driver/01-home.png
```

Capture these screens, in this order (order = display order in the listing):

**Olink Driver (5)**
1. `01-home.png`     — Home tab, active load + route map
2. `02-loads.png`    — Loads tab, active + history list
3. `03-load-detail.png` — Load detail with status pipeline
4. `04-pay.png`      — Pay tab, settlement history
5. `05-fuel.png`     — Fuel tab, purchase log

**Olink Dispatch (5)**
1. `01-command.png`  — Command dashboard, fleet map + KPI cards
2. `02-find-loads.png` — Find Loads, AI search results
3. `03-loads.png`    — Loads list with status filters
4. `04-fleet.png`    — Fleet tab, driver list with GPS
5. `05-activity.png` — Activity tab, approval queue

Rules:
- No placeholder/lorem data, no empty states, no error banners
- No pricing or "free trial" text burned into the image (Apple 2.3.3)
- Every screen must be a real screen the reviewer can reach with the demo account

## 5. Verify dimensions before upload

```bash
sips -g pixelWidth -g pixelHeight docs/screenshots/driver/*.png
```

Every file must read exactly `1320 x 2868` (or `1290 x 2796`). Anything else is
rejected at upload time.

## 6. Upload

App Store Connect > the app > iOS App > 1.1.0 Prepare for Submission >
Previews and Screenshots > drag the 6.9" set in, in order.

## Notes

- The four `docs/screenshots/*.html` files are the old mockup approach. They are
  superseded by this runbook and can be deleted once real captures exist.
- If you cannot get Mac access, the fallback is rendering those HTML mockups to
  1320x2868 PNGs — but they must match the shipped UI exactly or you risk a
  2.3.3 rejection for inaccurate screenshots.
