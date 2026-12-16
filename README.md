> ## Status: on hold since December 2, 2026
>
> Olink Dispatch is **paused, not shut down**. Building and promotion stopped on December 2, 2026 so I can focus on Olink School Bus, which is my priority product. The site and mail keep running, and existing customers keep being served — Nehm Trucking is a real customer and his testimonial is genuine.
>
> What the hold means:
>
> - No new features and no marketing while the hold lasts. The trucking apps' App Store review state is tracked separately and does not unpause the product.
> - Pricing stands as published: $99/month scaled by driver count, 7-day free trial, no setup fee, no contract.
> - **Hard rule, hold or no hold: Dispatch never accepts a rate or commits to a date without my explicit approval.**
> - Design work on a redesign of the dashboard, landing page, and both mobile apps (dispatch and driver) to a lilac brand kit began December 13, 2026. That design work does not lift the hold: building and promotion stay stopped, and no redesigned feature ships while the hold lasts. The lilac direction is already in these docs (#B9A8FF lilac, #6E56CF violet, "Blue Hour"); exact hex values are confirmed from my kit, not sampled from screenshots, before anything is built on them.
>
> Dispatch and School Bus are separate product lines. Their status, builds, and store state are never mixed in one report.

<p align="center">
  <img src="https://img.shields.io/badge/Olink_Dispatch-AI_Powered_Fleet_Management-7c3aed?style=for-the-badge&labelColor=0a0908" alt="Olink Dispatch" />
</p>

<p align="center">
  <a href="https://olinkgo.us"><img src="https://img.shields.io/badge/live-olinkgo.us-7c3aed" alt="Live" /></a>
  <a href="https://olink-dispatch-api-77787515848.us-east1.run.app/healthz"><img src="https://img.shields.io/badge/API-Cloud%20Run-4285F4" alt="Cloud Run" /></a>
  <img src="https://img.shields.io/badge/python-3.12-3776AB" alt="Python 3.12" />
  <img src="https://img.shields.io/badge/next.js-14-000000" alt="Next.js 14" />
  <img src="https://img.shields.io/badge/license-proprietary-red" alt="License" />
</p>

---

# Olink Dispatch

**Olink Dispatch** is an AI-powered dispatch management platform purpose-built for small-to-mid-size US trucking carriers (1-50 trucks). It replaces the manual, error-prone workflow of reading broker emails, extracting load details, negotiating rates, tracking drivers, and managing settlements with an intelligent multi-agent system that handles the entire dispatch lifecycle.

Built by **[Olink Technologies LLC](https://olinkgo.us)**.

---

## Table of Contents

- [The Problem](#the-problem)
- [How It Works](#how-it-works)
- [Product Features](#product-features)
- [Architecture](#architecture)
- [AI Agent Pipeline](#ai-agent-pipeline)
- [Tech Stack](#tech-stack)
- [Database Design](#database-design)
- [API Reference](#api-reference)
- [Project Structure](#project-structure)
- [Getting Started](#getting-started)
- [Deployment](#deployment)
- [Multi-Tenancy](#multi-tenancy)
- [Security](#security)
- [Pricing](#pricing)
- [Roadmap](#roadmap)
- [Documentation](#documentation)
- [License](#license)

---

## The Problem

Small US trucking carriers (1-20 trucks) operate in a brutally competitive market where:

- **Dispatchers spend 4-6 hours daily** reading broker emails, manually extracting load details, and typing replies
- **Rate intelligence is tribal knowledge** — dispatchers negotiate based on gut feel, not historical data
- **Missed emails mean missed revenue** — a broker email unanswered for 30 minutes often means the load goes to another carrier
- **Driver coordination is fragmented** — phone calls, text messages, and paper logs create information silos
- **Settlement errors erode margins** — manual payroll calculations with dispatch fees, fuel deductions, and per-mile rates are error-prone
- **Compliance is a full-time job** — document requests, insurance certificates, and W-9 forms must be sent within hours or loads get pulled

Existing TMS platforms (McLeod, TMW, Tailwind) cost $500-2,000/month, require weeks of onboarding, and are designed for carriers with 50+ trucks. Small fleets are left with spreadsheets and Gmail.

---

## How It Works

```
                                 BROKER EMAILS
                                      |
                          +-----------+-----------+
                          |    Gmail API + Pub/Sub |
                          |    (real-time push)    |
                          +-----------+-----------+
                                      |
                    +-----------------+------------------+
                    |         CLASSIFIER AGENT           |
                    |    Gemini 2.5 Flash (< 2 sec)      |
                    |                                    |
                    |  Intents:                          |
                    |  - load_offer      -> LoadAgent    |
                    |  - rate_confirmation -> LoadAgent  |
                    |  - info_request    -> AUTO-REPLY   |
                    |  - check_call      -> AUTO-REPLY   |
                    |  - document_request -> AUTO-REPLY  |
                    |  - other           -> Approval Q   |
                    +---------+---------+--------+------+
                              |         |        |
               +--------------+    +----+----+   +-------+
               |  LOAD AGENT  |    |  INFO   |   | REPLY |
               |  Gemini Pro  |    |  AGENT  |   | COMP. |
               |              |    |         |   |       |
               | - Extract    |    | - Carrier|  | Draft |
               |   load data  |    |   packet|  | formal|
               | - Check      |    | - Trucks |  | email |
               |   drivers    |    | - Loads  |  |       |
               | - Lane       |    +----+----+   +---+---+
               |   history    |         |            |
               | - Rate       |    AUTO-SEND    AUTO-SEND
               |   analysis   |   (allowlist)   (allowlist)
               | - Draft      |
               |   reply      |
               +------+-------+
                      |
               APPROVAL QUEUE
              (operator reviews)
                      |
            +---------+---------+
            |                   |
         APPROVE            COUNTER
     (send as-is)     (AI re-drafts at
                       operator's rate)
```

1. **Email arrives** at the carrier's Gmail inbox (e.g., `nehm332@gmail.com`)
2. **Gmail Pub/Sub** pushes a notification to our Cloud Run webhook within seconds
3. **Classifier Agent** (Gemini Flash) reads the email and determines intent with 95%+ confidence
4. **Routing decision:**
   - `info_request`, `check_call`, `document_request` → **auto-replied** using carrier data from the database (MC#, DOT#, available trucks, active loads)
   - `load_offer`, `rate_confirmation` → **LoadAgent** extracts structured data, checks driver availability, analyzes lane rate history, drafts a contextual reply, and queues for operator approval
   - `other` → queued for manual review
5. **Operator reviews** the AI draft in the approval queue, edits if needed, and clicks "Approve & Send" or "Counter" with a custom rate
6. **Reply is sent** from the carrier's own Gmail address — the broker sees it as a normal email reply

---

## Product Features

### AI Email Pipeline
The core value proposition. Every incoming broker email is automatically classified, parsed, and either auto-replied or queued with an AI-drafted response for the dispatcher to review.

- **Intent Classification** — 6 intent categories with confidence scoring
- **Structured Data Extraction** — Origin, destination, dates, commodity, weight, rate, trailer type, load number, special instructions — all extracted from unstructured email text
- **Contextual Draft Replies** — Gemini reads the full broker email and drafts a unique, formal business response that references specific details (load numbers, cargo type, broker name, special requirements)
- **Auto-Reply Allowlist** — Only safe intents (`info_request`, `check_call`, `document_request`) auto-send; everything else requires operator approval
- **Self-Reply Suppression** — When the carrier forwards a broker email from their own address, the system detects and suppresses auto-reply to avoid replying to themselves

### Rate Intelligence
Historical lane data powers automatic rate analysis on every incoming load offer.

- **Lane History Lookup** — Queries all delivered loads on the same origin-destination pair
- **Rate Benchmarking** — Compares the offered rate against the lane average, minimum, and maximum
- **Counter-Offer Trigger** — When the offered rate is >10% below lane average, the system auto-drafts a counter-offer at the lane average rate
- **Operator Override** — Dispatcher can enter any custom counter rate; AI re-drafts a polite counter-offer email at that rate in seconds
- **Rate Verdict Display** — Approval queue shows "X% below/above lane average" with visual indicators

### Driver Availability
Real-time driver scheduling integrated into the load offer workflow.

- **Conflict Detection** — Cross-references pickup/delivery windows against active loads to find genuinely available drivers
- **Driver Count in Drafts** — AI includes "We have X drivers available" in draft replies
- **Availability Cards** — Approval queue shows driver names, phones, and status for quick assignment
- **Status Tracking** — Available, On Load, Off Duty with automatic transitions on load assignment

### Operator Dashboard (15 Routes)
Full-featured dispatch console at `dispatch.olinkgo.us`.

| Route | Purpose |
|---|---|
| `/dashboard` | KPI overview — loads, revenue, driver utilization |
| `/inbox` | All email threads with status indicators |
| `/approvals` | AI draft review queue with rate analysis and counter-offer |
| `/loads` | Load board — create, assign, track status |
| `/drivers` | Driver roster with status filters, invite button |
| `/fleet-map` | Live Leaflet map with 15-second GPS polling |
| `/payroll` | AI auto-fill settlements with dispatch fee calculation |
| `/analytics` | Revenue trends, carrier performance metrics |
| `/settings` | Carrier profile, Gmail OAuth connection, preferences |
| `/support` | Help documentation and contact |

### Driver PWA
Progressive Web App at `driver.olinkgo.us` — no app store required.

- **OTP Login** — SMS verification via Twilio (no passwords)
- **Load Status Taps** — Accept, At Pickup, Loaded, At Delivery, Delivered
- **GPS Reporting** — Background location sharing with battery-conscious polling
- **Fuel Log** — Track fuel purchases with receipt photos
- **Pay Statements** — View settlement breakdowns per period
- **Bilingual** — Full English and Spanish support

### Payroll & Settlements
- **AI Auto-Fill** — Scans loads in the selected period and pre-populates settlement data
- **9% Dispatch Fee** — Configurable per-carrier dispatch fee applied automatically
- **7-Day Brackets** — Weekly settlement periods with calendar picker
- **Per-Driver Breakdown** — Gross pay, deductions (fuel, advances, fees), net pay
- **PDF Generation** — Downloadable settlement statements

### Document Management
- **Per-Load Documents** — Upload rate confirmations, BOLs, PODs per load
- **Supabase Storage** — Private bucket with signed URLs (time-limited access)
- **Compliance Packet** — Insurance certificate and W-9 URLs stored on carrier profile

---

## Architecture

```
+-----------------------------------------------------------------------------------+
|                              OLINK DISPATCH PLATFORM                               |
+-----------------------------------------------------------------------------------+
|                                                                                   |
|   CLIENTS                        API GATEWAY                    EXTERNAL           |
|   --------                       -----------                    --------           |
|                                                                                   |
|   +------------------+          +--------------------+     +------------------+   |
|   | Operator Dash    |  HTTPS   |                    |     | Gmail API        |   |
|   | Next.js 14       +--------->+                    +---->+ (OAuth 2.0)      |   |
|   | dispatch.        |          |    FastAPI          |     +------------------+   |
|   | olinkgo.us       |          |    Python 3.12      |                            |
|   +------------------+          |    Cloud Run        |     +------------------+   |
|                                 |    (us-east1)       +---->+ Gemini API       |   |
|   +------------------+          |                    |     | Flash + Pro      |   |
|   | Driver PWA       |  HTTPS   |    Port 8000       |     +------------------+   |
|   | Expo RN          +--------->+    Min 1 instance   |                            |
|   | driver.           |          |                    |     +------------------+   |
|   | olinkgo.us       |          |    JWT Auth         +---->+ Twilio           |   |
|   +------------------+          |    (Bearer token)   |     | SMS + Verify     |   |
|                                 |                    |     +------------------+   |
|   +------------------+          |                    |                            |
|   | Landing Page     |          +--------+-----------+     +------------------+   |
|   | Static HTML      |                   |                 | Google Pub/Sub   |   |
|   | olinkgo.us       |                   |                 | (Gmail push)     |   |
|   +------------------+                   |                 +------------------+   |
|                                          |                                        |
|                                 +--------v-----------+     +------------------+   |
|                                 |                    |     | Resend           |   |
|                                 |    Supabase        |     | (notifications)  |   |
|                                 |    PostgreSQL      |     +------------------+   |
|                                 |    (pgBouncer)     |                            |
|                                 |    aws-1-us-east-1 |     +------------------+   |
|                                 |                    |     | Google Maps      |   |
|                                 |    30 tables       |     | Distance Matrix  |   |
|                                 |    26 ORM models   |     +------------------+   |
|                                 |                    |                            |
|                                 |    + Supabase      |                            |
|                                 |      Storage       |                            |
|                                 |      (documents)   |                            |
|                                 +--------------------+                            |
|                                                                                   |
+-----------------------------------------------------------------------------------+
```

### Request Flow

1. **Operator Dashboard** → Next.js API proxy (`/api/proxy/[...path]`) → Cloud Run FastAPI
2. **Driver PWA** → Direct HTTPS to Cloud Run API with JWT Bearer token
3. **Gmail Push** → Pub/Sub → `POST /webhooks/gmail` → Agent pipeline
4. **SMS Inbound** → Twilio → `POST /webhooks/twilio/sms` → Driver status update

---

## AI Agent Pipeline

### Agents

| Agent | Model | Latency | Purpose |
|---|---|---|---|
| **Classifier** | Gemini 2.5 Flash | ~1.5s | Intent classification with confidence score |
| **LoadAgent** | Gemini 2.5 Pro | ~3s | Load data extraction + contextual draft reply |
| **ReplyComposer** | Gemini 2.5 Pro | ~2.5s | Formal email composition from structured data |
| **InfoAgent** | — (DB only) | ~200ms | Gathers carrier packet, trucks, active loads from database |

### Intent Classification

```python
INTENTS = {
    "load_offer":        {"auto_reply": False, "agent": "LoadAgent"},
    "rate_confirmation": {"auto_reply": False, "agent": "LoadAgent"},
    "info_request":      {"auto_reply": True,  "agent": "InfoAgent + ReplyComposer"},
    "check_call":        {"auto_reply": True,  "agent": "InfoAgent + ReplyComposer"},
    "document_request":  {"auto_reply": True,  "agent": "InfoAgent + ReplyComposer"},
    "other":             {"auto_reply": False,  "agent": "ReplyComposer (fallback)"},
}
```

### LoadAgent Data Flow

```
Email Body
    |
    v
[_extract_load_details]  Gemini Flash, temp=0.0, JSON mode
    |
    v
{origin_city, destination_city, pickup_date, delivery_date,
 commodity, weight_lbs, trailer_type, rate_usd, rate_per_mile,
 load_number, miles, special_instructions}
    |
    +---> [_check_driver_availability]  SQL: available drivers - active load conflicts
    +---> [_check_lane_history]         SQL: delivered loads on same O-D pair
    |
    v
[Rate Analysis]
    - offered < 90% lane avg  ->  counter_rate = lane avg
    - offered 90-100% avg     ->  "slightly below, acceptable"
    - offered >= 100% avg     ->  "above average, accept"
    - no lane history         ->  "no benchmark available"
    |
    v
[_draft_load_reply]  Gemini Pro, temp=0.5
    Input: email body + all extracted fields + driver availability + lane history
    Output: formal, contextual business email unique to this specific broker message
    |
    v
ApprovalQueue row (draft_reply + context_json + action_summary)
```

---

## Tech Stack

| Layer | Technology | Version | Purpose |
|---|---|---|---|
| **Runtime** | Python | 3.12 | API server language |
| **Framework** | FastAPI | 0.115+ | Async REST API with auto OpenAPI docs |
| **ORM** | SQLAlchemy | 2.x | Async ORM with type-safe mapped columns |
| **Migrations** | Alembic | 1.13+ | Schema version control (11 migrations) |
| **Package Manager** | uv | latest | Fast Python dependency management |
| **AI** | Google Generative AI | latest | Gemini 2.5 Flash + Pro via `google-genai` SDK |
| **Agent Framework** | Google ADK | latest | Agent orchestration and tool calling |
| **Database** | PostgreSQL | 15 | Via Supabase (pgBouncer transaction mode) |
| **Storage** | Supabase Storage | — | Private document bucket with signed URLs |
| **Email** | Gmail API | v1 | OAuth 2.0 + Pub/Sub push notifications |
| **SMS** | Twilio | — | Verify (driver OTP) + Messaging Service |
| **Maps** | Leaflet.js | 1.9.4 | Interactive fleet map (dashboard) |
| **Geocoding** | Google Maps | — | Distance Matrix API for ETA calculation |
| **Notifications** | Resend | — | Operator email alerts on new approvals |
| **Frontend** | Next.js | 14 | App Router, RSC, Tailwind CSS |
| **Driver App** | Expo | — | React Native PWA (no app store) |
| **Hosting (API)** | Cloud Run | — | Auto-scaling, min 1 instance, port 8000 |
| **Hosting (Web)** | Vercel | — | Dashboard + PWA + landing page |
| **CI/CD** | Cloud Build | — | Docker build + GCR push (no local Docker) |
| **Secrets** | GCP Secret Manager | — | DATABASE_URL, API keys, OAuth credentials |
| **Scheduling** | Cloud Scheduler | — | Gmail watch renewal every 6 days |
| **Auth** | JWT | HS256 | Bearer tokens, role-based access |
| **Validation** | Pydantic | v2 | Request/response schemas with strict types |
| **Linting** | ruff | latest | Formatting + linting |
| **Type Checking** | mypy | strict | Full static type analysis |
| **Logging** | structlog | — | Structured JSON logs with audit trail |

---

## Database Design

### Overview

**30 tables** organized into 12 domains, all tenant-isolated by `carrier_id`. Every query touching tenant data filters by carrier to enforce data isolation at the ORM layer.

### Entity Relationship Diagram

```
                    +----------+
                    |  users   |
                    +----+-----+
                         |
                    +----+-----+
                    |user_roles| (role: owner|dispatcher|driver_manager|accountant|read_only|driver)
                    +----+-----+
                         |
                    +----+-----+
                    | carriers |  (tenant root — ALL entities belong to a carrier)
                    +----+-----+
                    /    |    \     \        \            \
            +------+ +--+--+ +-----+--+ +---+---+ +------+------+
            |drivers| |trucks| | loads  | |brokers| |email_threads|
            +--+---+ +------+ +---+----+ +---+---+ +------+------+
               |                   |          |            |
         +-----+-----+      +-----+-----+  +-+--------+  +-------+-------+
         |driver_     |      |load_       |  |broker_   |  |email_messages |
         |locations   |      |documents   |  |contacts  |  +---------------+
         +-----+------+      +------------+  +----------+
         |driver_     |      +-----+-----+              +-------+-------+
         |current_    |      |rate_       |              |approval_queue |
         |location    |      |confirmations              +---------------+
         +------------+      +------------+
                             +-----+-----+
                             | lanes     |
                             +-----+-----+
                             | lane_rates|
                             +-----------+
```

### Table Inventory (30 Tables)

#### Identity & Access (2)

| Table | Columns | Purpose |
|---|---|---|
| `users` | id, email, full_name, phone, avatar_url, hashed_password, is_active, last_login_at, created_at | System users (operators, drivers, admins) |
| `user_roles` | id, user_id, carrier_id, role, granted_by, granted_at | RBAC — links users to carriers with specific roles. Constraint: `owner\|dispatcher\|driver_manager\|accountant\|read_only\|driver` |

#### Tenants (1)

| Table | Columns | Purpose |
|---|---|---|
| `carriers` | id, name, mc_number, dot_number, ein, address, contact_email, contact_phone, insurance_cert_url, w9_url, email_address, email_oauth (JSONB), email_provider, email_config (JSONB), isolation_tier, subscription_tier, timezone, fleet_size_estimate, country, stripe_customer_id, created_at | Root tenant entity. Every other table references `carrier_id`. Supports Gmail/Outlook/IMAP email providers. Subscription tiers: trial, starter, growth, enterprise |

#### Fleet (2)

| Table | Columns | Purpose |
|---|---|---|
| `drivers` | id, carrier_id, user_id, full_name, email, phone, cdl_number, cdl_state, cdl_expiry, preferred_language (en/es), eld_provider, eld_driver_id, status (available/on_load/off_duty), created_at | Driver roster. Links to a user account for PWA login. ELD integration fields for Motive, Samsara, Ezlogz, etc. |
| `trucks` | id, carrier_id, unit_number, vin, plate, plate_state, trailer_tag, trailer_type (dry_van/reefer/flatbed/step_deck/other), year, make, model, gross_weight_lbs, eld_provider, eld_device_id, eld_serial, current_driver_id, created_at | Equipment registry with ELD device mapping |

#### Loads (2)

| Table | Columns | Purpose |
|---|---|---|
| `loads` | id, carrier_id, broker_id, load_number, status (quoted/booked/dispatched/at_pickup/picked_up/in_transit/at_delivery/delivered/cancelled), pickup_location, delivery_location, pickup_time, delivery_time, commodity, weight, rate, rate_per_mile, miles, special_requirements (TEXT), assigned_driver_id, assigned_truck_id, created_at, updated_at | Core load lifecycle with 9-state machine |
| `load_documents` | id, load_id, carrier_id, file_name, file_url, file_type, uploaded_by, created_at | Rate confirmations, BOLs, PODs per load |

#### Brokers (2)

| Table | Columns | Purpose |
|---|---|---|
| `brokers` | id, carrier_id, name, mc_number, dot_number, email, phone, address, notes, is_preferred, load_count, avg_rating, created_at | Broker directory with preference and performance tracking |
| `broker_contacts` | id, broker_id, full_name, email, phone, role, is_primary, created_at | Individual contacts at broker companies |

#### Lanes & Rates (3)

| Table | Columns | Purpose |
|---|---|---|
| `lanes` | id, carrier_id, origin_city, origin_state, dest_city, dest_state, distance_miles, avg_rate, load_count, created_at | Frequently run routes with aggregated stats |
| `lane_rates` | id, lane_id, rate, rate_per_mile, broker_id, load_date, source, created_at | Historical rate data points per lane |
| `rate_confirmations` | id, load_id, carrier_id, broker_id, rate, rate_per_mile, effective_date, expiry_date, document_url, status (pending/signed/expired), signed_at, created_at | Rate confirmation lifecycle tracking |

#### Financial (3)

| Table | Columns | Purpose |
|---|---|---|
| `invoices` | id, carrier_id, broker_id, load_id, invoice_number, amount, status (draft/sent/paid/overdue), due_date, paid_at, created_at | Accounts receivable tracking |
| `fuel_transactions` | id, carrier_id, driver_id, truck_id, date, gallons, amount, price_per_gallon, station_name, station_city, station_state, card_last_four, odometer, created_at | Fuel card transaction log for settlement deductions |
| `driver_settlements` | id, carrier_id, driver_id, period_start, period_end, loads (JSONB), deductions (JSONB), gross_pay, net_pay, dispatch_fee_pct, status, notes, created_at, updated_at | Per-driver settlement periods with itemized loads and deductions |

#### Location (2)

| Table | Columns | Purpose |
|---|---|---|
| `driver_locations` | id (SERIAL), driver_id, latitude, longitude, accuracy, heading, speed, recorded_at, source (gps/sms/eld) | GPS breadcrumb trail — append-only log |
| `driver_current_location` | id (SERIAL), driver_id (UNIQUE), latitude, longitude, accuracy, heading, speed, recorded_at, source | Latest known position — upserted on each ping |

#### ELD (1)

| Table | Columns | Purpose |
|---|---|---|
| `eld_events` | id, driver_id, truck_id, carrier_id, event_type (driving/on_duty/sleeper/off_duty/yard_move/personal_use), start_time, end_time, duration_minutes, location_description, latitude, longitude, odometer, engine_hours, notes, source, created_at | Hours of Service events from ELD providers |

#### Email & Approvals (3)

| Table | Columns | Purpose |
|---|---|---|
| `email_threads` | id, carrier_id, provider_thread_id, gmail_history_id, broker_email, subject, status (new/classified/auto_replied/awaiting_approval/replied/escalated), classifier_intent, classifier_confidence, last_message_at, created_at | Email conversation threads with classification metadata |
| `email_messages` | id, thread_id, gmail_message_id, direction (inbound/outbound), from_addr, to_addr, subject, body_text, body_html, received_at, created_at | Individual email messages within threads |
| `approval_queue` | id, thread_id, draft_reply, action_summary, context_json (JSONB), status (pending/approved/rejected/edited), decided_by, decided_at, created_at, updated_at | AI-drafted replies awaiting operator decision. `context_json` stores extracted load data, lane history, counter rate, driver availability, and email preview |

#### Documents, Notifications, Webhooks, API Keys, Audit (8)

| Table | Purpose |
|---|---|
| `documents` | General document storage (insurance, W-9, authority letters) |
| `notification_settings` | Per-carrier notification preferences |
| `notification_log` | Sent notification audit trail |
| `webhook_subscriptions` | External webhook endpoints for carrier integrations |
| `webhook_deliveries` | Webhook delivery attempts and responses |
| `api_keys` | Carrier-scoped API key management |
| `audit_log` | Every agent action, approval decision, and system event with actor, action, entity, metadata |
| `load_board_postings` | DAT/Truckstop load board integration (future) |

### Key Design Decisions

1. **UUID primary keys** on all tenant-scoped tables — safe for distributed systems and prevents ID enumeration
2. **SERIAL IDs** on high-volume append-only tables (locations, audit_log) — faster inserts, smaller indexes
3. **JSONB for flexible data** — `email_oauth`, `email_config`, `context_json`, settlement `loads`/`deductions` — avoids schema migrations for evolving structures
4. **TEXT over VARCHAR** — PostgreSQL treats them identically; TEXT avoids arbitrary length constraints
5. **pgBouncer transaction mode** — connection pooling with `statement_cache_size=0` in asyncpg (required for pgBouncer compatibility)
6. **Soft tenant isolation** — `carrier_id` filter on every query, enforced by integration test. No row-level security (yet) — planned for enterprise tier
7. **9-state load lifecycle** — `quoted -> booked -> dispatched -> at_pickup -> picked_up -> in_transit -> at_delivery -> delivered | cancelled`

---

## API Reference

### Authentication

| Endpoint | Method | Auth | Description |
|---|---|---|---|
| `/auth/token` | POST | Public | Exchange email + password for JWT Bearer token |
| `/auth/register` | POST | Public | Self-serve carrier signup (creates Carrier + User + owner role) |
| `/auth/me` | GET | JWT | Current user profile |

### Operator Endpoints

| Endpoint | Method | Description |
|---|---|---|
| `/operator/inbox` | GET | List all email threads for the carrier |
| `/operator/inbox/{id}` | GET | Thread detail with all messages |
| `/operator/approvals` | GET | Pending approval queue items |
| `/operator/approvals/{id}/approve` | POST | Send the AI draft reply as-is |
| `/operator/approvals/{id}/edit` | POST | Send an operator-edited version |
| `/operator/approvals/{id}/reject` | POST | Discard draft, escalate thread |
| `/operator/approvals/{id}/counter` | POST | AI re-drafts at operator's custom rate |
| `/operator/drivers` | GET | Driver roster with status |
| `/operator/drivers/{id}/invite` | POST | SMS driver PWA invite via Twilio |
| `/operator/trucks` | GET | Fleet inventory |
| `/operator/loads` | GET | Load board |
| `/operator/loads` | POST | Create load manually |
| `/operator/loads/{id}/assign` | PATCH | Assign driver to load |
| `/operator/settlements` | GET/POST | Driver settlement CRUD |
| `/operator/carrier` | GET/PUT | Carrier profile |
| `/operator/simulate-email` | POST | Test email pipeline with simulated broker email |

### Webhooks

| Endpoint | Method | Description |
|---|---|---|
| `/webhooks/gmail` | POST | Gmail Pub/Sub push — triggers AI pipeline |
| `/webhooks/twilio/sms` | POST | Inbound SMS from drivers |

### Gmail OAuth

| Endpoint | Method | Description |
|---|---|---|
| `/operator/mailbox/gmail/start` | POST | Google sign-in address for Connect Gmail (owner only) |
| `/gmail/callback` | GET | Google's callback: checks the signed state and that the owner still owns the carrier, stores tokens, starts the watch |
| `/gmail/watch/{carrier_id}` | POST | Restart one carrier's watch (X-Cron-Secret) |
| `/gmail/watch/renew-all` | POST | Renew all watches (X-Cron-Secret; after each deploy and daily) |

### Driver Endpoints

| Endpoint | Method | Description |
|---|---|---|
| `/driver/request-otp` | POST | Send 6-digit SMS OTP |
| `/driver/verify-otp` | POST | Verify OTP and return JWT |
| `/driver/location` | POST | Report GPS coordinates |
| `/driver/loads` | GET | Assigned loads |
| `/driver/loads/{id}/status` | PATCH | Update load status (accept, at_pickup, loaded, etc.) |
| `/driver/profile` | GET/PUT | Driver profile |

---

## Project Structure

```
olink-dispatch/
|
+-- api/                           FastAPI backend
|   +-- src/
|   |   +-- agents/
|   |   |   +-- classifier.py      Intent classification (Gemini Flash)
|   |   |   +-- load_agent.py      Load extraction + rate analysis + draft
|   |   |   +-- reply_composer.py  Formal email composition (Gemini Pro)
|   |   |   +-- info_agent.py      Carrier data gathering (DB tools)
|   |   |   +-- dispatch.py        Load assignment logic
|   |   |
|   |   +-- routes/
|   |   |   +-- auth_api.py        JWT login + carrier registration
|   |   |   +-- operator_api.py    Dashboard endpoints (15 routes)
|   |   |   +-- driver_api.py      Driver PWA endpoints
|   |   |   +-- gmail_oauth.py     Gmail OAuth flow
|   |   |   +-- gmail_watch.py     Pub/Sub watch management
|   |   |   +-- webhooks_gmail.py  Email pipeline entry point
|   |   |   +-- webhooks_twilio.py SMS handler
|   |   |
|   |   +-- db/
|   |   |   +-- models.py          26 SQLAlchemy ORM models (996 lines)
|   |   |   +-- session.py         Async engine + session factory
|   |   |   +-- migrations/        Alembic migrations (0001-0009)
|   |   |
|   |   +-- integrations/
|   |   |   +-- email/             Gmail, Outlook, IMAP providers
|   |   |   +-- eld/               Ezlogz integration (pending X-Client-Key)
|   |   |   +-- gmail.py           Gmail API wrapper
|   |   |   +-- twilio_sms.py      Twilio SMS/Verify
|   |   |   +-- maps.py            Google Distance Matrix
|   |   |   +-- loadboards.py      Load boards and whether each is connected
|   |   |   +-- loadboards_truckstop.py  Truckstop load search (SOAP), behind a switch
|   |   |
|   |   +-- tools/                 Agent tool functions
|   |   +-- auth/                  JWT + dependency injection
|   |   +-- config.py              Settings from env/Secret Manager
|   |   +-- main.py                FastAPI app factory
|   |
|   +-- tests/                     pytest test suite
|   +-- scripts/                   Seed data, driver updates
|   +-- Dockerfile                 Production container
|   +-- pyproject.toml             Python dependencies (uv)
|
+-- operator-dashboard/            Next.js 14 operator UI
|   +-- src/app/
|   |   +-- (dashboard)/           15 authenticated routes
|   |   +-- login/                 Split-screen login
|   |   +-- register/              Self-serve carrier signup
|   |   +-- api/proxy/             API proxy to Cloud Run
|   +-- src/lib/api.ts             Typed API client
|   +-- src/components/            Shared UI (SlideOut, DriverDetailPanel)
|
+-- driver-pwa/                    Expo React Native PWA
|
+-- landing/                       Static landing page (olinkgo.us)
|   +-- index.html                 Dark theme, hero video, features
|   +-- hero-trimmed.mp4           Background video
|
+-- infra/                         Cloud Run + Pub/Sub setup docs
+-- scripts/                       Seed data utilities
+-- AGENTS.md                      AI assistant context
+-- HANDOVER.md                    Full architecture handover document
```

---

## Getting Started

### Prerequisites

- Python 3.12+
- Node.js 18+
- [uv](https://docs.astral.sh/uv/) (Python package manager)
- PostgreSQL database (or Supabase account)
- Gmail API credentials (OAuth client ID)
- Gemini API key
- Twilio account (for SMS/OTP)

### API

```bash
cd api
uv sync
cp ../.env.example .env   # fill in all credentials

# Run migrations
uv run alembic upgrade head

# Start dev server
uv run uvicorn src.main:app --reload --port 8000

# Health check
curl http://localhost:8000/healthz
```

### Operator Dashboard

```bash
cd operator-dashboard
npm install
echo "API_URL=http://localhost:8000" > .env.local

npm run dev
# Opens on http://localhost:3000
```

### Driver PWA

```bash
cd driver-pwa
npm install
npx expo start --web
```

---

## Deployment

### API (Cloud Run via Cloud Build)

```bash
# Build in the cloud — no local Docker required
cd api
gcloud builds submit \
  --tag gcr.io/olink-dispatch/olink-dispatch-api:latest \
  --project olink-dispatch

# Deploy
gcloud run deploy olink-dispatch-api \
  --image gcr.io/olink-dispatch/olink-dispatch-api:latest \
  --region us-east1 \
  --port 8000 \
  --min-instances 1 \
  --service-account olink-dispatch-api@olink-dispatch.iam.gserviceaccount.com \
  --project olink-dispatch
```

### Dashboard & PWA (Vercel)

Auto-deploys on push to `main`. Domain routing:
- `olinkgo.us` → landing page
- `dispatch.olinkgo.us` → operator dashboard
- `driver.olinkgo.us` → driver PWA

---

## Multi-Tenancy

Olink Dispatch is multi-tenant from day one:

- **Every table** with tenant data has a `carrier_id` foreign key
- **Every query** in the ORM filters by `carrier_id` — enforced by the `CurrentUser` dependency injection
- **JWT tokens** encode `user_id`, `carrier_id`, and `role` — the API never trusts client-supplied carrier IDs
- **Integration test** asserts that no query on tenant tables is missing the carrier filter
- **Self-serve signup** creates a new carrier, owner user, and role assignment in a single transaction
- **Subscription tiers** (trial, starter, growth, enterprise) gate feature access

---

## Security

- **JWT Bearer Authentication** on all API routes via `CurrentUser` FastAPI dependency
- **OAuth 2.0** for Gmail API access — refresh tokens stored in encrypted JSONB
- **Twilio Verify** for driver OTP — bypasses carrier SMS blocking
- **GCP Secret Manager** for all production credentials — never in environment variables or code
- **CORS** restricted to known origins
- **Structured audit logging** — every agent action, approval decision, and data mutation is recorded with actor, action, entity, and metadata
- **Rate limiting** on authentication endpoints
- **pgBouncer** transaction mode with `statement_cache_size=0` for connection security

---

## Pricing

| Tier | Fleet Size | Price |
|---|---|---|
| **Starter** | 1-5 trucks | $100/truck/month |
| **Growth** | 6-20 trucks | $100/truck/month |
| **Enterprise** | 21+ trucks | Negotiated |

14-day free trial. No credit card required.

---

## Roadmap

### In Progress
- Ezlogz ELD live GPS sync (awaiting X-Client-Key)
- Driver PWA onboarding (pending driver acceptance)

### Planned
- DAT/Truckstop load board integration
- USSD payment support for driver settlements
- Bank reconciliation export (CSV/XLSX)
- Multi-stop load support
- Automated invoicing with QuickBooks/Xero sync
- Mobile-native apps (iOS/Android)
- Row-level security for enterprise tier
- Real-time WebSocket dashboard updates

---

## Documentation

`docs/` is this product's OKM (Olink Knowledge Management) tree —
`overview.md`, `architecture.md`, `runbooks/`, `integrations/`, and
`decisions/` (ADRs recording *why* each load-bearing choice was made, from
the phone-GPS-not-ELD call to the auto-reply allowlist). Checkable claims
there — the allowlist, advertised prices, ADR numbering — are graded against
the actual code by `api/tests/test_docs_truth.py` in CI.

All seven Olink products follow this same taxonomy and aggregate into one
searchable portal at [`olink-knowledge`](https://github.com/OliTamrat/olink-knowledge).

---

## License

Proprietary. Copyright 2026 Olink Technologies LLC. All rights reserved.

For inquiries: [olinkgo.us](https://olinkgo.us)
