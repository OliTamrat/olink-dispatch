# Olink Dispatch — Strategic Product Roadmap 2026-2035

**Document Classification:** Confidential — Olink Technologies PLC
**Prepared by:** DAPS Analytics PLC
**Date:** July 21, 2026
**Version:** 1.0

---

## Table of Contents

1. [Executive Summary](#1-executive-summary)
2. [Market Analysis](#2-market-analysis)
3. [Current Product Assessment](#3-current-product-assessment)
4. [Competitive Landscape](#4-competitive-landscape)
5. [Strategic Vision](#5-strategic-vision)
6. [Phase Roadmap (2026-2035)](#6-phase-roadmap-2026-2035)
7. [Revenue Model Evolution](#7-revenue-model-evolution)
8. [Technology & Data Strategy](#8-technology--data-strategy)
9. [Key Strategic Decisions](#9-key-strategic-decisions)
10. [Risk Analysis](#10-risk-analysis)
11. [Investment & Growth Targets](#11-investment--growth-targets)
12. [Appendix: Current Technical Inventory](#appendix-current-technical-inventory)

---

## 1. Executive Summary

Olink Dispatch is an AI-powered dispatch management platform purpose-built for small and medium-sized US trucking carriers (1-20 trucks). The platform automates the most labor-intensive parts of running a small fleet: reading broker emails, drafting professional replies, tracking drivers, generating settlements, and managing compliance.

Today, Olink Dispatch is a **fully operational SaaS product** with:

- 80 API endpoints (73 live, 91% complete)
- 28 database tables across a multi-tenant architecture
- AI email pipeline processing broker communications end-to-end
- Native iOS and Android apps for both operators and drivers
- Subscription billing via Stripe
- A live pilot tenant (Nehm Trucking)

This document outlines a 10-year strategy to grow Olink Dispatch from a single-tenant pilot into the **dominant operating system for small-carrier trucking in North America**, targeting $50M+ ARR by 2035.

---

## 2. Market Analysis

### 2.1 Market Size

The US trucking industry generates **$875 billion annually** in revenue (American Trucking Associations, 2025). Within this:

| Segment | Carriers | Avg Fleet Size | Total Trucks | Annual Revenue |
|---------|----------|----------------|--------------|----------------|
| Owner-operators (1 truck) | ~350,000 | 1 | 350,000 | ~$105B |
| Small carriers (2-20 trucks) | ~150,000 | 6 | 900,000 | ~$270B |
| Mid-size carriers (21-100 trucks) | ~30,000 | 45 | 1,350,000 | ~$200B |
| Large carriers (100+ trucks) | ~5,000 | 500+ | 2,500,000+ | ~$300B |

**Olink's primary addressable market:** 500,000 carriers operating 1-20 trucks, representing ~$375 billion in annual freight revenue.

### 2.2 The Problem

Small carriers are the backbone of American freight, yet they operate with:

- **Manual dispatch:** Paper notebooks, WhatsApp groups, phone calls to brokers
- **Fragmented tools:** Separate subscriptions for ELD ($30-50/truck/month), load boards ($150-400/month), accounting ($50-150/month), GPS ($20-40/truck/month), fuel cards (various), and compliance ($50-200/month)
- **Average monthly tool spend:** $800-2,000 across 4-7 separate vendors
- **No AI:** Broker emails are read manually, rates negotiated by gut feel, settlements calculated in Excel
- **High failure rate:** 88% of new carriers fail within the first two years (FMCSA data)

The typical small-carrier dispatcher spends **4-6 hours daily** on email, rate negotiation, and paperwork — tasks that Olink automates in minutes.

### 2.3 Why Now

Three converging trends make this the right moment:

1. **AI maturity:** Large language models (Gemini, Claude) can now reliably classify, extract, and compose business emails at production quality and affordable cost (~$0.01-0.05 per email processed).

2. **ELD mandate compliance:** The FMCSA ELD mandate (enforced since 2019) means every commercial truck now has a digital data source. This creates an integration surface that didn't exist five years ago.

3. **Broker consolidation:** The top 10 freight brokers now control 25%+ of brokered freight. Their email patterns are standardized enough for AI classification, yet small carriers still respond manually.

---

## 3. Current Product Assessment

### 3.1 Platform Architecture

```
                        +-------------------+
                        |   olinkgo.us      |
                        |   Landing Page    |
                        +--------+----------+
                                 |
              +------------------+------------------+
              |                  |                  |
   +----------v-------+ +-------v--------+ +-------v--------+
   | dispatch.olinkgo.us| | driver.olinkgo.us| | Cloud Run API  |
   | Operator Dashboard | | Driver PWA      | | FastAPI + ADK  |
   | (Next.js 14)       | | (Expo RN)       | | (Python 3.12)  |
   +----------+---------+ +-------+---------+ +-------+--------+
              |                    |                    |
              +--------------------+--------------------+
                                   |
                    +--------------v--------------+
                    |        Supabase Postgres     |
                    |   28 tables, RLS enforced    |
                    |   (AWS us-east-1)            |
                    +------------------------------+
```

### 3.2 Feature Completeness

| Feature Area | Status | Details |
|-------------|--------|---------|
| AI Email Pipeline | Production | Classifier + InfoAgent + LoadAgent + ReplyComposer + Validator |
| Multi-Tenant Auth | Production | JWT (operator), OTP (driver), carrier isolation, RLS |
| Operator Dashboard | Production | 14 pages, live API, dark/light theme, SSE real-time |
| Driver Mobile App | Production | 22 screens, iOS + Android, push notifications, GPS, i18n EN/ES |
| Operator Mobile App | Production | 5 tabs + detail screens, iOS + Android, push, SSE, billing wall |
| Settlement/Payroll | Production | AI auto-fill, PDF generation, CRUD, 7-day periods |
| Fleet GPS Tracking | Production | Driver app GPS (60s interval), live map, stale-data protection |
| Document Management | Production | Supabase Storage, per-load uploads (BOL, POD, rate con) |
| IFTA Tax Calculation | Production | Jurisdiction x miles x rate, return filing |
| Subscription Billing | Production | Stripe Checkout, webhooks, monthly/yearly, enforcement wired |
| ELD Integration | Framework | Abstraction layer built; Motive/Samsara stubs ready |
| Load Board Search | Code Complete | Awaiting 123Loadboard API key (deprioritized) |
| Audit & Observability | Production | Agent actions log, tenant metrics, drift detection cron |

### 3.3 Technical Metrics

- **API Routes:** 80 total (73 live)
- **Database Tables:** 28 (24 Alembic migrations, all deployed)
- **Test Coverage:** 13 test files, 1,120 LOC, CI enforced
- **Code Quality:** ruff + mypy strict + TypeScript strict
- **Uptime:** Cloud Run with min-instances=1 (no cold starts)
- **Security:** AES-256-GCM encryption at rest, bcrypt passwords, HMAC webhook verification, multi-tenant RLS

---

## 4. Competitive Landscape

### 4.1 Direct Competitors

| Competitor | Target | Pricing | Strengths | Weaknesses |
|-----------|--------|---------|-----------|------------|
| **Relay (formerly Trucker Tools)** | Brokers + carriers | $200-500/mo | Brand recognition, broker network | Broker-centric, not carrier-first |
| **Axle** | Small carriers | $99-299/mo | Simple TMS, good UX | No AI, no email automation |
| **Rose Rocket** | Mid-size carriers | $500-2,000/mo | Full TMS, integrations | Too complex/expensive for 1-20 trucks |
| **TruckSmarter** | Owner-operators | Free (fuel card revenue) | Free tier, fuel savings | No dispatch, limited fleet mgmt |
| **Convoy** (shut down 2023) | All carriers | Commission | AI matching | Failed — burned $900M, shut down |
| **Uber Freight** | All carriers | Commission | Brand, shipper network | Marketplace only, no carrier tools |
| **KeepTruckin (Motive)** | All carriers | $25-50/truck/mo | ELD + GPS hardware | ELD-focused, no dispatch AI |

### 4.2 Olink's Differentiation

**No competitor offers all three of these together:**

1. **AI-first dispatch** — reads broker emails, drafts replies, queues for approval
2. **Affordable for 1-truck operators** — $99/month starting tier
3. **Complete platform** — dispatch + GPS + settlements + IFTA + billing in one app

The closest comparison is a combination of Axle (TMS) + ChatGPT (email) + Motive (ELD) + Excel (settlements) — which is exactly what small carriers piece together today at 3-5x the cost.

---

## 5. Strategic Vision

### Mission Statement

> **Make every small trucking carrier as operationally efficient as a Fortune 500 fleet — through AI automation that a single dispatcher can manage from their phone.**

### 10-Year North Star

By 2035, Olink Dispatch becomes the **default operating system for small-carrier trucking in North America** — the platform where carriers manage loads, money, drivers, compliance, and growth. Every load that moves through an Olink carrier generates data that makes the next carrier's AI smarter.

### Three Strategic Pillars

```
  PILLAR 1              PILLAR 2              PILLAR 3
  --------              --------              --------
  AI AUTOMATION         FINANCIAL OS          CARRIER NETWORK

  Email → dispatch      Settlements →         Load sharing →
  Load matching →       factoring →           shipper direct →
  Rate prediction →     insurance →           marketplace →
  Auto-negotiation      fleet financing       industry standard

  (Years 1-4)           (Years 2-5)           (Years 5-10)
```

---

## 6. Phase Roadmap (2026-2035)

### Phase 1: Foundation & First Revenue (Q3 2026 - Q2 2027)

**Goal:** Prove product-market fit with 10-25 paying carriers

**Milestones:**

| Quarter | Milestone | Success Metric |
|---------|-----------|----------------|
| Q3 2026 | App Store launch (iOS + Android) | Both apps approved and live |
| Q3 2026 | Nehm Trucking fully onboarded | First paid invoice collected |
| Q4 2026 | 5 paying carriers | $500-1,500 MRR |
| Q1 2027 | Billing enforcement live | 100% of carriers on Stripe |
| Q2 2027 | 25 carriers, NPS > 40 | $5,000-15,000 MRR |

**Product Work:**

- Enable subscription enforcement (Stripe wired, flip `subscription_enforced=true`)
- Implement 14-day trial expiry (set `period_end` at registration)
- Add Motive ELD integration (first carrier request triggers build)
- Wire Google Maps ETA into load assignment (Distance Matrix API already imported)
- Onboarding tutorial (3-screen walkthrough for new operators)
- Customer support flow (in-app Intercom or Crisp chat widget)

**Go-to-Market:**

- Direct outreach to Ethiopian-American trucking community (Ayele's network)
- Truck stop demos (target I-95 corridor, Atlanta, Dallas freight hubs)
- Facebook/WhatsApp group marketing (Amharic-speaking carrier groups)
- Referral program: 1 month free for every carrier referred

**Hiring:** None. Oli operates solo with AI tooling.

---

### Phase 2: The Financial OS (Q3 2027 - Q4 2028)

**Goal:** Become the single financial backend for small carriers. Increase ARPU from $150 to $400/month.

**New Features:**

| Feature | Revenue Impact | Implementation |
|---------|---------------|----------------|
| **Factoring integration** | Referral fee ($5-15 per invoice factored) | Partner with OTR Solutions or Apex Capital. Auto-submit invoices from loads data. |
| **QuickBooks/Xero sync** | Retention (reduces churn 30%+) | OAuth integration, auto-export settlements + fuel + revenue weekly |
| **Fuel card import** | Bundling value | EFS/Comdata/WEX API — import transactions into existing `fuel_transactions` table |
| **Automated invoicing** | Time savings | Generate broker invoices from delivered loads, email via Resend, track payment status |
| **Cash flow dashboard** | Stickiness | Receivables aging, projected cash flow, payment velocity trends |

**Why Factoring First:**

Small carriers live and die by cash flow. Brokers pay in 30-45 days. Factoring advances 90-95% immediately but costs 2-5% of the invoice. Today, carriers fax invoices to factoring companies. Olink can auto-submit from the loads table — one tap to get paid in 24 hours. The factoring company pays Olink a referral fee per invoice, creating a **transaction revenue stream** alongside SaaS subscriptions.

**Targets:**

- 100-200 carriers
- $25,000-60,000 MRR
- Factoring volume: $500K-2M/month in invoices processed
- QuickBooks sync active for 60%+ of carriers

---

### Phase 3: AI Dispatch Automation (Q1 2029 - Q4 2030)

**Goal:** The AI doesn't just draft — it dispatches autonomously within operator-defined rules.

**New Capabilities:**

| Capability | Description | Data Requirement |
|-----------|-------------|-----------------|
| **Autonomous load acceptance** | AI evaluates incoming load offers against carrier's rate floor, lane preferences, driver availability, and deadhead miles. Auto-accepts qualifying loads. | 12+ months of load history per carrier |
| **Predictive rate engine** | ML model trained on Olink's aggregated lane/rate data. Predicts fair market rate for any origin-destination pair by season, fuel price, and capacity. | 100+ carriers, 50K+ loads in database |
| **Auto-negotiation** | AI counter-offers brokers at optimal rates. Uses lane history + market data to justify counter. | Counter-offer infrastructure already built |
| **Smart driver assignment** | Factor in HOS remaining (ELD data), proximity to pickup, trailer type compatibility, driver lane preferences, and historical on-time performance. | ELD + GPS + driver profile data |
| **Deadhead optimization** | Suggest backhaul loads to reduce empty miles. AI matches upcoming availability with nearby load offers. | GPS history + load board integration |

**The Data Flywheel:**

```
  More carriers → more load data → better rate predictions
       ↑                                        ↓
  Better predictions → higher acceptance rates → more carriers
```

By Phase 3, every carrier on the platform benefits from the aggregated intelligence of all carriers. This is the **defensible moat** — competitors can copy the code, but not the data.

**Prerequisites (must be true before Phase 3 begins):**

- Minimum 200 carriers actively processing loads through Olink
- Minimum 10,000 historical loads with rate data in the database
- At least 6 months of continuous classifier accuracy monitoring (drift-check cron)
- ELD integration live with at least one provider (HOS data needed for smart assignment)

**Targets (if prerequisites met):**

- 500-1,000 carriers
- $150,000-400,000 MRR
- AI auto-acceptance rate: 15-30% initially, growing to 30-50% with more data
- Rate prediction accuracy: within 8-10% initially, improving to 5% with 50K+ loads
- Operator override rate: <20% (if operators override >20% of AI decisions, the model needs retraining)

*Caveat: Autonomous load acceptance is the highest-risk feature in this roadmap. Getting it wrong means accepting unprofitable loads or missing good ones. This feature must be gated behind strict operator-defined rules and launched with a "shadow mode" (AI recommends, human decides) for at least 3 months before any auto-acceptance goes live.*

---

### Phase 4: The Carrier Network (Q1 2031 - Q4 2032)

**Goal:** Enable network effects — carriers helping carriers.

**New Products:**

| Product | Description | Revenue Model |
|---------|-------------|---------------|
| **Carrier-to-carrier load sharing** | When carrier A can't cover a load (wrong lane, no driver available), offer it to carrier B on Olink. Carrier A keeps a broker margin (10-15%). Olink takes 2-3% platform fee. | Transaction fee (2-3% of load value) |
| **Olink Direct** | Shippers post loads directly on Olink, bypassing brokers. Carriers bid. Lower cost for shippers (no broker markup), higher margins for carriers. | Transaction fee (5-8% of load value) |
| **Driver marketplace** | Verified drivers seeking carriers, and carriers seeking drivers. Background check integration, CDL verification, safety score. | Listing fee ($50-100/post) + placement fee |
| **Insurance partnerships** | Usage-based commercial auto insurance. Premiums based on GPS data (miles driven), ELD data (HOS compliance), and safety record (accident history). Olink provides the data feed; insurer provides the policy. | Commission (10-15% of premium) |

**Why This Works:**

The hardest part of building a freight marketplace is getting both supply (carriers) and demand (loads). By Phase 4, Olink already has 500-1,000 carriers actively using the platform daily. The load data flowing through the AI pipeline creates the demand signal. The network builds on top of existing usage, not from scratch (the mistake Convoy made — they tried to build the marketplace first, burning $900M before shutting down).

**Targets:**

- 1,500-3,000 carriers
- $500,000-1,200,000 MRR
- Network load volume: $5-20M/month in freight moved through carrier-to-carrier sharing
- Insurance policies: 500+ (partnership revenue)

---

### Phase 5: Logistics Operating System (Q1 2033 - Q4 2035)

**Goal:** Olink is the default platform for SMB logistics operations in North America.

**Expansion:**

| Direction | Description | Market Size |
|-----------|-------------|------------|
| **Geographic: Canada + Mexico** | USMCA cross-border freight. Customs documentation automation, bilingual support (French/Spanish), cross-border compliance. | $200B+ cross-border freight |
| **Vertical: Intermodal** | Port drayage, rail-to-truck, warehouse-to-last-mile. Container tracking, demurrage alerts, appointment scheduling. | $80B intermodal market |
| **Financial: Fleet financing** | Truck loans, lease-to-own, fuel advances — all underwritten by Olink revenue data. A carrier with 12 months of verified revenue on Olink is a better credit risk than one with just a tax return. | Massive (equipment financing is $30B+/year) |
| **Compliance: Full DOT audit prep** | Drug testing management, CDL tracking, vehicle inspection scheduling, DVIR digital records, CSA score monitoring. | $5B compliance market |
| **White-label for 3PLs** | Third-party logistics companies use Olink as their carrier management layer. Branded portal, API access, carrier onboarding tools. | Enterprise licensing ($2K-10K/month) |

**Targets:**

- 5,000-10,000 carriers
- $2,000,000-5,000,000 MRR ($24-60M ARR)
- Geographic: US + Canada + Mexico
- White-label clients: 10-25 3PLs

---

## 7. Revenue Model Evolution

### 7.1 Revenue Streams by Phase

```
Phase 1-2 (2026-2028):     SaaS Only
  └─ Monthly/yearly subscriptions ($99-599/carrier)

Phase 2-3 (2028-2030):     SaaS + Transaction
  ├─ Subscriptions
  ├─ Factoring referral fees ($5-15/invoice)
  └─ Fuel card interchange (if white-label card)

Phase 3-4 (2030-2032):     SaaS + Transaction + Marketplace
  ├─ Subscriptions
  ├─ Factoring referral fees
  ├─ Load sharing transaction fees (2-3%)
  ├─ Olink Direct marketplace fees (5-8%)
  └─ Insurance commissions (10-15% of premium)

Phase 5 (2033-2035):        Platform + Financing
  ├─ All of the above
  ├─ White-label licensing ($2-10K/month per 3PL)
  ├─ Fleet financing origination fees
  └─ Data licensing (anonymized market intelligence)
```

### 7.2 Unit Economics Target

| Metric | Phase 1 | Phase 3 | Phase 5 |
|--------|---------|---------|---------|
| ARPU (monthly) | $130-150 | $300-400 | $600-800 |
| CAC | $150-300 | $400-600 | $800-1,200 |
| LTV (36-month) | $3,500-5,400 | $10,800-14,400 | $21,600-28,800 |
| LTV:CAC ratio | 12-27:1 | 18-29:1 | 18-29:1 |
| Gross margin | 82-88% | 78-83% | 72-78% |
| Churn (monthly) | 6-8% (Year 1), target <5% | 3-5% | 2-3% |

*Note: Phase 1 churn will likely be higher (6-8%) as product-market fit is refined. Industry benchmarks for vertical SaaS serving SMBs show 5-7% monthly churn in Year 1, declining to 3-4% by Year 2 with product improvements. The LTV:CAC range at 12:1 (low end) to 27:1 (high end) reflects founder-led sales (low CAC) vs. paid acquisition (higher CAC).*

### 7.3 Pricing Tiers (Current)

| Tier | Monthly | Annual | Target Segment |
|------|---------|--------|---------------|
| **Starter** | $99 | $990 | Owner-operators (1-3 trucks) |
| **Growth** | $249 | $2,490 | Small fleets (4-10 trucks) |
| **Enterprise** | $599 | $5,990 | Medium fleets (11-20 trucks) |

Annual pricing includes ~2 months free (10x monthly rate).

---

## 8. Technology & Data Strategy

### 8.1 The Data Moat

Every interaction on Olink generates proprietary data:

| Data Type | Source | Strategic Value |
|-----------|--------|-----------------|
| **Lane rates** | Load offers, rate confirmations, delivered loads | Predictive pricing engine (Phase 3) |
| **Broker patterns** | Email classification, payment terms, reliability | Broker scoring/reputation system |
| **Driver performance** | GPS, HOS, on-time delivery, safety events | Insurance underwriting, driver marketplace |
| **Carrier financials** | Settlements, invoices, fuel spend, revenue | Fleet financing underwriting |
| **Market demand** | Load volume by lane/season/equipment type | Capacity forecasting, shipper pricing |

By Year 3 with 500+ carriers, Olink will have processed **millions of load offers and rate negotiations**. This dataset is unique — no load board, TMS, or ELD company has the same combination of email content + rate data + GPS + financial records for small carriers.

### 8.2 AI Architecture Evolution

```
Phase 1 (Today):
  Email → Classifier → InfoAgent/LoadAgent → ReplyComposer → Human Review → Send
  (Human-in-the-loop, 100% approval required for load offers)

Phase 3 (2029):
  Email → Classifier → LoadAgent → RatePredictor → AutoAccept/Counter/Queue
  (Human-in-the-loop only for out-of-bounds decisions)

Phase 5 (2033):
  Multi-source intake (email, API, EDI, phone transcription)
  → Unified Dispatch Brain
  → Auto-match, auto-price, auto-assign, auto-invoice
  (Human oversight dashboard, exception-based review)
```

### 8.3 Infrastructure Scaling Plan

| Phase | Infrastructure | Cost |
|-------|---------------|------|
| Phase 1 (1-25 carriers) | Cloud Run (1 instance), Supabase (free tier), Vercel | ~$50/month |
| Phase 2 (25-200 carriers) | Cloud Run (auto-scale 1-5), Supabase Pro, Redis cache | ~$200-500/month |
| Phase 3 (200-1,000 carriers) | GKE cluster, Cloud SQL (Postgres), Redis cluster, ML training (Vertex AI) | ~$2,000-5,000/month |
| Phase 5 (1,000-10,000 carriers) | Multi-region GKE, Cloud Spanner or AlloyDB, dedicated ML infra | ~$10,000-30,000/month |

Infrastructure cost stays below 5% of revenue at every phase.

---

## 9. Key Strategic Decisions

### Decision 1: Vertical Depth vs. Horizontal Breadth

**Recommendation: Go deep in trucking for the first 5 years.**

The 500,000 small-carrier market is large enough to build a $50M+ ARR business without ever leaving trucking. Premature expansion into other logistics verticals (warehousing, last-mile, freight forwarding) dilutes focus and requires domain expertise Olink doesn't yet have.

Expand geographically (Canada, Mexico) before expanding vertically.

### Decision 2: Build vs. Partner for Financial Products

**Recommendation: Partner first, build later.**

| Product | Build or Partner | Rationale |
|---------|-----------------|-----------|
| Factoring | Partner (OTR Solutions, Apex Capital) | Complex financial product, regulatory compliance, credit risk. Referral model generates revenue with zero risk. |
| Insurance | Partner (National Interstate, Progressive Commercial) | Insurance requires licensed underwriter. Data-sharing partnership is optimal. |
| Fuel cards | Partner (EFS, Comdata) | Existing fuel card networks have merchant coverage. White-label a card with Olink branding. |
| Fleet financing | Build (Phase 5) | By Year 7, Olink has enough financial data on carriers to underwrite loans. Revenue-based lending (like Shopify Capital) is the model. |

### Decision 3: Marketplace Timing

**Recommendation: Do not build the marketplace before 1,000 carriers.**

Convoy failed by building the marketplace first with $900M in funding. The marketplace only works when there are enough carriers using the platform daily to create liquidity. At 1,000+ carriers, natural load-sharing opportunities emerge organically from the AI pipeline (e.g., "Carrier A declined this load, but Carrier B has a driver 50 miles from pickup").

### Decision 4: US Focus vs. Ethiopian Market

**Recommendation: Keep Olink Dispatch 100% US-focused. Keep Ethiopian products (Onekof, Ezpay, DAPS Observability) separate.**

The US trucking market is $875B. Ethiopia's entire logistics sector is ~$5B and lacks the infrastructure (ELD mandates, load board ecosystems, Stripe payment rails) that Olink's architecture depends on. Cross-pollinate technology and engineering practices, but maintain separate products, brands, and go-to-market strategies.

---

## 10. Risk Analysis

### 10.1 Market Risks

| Risk | Probability | Impact | Mitigation |
|------|------------|--------|------------|
| Large TMS vendor adds AI email features | Medium | High | Speed. Ship AI dispatch automation before incumbents catch up. Olink's small-carrier focus is hard to replicate for vendors serving enterprise. |
| Recession reduces freight volumes | Medium | Medium | Small carriers are last-resort capacity. Volumes drop but never to zero. Olink's cost savings become MORE valuable during downturns. |
| Regulatory change (AI in commercial transport) | Low | Medium | Olink AI assists humans, never operates autonomously in safety-critical decisions. Human-in-the-loop design is regulation-friendly. |
| Broker disintermediation (shippers go direct) | Low-Medium | Positive | This trend HELPS Olink. If shippers post loads directly, carriers need better tools to manage inbound volume. Olink Direct (Phase 4) capitalizes on this. |

### 10.2 Technology Risks

| Risk | Probability | Impact | Mitigation |
|------|------------|--------|------------|
| AI model costs increase | Low | Medium | Multi-model architecture. Switch between Gemini/Claude/open-source based on cost. Classifier uses Flash (cheapest tier). |
| Supabase outage/EOL | Low | Medium | Standard Postgres. Migrate to Cloud SQL or AlloyDB with zero code changes (SQLAlchemy abstraction). |
| Email provider API changes (Gmail) | Medium | Low | Email provider abstraction layer already built. Outlook and IMAP stubs ready to activate. |

### 10.3 Execution Risks

| Risk | Probability | Impact | Mitigation |
|------|------------|--------|------------|
| Solo founder burnout | Medium | Critical | AI-assisted development (Claude Code) multiplies output 5-10x. Hire first employee at $15K MRR. Focus on high-leverage activities. |
| Slow carrier adoption | Medium | High | Start with warm network (Ethiopian-American trucking community). Free trial + referral program. Demo at truck stops. |
| Churn from setup complexity | Medium | Medium | Onboarding wizard, white-glove setup for first 50 carriers (Oli personally configures Gmail OAuth). |

---

## 11. Investment & Growth Targets

### 11.1 Bootstrap Path (Recommended for Phases 1-2)

Olink can reach $50K MRR without external funding:

| Phase | Timeline | Carriers | MRR | Funding |
|-------|----------|----------|-----|---------|
| 1 | Q3 2026 - Q2 2027 | 10-25 | $1.5K-5K | Bootstrap (personal revenue) |
| 2a | Q3 2027 - Q4 2027 | 25-75 | $5K-20K | Reinvested revenue |
| 2b | Q1 2028 - Q4 2028 | 75-200 | $20K-60K | Reinvested + first hire |

### 11.2 Fundraising Triggers

Raise external capital **only** when the data proves demand:

| Trigger | Action | Amount | Use of Funds |
|---------|--------|--------|-------------|
| 100 carriers, $25K MRR, <3% churn | Seed round | $500K-1M | Engineering hire (2), sales (1), marketing |
| 500 carriers, $150K MRR | Series A | $3-5M | ML team (3), marketplace build, geographic expansion |
| 2,000 carriers, $500K MRR | Series B | $10-20M | Full team (15-20), Canada/Mexico, financial products |

### 11.3 Potential Acquirers (Phase 5 exit option)

| Company | Strategic Fit | Estimated Value |
|---------|--------------|-----------------|
| **Trimble** | Already owns TMW, PeopleNet. Lacks small-carrier AI dispatch. | $100-300M |
| **DAT / Roper Technologies** | Load board + analytics. Carrier tools complete the ecosystem. | $100-200M |
| **Motive (KeepTruckin)** | ELD + fleet management. Dispatch AI is the missing piece. | $150-400M |
| **J.B. Hunt / Schneider** | Large carriers acquiring tech to manage owner-operator networks. | $50-200M |
| **Private Equity** | Vertical SaaS with 80%+ gross margin and low churn is PE gold. | 10-15x ARR |

### 11.4 10-Year Financial Projection

**Important assumptions and disclaimers:**

- All projections assume the US trucking market remains stable (no prolonged recession reducing freight volumes by >20%).
- Carrier counts assume organic + referral growth in Years 1-2, with paid acquisition starting only after product-market fit is proven (>50 carriers, <5% monthly churn).
- ARPU increases reflect bundling of financial products (factoring, insurance) and are **not guaranteed** — they depend on successful partnership agreements.
- Phase 3+ AI automation revenue (auto-acceptance, rate prediction) requires at minimum 10,000 loads of training data, which takes 12-18 months at 500 carriers.
- Solo-founder execution is a real constraint. Projections beyond Year 3 assume at least 3-5 hires. Without hiring, growth caps around 200-300 carriers.

**Current reality check:** As of July 2026, Olink Dispatch has **1 pilot tenant (unpaid)** and **0 paying customers**. The projections below begin after App Store launch and first sales.

#### Base Case (Conservative)

Assumes: slow adoption, 7% monthly churn in Year 1 declining to 4%, no external funding, 1-2 hires by Year 3, factoring partnership delayed until Year 3.

| Year | Carriers | ARPU | MRR | ARR | Headcount |
|------|----------|------|-----|-----|-----------|
| 2027 | 15 | $130 | $1,950 | $23K | 1 |
| 2028 | 60 | $180 | $10,800 | $130K | 2 |
| 2029 | 180 | $220 | $39,600 | $475K | 4 |
| 2030 | 400 | $280 | $112,000 | $1.3M | 7 |
| 2031 | 700 | $320 | $224,000 | $2.7M | 10 |
| 2032 | 1,200 | $380 | $456,000 | $5.5M | 14 |
| 2033 | 1,800 | $430 | $774,000 | $9.3M | 18 |
| 2035 | 3,000 | $500 | $1,500,000 | $18M | 25 |

#### Optimistic Case

Assumes: strong word-of-mouth in Ethiopian-American carrier community, 4% monthly churn from Year 1, seed funding at 100 carriers, factoring + insurance partnerships by Year 2, AI auto-dispatch by Year 3.

| Year | Carriers | ARPU | MRR | ARR | Headcount |
|------|----------|------|-----|-----|-----------|
| 2027 | 30 | $150 | $4,500 | $54K | 1 |
| 2028 | 200 | $250 | $50,000 | $600K | 4 |
| 2029 | 600 | $350 | $210,000 | $2.5M | 10 |
| 2030 | 1,200 | $450 | $540,000 | $6.5M | 15 |
| 2031 | 2,500 | $550 | $1,375,000 | $16.5M | 22 |
| 2032 | 4,000 | $650 | $2,600,000 | $31M | 30 |
| 2033 | 6,000 | $750 | $4,500,000 | $54M | 40 |
| 2035 | 10,000 | $850 | $8,500,000 | $102M | 55 |

**The honest middle ground:** A well-executed plan likely lands between these scenarios. $5-15M ARR by 2032 with 1,000-2,500 carriers is a realistic and valuable business — attractive to both PE firms and strategic acquirers regardless of which scenario plays out.

*Transaction revenue from factoring, marketplace, and insurance commissions included in ARPU from Year 3+ in the optimistic case, Year 4+ in the base case.*

---

## Appendix: Current Technical Inventory

### Live Infrastructure

| Component | URL | Stack |
|-----------|-----|-------|
| Landing | olinkgo.us | Static HTML, Vercel |
| Operator Dashboard | dispatch.olinkgo.us | Next.js 14, Vercel |
| Driver PWA | driver.olinkgo.us | Expo React Native, Vercel |
| API | Cloud Run (us-east1) | FastAPI, Python 3.12, uv |
| Database | Supabase (aws-1-us-east-1) | PostgreSQL, pgBouncer, RLS |
| Storage | Supabase Storage | Bucket: load-documents |
| Email | Gmail API + Pub/Sub | OAuth, 6-day watch renewal |
| SMS | Twilio | Messaging Service + Verify |
| Billing | Stripe | Checkout, webhooks, subscriptions |
| Push | Expo Push Service | iOS + Android + Web |
| Monitoring | Sentry | Crash reporting (mobile apps) |

### Mobile Apps

| App | Bundle ID | Platform | Build Status |
|-----|-----------|----------|-------------|
| Olink Driver | us.olinkgo.driver | iOS + Android | Production builds complete |
| Olink Dispatch | us.olinkgo.dispatch | iOS + Android | Production builds complete |

### Database Schema (28 tables)

Core: users, user_roles, carriers, drivers, trucks
Loads: loads, load_documents, lanes, lane_rates, rate_confirmations
Financial: invoices, fuel_transactions, driver_settlements
Email: email_threads, email_messages, approval_queue, failed_emails
Location: driver_locations, driver_current_location
ELD: eld_events
Compliance: ifta_returns, ifta_return_jurisdictions
Notifications: notification_settings, notification_log, device_tokens
Observability: audit_log, agent_actions, tenant_metrics_daily
Billing: stripe_events

### AI Agents

| Agent | Model | Purpose | Status |
|-------|-------|---------|--------|
| ClassifierAgent | Gemini 2.5 Flash | Email intent classification | Production |
| InfoAgent | — | Context gathering for auto-replies | Production |
| LoadAgent | Gemini 2.5 Pro | Load offer analysis + draft | Production |
| ReplyComposer | Gemini 2.5 Pro | Professional email composition | Production |
| ReplyValidator | Gemini 2.5 Flash | Compliance + hallucination check | Production |

---

*This document is confidential and intended for internal strategic planning by Olink Technologies PLC. Distribution outside the organization requires written approval from the CEO.*

---

**Document prepared by DAPS Analytics PLC**
**Olink Technologies PLC — Building the future of small-carrier dispatch**
