# Claude Code Context — olink-dispatch

**Always read `HANDOVER.md` for full project context.** This file is the operational quick-reference.

## What this project is

**Olink Dispatch** — a multi-agent dispatch assistant for small US trucking fleets, built by Olink Technologies PLC. Reads broker emails, auto-replies for info requests, drafts replies for load offers, tracks drivers via PWA + SMS.

**Pilot tenant:** Nehim Trucking (validates the MVP). After validation, Olink Dispatch ships as a multi-tenant SaaS.

## Stack

- **API:** FastAPI on Cloud Run (us-east1), Python 3.12, `uv` for deps
- **Agents:** Google ADK + Gemini (`gemini-2.5-flash` for classifier, `gemini-2.5-pro` for load reasoning)
- **DB:** Supabase Postgres (aws-1-us-east-1), SQLAlchemy 2.x + Alembic migrations
- **Email:** Gmail API + Pub/Sub push
- **Driver app:** Expo React Native (background GPS + push + BOL photo capture)
- **Operator dashboard:** Next.js 14 App Router (`operator-dashboard/`)
- **SMS:** Twilio
- **Maps:** Leaflet.js (operator dashboard), Google Maps Distance Matrix (API)

## Localization scope

- **Outbound broker emails:** English only — brokers expect English.
- **Operator dashboard:** English + Spanish — dispatchers are often Spanish-speaking.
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

**Week 3 — Operator dashboard complete. Remaining: JWT auth, notifications, Driver PWA, LoadAgent.**

### Operator dashboard — COMPLETE (2026-05-19)

All 15 routes built and building clean:

| Route | Status | Notes |
|---|---|---|
| `/login` | ✅ | JWT login → localStorage token |
| `/dashboard` | ✅ | Live Leaflet map + AI activity panel, live API |
| `/inbox` | ✅ | Filter tabs, confidence bars, intent chips, live API |
| `/approvals` | ✅ | Split panel, edit/approve/reject, live API |
| `/loads` | ✅ | Table + slide-out drill-down (fixture data) |
| `/drivers` | ✅ | Card grid + slide-out drill-down (fixture data) |
| `/fleet-map` | ✅ | Leaflet map + driver sidebar + slide-out drill-down |
| `/analytics` | ✅ | Full-width 3-col layout, volume chart, AI KPIs |
| `/settings` | ✅ | Stub: notifications toggles, AI allowlist, carrier info |
| `/support` | ✅ | Stub: FAQ accordion, contact cards, system status |

**Dashboard design system:**
- True black palette with CSS variable dark/light/system theming
- `isolation: isolate` on ALL Leaflet map wrappers — prevents z-index bleed
- SlideOut component: `z-[9998]` backdrop, `z-[9999]` panel
- Header: `z-[9997]`, dropdowns `z-[9999]`
- Sidebar: `z-[9996]`
- Windows build fix: `experimental: { workerThreads: false, cpus: 1 }` in `next.config.mjs`

**Dev server:** `cd operator-dashboard && npm run dev` (lands on 3000–3003)

### Week 3 remaining tasks

1. **JWT auth for operator API** — replace `carrier_id` query param with Bearer token in all FastAPI routes
2. **SendGrid/SMTP notifications** — email operator when new item lands in approval queue
3. **Driver PWA scaffold** (Expo) — GPS check-in, load status update, SMS fallback, BOL photo upload
4. **LoadAgent** — lane + date availability check against ELD data
5. **Onboard Nehim Trucking** — second tenant (waiting on Nehim info: MC, DOT, drivers, Gmail)
6. **Connect fixture data to live API** — loads/drivers/fleet-map pages use static data; need API endpoints

### Week 4 targets (lookahead)

- Multi-tenant onboarding flow (self-serve carrier signup)
- Driver invite flow (operator sends SMS invite → driver installs app)
- Rate negotiation agent (LoadAgent v2)
- ELD integration (Motive or Samsara webhook)
- Vercel deployment of operator-dashboard

## What to ask before starting work

Always check whether the task touches data we don't have yet (Section 11 in HANDOVER.md). If yes, stub it with realistic fixture data and flag what's needed from Nehim.

## Gotchas

- Gmail Pub/Sub push expires every 7 days — watch needs renewal cron.
- Geolocation on iOS Safari only works on HTTPS; Vercel preview URLs are fine, local dev needs `mkcert`.
- Twilio inbound SMS is plain HTTP POST, not JSON — use `request.form()` in FastAPI.
- Supabase pgBouncer: `statement_cache_size=0` in asyncpg connect_args; Alembic must use direct port 5432.
- Distance Matrix API has a 100 elements/sec limit — batch ETAs for multiple drivers.
- Leaflet z-index: ALWAYS wrap map div with `style={{ isolation: 'isolate' }}` — Leaflet internal layers reach z-index 1000 and will cover fixed headers and slide-outs without this.
- `send_reply()` uses param `to=`, not `to_addr=`.
- Windows Next.js build OOM: needs `experimental: { workerThreads: false, cpus: 1 }` in next.config.mjs.
