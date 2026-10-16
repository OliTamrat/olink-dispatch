# Claude Code Context — olink-dispatch

**Always read `HANDOVER.md` for full project context.** This file is the operational quick-reference.

**Durable knowledge lives in `docs/` (OKM Phase 1 — see `docs/README.md`):**
runbooks, per-integration failure modes, and `docs/decisions/` — ADRs recording
*why* each load-bearing choice was made. Before re-deriving or re-litigating a
design choice, check the ADR index. When a session makes a real decision, end
it by appending an ADR. Checkable doc claims (the auto-reply allowlist, the
advertised prices, ADR numbering) are enforced by
`api/tests/test_docs_truth.py` — if you change `DEFAULT_AUTO_REPLY_INTENTS` or
`src/services/plans.py`, that test names the prose to update.

> **🚀 Going live? Read `GO_LIVE_TASK.md`** — the exact deploy + migrate + 3-gate verification runbook for a terminal agent with `gcloud`/prod-DB access. Sandbox agents can't run it (no gcloud/prod network/DB); the two scripts are `scripts/preflight.sh` (sandbox, already green) and `scripts/postdeploy_smoke.sh` (live-stack gates).

## What this project is

**Olink Dispatch** — a multi-agent dispatch assistant for small US trucking fleets, built by Olink Technologies PLC. Reads broker emails, auto-replies for info requests, drafts replies for load offers, tracks drivers via PWA + SMS.

**Pilot tenant:** Nehm Trucking (validates the MVP). After validation, Olink Dispatch ships as a multi-tenant SaaS.
**Second tenant (blocked):** Get It Trucking — awaiting custom domain for Gmail OAuth.

## Stack

- **API:** FastAPI on Cloud Run (us-east1), Python 3.12, `uv` for deps
- **Agents:** Google ADK + Gemini (`gemini-2.5-flash` for classifier, `gemini-2.5-pro` for load reasoning)
- **DB:** Supabase Postgres (aws-1-us-east-1), SQLAlchemy 2.x + Alembic migrations
- **Email:** Gmail API + Pub/Sub push
- **Driver app:** Expo React Native PWA at `https://driver-pwa-woad.vercel.app`
- **Operator dashboard:** Next.js App Router at `https://dispatch.olinkgo.us`
- **SMS:** Twilio
- **Maps:** Leaflet.js (operator dashboard), Google Maps Distance Matrix (API)
- **Storage:** Supabase Storage bucket `load-documents` (private, signed URLs)

## Localization scope

- **Outbound broker emails:** English only — brokers expect English.
- **Operator dashboard:** English + Spanish — dispatchers are often Spanish-speaking. Web: `t('English text')` from `src/lib/i18n.tsx`, Spanish in `src/i18n/es/*.json`; CI (`scripts/check-i18n.mjs`) fails on a string without Spanish (ADR-0019). Screen checks: `operator-dashboard/e2e` (Playwright, recorded API data) run in CI at phone + laptop width.
- **Driver app + inbound SMS parsing:** English + Spanish.
- **No other languages.**

## Workflow rules

1. **Plan before code.** For any non-trivial change, write a short plan, get a thumbs-up, then implement.
2. **Tradeoff flags.** Surface options and tradeoffs before picking. Oli prefers explicit tradeoff analysis.
3. **Migrations.** Never edit a committed Alembic migration. New schema → new migration.
4. **Multi-tenancy from day one.** Every query touching tenant data filters by `carrier_id`. There's an integration test that asserts this — don't break it.
5. **Tool output is truth.** Agents must never invent driver/carrier/load data. ReplyComposer's prompt explicitly forbids generating field values not present in tool output.
6. **Auto-reply allowlist.** Only these intents auto-send: `info_request`, `check_call`, `document_request`. Everything else → `approval_queue`.
7. **No rate commitments.** LoadAgent NEVER drafts a reply that accepts a specific dollar rate. Default phrasing: "Truck available, please send rate confirmation for review."
8. **Tests before merge.** Every agent tool needs a unit test. Every webhook needs a contract test. CI runs `pytest` + `ruff` + `mypy --strict` on `api/`.
9. **Secrets.** Never commit `.env`. Use `.env.example` as the template. Production secrets live in Google Secret Manager.
10. **Logging.** Structured JSON logs only. Every agent action writes to `audit_log` with `actor`, `action`, `entity_type`, `entity_id`, `metadata`.
11. **No AI attribution in git.** Commits are authored as the repo owner; no `Co-Authored-By`, `Claude-Session` or "Generated with" lines in commit messages or PR descriptions.

## Coding conventions

- **Python:** type hints everywhere, `ruff` formatted, `mypy --strict`, Pydantic v2 for schemas.
- **SQL:** lowercase keywords, UUID PKs unless explicitly serial (locations, audit_log).
- **TypeScript:** strict mode, Tailwind for styling. Suppress `any` warnings with eslint-disable for Leaflet only.
- **Commits:** Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`).
- **Branches:** `main` is deployable, work in `feat/<slug>` branches.

## Directory map

```
api/                   FastAPI + ADK agents
driver-pwa/            Expo React Native (driver app)
operator-dashboard/    Next.js 14 App Router (operator UI)
infra/                 Cloud Run, Pub/Sub, Supabase setup
```

## Current phase

**Week 6 — Core platform complete. Domain live at olinkgo.us. Location via driver-app phone GPS (Ezlogz live-GPS deferred, not a blocker). Waiting on driver acceptance.**

### What's complete (as of 2026-06-20)

| Area | Status | Notes |
|---|---|---|
| All 15 dashboard routes | ✅ | Live API, dark/light theme, slide-outs |
| `/payroll` | ✅ | AI auto-fill, DB persistence, 9% dispatch fee, 7-day bracket, calendar picker |
| JWT auth | ✅ | Bearer token on all FastAPI routes via `CurrentUser` dep |
| Resend notifications | ✅ | `_notify_operator()` fires on new approval queue items — domain verified, emails delivering |
| LoadAgent v2 | ✅ | Lane history, counter-offer logic, operator counter-offer UI, rate analysis cards, contextual AI drafts |
| Driver settlements | ✅ | Migration 0006, 5 CRUD endpoints, full frontend migration from localStorage |
| Approval queue v2 | ✅ | Rate analysis cards, load details, driver availability, operator counter-offer input |
| Loads INP fix | ✅ | useTransition + requestAnimationFrame (was 279ms block) |
| Migrations | ✅ | 0001–0008 including settlements, TEXT[]→TEXT fix, load_documents |
| Weekly seeds | ✅ | 10 loads each for Get It Trucking + Nehim (May 19–23 2026) |
| Gmail OAuth (Nehim) | ✅ | `nehm332@gmail.com` connected; auto-renews every 6 days via Cloud Scheduler |
| Gmail OAuth (Oli) | ✅ | `olitamrat@gmail.com` connected |
| Domain + Resend | ✅ | `olinkgo.us` live — landing, dispatch.olinkgo.us, driver.olinkgo.us |
| Self-serve carrier signup | ✅ | POST /auth/register + /register page — creates Carrier + User + JWT |
| `/drivers` page | ✅ | Live API (`/operator/drivers`), status filters, slide-out panel, invite button |
| `/fleet-map` page | ✅ | Live API, 15s polling, Leaflet dark/light tiles, driver list sidebar |
| Assign Load | ✅ | PATCH `/operator/loads/{id}/assign` → dispatched status |
| Map marker initials | ✅ | `mkInitials()` strips non-letters; pulse ring for drivers active <15 min |
| Load instructions display | ✅ | Fixed `" | ".join()` bug on TEXT column — shows plain text now |
| Document upload | ✅ | Migration 0008, Supabase Storage bucket, upload/list/delete API + dashboard modal |
| CRON_SECRET | ✅ | Secret Manager `olink-dispatch-cron-secret` set; Cloud Scheduler job confirmed working |
| PATCH proxy route | ✅ | Added to `operator-dashboard/src/app/api/proxy/[...path]/route.ts` |
| **Email pipeline E2E** | ✅ | **Verified 2026-06-19 — full broker email → AI extract → draft → approval queue** |
| Login/Register video | ✅ | `hero-trimmed.mp4`, split-screen layout, seamless loop |
| Contextual AI drafts | ✅ | Email body + all extracted fields passed to Gemini — unique replies per email |

**Cloud Run:**
- Service URL: `https://olink-dispatch-api-77787515848.us-east1.run.app`
- Current revision: `olink-dispatch-api-00135-g6q` (2026-09-07)
- Port: **8000** — always deploy with `--port 8000`
- **Dockerfile is in `api/` subdir** — `cd api/` before `docker build`
- Deploy command: `gcloud run deploy olink-dispatch-api --image gcr.io/olink-dispatch/olink-dispatch-api:latest --region us-east1 --port 8000 --min-instances 1 --service-account olink-dispatch-api@olink-dispatch.iam.gserviceaccount.com --project olink-dispatch --quiet`

**Dashboard deploys (do not re-diagnose this):**
- **There were TWO Vercel projects on this one repo.** `operator-dashboard`
  (created 20 May, holds olinkgo.us / www / dispatch.olinkgo.us) is the real
  one. `olink-dispatch` (created 22 May, named after the repo folder — the
  signature of running `vercel` one directory too high) had no custom domain
  and, with no framework detected, **reported a green build on every push while
  building nothing.** That green tick beside real commit messages is why the
  real project's failures went unnoticed for months. Its git connection was
  disconnected 2026-09-07; the project still exists if it is ever needed.
- The Vercel project's **Root Directory must be `operator-dashboard`**. Without it
  every push-triggered build runs at the repo root and dies with
  "Couldn't find any `pages` or `app` directory" — the GitHub connection was
  never the problem, the builds were firing and failing. Set 2026-09-07.
- CLI deploys always worked because `vercel --prod` run from inside
  `operator-dashboard/` carries the root directory with it.
- The project has repeatedly shown `live: false`; if `vercel --prod` returns
  "Not authorized", unpause it and retry after a few seconds.

**Dashboard design system:**
- True black palette with CSS variable dark/light/system theming
- `isolation: isolate` on ALL Leaflet map wrappers — prevents z-index bleed
- SlideOut component: `z-[9998]` backdrop, `z-[9999]` panel
- Header: `z-[9997]`, dropdowns `z-[9999]`
- Sidebar: `z-[9996]`
- DocumentsModal: `z-[10000]`
- Windows build fix: `experimental: { workerThreads: false, cpus: 1 }` in `next.config.mjs`

**Dev server:** `cd operator-dashboard && npm run dev` (lands on 3000–3003)

### Nehm Trucking — onboarding status

| Step | Status | Notes |
|---|---|---|
| Account created | ✅ | Carrier record in DB |
| Operator dashboard access | ✅ | `nehmtrucking@gmail.com` / `(in the password manager)` |
| Loads seeded | ✅ | 16 loads total (May 2026), active in dashboard |
| Gmail connected | ✅ | `nehm332@gmail.com`, auto-renews every 6 days |
| Load assignment | ✅ | Operators can assign drivers; status advances to dispatched |
| Document upload | ✅ | Rate confirmations, BOLs uploadable per load |
| Email pipeline E2E | ✅ | **Verified 2026-06-19** — broker email → AI extract → draft → approval queue |
| Domain + Resend | ✅ | olinkgo.us live, Resend verified, emails delivering |
| Driver PWA | ⏳ | App live at `https://driver.olinkgo.us` — waiting on driver acceptance |
| Location tracking | ✅ | **Decision (2026-07): phone-GPS via driver app (Uber-style) is the location source.** Ezlogz has only an API key (no X-Client-Key/whitelist) — live-ELD GPS is deferred until a different ELD (Motive/Samsara) is onboarded. **NOT a launch blocker.** |

**Remaining to complete Nehim onboarding:**
1. Accept drivers → SMS each `https://driver.olinkgo.us`

### Get It Trucking — onboarding status

| Step | Status | Notes |
|---|---|---|
| Account created | ✅ | Carrier record in DB |
| Gmail OAuth | ✅ | `olitamrat@gmail.com` connected |
| Domain unblocked | ✅ | olinkgo.us purchased — OAuth redirect URI available |

### Pending (external, not code)

1. **Accept drivers** — then SMS driver.olinkgo.us invites
2. **123Loadboard API key** — email sent to partner-integrations@123loadboard.com (2026-06-21)

### Resolved decisions (no longer blockers) — 2026-07

- **ELD / location:** Ezlogz has only an API key (developer confirmed no X-Client-Key exists). Until a different ELD (Motive/Samsara) is integrated, driver location is tracked via the **driver app's phone GPS (Uber-style)** — this is the intended launch behavior, **not a blocker.**
- **App store accounts:** Apple Developer + Google Play accounts both exist; submission is in progress. **Google Play identity verification requires a physical Android device (not currently available)** — this gates *store publication only*, not the app itself (installable via EAS internal/APK builds). Treat as a submission-side item, **not a code or onboarding blocker.**

### Product Development Roadmap (active)

#### Phase A — AI Load Finder (waiting on API key)
- **Status:** Code complete, waiting on 123Loadboard API credentials
- Migration 0010 (3 tables), LoadSearchAgent, LoadBoard123Client, 5 API routes, Find Loads dashboard page
- Once API key arrives: set `LB123_API_KEY` in Secret Manager, run migration, deploy

#### Phase B — Native Mobile Apps (IN PROGRESS)
Two separate Expo React Native apps — Uber-quality, not a web port:

**Olink Driver** (for drivers on the road)
- 4 tabs: Home/Map | Loads | Pay | Account
- Map IS the home screen — active load route overlay, swipe-to-update status
- Background GPS, push notifications, haptic feedback
- Fuel log with camera receipt capture
- Settlement history + PDF download
- English + Spanish

**Olink Dispatch** (for operators/dispatchers)
- 4 tabs: Command | Find Loads | Fleet | Activity
- Command = mission control: fleet map + "needs attention" action queue + live feed
- Find Loads = AI Hub: NL search, ranked results, one-tap bid + email
- Fleet = drivers + trucks + map (segment control)
- Activity = inbox + approvals + loads (segment control) + settings
- Gesture-first: swipe-to-approve, swipe-to-call, long-press-to-bid

**Tech:** Expo **SDK 56**, Expo Router, React Native Reanimated, Zustand, React Query, react-native-maps

**Mobile design-system rules (foundational — do not regress):**
- **Brand direction "Blue Hour" (ADR-0017).** Ink background, one violet accent: `brand` is the fill behind white text, `brandLight` (lilac) is for accent text/icons/selected state. Status colours are light — text on a status fill uses `onColor()`, red fills under white text use `errorStrong`. Fonts are the Kintale trio: Schibsted Grotesk body (via `AppText`), `fonts.display` = Instrument Serif (one weight, never fake-bold) only for screen titles and a screen's one headline total, `fonts.mono` = DM Mono for IDs and section labels. Colour carries meaning: lilac only for the next action; statuses are tinted chips (green done, amber waiting, coral late, blue moving, grey planned).
- **Design tokens are the single source of truth for color.** Dispatch: `src/constants/theme.ts`; Driver: `lib/theme.ts` (mirrors). NO raw hex in components — a codemod migrated 1,300+ literals; reference `colors.*` tokens. Text ladder (all ≥ WCAG 4.5:1 on the near-black bg): `textPrimary > textBody > textSecondary > textMuted > textTertiary`.
- **Toasts, not blocking alerts.** `toast.success/error/info` from `components/Toast` for transient feedback; `Alert.alert` ONLY for destructive confirmations (delete, sign out). `<Toaster />` is mounted in each app's root layout.
- **Dispatch i18n (EN+ES)** mirrors the driver app: `src/i18n.ts` + `src/locales/{en,es}.json`, language toggle in Activity → Settings. New user-facing strings go through `t()`; untranslated keys fall back to EN so screens migrate incrementally. Driver app already fully translated.
- **Pay statements share ONE template (ADR-0016).** `payStatement.ts` is copied byte-for-byte to `operator-dashboard/src/lib`, `mobile/apps/driver/lib` and `mobile/apps/dispatch/src/lib` — edit one, copy to the other two (`api/tests/test_pay_statement_sync.py` enforces it). It renders driver settlements (web `printSettlement`, driver `lib/settlementPdf.ts`, dispatch `activity.tsx generatePaystubHTML`, all via `driverSettlementStatement()`) and office pay stubs via `staffStubStatement()` (web `printStaffStub`, dispatch app Payroll → Office staff, `src/components/StaffPayStubs.tsx`). No signature lines. Tax IDs are stored as type + last 4 digits only (migration 0030) and printed masked.
**⚠️ SDK PIN — DO NOT DOWNGRADE:** Mobile apps build successfully on **Expo SDK 56** (`expo ~56.x`, `react 19.x`, `react-native 0.85.x`). NEVER downgrade the SDK (e.g. to 53) — that breaks the builds. The original scaffold was pinned to `~53.0.0`; the SDK 56 upgrade (commit `b4b6991`) is the source of truth. Use `npx expo install` for any new native dep so versions stay aligned to SDK 56.
**Bundle ID:** `us.olinkgo.dispatch` / `us.olinkgo.driver`
**Timeline:** 6 weeks (foundation → driver → operator → polish → submit)

Build order:
1. Week 1: Expo monorepo + design system + auth + API client
2. Week 2: Olink Driver — map home, load status pipeline, GPS, push
3. Week 3: Olink Driver — fuel, pay, profile, polish
4. Week 4: Olink Dispatch — command, find loads, fleet
5. Week 5: Olink Dispatch — activity, settings, polish
6. Week 6: Store assets, privacy policy, EAS builds, submission

#### Phase C — Pricing & GTM
- ✅ Pricing tiers live (`src/services/plans.py` + `GET /billing/plans`): Starter $99/$990, Growth $249/$2490, Enterprise $599/$5990.
- ✅ Register flow tier selection (intent-only — always starts on trial; see billing gotcha).
- ✅ Full subscription/payment system built end-to-end (Stripe Checkout + webhooks, monthly/yearly, web + mobile renewal walls, enforcement wired). **See the "Subscription / billing" gotcha for the remaining go-live steps.**
- ⏭ Landing page pricing section (marketing site — not built yet).
- ⏭ Freemium tier (inbox monitoring free, AI drafts paid) — not built; would need per-feature gating (tier gates nothing server-side today).

#### Phase D — ELD + Integrations
- Motive + Samsara ELD integration (covers 70%+ of small carriers)
- QuickBooks sync for settlements
- DAT load board API (apply with traction from 123Loadboard)
- Rate negotiation refinement with real lane data

## What to ask before starting work

Always check whether the task touches data we don't have yet (Section 11 in HANDOVER.md). If yes, stub it with realistic fixture data and flag what's needed from Nehim.

## Gotchas

- **Subscription / billing (industry-standard, end-to-end):** carriers have `subscription_status`/`subscription_current_period_end`/`subscription_enforced` (migration 0023) + `subscription_interval` (monthly|yearly, migration 0024). Pure lifecycle logic in `src/services/subscription.py` (monthly=30d, yearly=365d fallbacks); DB ops in `src/services/billing.py`. A **daily** sweep — run by the API itself off the first request after 13:17 UTC (`services/daily_jobs.py`, once per day via `cron_runs`, migration 0032), with `POST /cron/subscriptions/expire-check` + `.github/workflows/subscription-cron.yml` as a backup sharing the same once-a-day guard — emails carriers 2 days before their period ends and flips ended `active`→`past_due` (idempotent). Enforcement is per carrier: self-serve sign-ups are enforced from day one (7-day trial, ADR-0018); the column defaults **false**, so the pilot and older carriers never lock; the `require_active_subscription` dep (`src/auth/deps.py`) returns 402 when enforced+past_due. Status via `GET /operator/subscription` (tier/status/interval/period_end/days_remaining/plan/billing_enabled).
  - **Plans catalog:** `src/services/plans.py` is the single source of truth for display pricing/features (Starter $99/$990, Growth $249/$2490, Enterprise $599/$5990 — annual ≈ 10× monthly ≈ 2 months free). Served publicly at `GET /billing/plans` (powers the register plan picker + settings). Real charge is the Stripe Price objects.
  - **Stripe (httpx REST, no SDK):** `POST /operator/subscription/checkout {interval, tier?}` → hosted Checkout (monthly/yearly). `POST /webhooks/stripe` (HMAC-verified, constant-time) applies the renewal on payment, **syncs the real `current_period_end` + interval + paid tier from the Stripe subscription** (`tier_for_price` → Stripe is the source of truth for tier; falls back to computed extension only if no sub id), handles `customer.subscription.deleted` → `cancel_subscription`, and is **idempotent** — event ids are claimed in `stripe_events` *before* side effects so redeliveries/races can't double-extend.
  - **Enforcement is WIRED (inert until `subscription_enforced=true`):** `require_active_subscription` (402 when enforced + not-active) is attached to the 17 value-generating write routes — operator: approvals approve/edit/reject/counter, simulate-email, create/assign load, invite-driver, settlements POST/PUT/DELETE, load-doc upload/delete, resolve-failed-email, metrics refresh; load-search: search + bid. **Left open on purpose:** all GETs, `/subscription/*`, `/billing/*`, carrier-profile PUT, push-token, and **every driver route** (a billing lapse must never strand a driver mid-load; drivers use driver-auth anyway).
  - **Security invariants (do NOT regress — hardened after a security audit):** (1) there is **no** operator-facing free renew endpoint — reactivation happens ONLY via a real Stripe payment through the webhook; any admin/comp path must sit behind the cron secret, never `CurrentUser`. (2) `/auth/register` ALWAYS creates carriers on `trial` — the register plan-pick is intent-only; Stripe is the sole authority for a paid `subscription_tier`. (3) `X-Cron-Secret` is compared with `hmac.compare_digest` and fails closed on an unset secret (`_require_cron_secret` in `cron_api.py`).
  - **UI parity — all surfaces:** web `RenewalWall` (dashboard) + `/settings` Billing tab (plan, status, renewal date, monthly/yearly toggle, change-plan) + `/register` tier picker; **mobile dispatch** `RenewalWall` (blocks the app) + Activity→Settings Billing card, both open Stripe Checkout via `Linking.openURL`. Monthly/yearly toggle everywhere with "save ~2 months" framing. (No `subscription.renew` client method — checkout only.)
  - **⏭ REMAINING WORK for the next agent (to actually take billing live):**
    1. **Run migration `0024` in prod** (`alembic upgrade head` — adds `subscription_interval` + `stripe_events`). Sandbox head is `0024`; verify prod is at `0024` before flipping enforcement.
    2. **Stripe config:** create monthly **and** yearly Price objects per tier; set `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_{STARTER,GROWTH,ENTERPRISE}` + `_YEARLY` in Secret Manager; add the `/webhooks/stripe` endpoint in the Stripe dashboard (events: `checkout.session.completed`, `invoice.paid`, `customer.subscription.deleted`).
    3. **Cron:** runs **daily** from GitHub Actions (`subscription-cron.yml`); add the `CRON_SECRET` repo secret. A Cloud Scheduler job is an equivalent alternative.
    4. **Trial (ADR-0018, done):** sign-up = 7-day trial, enforced. The daily sweep (`.github/workflows/subscription-cron.yml` → `POST /cron/subscriptions/expire-check`) emails 2 days before the end and locks at the end (402 on paid writes, renewal wall with plan picker, no AI processing of broker email; drivers untouched). Needs the `CRON_SECRET` repo secret. Migration `0031` adds `subscription_reminder_sent_at`. Existing/pilot carriers are untouched.
    5. **Flip `subscription_enforced=true`** per carrier (start with a test carrier, not the Nehm pilot) and **verify end-to-end** (NOT possible in the sandbox — no Postgres/Stripe/network): hit a gated write route with an enforced+past-due carrier → expect **402**; fire a Stripe test webhook → expect the carrier reactivates with the real period/tier.
    6. **Optional polish:** carry the `/register` plan pick into the first checkout (pre-select); handle `invoice.payment_failed` (cron already covers past_due at period end, so low priority).
- **Office staff roles (ADR-0014):** owners invite employees from Settings → Team (`/operator/team/*`, migration `0027` `staff_invites`); the employee sets a password at `/accept-invite?token=…`. Roles are enforced in `get_current_user` from the DB via `WRITE_POLICY` in `src/auth/roles.py` — **every new operator write route must be added there** (`tests/test_team.py` fails otherwise). Team/billing/carrier-profile/ELD-connect are owner-only. Invite emails go through Resend; if it fails the owner gets a copyable link.
- **Office staff pay (ADR-0015):** Payroll → Office staff. Pay setup (weekly salary / hourly / commission %, 1099 or W-2) + weekly stubs (`/operator/staff-pay/*`, migration `0028`). Records only — no tax withholding or money movement. Commission uses `loads.dispatched_by_user_id` (stamped on first driver assign or manual create; NULL before 2026-09-30, hence the `all_loads` scope). Other people's pay is owner/accountant-only via `READ_POLICY` in `src/auth/roles.py`; everyone sees their own stubs at `/staff-pay/me`. Stubs snapshot the role label as `position` (migration `0029`) and carry `ytd_paid_to_date` (paid that year up to the stub's own period); the Year summary printout lists all paid stubs with the total.
- Gmail Pub/Sub push expires every 7 days — Cloud Scheduler job `gmail-watch-renewal` runs every 6 days. Manual renewal: `curl -X POST <api-url>/gmail/watch/renew-all -H "X-Cron-Secret: <secret>" -H "Content-Length: 0"`
- `special_requirements` was TEXT[] pre-migration 0007 — do NOT use `.join()` on it; it is now plain TEXT.
- Cloud Run must be deployed with `--port 8000` — uvicorn binds to 8000, not 8080. Using wrong port causes startup TCP probe to fail.
- Cloud Run REST API PATCH (without gcloud CLI) loses `serviceAccount` field → defaults to Compute SA which lacks Secret Manager access → `DATABASE_URL` missing → app crashes.
- Geolocation on iOS Safari only works on HTTPS; Vercel preview URLs are fine, local dev needs `mkcert`.
- Twilio inbound SMS is plain HTTP POST, not JSON — use `request.form()` in FastAPI.
- Supabase pgBouncer: `statement_cache_size=0` in asyncpg connect_args; Alembic must use direct port 5432.
- **UUID → TEXT bug pattern**: `AuditLog.entity_id` is TEXT — always pass `str(uuid_obj)`, never a raw UUID. asyncpg with `statement_cache_size=0` can't infer TEXT type from a UUID object → DataError on $N argument.
- **`AuditLog.log_metadata`** is the Python attribute name; `"metadata"` is the SQL column alias. Using `metadata=` as an ORM kwarg is silently ignored — always use `log_metadata=`.
- **`!` in passwords**: bash escapes `!` even in single quotes. Use Python `urllib` or `curl --data-urlencode` when testing auth with passwords containing `!`.
- **Dockerfile is in `api/`**: `cd api/` before `docker build` — it's not in the repo root.
- **pgBouncer + SAVEPOINTs**: `begin_nested()` savepoints are unreliable in transaction mode. Use per-operation `try/commit … except/rollback` instead. After rollback, call `await db.refresh(carrier)` — rollback expires all ORM objects.
- **Pub/Sub retry storm**: if `last_history_id` fails to update (e.g. JSONB write error), Pub/Sub retries all old history IDs simultaneously, saturating the DB pool and causing auth 500s. The CAST fix (`CAST(:oauth AS jsonb)`) resolved this.
- Distance Matrix API has a 100 elements/sec limit — batch ETAs for multiple drivers.
- Leaflet z-index: ALWAYS wrap map div with `style={{ isolation: 'isolate' }}` — Leaflet internal layers reach z-index 1000 and will cover fixed headers and slide-outs without this.
- `send_reply()` uses param `to=`, not `to_addr=`.
- Windows Next.js build OOM: needs `experimental: { workerThreads: false, cpus: 1 }` in next.config.mjs.
- FormData uploads: `req()` in `api.ts` must NOT set `Content-Type: application/json` when body is FormData — browser sets multipart boundary automatically.
- Leaflet `animate-ping` Tailwind class won't work inside divIcon HTML (outside React tree) — inject `@keyframes` via `document.head` with a guard ID instead.
