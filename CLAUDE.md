# Claude Code Context — olink-dispatch

**Always read `HANDOVER.md` for full project context.** This file is the operational quick-reference.

## What this project is

**Olink Dispatch** — a multi-agent dispatch assistant for small US trucking fleets, built by Olink Technologies PLC. Reads broker emails, auto-replies for info requests, drafts replies for load offers, tracks drivers via PWA + SMS.

**Pilot tenant:** Nehim Trucking (validates the MVP). After validation, Olink Dispatch ships as a multi-tenant SaaS.

## Stack

- **API:** FastAPI on Cloud Run (us-east1), Python 3.12, `uv` for deps
- **Agents:** Google ADK + Gemini (`gemini-2.5-flash` for classifier, `gemini-2.5-pro` for load reasoning)
- **DB:** Neon Postgres, SQLAlchemy 2.x + Alembic migrations
- **Email:** Gmail API + Pub/Sub push
- **Driver app:** Next.js 14 PWA on Vercel
- **Operator dashboard:** Next.js 14, separate app
- **SMS:** Twilio
- **Maps:** Google Maps Distance Matrix + Geocoding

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
- **TypeScript:** strict mode, no `any`, Tailwind for styling, shadcn/ui components.
- **Commits:** Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`).
- **Branches:** `main` is deployable, work in `feat/<slug>` branches.

## Directory map

```
api/                   FastAPI + ADK agents
driver-pwa/            Next.js PWA (driver)
operator-dashboard/    Next.js (operator)
infra/                 Cloud Run, Pub/Sub, Neon setup
```

## Current phase

**Week 1 — Foundation.** Scaffold repo, set up Neon, run initial migration, get Gmail OAuth + Pub/Sub webhook receiving messages. No agent logic yet.

## What to ask before starting work

Always check whether the task touches data we don't have yet (Section 11 in HANDOVER.md). If yes, stub it with realistic fixture data and flag what's needed from Nehim.

## Gotchas

- Gmail Pub/Sub push expires every 7 days — watch needs renewal cron.
- Geolocation on iOS Safari only works on HTTPS; Vercel preview URLs are fine, local dev needs `mkcert`.
- Twilio inbound SMS is plain HTTP POST, not JSON — use `request.form()` in FastAPI.
- Neon free-tier branches sleep after 5 min idle; first request after sleep is slow.
- Distance Matrix API has a 100 elements/sec limit — batch ETAs for multiple drivers.
