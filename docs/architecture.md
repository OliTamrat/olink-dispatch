# Architecture

## Stack

FastAPI on Cloud Run, Python 3.12, `uv` for deps; SQLAlchemy 2.x **async
(asyncpg)** + Alembic; Supabase Postgres behind pgBouncer (the source of a
whole family of gotchas — see `integrations/supabase.md`); Google ADK +
Gemini for the agents (`gemini-2.5-flash` classifier,
`gemini-2.5-pro` load reasoning); Gmail API + Pub/Sub push for email;
Twilio for SMS; Resend for operator notifications; Stripe for billing;
Leaflet + Google Distance Matrix for maps.

Note the contrast with bank-assist (sync/psycopg2, ADR-0003 there): this
repo predates that lesson and runs asyncpg — its pgBouncer workarounds
(`statement_cache_size=0`, no SAVEPOINTs, str(uuid) for TEXT params) are
documented as gotchas in CLAUDE.md and must not regress.

## The email pipeline (the heart of the product)

```
broker email ─► Gmail ─► Pub/Sub push ─► /webhooks/gmail
                                            │ classify (intent, per-tenant
                                            │  auto-reply set — classifier.py)
                            ┌───────────────┴───────────────┐
                   allowlisted intent                 everything else
                   auto-reply sent                    AI-drafted reply →
                   (info_request /                    approval_queue →
                   check_call /                       operator approves /
                   document_request)                  edits / counters
                                            │
                              audit_log (actor, action, entity, metadata)
                              + Resend notification to the operator
```

Verified end-to-end 2026-06-19 (broker email → AI extract → draft →
approval queue). The Pub/Sub watch expires every 7 days; a Cloud Scheduler
job renews it every 6 (`runbooks/gmail-watch.md`).

## Driver location

**Phone GPS via the driver app, Uber-style — a decision, not a stopgap**
(ADR-0005): Ezlogz live-ELD GPS is deferred until a Motive/Samsara-class
ELD is onboarded. Fleet map polls every 15s; markers show initials with a
pulse ring for drivers active in the last 15 minutes.

## Billing

Industry-standard Stripe subscription machinery, built end-to-end but
**inert until switched on per carrier**: `subscription_enforced` defaults
false (ADR-0008), `/auth/register` always creates trial carriers — Stripe
is the sole authority for a paid tier (ADR-0007), the webhook is
idempotent via claim-first event ids (ADR-0010), and **driver routes are
never billing-gated** (ADR-0009): a payment lapse must never strand a
driver mid-load. `src/services/plans.py` is the single source of display
pricing. Go-live steps: `runbooks/billing-go-live.md`.

## The mobile apps

Two separate Expo SDK 56 apps (pin: ADR-0011 — never downgrade), design
tokens as the single source of colour (ADR-0012), toasts over blocking
alerts, EN+ES i18n mirrored across both, branded settlement PDFs kept in
stylistic sync across web payroll, driver app and dispatch app. Deep dives:
`MOBILE_APP_ARCHITECTURE.md`, `MOBILE_ENHANCEMENT_PLAN.md`.
