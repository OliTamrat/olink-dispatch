# Session Handover — Mobile Apps + Live Command Center

**Date:** 2026-06-25
**Branch:** `claude/olink-dispatch-status-tue00b`
**PR:** [#1](https://github.com/OliTamrat/olink-dispatch/pull/1) (draft) — base `main`
**Status:** ✅ CI green · ✅ Vercel deployed · ⏳ mobile device test + API deploy pending

> Quick-start when you resume: read this file, then `DEPLOY.md`. The whole
> session lives on the branch above; `git pull` it and you're current.

---

## TL;DR — where we are

Phase B (native mobile apps) went from scaffold → functional, the dispatch
**Command screen became a real live mission control**, and the **complete AI
negotiation decision** (rate + coverage + counter + edit) now lives on mobile.
Plus: fuel receipts persist, a battery-aware realtime layer, web/mobile activity
parity, and the repo got its **first CI + automated deploy pipeline**.

Everything is committed, pushed, and **CI-verified green** (backend `pytest`,
both mobile apps + web `tsc`). The web dashboard is **live on Vercel**. The only
unverified surface is the **mobile app running on a device** — that needs an EAS
build, which needs your credentials (see "Next steps").

---

## What shipped (16 commits)

**Native app foundation**
- `ba2067c` Real `react-native-maps` + corrected driver API contract (app couldn't log in before)
- `8029d5c` Driver load-status pipeline (one-tap stage advance)
- `7b24d6f` Full-stack Expo push notifications (migration `0011`, `send_push`, token endpoints, 6 tests)
- `f853f52` Reusable `SwipeableRow` — swipe-to-approve/reject, swipe-to-call/text

**The AI negotiation decision (the differentiator)** — all from `context_json` the API already returned
- `1e61ebc` Live Command activity feed + `GET /operator/activity` (audit-log read, `_render_activity()` + 6 tests). Killed the fabricated "AI processed 3 emails" feed + dead buttons.
- `a3eb3cf` Edit AI draft before sending (`/approvals/{id}/edit`)
- `8a9f757` Rate intelligence + AI counter-offer (`/approvals/{id}/counter`)
- `aec130e` Driver coverage on the approval card (free-of-conflict drivers, tap-to-call, coverage-risk warning)

**Driver app**
- `e006307` Fuel log with camera receipt capture (`expo-image-picker`, est. MPG)
- `8b939c8` **FUEL_RECEIPT** — persist receipts: migration `0012` + `receipt_path`, reusable `integrations/storage.py` (+6 tests), upload endpoint + signed URL

**Realtime + parity**
- `8b0c003` `useLivePoll` — live-refresh Command + approvals (8s, pauses backgrounded). *Realtime tier 1.*
- `f3d06d9` Live Recent Activity feed on the **web** dashboard (parity with mobile)

**Fixes + infra**
- `98e2ae8` / `ac11ae8` Guarded a missing `load_search_api` import that crashed API startup; ruff-clean
- `7fa7825` Fixed 2 latent type bugs caught by the first real `tsc` (theme `as const` union; `STATUS_ORDER.indexOf`)
- `b1a30be` **CI + deploy pipeline + `DEPLOY.md`** (this repo had none before)

---

## Verification status

| Surface | Verified? | How |
|---|---|---|
| Backend | ✅ | CI `pytest` = 28 passed, 2 skipped; ruff/mypy run (informational) |
| Web dashboard | ✅ | CI `tsc` clean **+ Vercel `next build` deployed live** |
| Mobile (both apps) | ✅ types only | CI `tsc --noEmit` clean on dispatch + driver |
| Mobile on a device | ❌ not yet | Needs an EAS build (your creds) |
| New endpoints live in prod | ❌ not yet | Needs API deploy + migration (see below) |

---

## ⚠️ Next steps (in order) — these are YOURS (credentials)

The new endpoints (`/operator/activity`, fuel-receipt, **migration 0012**) exist
on the branch only. Until the API is deployed + migrated, the live web feed shows
"No activity yet" and the apps will 404 those calls.

**1. Add 3 GitHub secrets** → `Settings → Secrets and variables → Actions`
(full link-by-link guide in `DEPLOY.md`):
- `GCP_SA_KEY` — deployer service-account JSON (Cloud Run deploy)
- `DATABASE_DIRECT_URL` — Supabase **Session pooler** URI (port 5432, host `...pooler.supabase.com`; **not** the IPv6 `db.<ref>` direct host — GitHub runners are IPv4-only)
- `EXPO_TOKEN` — expo.dev → Account → Access Tokens

**2. One-time `eas init`** in `mobile/apps/dispatch` and `mobile/apps/driver`
(writes `projectId` into each `app.json`), then commit. EAS-in-CI fails without it.

**3. Deploy — ORDER MATTERS: migrate BEFORE deploy** (new code reads new columns):
- Automated: push to `main` runs `deploy-api.yml` (migrate → build → deploy), or trigger it manually from the Actions tab.
- Manual (PowerShell): step-by-step in `DEPLOY.md` §"Option B".

**4. Build the apps:** Actions → **EAS Build → Run workflow** (or `eas build --profile preview --platform android` locally). Apps hardcode the Cloud Run URL, so they hit the new endpoints automatically once step 3 lands.

---

## Deferred / follow-up work (not blocking)

- **Realtime tier 2 (FastAPI SSE)** — the true server-push upgrade. Design decided: polling-backed, short per-poll DB session (pgBouncer can't hold a long-lived one), browser `EventSource` auth via streaming proxy or short-lived query token. **Deliberately staged because it's only verifiable against a live deploy.** Build it once the API is deployed.
- **`load_search_api.py` is missing from the repo** — referenced by commit `d8d0b93` but never committed. The API boots without it (Find Loads disabled, guarded in `98e2ae8`). Commit the file to fully restore Find Loads.
- **CI ruff/mypy are informational** — `api/` carries ~56 pre-existing ruff + 4 mypy issues. Clear them, then flip the two `continue-on-error: true` lines in `.github/workflows/ci.yml` to blocking.
- **iOS builds** need the Apple Developer account ($99/yr, still pending). Android works now.
- **Google Maps Android key** — both `app.json` files have `REPLACE_WITH_GOOGLE_MAPS_ANDROID_KEY`; needed before Android maps render (iOS needs no key).
- **Migration chain note:** `0009 → 0011 → 0012`. `0010` is reserved/uncommitted (Phase A load search); if it ever lands it needs a trivial `down_revision` rebase.

---

## Gotchas discovered this session (add to memory)

- **EAS does NOT auto-trigger** on git push or Vercel-ready — separate systems. Mobile builds are manual until `eas-build.yml` + `EXPO_TOKEN` + `projectId` are set up.
- **Supabase direct host is IPv6-only** without the paid IPv4 add-on → use the **Session pooler** (5432) for any CI/IPv4 migration. Transaction pooler (6543) rejects DDL.
- **Two clients, one brain:** mobile (`mobile/packages/shared/src/api.ts`) and web (`operator-dashboard/src/lib/api.ts`) are **separate** API clients hitting the same FastAPI. A backend contract change must be mirrored in both or they drift.
- **Mobile fuel entry `id` is a BigInteger (number)**, not a string — was a latent type bug, fixed in `8b939c8`.
- **`tsc` is the real gate for mobile** — the apps use native modules, so syntax checks miss type errors. Always run `cd mobile/apps/<app> && npx tsc --noEmit` (CI does this now).

---

## How to resume in Claude Terminal

```bash
git fetch origin claude/olink-dispatch-status-tue00b
git checkout claude/olink-dispatch-status-tue00b
git pull
# read: SESSION_HANDOVER.md (this file) + DEPLOY.md + AGENTS.md
```

Suggested first move: do the 3 secrets + `eas init`, trigger the API deploy,
then we light up **Realtime tier 2 (SSE)** against the live environment — the one
piece intentionally left for a real deploy.
