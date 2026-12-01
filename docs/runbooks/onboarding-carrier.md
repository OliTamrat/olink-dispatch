# Onboarding a carrier

The live status tables for the current tenants are in AGENTS.md (they
change weekly and belong in the briefing, not here). The stable sequence:

1. **Account** — self-serve `/register` (creates Carrier + User + JWT,
   always on trial — ADR-0007) or seeded directly.
2. **Gmail OAuth** — connect the dispatch inbox; the watch auto-renews
   every 6 days (`runbooks/gmail-watch.md`). Requires the carrier's Google
   account; a custom-domain inbox needs its OAuth redirect configured
   first.
3. **Seed or import loads** — weekly seed scripts exist for demo/pilot
   data.
4. **Drivers** — invite from `/drivers`; each driver gets an SMS link to
   the driver app. Location comes from their phone's GPS (ADR-0005).
5. **Documents** — rate confirmations and BOLs upload per load into the
   private Supabase bucket (signed URLs only).
6. **Billing** — leave `subscription_enforced=false` until the carrier is
   actually being charged (`runbooks/billing-go-live.md`).

Every step that touches tenant data must filter by `carrier_id` — the
multi-tenancy test (ADR-0004) is the guard, not the convention.
