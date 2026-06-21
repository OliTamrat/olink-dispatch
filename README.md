# Olink Dispatch

**AI-powered dispatch platform for US trucking fleets.**

Olink Dispatch automates broker email management, load negotiation, and fleet operations for small-to-mid-size carriers. Built by [Olink Technologies PLC](https://olinkgo.us).

[![Live](https://img.shields.io/badge/live-olinkgo.us-7c3aed)](https://olinkgo.us)
[![Cloud Run](https://img.shields.io/badge/API-Cloud%20Run-4285F4)](https://olink-dispatch-api-77787515848.us-east1.run.app/healthz)
[![License](https://img.shields.io/badge/license-proprietary-red)]()

---

## What It Does

| Feature | Description |
|---|---|
| **AI Email Pipeline** | Classifies incoming broker emails (load offers, check calls, document requests), extracts structured data, and drafts contextual replies using Gemini |
| **Rate Intelligence** | Lane history analysis with automatic counter-offer recommendations when offered rates fall below market average |
| **Approval Queue** | AI-drafted replies go to the dispatcher for review, edit, or counter-offer before sending |
| **Driver Management** | Real-time driver status, availability tracking, SMS invites via Twilio OTP |
| **Fleet Map** | Live Leaflet map with 15-second GPS polling, dark/light theme tiles |
| **Payroll & Settlements** | AI auto-fill, 9% dispatch fee calculation, per-driver settlement management |
| **Document Storage** | Rate confirmations, BOLs, and compliance docs via Supabase Storage |
| **Multi-Tenant** | Carrier isolation from day one — every query filters by `carrier_id` |

## Architecture

```
                        Gmail API
                           |
                     [Pub/Sub Push]
                           |
                    +--------------+
                    |   FastAPI    |     Cloud Run (us-east1)
                    |   + Agents   |     Python 3.12, uv
                    +--------------+
                     /     |      \
            Classifier  LoadAgent  ReplyComposer
            (Flash)    (Pro)       (Pro)
                           |
                    +------+------+
                    |  Supabase   |     Postgres + Storage
                    |  (pgBouncer)|     aws-1-us-east-1
                    +-------------+
                     /            \
    +----------------+    +------------------+
    | Operator Dash  |    |   Driver PWA     |
    | Next.js 14     |    |   Expo RN        |
    | dispatch.      |    |   driver.        |
    | olinkgo.us     |    |   olinkgo.us     |
    +----------------+    +------------------+
```

## Stack

| Layer | Technology |
|---|---|
| **API** | FastAPI, Python 3.12, uv, SQLAlchemy 2.x, Alembic |
| **AI Agents** | Google ADK, Gemini 2.5 Flash (classifier) + Pro (reasoning/drafting) |
| **Database** | Supabase Postgres (pgBouncer transaction mode) |
| **Email** | Gmail API + Pub/Sub push notifications |
| **SMS** | Twilio Verify (driver OTP) + Messaging Service |
| **Storage** | Supabase Storage (private, signed URLs) |
| **Operator UI** | Next.js 14 App Router, Tailwind, Leaflet, Recharts |
| **Driver App** | Expo React Native PWA |
| **Hosting** | Cloud Run (API), Vercel (dashboard + PWA) |
| **Maps** | Leaflet.js (dashboard), Google Distance Matrix API |

## Quick Start

### API

```bash
cd api
uv sync
cp ../.env.example .env   # fill in credentials
uv run alembic upgrade head
uv run uvicorn src.main:app --reload --port 8000
```

### Operator Dashboard

```bash
cd operator-dashboard
npm install
cp .env.example .env.local   # set API_URL
npm run dev
```

### Driver PWA

```bash
cd driver-pwa
npm install
npx expo start --web
```

## Project Structure

```
api/                    FastAPI backend + AI agents
  src/
    agents/             Classifier, LoadAgent, ReplyComposer, InfoAgent
    routes/             REST endpoints + Gmail/Twilio webhooks
    db/                 SQLAlchemy models + Alembic migrations
    tools/              Agent tool functions (driver lookup, email send)
    integrations/       Gmail OAuth, email provider factory
driver-pwa/             Expo React Native driver app
operator-dashboard/     Next.js 14 operator dashboard (15 routes)
landing/                Static landing page (olinkgo.us)
infra/                  Cloud Run deploy config, Pub/Sub setup
scripts/                Seed data, migrations, utilities
```

## API Endpoints

### Auth
- `POST /auth/token` — JWT login
- `POST /auth/register` — Self-serve carrier signup
- `GET /auth/me` — Current user info

### Operator
- `GET /operator/inbox` — Email threads
- `GET /operator/approvals` — Approval queue
- `POST /operator/approvals/{id}/approve` — Send draft as-is
- `POST /operator/approvals/{id}/edit` — Send edited draft
- `POST /operator/approvals/{id}/reject` — Discard
- `POST /operator/approvals/{id}/counter` — AI counter-offer at custom rate
- `GET /operator/drivers` — Driver roster
- `GET /operator/trucks` — Fleet inventory
- `GET /operator/loads` — Load board
- `PATCH /operator/loads/{id}/assign` — Assign driver to load
- `GET /operator/settlements` — Driver settlements
- `POST /operator/simulate-email` — Test email pipeline

### Webhooks
- `POST /webhooks/gmail` — Pub/Sub push (email pipeline trigger)
- `POST /webhooks/twilio/sms` — Inbound SMS from drivers

## Deployment

```bash
# Build via Cloud Build (no local Docker needed)
cd api && gcloud builds submit \
  --tag gcr.io/olink-dispatch/olink-dispatch-api:latest \
  --project olink-dispatch

# Deploy to Cloud Run
gcloud run deploy olink-dispatch-api \
  --image gcr.io/olink-dispatch/olink-dispatch-api:latest \
  --region us-east1 --port 8000 --min-instances 1 \
  --service-account olink-dispatch-api@olink-dispatch.iam.gserviceaccount.com \
  --project olink-dispatch
```

Dashboard and PWA deploy automatically via Vercel on push to `main`.

## License

Proprietary. Copyright 2026 Olink Technologies PLC. All rights reserved.
