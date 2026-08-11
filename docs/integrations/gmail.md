# Gmail + Pub/Sub

The product's front door: broker email arrives via Gmail API with Pub/Sub
push. Per-carrier OAuth (each carrier connects its own dispatch inbox).

## What fails silently

- **The watch expires every 7 days.** No error surfaces — email just stops.
  Renewal is a Cloud Scheduler job every 6 days; manual procedure and the
  retry-storm diagnosis are in `runbooks/gmail-watch.md`.
- **Pub/Sub retry storms**: a failed `last_history_id` persist makes
  Pub/Sub replay all pending history ids simultaneously — saturates the DB
  pool and shows up as *auth* 500s, nowhere near the real cause.
- OAuth tokens are per-carrier state in the DB (JSONB) — the CAST fix
  (`CAST(:oauth AS jsonb)`) is what made those writes reliable under
  asyncpg; do not regress it.
