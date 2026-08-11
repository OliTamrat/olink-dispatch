# Deploy

## API (Cloud Run)

The exact deploy command lives in `CLAUDE.md` ("Cloud Run" block) and
`GO_LIVE_TASK.md`; this page carries the three mistakes that cost real
debugging time:

- **Always `--port 8000`.** uvicorn binds 8000, not Cloud Run's default
  8080 — the wrong port fails the startup TCP probe with nothing useful in
  the logs.
- **The Dockerfile is in `api/`,** not the repo root — `cd api/` before
  `docker build`.
- **Never PATCH the service via the REST API without the serviceAccount
  field.** It silently resets to the Compute SA, which lacks Secret Manager
  access, so `DATABASE_URL` vanishes and the app crashes on boot. Deploy
  with gcloud, which preserves it.

Verify with the service `/health` and a dashboard smoke test. Live-stack
gates: `scripts/postdeploy_smoke.sh`; sandbox preflight:
`scripts/preflight.sh`.

## Migrations

Alembic against the **direct Postgres port 5432** — pgBouncer's transaction
mode breaks Alembic (`integrations/supabase.md`).

## Dashboard / PWA

Vercel, auto-deploy on push. Windows builds need
`experimental: { workerThreads: false, cpus: 1 }` in `next.config.mjs` or
they OOM.
