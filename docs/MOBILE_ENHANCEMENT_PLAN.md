# Mobile Enhancement Master Plan — Olink Driver + Olink Dispatch

**Date:** 2026-07-26 · **Basis:** three full-codebase audits (driver app screens, dispatch app screens, cross-cutting: API/push/GPS/auth/perf/store-readiness) run against `mobile/apps/{driver,dispatch}` at v1.1.0.

This is the complete, deduplicated backlog for taking both apps from "working pilot build" to industry-standard, App-Store-ready products. It is organized into three phases. **Each phase ends in one versioned EAS build** so every improvement is verifiable on-device, and scope decisions happen at phase boundaries — no cherry-picking mid-phase.

- **Phase 0 (v1.2.0)** — Store-rejection risks and critical correctness bugs. Nothing ships to Apple before this is done.
- **Phase 1 (v1.3.0)** — Trust, money, and core-workflow integrity. Everything a pilot user touches daily must be real (no fake toggles, no fabricated numbers, no dead buttons).
- **Phase 2 (v1.4.0)** — Industry-standard polish: full i18n, accessibility, performance, offline, and the "Uber-quality" interactions.

Effort key: **S** ≤ ½ day · **M** ≤ 2 days · **L** ≥ 3 days.

---

## Phase 0 — Submission blockers & critical bugs (v1.2.0)

### Store / build configuration
| # | Item | App | Effort |
|---|---|---|---|
| 0.1 | Add `expo-image-picker` plugin with `NSPhotoLibraryUsageDescription` (+ camera strings). Five screens call `launchImageLibraryAsync` with no permission string → **guaranteed App Store rejection + runtime crash** | both | S |
| 0.2 | Add `android.config.googleMaps.apiKey` (new restricted key) — Android maps currently render as a blank grey grid, and the map is the driver home screen and the dispatch command center | both | S |
| 0.3 | Add `ios.privacyManifests` (PrivacyInfo.xcprivacy) — required-reason APIs are used via SecureStore/AsyncStorage/FileSystem | both | S |
| 0.4 | Crash reporting: add Sentry + a root `ErrorBoundary` to **dispatch** (currently zero crash visibility); set `EXPO_PUBLIC_SENTRY_DSN` in driver prod profile and stop disabling source-map upload (`SENTRY_DISABLE_AUTO_UPLOAD`) — both apps currently launch blind | both | M |
| 0.5 | `eas.json` hygiene: dispatch `appVersionSource` + `submit` profile (submit is impossible today); driver `development` profile (the `build:dev` script references a profile that doesn't exist); align `package.json` version with app config (single version source) | both | S |
| 0.6 | Mount `GestureHandlerRootView` in both root layouts — swipe-to-approve is silently broken on Android | both | S |
| 0.7 | Account-deletion request path in driver settings (App Store **mandatory**; today "Delete Account" just links to Help) | driver | M |
| 0.8 | Driver location purpose string must match actual behavior (foreground-only, dispatch visibility, retention) — App Review consistency risk vs. the copy in the GPS screen | driver | S |

### Critical correctness
| # | Item | App | Effort |
|---|---|---|---|
| 0.9 | **Driver 401 handling** — no response interceptor: an expired JWT shows "no active load" forever with no logout and no recovery. Mirror dispatch's interceptor (clear keys → auth screen) | driver | S |
| 0.10 | Read helpers stop swallowing errors (`api.ts` returns `null`/`[]` on any failure) so screens can distinguish network-down from empty — this also un-deadens the existing offline cache fallback | driver | M |
| 0.11 | Stale-closure `initialLoading` bug in 4 `fetchData` callbacks — any transient poll failure replaces an already-loaded screen with a full-screen error (`command`, `fleet`, `loads`, `activity`) | dispatch | S |
| 0.12 | GPS: wrap `getCurrentPositionAsync` in try/catch (currently an unhandled rejection every 60 s when location is off), check `hasServicesEnabledAsync`, and show a visible banner on permission-denied instead of a silent return | driver | S |
| 0.13 | Logout clears AsyncStorage too — today the next driver on a shared cab device sees the previous driver's load, history, and photo (PII leak) | driver | S |
| 0.14 | Load-detail mini map is hardcoded to Washington DC for every load (the push-notification deep-link target) — geocode or hide | driver | S |
| 0.15 | Trimble: remove the "API key may not be configured" copy that renders on **every** load; hide the route card when unconfigured. Follow-up (Phase 1): proxy Trimble + Warp calls through the API — both third-party keys currently ship in the JS bundle | dispatch | S |
| 0.16 | ~~Double-approve guard on Approve/Reject~~ ✅ shipped in v1.1.0 (PR #10) | dispatch | — |

**Status (2026-10-05) — store/build configuration rows:** 0.1 permission strings ✅ · 0.2 Android Maps key ✅ wired (`GOOGLE_MAPS_ANDROID_API_KEY` EAS env var — key itself still to be created and set) · 0.3 privacy manifests ✅ · 0.5 eas.json ✅ · 0.6 `GestureHandlerRootView` ✅ both apps · 0.7 driver account deletion ✅ (`POST /driver/account/delete-request` → audit_log + email to carrier and support, 30-day completion) · 0.8 location copy ✅ (inert background switch removed; copy and purpose string say foreground-only). 0.4 and 0.9–0.15 not re-audited here.

**Exit gate:** both apps pass `tsc --noEmit`, EAS iOS builds succeed, a rejection-checklist pass (0.1–0.8) is re-verified, and v1.2.0 is confirmed on-device.

---

## Phase 1 — Trust, money, core workflow (v1.3.0)

Principle: **nothing on screen may be fake.** Every number is server-truth, every control does what it says, every promised action completes or reports failure.

### Money & documents (driver)
| # | Item | Effort |
|---|---|---|
| 1.1 | Pay tab: remove/replace the dead "Cash out and more" CTA; make settlement rows open a detail sheet with the branded PDF | M |
| 1.2 | Pay tab: net pay and "next payout" are fabricated client-side (local 9 % fee, all fuel deducted, next-Monday guess) — drive the headline numbers from the settlements API; hide the wallet until real | M |
| 1.3 | POD photo upload — the proof-of-delivery photo is currently captured, success-haptic'd, and **discarded** (`TODO` in code). Wire to the load-documents bucket | M |
| 1.4 | Insurance document uploads persist (currently local state that vanishes on navigation while showing "Uploaded") | M |
| 1.5 | Fuel screen: remove the fake `**** 4829` card visual; reconcile with the real cards in Account → Fuel Card; mask stored card numbers to last-4 with tap-to-reveal | M |

### Real controls (driver)
| # | Item | Effort |
|---|---|---|
| 1.6 | Go Online/Offline toggle → wire to the API (or remove). Today it flips local state only; drivers believe they're off duty while dispatch still sees them available | M |
| 1.7 | Remove or wire the nine inert switches: notification preferences (persist server-side), GPS "Background Tracking" (see 2.14), Settings dark-mode/sounds/haptics (dark mode is guaranteed to visibly fail — remove) | M |
| 1.8 | Contact Dispatch calls the real dispatcher from the carrier profile — three screens currently hardcode three different numbers, one of them a fake 555 number | S |
| 1.9 | Status-update failures surface a toast + retry (core write action currently fails silently with only a haptic); confirm dialogs move to swipe-to-confirm or a clear two-step | M |
| 1.10 | OTP: resend cooldown (30 s countdown), feedback, error handling; login phone auto-format + validation; wire the inert Terms/Privacy links to `/account/legal` | M |

### Core workflow (dispatch)
| # | Item | Effort |
|---|---|---|
| 1.11 | **Find Loads rewire** — point the screen at the built `aiSearchLoads`/`bidOnLoad` backend (currently calls a third-party shipper-quote API directly; "Book Now" would have the carrier *buying* freight). Make the primary action "Bid $X" with the AI-drafted email. Fix: three collected-but-ignored filters, the dead `originState ||` statement, mode-switch result bleed | L |
| 1.12 | Load detail becomes actionable: advance status (the core dispatch verb — currently read-only), re-assign/unassign driver, camera capture for rate-con/BOL, tappable doc previews | L |
| 1.13 | Thread detail gets a sticky Approve/Edit/Counter bar — reading the thread is when the operator decides; today they must navigate back to act. Add undo-window toast on approve/reject | M |
| 1.14 | Payroll: native date pickers replace hand-typed `YYYY-MM-DD`; **fix the wrong period presets** ("Last Week" is currently a 14-day window — a money bug); "Finalize & Send" either sends the driver their statement or is renamed | M |
| 1.15 | Login: keychain/autofill (`textContentType`/`autoComplete`), return-key chaining, forgot-password, and a signup path (self-serve registration exists on web; the app is a dead end for new carriers) | M |
| 1.16 | Gmail disconnected state gets a fix-it path (link to dashboard reconnect) instead of a status-only dead end | S |
| 1.17 | Approve/reject send the real `operator_id` (currently a hardcoded `'operator'` string — audit-log attribution is wrong for every mobile approval) | S |

### Push notifications (both)
| # | Item | Effort |
|---|---|---|
| 1.18 | Dispatch: `setNotificationHandler` (foreground pushes are currently invisible), response listener + deep links, Android channel, `projectId` in token fetch, register once (not on every navigation) | M |
| 1.19 | Driver: tap routes to `/load/[id]` (not the tab root); both apps: cold-start handling (`getLastNotificationResponseAsync`) and token-rotation re-registration | M |

**Exit gate:** a scripted end-to-end walkthrough on-device: broker email → approve on phone → load assigned → driver advances status → POD photo lands in load documents → settlement PDF opens. v1.3.0 build.

---

## Phase 2 — Industry standard & over-the-horizon (v1.4.0)

### i18n completion (product requirement: EN + ES)
- Dispatch: ~270 hardcoded strings across 9 screens (find-loads ~60, activity ~90 are the bulk). Locale files currently cover only `tabs/common/loads/onboarding`.
- Driver: translate `loadStatus.ts` labels (the most-read text in the app), the confirm dialogs, tab bar, **safety/accident guidelines** (highest-stakes gap), FAQ bodies, and the ~46 keys that exist but are bypassed. Fix "Español" typo; sync language choice to the server so SMS matches.
- Effort: **L** (mechanical but wide; enforce with a lint rule that flags raw JSX strings).

### Accessibility
- `accessibilityLabel`/`Role`/`State` on every icon-only control (driver app has **zero** today); 44 pt minimum targets (call button, doc-delete, search-clear, back chevrons); `accessibilityState={{selected}}` on all chip/segment controls. Effort: **M**.

### Performance & structure
- Split `activity.tsx` (1,050 lines / 26 useState) into per-section components with per-segment fetch; split `find-loads.tsx` (~790). FlatList for every data list (driver has none); `React.memo` driver cards; memoize `FleetMap` region + `tracksViewChanges={false}`. Effort: **L**.
- Battery: AppState-aware polling in driver (intervals currently run backgrounded); adopt `useLivePoll` beyond Command (fleet map isn't live today); GPS duty-cycle tied to load status. Effort: **M**.
- Compress icon assets (590 KB → <20 KB); real monochrome Android 13 icon. Effort: **S**.

### Offline & resilience
- Dispatch offline cache (none exists — every screen is blank without network); driver cache TTL + "last updated" stamps; retry/backoff on the API clients (or adopt the already-installed React Query in driver). Effort: **L**.

### Real background GPS (the launch differentiator)
- `expo-location` background task + `ACCESS_BACKGROUND_LOCATION`/`UIBackgroundModes`, tracking **only while on an active load** (that's also the honest privacy story the GPS screen should tell). Effort: **L**.

### Engineering foundation (do early in the phase; cheap and compounding)
- `jest-expo` + first unit specs (loadStatus transitions, phone normalization, 401 interceptor, useLivePoll), `tsc --noEmit` + lint in CI for `mobile/`, committed lockfiles, dead-dependency sweep (bottom-sheet, react-query-if-unused, zustand, expo-updates config or removal), version-drift alignment between the two apps. Effort: **M**.

### Uber-quality interactions (pick per design review)
- Driver: real route polyline + stop markers on the home map, draggable bottom sheet, swipe-to-confirm status, month-grouped history with earnings header, receipt OCR prefill, CDL-expiry proactive pushes.
- Dispatch: marker-tap → sheet snap on Command, "N need you" pill instead of a hidden badge, swipe-to-assign on load rows, chip-ified load numbers/rates in threads, biometric unlock.

**Exit gate:** store-listing assets, privacy policy URLs, demo account for App Review, v1.4.0 submission candidates.

---

## Standing rules (apply to every phase)

1. Design tokens only — no raw hex/rgba in components; add a `withAlpha()` helper to kill the `${color}15` pattern (StatusBadge alone has 17 raw rgba values).
2. Toasts for transient feedback; `Alert.alert` only for destructive confirms.
3. New strings go through `t()` from day one.
4. Every PR: `tsc --noEmit` both apps; every phase: one versioned EAS build with the version stamp visible on the login/settings screens.
5. Third-party API keys never ship in the client bundle — proxy through the FastAPI backend.

## Source audits

Full findings (per-screen, with file:line references) are preserved in the session transcripts of the three audit agents (driver screens; dispatch screens; cross-cutting API/push/GPS/auth/perf/store). This plan is the deduplicated, ranked synthesis — when implementing an item, consult the audit detail for exact locations and edge cases.
