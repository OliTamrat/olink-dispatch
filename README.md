# Olink Dispatch

Multi-agent dispatch assistant for small US trucking fleets. Built by Olink Technologies PLC.

Pilot tenant: **Nehim Trucking**.

## Quick start

```bash
# API (requires uv and Python 3.12+)
cd api
uv sync
cp ../.env.example .env   # fill in real values
uv run alembic upgrade head
uv run uvicorn src.main:app --reload

# Health check
curl http://localhost:8000/healthz
```

## Structure

```
api/               FastAPI backend + ADK agents
driver-pwa/        Next.js 14 PWA for drivers
operator-dashboard/ Next.js 14 operator UI
infra/             Cloud Run + Pub/Sub + Neon config
```

See `HANDOVER.md` for full architecture, schema, and phased plan.
