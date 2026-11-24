# ADR-0021 — Driver location history is deleted after 90 days

**Status:** accepted · **Date:** 2026-11-24

## Context
The driver app's GPS screen and its in-app privacy text tell drivers that
location history is kept for 90 days, then deleted automatically. Nothing in
the API deleted it: `driver_locations` grew forever. App Review compares what
an app tells users with what it does, and the promise was simply untrue.

No feature reads old history. Every reader uses `driver_current_location`
(one row per driver, overwritten on each ping); `driver_locations` is written
by the driver app, inbound SMS and the ELD sync, and read by nothing.

## Decision
- The API's daily jobs (`services/daily_jobs.py`) run a **location purge** once
  per day, in the same request-driven slot as the subscription sweep and with
  the same exactly-once claim in `cron_runs` (job `location_purge`).
- It deletes `driver_locations` rows whose `recorded_at` is more than
  **90 days** before the run (`LOCATION_RETENTION_DAYS`).
- `driver_current_location` is never purged: it is each driver's latest
  position, not history.
- Each run writes its count and cutoff to `cron_runs.result` and an
  `audit_log` row (`location_history_purged`).

## Consequences
- The first run after deploy deletes every history row older than 90 days,
  including the pilot's. That is the promised behaviour, and it cannot be undone.
- A different retention period means changing the constant **and** the driver
  app copy and privacy text together.

## Switched off at first deploy

The job ships behind `LOCATION_PURGE_ENABLED`, off by default, because nobody has
yet looked at how much pilot history its first run would delete. Turn it on in the
Cloud Run environment once that is decided. Until then, the 90-day promise in the
privacy policy is not yet enforced.
