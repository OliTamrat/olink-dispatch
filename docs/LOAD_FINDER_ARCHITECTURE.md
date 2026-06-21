# AI Load Finder — Architecture Plan

## Overview

Add proactive load searching to Olink Dispatch. Dispatchers can search load boards via natural language ("find reefer loads from Chicago, $3+ per mile"), AI ranks results by profitability, and one-click emails brokers with a contextual bid.

## Phase A — 123Loadboard Integration (Week 1-2)

### New Database Tables

```sql
-- Dispatcher search preferences (persisted per carrier)
CREATE TABLE load_search_profiles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    carrier_id UUID NOT NULL REFERENCES carriers(id) ON DELETE CASCADE,
    name TEXT NOT NULL,                    -- "Dallas Flatbed" or "Default"
    origin_city TEXT,
    origin_state TEXT,
    origin_radius_miles INT DEFAULT 150,
    destination_city TEXT,
    destination_state TEXT,
    destination_radius_miles INT DEFAULT 150,
    equipment_types TEXT[] DEFAULT '{}',   -- {'dry_van','reefer','flatbed'}
    min_rate NUMERIC,
    min_rpm NUMERIC,                       -- min rate per mile
    max_deadhead_miles INT DEFAULT 100,
    min_weight_lbs INT,
    max_weight_lbs INT,
    preferred_brokers TEXT[] DEFAULT '{}',
    excluded_brokers TEXT[] DEFAULT '{}',
    is_default BOOLEAN DEFAULT false,
    created_at TIMESTAMP DEFAULT now(),
    updated_at TIMESTAMP DEFAULT now()
);

-- Cached load board results (TTL ~15 min)
CREATE TABLE load_board_cache (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    carrier_id UUID NOT NULL REFERENCES carriers(id) ON DELETE CASCADE,
    source TEXT NOT NULL,                  -- '123loadboard', 'dat', 'trucksmarter'
    external_load_id TEXT NOT NULL,
    origin_city TEXT,
    origin_state TEXT,
    destination_city TEXT,
    destination_state TEXT,
    pickup_date DATE,
    delivery_date DATE,
    rate NUMERIC,
    rate_per_mile NUMERIC,
    miles INT,
    weight_lbs INT,
    equipment_type TEXT,
    commodity TEXT,
    broker_name TEXT,
    broker_email TEXT,
    broker_phone TEXT,
    broker_mc TEXT,
    special_instructions TEXT,
    raw_json JSONB,                        -- full API response
    ai_score NUMERIC,                      -- 0-100 AI ranking score
    ai_verdict TEXT,                       -- 'recommended', 'below_market', 'premium', 'skip'
    market_rate_avg NUMERIC,              -- from lane history
    status TEXT DEFAULT 'new',            -- 'new', 'emailed', 'booked', 'rejected', 'expired'
    fetched_at TIMESTAMP DEFAULT now(),
    expires_at TIMESTAMP,
    UNIQUE(carrier_id, source, external_load_id)
);

-- Outbound bid emails sent to brokers
CREATE TABLE load_bids (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    carrier_id UUID NOT NULL REFERENCES carriers(id) ON DELETE CASCADE,
    cache_id UUID REFERENCES load_board_cache(id),
    load_id UUID REFERENCES loads(id),     -- created when bid accepted
    broker_email TEXT NOT NULL,
    bid_rate NUMERIC,
    email_draft TEXT NOT NULL,
    email_sent BOOLEAN DEFAULT false,
    sent_at TIMESTAMP,
    broker_response TEXT,                   -- 'accepted', 'countered', 'rejected', null
    response_rate NUMERIC,
    responded_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT now()
);
```

### New API Endpoints

```
POST /operator/loads/search          -- Search load boards (natural language or structured)
GET  /operator/loads/search/results  -- Get cached results for current search
POST /operator/loads/search/bid      -- Draft + send bid email to broker
GET  /operator/loads/search/profiles -- Saved search profiles
POST /operator/loads/search/profiles -- Create/update search profile
```

### New Agent: LoadSearchAgent

```python
# api/src/agents/load_search_agent.py

class LoadSearchAgent:
    """
    1. Parse natural language query into structured search params
    2. Query load board APIs in parallel
    3. AI-rank results by profitability
    4. Draft contextual bid emails
    """

    async def parse_query(self, natural_language: str) -> SearchParams:
        """Gemini Flash parses 'reefer loads from Chicago $3+ RPM' into structured params"""

    async def search(self, params: SearchParams, carrier_id: str) -> list[RankedLoad]:
        """Query 123Loadboard API, cache results, AI-rank"""

    async def rank_loads(self, loads: list, carrier_id: str) -> list[RankedLoad]:
        """Score each load 0-100 based on:
        - RPM vs lane history average
        - Deadhead miles to pickup
        - Driver availability for the dates
        - Equipment match
        - Broker reputation (past loads with this broker)
        """

    async def draft_bid(self, load: RankedLoad, carrier: Carrier, rate: int) -> str:
        """Draft contextual broker outreach email for a specific load"""
```

### New Integration: 123Loadboard Client

```python
# api/src/integrations/loadboards/base.py
class LoadBoardClient(ABC):
    async def search_loads(self, params: SearchParams) -> list[LoadResult]
    async def get_rate_estimate(self, origin, dest, equipment) -> RateEstimate

# api/src/integrations/loadboards/lb123.py
class LoadBoard123Client(LoadBoardClient):
    """123Loadboard REST API client"""

# api/src/integrations/loadboards/dat.py (Phase C)
class DATClient(LoadBoardClient):
    """DAT REST API client"""
```

### Dashboard UI: "Find Loads" Page

New route: `/dashboard/find-loads`

```
+------------------------------------------------------------------+
| Find Loads                                           [Saved: v]  |
+------------------------------------------------------------------+
| +--------------------------------------------------------------+ |
| | "find reefer loads from Chicago to anywhere, $3+ per mile"   | |
| |                                    [Autonomous v] [Search]   | |
| +--------------------------------------------------------------+ |
| | Quick: [Flatbeds from Dallas] [Reefer from Miami] [High RPM] | |
+------------------------------------------------------------------+
| 127 loads found                    [All] [Recommended] [Emailed] |
+------------------------------------------------------------------+
| # | Age | Rate    | RPM   | Mi  | Origin      | Dest       | Eq |
|---|-----|---------|-------|-----|-------------|------------|----|
| 1 | 2m  | $2,400  | $4.21 | 570 | Chicago, IL | Memphis TN | R  |
|   | [RECOMMENDED] Market: $3.80-$4.50 | 3 drivers avail       |
|---|-----|---------|-------|-----|-------------|------------|----|
| 2 | 5m  | $1,800  | $2.34 | 769 | Dallas, TX  | Atlanta GA | DV |
|   | [BELOW MARKET] Market: $2.80-$3.20 | Counter at $2,400?   |
+------------------------------------------------------------------+
```

## Phase B — AI Chat Agent + Autonomous Mode (Week 3-4)

### Chat Interface
- Slide-out chat panel (like Numeo's "Chat Agent")
- Natural language commands: "reach out to top 5 loads matching my profile"
- AI executes multi-step workflows:
  1. Search loads
  2. Rank by profitability
  3. Draft bid emails
  4. Send (autonomous) or queue (supervised)
- Activity log: "Analyzed 75 loads... Reached out to 7 high-RPM loads..."

### 3 Modes
- **Manual** — AI searches and ranks, dispatcher emails manually
- **Supervised** — AI drafts bid emails, dispatcher approves each before sending
- **Autonomous** — AI searches, ranks, drafts, and sends bid emails automatically for loads above threshold

## Phase C — DAT + Multi-Board (Month 2)

- Apply for DAT Developer Portal access
- Add DAT as second LoadBoardClient implementation
- Aggregate results across boards, deduplicate same loads
- Market rate context from DAT RateView API

## File Structure

```
api/src/
  agents/
    load_search_agent.py     # NEW — parse, search, rank, draft
  integrations/
    loadboards/
      __init__.py
      base.py                # ABC for load board clients
      lb123.py               # 123Loadboard API client
      dat.py                 # DAT API client (Phase C)
  routes/
    load_search_api.py       # NEW — /operator/loads/search/*

operator-dashboard/src/app/(dashboard)/
  find-loads/
    page.tsx                 # NEW — AI Load Finder page
```

## Dependencies

- 123Loadboard API credentials (email sent to partner-integrations@123loadboard.com)
- New Alembic migration for 3 new tables
- No new Python packages needed (httpx already available)

## Risk Mitigation

- Cache load board results (15-min TTL) to avoid API rate limits
- Graceful degradation: if 123Loadboard API is down, show cached results
- Rate limit outbound bid emails: max 20/hour per carrier to avoid spam flags
- All bid emails go through approval queue in Supervised mode (default)
