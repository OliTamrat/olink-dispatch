# Olink Dispatch — overview

A multi-agent dispatch assistant for small US trucking fleets, by Olink
Technologies. It reads broker emails, auto-replies to routine requests,
drafts replies for load offers, tracks drivers via PWA + SMS + mobile apps,
and handles settlements/payroll — with an operator dashboard for
dispatchers (English + Spanish) and driver apps (English + Spanish).

**Pilot tenant:** Nehm Trucking. **Second tenant:** Get It Trucking. Both
are real carriers; multi-tenant isolation by `carrier_id` is asserted by an
integration test (ADR-0004).

## The safety rules the agents live under

1. **Tool output is truth** (ADR-0001) — agents never invent driver, carrier
   or load data; ReplyComposer's prompt forbids field values not present in
   tool output.
2. **Auto-reply allowlist** (ADR-0002) — only routine intents auto-send
   (`DEFAULT_AUTO_REPLY_INTENTS` in `src/agents/classifier.py` is the
   authority); everything else waits in the approval queue for a human.
3. **No rate commitments** (ADR-0003) — LoadAgent never drafts acceptance of
   a specific dollar rate. Default phrasing: "Truck available, please send
   rate confirmation for review."

## Where things run

- **API:** FastAPI on Cloud Run (us-east1), Python 3.12
- **Operator dashboard:** Next.js 14 — `dispatch.olinkgo.us`
- **Driver PWA:** Expo web — `driver.olinkgo.us`
- **Native apps:** two Expo SDK 56 apps (Olink Driver / Olink Dispatch),
  bundle ids `us.olinkgo.driver` / `us.olinkgo.dispatch` (ADR-0011)
- **Domain:** olinkgo.us

`AGENTS.md` carries the live operational state (current phase, tenant
onboarding status, deploy details) — it is the briefing, this page is the
orientation.
