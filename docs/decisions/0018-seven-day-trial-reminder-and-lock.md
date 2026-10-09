# ADR-0018 — 7-day free trial: reminder 2 days out, account locked when it ends

**Status:** accepted · **Date:** 2026-10-09 · **Supersedes:** the "trial never expires" known gap in CLAUDE.md's billing notes

## Context
Self-serve sign-ups started on `tier='trial'` with `period_end=NULL` and
`subscription_enforced=false`: the "free trial" was marketing only and never
ended. The owner decided the trial length and what happens at the end.

## Decision
- **7 days.** `/auth/register` sets `subscription_current_period_end = now + 7d`
  and `subscription_enforced = true` (`TRIAL_DAYS` in `services/subscription.py`).
- **One reminder, 2 days before the end** (`REMINDER_DAYS_BEFORE`). The daily
  sweep emails every *active* carrier whose period ends within 2 days and
  stamps `subscription_reminder_sent_at` (migration 0031) so it is sent once
  per period. Renewal clears the stamp, so paid plans get the same reminder
  before each period ends.
- **Lock at the end.** The same sweep flips ended carriers to `past_due` and
  emails them. For enforced carriers that is the lock:
  - the 17 value-generating write routes answer **402** (`require_active_subscription`);
  - web and dispatch app show a non-dismissible wall with a plan picker
    (trial) or renew (paid) that opens Stripe Checkout;
  - inbound broker email gets **no AI processing**; the Gmail history id still
    advances so renewing does not replay, and auto-reply to, a week of old email.
- **Left open on purpose:** reads (the data stays visible), billing/checkout
  routes, and every driver route — a lapsed trial must never strand a driver
  mid-load.
- **Scheduler:** `.github/workflows/subscription-cron.yml` calls
  `POST /cron/subscriptions/expire-check` daily (needs the `CRON_SECRET` repo
  secret). The endpoint is idempotent; a Cloud Scheduler job is an equivalent
  alternative.
- **Reactivation** only through a real Stripe payment (webhook), unchanged.

## Consequences
- Existing carriers are untouched: the Nehm pilot and any older trial with a
  NULL period end are not enforced and never expire until someone sets them.
- The web dashboard shows a "Free trial · N days left" banner for the whole
  trial, and a reminder banner for paid plans in their last 2 days.
- A carrier who never connected email or loads still locks on day 7; that is
  intended — the lock is reversible by checking out and nothing is deleted.
