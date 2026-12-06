# Billing go-live

The machinery is built end-to-end and deliberately inert (ADR-0008). The
authoritative, ordered checklist — including the trial-expiry gap and the
verification steps — is maintained in **AGENTS.md → the
"Subscription / billing" gotcha → "REMAINING WORK"**; do not duplicate the
step list here, it is still changing. What belongs here is the shape and
the invariants:

1. Prod schema to the subscription migrations (`alembic upgrade head`,
   direct port).
2. Stripe: Price objects per tier **monthly and yearly**, secrets in Secret
   Manager, webhook endpoint registered. **Test and live are parallel
   worlds** — separate keys AND separate webhook signing secrets
   (`integrations/stripe.md`).
3. Add the `CRON_SECRET` repo secret (same value as Secret Manager
   `olink-dispatch-cron-secret`). `.github/workflows/subscription-cron.yml`
   then runs the sweep daily; run it once by hand (Actions → Subscription
   sweep → Run workflow) and check it answers HTTP 200.
4. Trial is decided (ADR-0018): 14 days, reminder 2 days out, locked at the
   end. Only carriers created after migration 0031 is deployed get it.
5. Verify on a **test carrier first**: register a fresh account, set its
   `subscription_current_period_end` to the past, run the sweep, and check a
   gated route returns 402 and the dashboard shows the wall; then a Stripe
   test webhook reactivates it. Leave the pilot tenant unenforced.

## Invariants that must survive go-live (security-audit hardened)

- No operator-facing free renew endpoint — reactivation happens only
  through a real Stripe payment via the webhook (ADR-0007).
- `/auth/register` always creates `trial` — the register plan pick is
  intent only.
- Driver routes stay ungated, whatever billing does (ADR-0009).
