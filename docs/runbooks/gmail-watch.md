# Gmail watch renewal

Gmail Pub/Sub push subscriptions **expire every 7 days**. If the watch
lapses, broker emails silently stop arriving — no error anywhere on our
side, the inbox just goes quiet. That silence is why this runbook exists.

- **Normal path:** Cloud Scheduler job `gmail-watch-renewal` runs every
  6 days and hits the renew-all endpoint with the cron secret.
- **Manual renewal** (after an outage, or to verify):

  ```
  curl -X POST <api-url>/gmail/watch/renew-all \
    -H "X-Cron-Secret: <secret>" -H "Content-Length: 0"
  ```

  The secret lives in Secret Manager (`olink-dispatch-cron-secret`); the
  check is `hmac.compare_digest` and fails closed when unset.

## If email ingestion looks broken

1. Check the watch first (above) — the most common cause is the silent one.
2. Then check for a **Pub/Sub retry storm**: if `last_history_id` fails to
   persist, Pub/Sub retries all old history ids at once, saturating the DB
   pool and surfacing as auth 500s elsewhere. The fix that resolved it was
   casting the JSONB write (`CAST(:oauth AS jsonb)`) — see AGENTS.md
   gotchas before inventing a new diagnosis.
