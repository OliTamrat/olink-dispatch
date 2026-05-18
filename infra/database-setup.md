# Supabase Database Setup

## Project details

| Field | Value |
|-------|-------|
| Project ref | `gbjbfpgktxiubjbcsyul` |
| Region | `aws-1-us-east-1` (Oregon) — see region note below |
| Supabase URL | `https://gbjbfpgktxiubjbcsyul.supabase.co` |

## Region

Supabase: **aws-1-us-east-1 (N. Virginia)**. Cloud Run: **us-east1 (South Carolina)**.
Same metro area — latency is ~1–5 ms. Optimal.

---

## 1. Get your connection strings

### Pooler URL (FastAPI / Cloud Run)
```
Dashboard → Settings → Database → Connection pooling → Transaction mode
```
Port **6543**. Use this as `DATABASE_URL` in `.env`.

```
postgresql://postgres.gbjbfpgktxiubjbcsyul:[PASSWORD]@aws-1-us-east-1.pooler.supabase.com:6543/postgres
```

### Direct URL (Alembic migrations only)
```
Dashboard → Settings → Database → Connection string → URI
```
Port **5432**. Use this as `DATABASE_DIRECT_URL` in `.env`.

```
postgresql://postgres:[PASSWORD]@db.gbjbfpgktxiubjbcsyul.supabase.co:5432/postgres
```

### API keys (Supabase client)
```
Dashboard → Settings → API
```
- `SUPABASE_URL` = Project URL
- `SUPABASE_ANON_KEY` = `anon` / `public` key
- `SUPABASE_SERVICE_ROLE_KEY` = `service_role` key (keep secret — bypasses RLS)

---

## 2. Run migrations

```bash
cd api
uv sync
cp ../.env.example .env
# Fill in DATABASE_URL (pooler) and DATABASE_DIRECT_URL (direct)

uv run alembic upgrade head
# Runs: 0001_initial_schema → 0002_platform_schema → 0003_provider_thread_id
```

Verify in Supabase Dashboard → Table Editor — you should see all 26 tables.

---

## 3. Seed Nehim's data

Fill in real values from Nehim in `scripts/seed_nehim.py`, then:

```bash
uv run python scripts/seed_nehim.py
```

---

## 4. Enable Row Level Security

After migrations, enable RLS on all tenant tables. Run in Supabase SQL Editor:

```sql
-- Enable RLS on all carrier-scoped tables
ALTER TABLE carriers         ENABLE ROW LEVEL SECURITY;
ALTER TABLE drivers          ENABLE ROW LEVEL SECURITY;
ALTER TABLE trucks           ENABLE ROW LEVEL SECURITY;
ALTER TABLE loads            ENABLE ROW LEVEL SECURITY;
ALTER TABLE brokers          ENABLE ROW LEVEL SECURITY;
ALTER TABLE broker_contacts  ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_threads    ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_messages   ENABLE ROW LEVEL SECURITY;
ALTER TABLE approval_queue   ENABLE ROW LEVEL SECURITY;
ALTER TABLE documents        ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices         ENABLE ROW LEVEL SECURITY;
ALTER TABLE fuel_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE driver_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE driver_current_location ENABLE ROW LEVEL SECURITY;
ALTER TABLE eld_events       ENABLE ROW LEVEL SECURITY;
ALTER TABLE load_board_postings ENABLE ROW LEVEL SECURITY;
ALTER TABLE lane_rates       ENABLE ROW LEVEL SECURITY;
ALTER TABLE rate_confirmations ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE api_keys         ENABLE ROW LEVEL SECURITY;

-- The service_role key bypasses RLS — use only in the FastAPI backend.
-- The anon key is for the operator dashboard + driver app (enforces RLS).
```

RLS policies will be added in Week 2 once the auth layer is wired up.

---

## 5. Supabase Storage buckets

Create two buckets in Dashboard → Storage:

| Bucket | Public | Purpose |
|--------|--------|---------|
| `documents` | No (private) | BOLs, PODs, rate cons, W9s, insurance certs |
| `avatars` | Yes (public) | Driver/user profile photos |

---

## 6. Important: connection limits

Supabase free tier: **60 direct connections max**.
Supabase Pro tier: **200 direct connections max**.

The pooler (port 6543) abstracts this — Cloud Run can have many instances
connecting through the pooler without exhausting the direct connection limit.
Always use the pooler URL (`DATABASE_URL`) in production. Only use the direct
URL for one-off scripts (Alembic, seed).

---

## 7. Dev workflow

For feature development, create a Supabase branch (Dashboard → Branching)
or use a local Postgres via docker-compose:

```bash
docker-compose up postgres
# Override DATABASE_URL and DATABASE_DIRECT_URL in .env for local:
# DATABASE_URL=postgresql://olink:olink@localhost:5432/olink_dispatch
# DATABASE_DIRECT_URL=postgresql://olink:olink@localhost:5432/olink_dispatch
```
