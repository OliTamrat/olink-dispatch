# Billing go-live

The machinery is built end-to-end and deliberately inert (ADR-0008). The
authoritative, ordered checklist — including the trial-expiry gap and the
verification steps — is maintained in **CLAUDE.md → the
"Subscription / billing" gotcha → "REMAINING WORK"**; do not duplicate the
step list here, it is still changing. What belongs here is the shape and
the invariants:

1. Prod schema to the subscription migrations (`alembic upgrade head`,
   direct port).
2. Stripe: Price objects per tier **monthly and yearly**, secrets in Secret
   Manager, webhook endpoint registered. **Test and live are parallel
   worlds** — separate keys AND separate webhook signing secrets
   (`integrations/stripe.md`).
3. Monthly Cloud Scheduler job → expire-check endpoint with the cron
   secret (idempotent; daily is also safe).
4. Decide trial expiry (new registrations currently never expire — the
   14-day trial is marketing until `subscription_current_period_end` is set
   at register).
5. Flip `subscription_enforced=true` on a **test carrier first**, verify a
   gated route returns 402 and a Stripe test webhook reactivates — then,
   and only then, consider the pilot tenant.

## Invariants that must survive go-live (security-audit hardened)

- No operator-facing free renew endpoint — reactivation happens only
  through a real Stripe payment via the webhook (ADR-0007).
- `/auth/register` always creates `trial` — the register plan pick is
  intent only.
- Driver routes stay ungated, whatever billing does (ADR-0009).
