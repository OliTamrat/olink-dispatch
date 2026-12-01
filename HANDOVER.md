# Olink Dispatch — Project Handover

> **Product:** Olink Dispatch
> **Owner / Builder:** Olink Technologies PLC (Oli, Founder & CEO)
> **Pilot customer:** Nehim Trucking — small US trucking dispatch company; validation partner for the MVP
> **Status:** Week 1 scaffold complete. Database: Supabase. GCP project: olink-dispatch (separate from other Olink products).
> **Long-term goal:** Validate with Nehim, then launch Olink Dispatch as a SaaS platform for small, medium, and large US fleets.
> **Pricing:** $100/truck/month.
> **Operator dashboard language:** English + Spanish.
> **Driver app language:** English + Spanish.

---

## 1. Problem Statement

**Olink Dispatch** is a multi-agent dispatch assistant for small US trucking fleets, built by Olink Technologies PLC.

**Pilot customer:** Nehim Trucking, a small dispatch operator who currently dispatches loads while also driving routes himself. While on the road, he can't keep up with broker emails asking for:

- Carrier packet info (MC, DOT, EIN, insurance, W9)
- Driver name, email, phone
- Trailer tag number, DOT number
- Driver ETA / current location
- Truck status: picked up (loaded) or empty

Olink Dispatch:

1. Watches the dispatch inbox
2. Classifies each email by intent
3. Auto-replies to info requests with accurate data
4. Drafts replies for load offers and queues them for approval
5. Tracks driver location and load status via a PWA + SMS fallback

Nehim Trucking is the pilot. Once validated, Olink Dispatch ships as a SaaS for small US fleets.

---

## 2. Architecture

```
┌─────────────────┐         ┌──────────────────┐
│  Broker Emails  │────────▶│  Gmail API +     │
│  (Gmail inbox)  │◀────────│  Pub/Sub Webhook │
└─────────────────┘         └────────┬─────────┘
                                     ▼
                            ┌──────────────────┐
                            │  Dispatch Agent  │
                            │  (Google ADK)    │
                            │                  │
                            │  • Classifier    │
                            │  • Info sub-agent│
                            │  • Load sub-agent│
                            │  • Reply composer│
                            └────────┬─────────┘
                                     │
                ┌────────────────────┼────────────────────┐
                ▼                    ▼                    ▼
        ┌──────────────┐     ┌──────────────┐     ┌──────────────┐
        │  Neon        │     │  Maps API    │     │  Approval    │
        │  Postgres    │     │  (ETA calc)  │     │  Queue       │
        └──────┬───────┘     └──────────────┘     └──────────────┘
               ▼
        ┌──────────────┐     ┌──────────────┐
        │ Driver PWA   │◀───▶│  Twilio SMS  │
        │ (Next.js)    │     │  (fallback)  │
        └──────────────┘     └──────────────┘
```

**Pattern reuse:** This is the same multi-agent + Cloud Run + Neon pattern from WQIS and Olink Learning. Reuse `gen-lang-client-0753211961` project or create `nehim-dispatch` — your call.

---

## 3. Tech Stack

| Layer            | Choice                                            | Rationale                                    |
|------------------|---------------------------------------------------|----------------------------------------------|
| Agent framework  | Google ADK + Gemini                               | Familiar from WQIS / Olink Learning          |
| Backend API      | FastAPI                                           | Familiar, fast, easy Cloud Run deploys       |
| Compute          | Cloud Run (us-east1)                              | Matches existing infra                       |
| Database         | Supabase Postgres                                 | Auth + Realtime + Storage included; RLS for multi-tenancy |
| Email            | Gmail API + Pub/Sub push notifications            | Standard, no IMAP polling                    |
| Driver app       | Next.js 14 PWA on Vercel                          | No install, geolocation API works on iOS/And |
| SMS fallback     | Twilio Programmable Messaging                     | Standard, cheap                              |
| Maps / ETA       | Google Maps Distance Matrix + Geocoding APIs      | Same Google project, single billing          |
| Auth (operator)  | Clerk or Auth0 (pick at SaaS stage)               | Defer until multi-tenant                     |
| Auth (drivers)   | Magic link via Twilio SMS                         | Simple, no passwords                         |

---

## 4. Database Schema (Neon Postgres)

Designed multi-tenant from day one — `carrier_id` is the tenant key. For Nehim MVP, there's one row in `carriers`.

```sql
-- ========== Tenants ==========
CREATE TABLE carriers (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name            TEXT NOT NULL,
  mc_number       TEXT,
  dot_number      TEXT,
  ein             TEXT,
  address         TEXT,
  contact_email   TEXT,
  contact_phone   TEXT,
  insurance_cert_url TEXT,
  w9_url          TEXT,
  gmail_address   TEXT,
  gmail_oauth     JSONB,
  created_at      TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE drivers (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  carrier_id      UUID REFERENCES carriers(id) ON DELETE CASCADE,
  full_name       TEXT NOT NULL,
  email           TEXT,
  phone           TEXT NOT NULL,
  cdl_number      TEXT,
  cdl_state       TEXT,
  cdl_expiry      DATE,
  status          TEXT CHECK (status IN ('available','on_load','off_duty')) DEFAULT 'available',
  created_at      TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE trucks (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  carrier_id      UUID REFERENCES carriers(id) ON DELETE CASCADE,
  unit_number     TEXT NOT NULL,
  vin             TEXT,
  plate           TEXT,
  plate_state     TEXT,
  trailer_tag     TEXT,
  trailer_type    TEXT CHECK (trailer_type IN ('dry_van','reefer','flatbed','step_deck','other')),
  current_driver_id UUID REFERENCES drivers(id),
  created_at      TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE loads (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  carrier_id          UUID REFERENCES carriers(id) ON DELETE CASCADE,
  broker_name         TEXT,
  broker_email        TEXT,
  load_number         TEXT,
  pickup_location     TEXT,
  pickup_time         TIMESTAMPTZ,
  delivery_location   TEXT,
  delivery_time       TIMESTAMPTZ,
  rate                NUMERIC(10,2),
  commodity           TEXT,
  weight_lbs          INTEGER,
  assigned_driver_id  UUID REFERENCES drivers(id),
  assigned_truck_id   UUID REFERENCES trucks(id),
  status              TEXT CHECK (status IN
                        ('offered','booked','dispatched','at_pickup','picked_up','in_transit','at_delivery','delivered','cancelled'))
                      DEFAULT 'offered',
  created_at          TIMESTAMPTZ DEFAULT now(),
  updated_at          TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE driver_locations (
  id              BIGSERIAL PRIMARY KEY,
  driver_id       UUID REFERENCES drivers(id) ON DELETE CASCADE,
  lat             DOUBLE PRECISION NOT NULL,
  lng             DOUBLE PRECISION NOT NULL,
  heading         REAL,
  speed_mph       REAL,
  load_status     TEXT CHECK (load_status IN ('empty','loaded','at_pickup','at_delivery')),
  source          TEXT CHECK (source IN ('pwa','sms','manual')) NOT NULL,
  recorded_at     TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX idx_driver_locations_driver_time ON driver_locations(driver_id, recorded_at DESC);

CREATE TABLE email_threads (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  carrier_id          UUID REFERENCES carriers(id) ON DELETE CASCADE,
  gmail_thread_id     TEXT UNIQUE NOT NULL,
  broker_email        TEXT,
  subject             TEXT,
  intent              TEXT CHECK (intent IN
                        ('info_request','load_offer','rate_con','check_call','document_request','other')),
  status              TEXT CHECK (status IN
                        ('classifying','auto_replied','awaiting_approval','approved','sent','escalated','ignored')),
  last_message_at     TIMESTAMPTZ,
  created_at          TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE email_messages (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id       UUID REFERENCES email_threads(id) ON DELETE CASCADE,
  gmail_message_id TEXT UNIQUE,
  direction       TEXT CHECK (direction IN ('inbound','outbound')),
  from_addr       TEXT,
  to_addr         TEXT,
  subject         TEXT,
  body_text       TEXT,
  body_html       TEXT,
  sent_at         TIMESTAMPTZ
);

CREATE TABLE approval_queue (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id       UUID REFERENCES email_threads(id) ON DELETE CASCADE,
  draft_reply     TEXT NOT NULL,
  action_summary  TEXT,
  context_json    JSONB,
  created_at      TIMESTAMPTZ DEFAULT now(),
  decided_at      TIMESTAMPTZ,
  decided_by      TEXT,
  decision        TEXT CHECK (decision IN ('approve','edit','reject'))
);

CREATE TABLE audit_log (
  id              BIGSERIAL PRIMARY KEY,
  carrier_id      UUID,
  actor           TEXT,
  action          TEXT,
  entity_type     TEXT,
  entity_id       TEXT,
  metadata        JSONB,
  created_at      TIMESTAMPTZ DEFAULT now()
);
```

---

## 5. Agent Design (Google ADK)

A root **DispatchAgent** with three sub-agents and a shared toolset.

### 5.1 Tools (Python functions exposed to agents)

```python
# --- Read tools ---
get_carrier_packet(carrier_id: str) -> dict
get_driver_info(driver_id: str | None = None, name: str | None = None) -> dict
get_truck_info(unit_number: str | None = None, driver_id: str | None = None) -> dict
find_available_drivers(near_location: str | None = None,
                       equipment_type: str | None = None) -> list[dict]
get_driver_eta(driver_id: str, destination: str) -> dict
get_load_status(load_number: str) -> dict
get_recent_loads(driver_id: str | None = None, limit: int = 10) -> list[dict]

# --- Write tools ---
draft_email_reply(thread_id: str, intent: str, content: str) -> str
send_email_reply(draft_id: str) -> bool
queue_for_approval(draft_id: str, action_summary: str, reason: str) -> str
update_load_status(load_id: str, new_status: str) -> bool
update_driver_location(driver_id: str, lat: float, lng: float,
                       load_status: str, source: str) -> bool
escalate_to_human(thread_id: str, reason: str) -> bool
```

### 5.2 Agent hierarchy

```
DispatchAgent (root)
 ├── ClassifierAgent       → reads inbound email, sets intent
 ├── InfoAgent             → handles info_request, check_call, document_request
 ├── LoadAgent             → handles load_offer, rate_con (drafts → approval queue)
 └── ReplyComposerAgent    → formats final email reply (signature, tone, formatting)
```

### 5.3 Auto-reply policy

| Intent              | Action                                            |
|---------------------|---------------------------------------------------|
| `info_request`      | Auto-reply (carrier packet, driver info, truck info) |
| `check_call`        | Auto-reply with ETA + load_status                 |
| `document_request`  | Auto-reply with insurance cert / W9 URLs          |
| `load_offer`        | Draft → approval queue                            |
| `rate_con`          | Draft → approval queue (NEVER auto-send)          |
| `other`             | Escalate to human                                 |

**Never have the agent commit to a rate.** Default phrasing: *"Truck available, please send rate confirmation for review."*

---

## 6. Driver PWA (Next.js)

Mobile-first, no install, magic-link auth.

**Screens:**
1. **Login** — phone number → SMS magic link
2. **Home** — big status toggle: `EMPTY` / `LOADED` / `AT PICKUP` / `AT DELIVERY`
3. **Current load** — pickup, delivery, broker contact, rate (if booked)
4. **Background location** — sends GPS every 5 min while on duty (with consent)

---

## 7. SMS Fallback (Twilio)

Parse natural language:
- `"loaded dallas"` → `load_status=loaded`, location=Dallas
- `"empty memphis"` → `load_status=empty`, location=Memphis
- `"at pickup"` / `"at delivery"` → status update
- `"eta 3pm"` → updates load ETA

Use a small Gemini call to parse, with strict JSON output schema.

---

## 8. Phased Plan

### Week 1 — Foundation
- [x] Create GitHub repo `nehim-dispatch`
- [ ] Provision Neon Postgres (project: `nehim-dispatch`, branch: `main`)
- [ ] Run migrations
- [ ] Seed Nehim's carrier, drivers, trucks
- [ ] Cloud Run service skeleton (`api/`) with health check
- [ ] Gmail API OAuth flow + Pub/Sub topic setup
- [ ] Inbound email webhook stores raw messages

### Week 2 — Info-request agent
- [ ] ClassifierAgent + InfoAgent + ReplyComposerAgent
- [ ] All read tools implemented + unit tested
- [ ] Auto-reply path live for `info_request`, `check_call`, `document_request`
- [ ] Operator dashboard showing every agent action
- [ ] Manual override: operator can stop / take over any thread

### Week 3 — Tracking
- [ ] Next.js PWA scaffold on Vercel
- [ ] Magic-link auth via Twilio
- [ ] Status toggle + geolocation reporting
- [ ] Twilio inbound SMS webhook + parser
- [ ] `get_driver_eta` tool live (Maps Distance Matrix)

### Week 4 — Load offers + approval queue
- [ ] LoadAgent — extracts offer details, drafts reply
- [ ] Approval queue UI (mobile-first)
- [ ] Swipe approve / edit / reject
- [ ] Approved drafts send via Gmail API

### Week 5–6 — Hardening
- [ ] Broker autoresponder filter (DAT, Truckstop noise)
- [ ] Stale-status alerts
- [ ] Error monitoring (Sentry)
- [ ] Metrics dashboard
- [ ] 14-day live trial with Nehim

### Post-MVP — SaaS path
- [ ] Multi-tenant routing (carrier_id from authenticated user)
- [ ] Onboarding flow (Gmail OAuth, fleet upload, broker list)
- [x] Stripe billing — **built end-to-end** (subscription lifecycle, Stripe Checkout + idempotent webhooks, monthly/yearly plans, enforcement wired to paid routes, web + mobile renewal walls). Pricing: Starter $99 / Growth $249 / Enterprise $599 per month (annual ≈ 2 months free). **Not yet turned on** — see the "Subscription / billing" gotcha in `AGENTS.md` for the go-live checklist (run migration 0024, set STRIPE_* secrets, add Stripe webhook endpoint + monthly expiry cron, add a trial period_end, flip `subscription_enforced=true`, verify).
- [ ] ELD integrations: Motive, Samsara
- [ ] Broker portal

---

## 9. Repository Layout

```
olink-dispatch/
├── HANDOVER.md
├── AGENTS.md
├── README.md
├── .env.example
├── docker-compose.yml
│
├── api/
│   ├── pyproject.toml
│   ├── alembic.ini
│   ├── scripts/
│   │   └── seed_nehim.py
│   ├── src/
│   │   ├── main.py
│   │   ├── config.py
│   │   ├── db/
│   │   │   ├── migrations/
│   │   │   ├── models.py
│   │   │   └── session.py
│   │   ├── agents/
│   │   ├── tools/
│   │   ├── integrations/
│   │   └── routes/
│   └── tests/
│
├── driver-pwa/
├── operator-dashboard/
└── infra/
```

---

## 10. Environment Variables (.env.example)

```bash
DATABASE_URL=postgresql://...neon.tech/olink_dispatch

GOOGLE_PROJECT_ID=
GOOGLE_APPLICATION_CREDENTIALS=
GEMINI_API_KEY=
MAPS_API_KEY=

GMAIL_CLIENT_ID=
GMAIL_CLIENT_SECRET=
GMAIL_REDIRECT_URI=
GMAIL_PUBSUB_TOPIC=projects/.../topics/gmail-push

TWILIO_ACCOUNT_SID=
TWILIO_AUTH_TOKEN=
TWILIO_PHONE_NUMBER=

ENV=development
OPERATOR_PHONE=+1...
OPERATOR_EMAIL=
APP_BASE_URL=http://localhost:8000
```

---

## 11. Open Questions (need from Nehim)

1. **Current dispatch system** — Excel, TMS, or in his head?
2. **Driver count** — names, phones, trucks, trailer tags
3. **Gmail account** — dedicated `dispatch@nehimtrucking.com` or personal?
4. **Sample broker emails** — 10–20 real emails covering each intent type (critical for classifier tuning)
5. **Insurance cert + W9 PDFs** — upload to GCS, store URLs in `carriers` table
6. **Broker list** — top 10–20 brokers he works with regularly

---

## 12. Risks & Mitigations

| Risk                                              | Mitigation                                                    |
|---------------------------------------------------|---------------------------------------------------------------|
| Agent sends wrong info to broker                  | Auto-reply only for low-risk intents; load commitments require approval |
| Driver doesn't update PWA → stale status          | 4-hour stale alert + SMS check-in                             |
| Gmail OAuth expires / Pub/Sub falls behind        | Daily reconciliation job pulls last 24h of threads             |
| LLM hallucinates a driver's phone number          | Tools return DB rows verbatim; ReplyComposer uses only tool output |
| FMCSA / DOT compliance on driver PII             | Encrypt CDL fields at rest; audit_log on every access         |
| Multi-tenancy bugs leak data between carriers     | Every query filters by `carrier_id`; integration tests verify |

---

## 13. SaaS Vision (post-Nehim)

**Wedge:** Small fleets (1–20 trucks) are underserved. McLeod and TMW target enterprise; cheaper tools don't do AI-assisted dispatch.

**Pricing:** $100/truck/month. Tiered:
- **Starter:** 1–5 trucks, $100/truck/mo
- **Growth:** 6–20 trucks, $100/truck/mo (volume discount at scale TBD)
- **Enterprise:** 21+ trucks, negotiated annual contract

**Distribution:** Start in DMV with small carriers, expand nationally. Spanish-language operator dashboard + driver app unlocks a meaningful share of the small and medium fleet market where dispatchers and drivers are primarily Spanish-speaking.

**Localization scope (confirmed):**
- Outbound broker emails: English only (brokers expect English).
- Operator dashboard: English + Spanish.
- Driver app + SMS parser: English + Spanish.
