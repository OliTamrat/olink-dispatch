# ADR-0007 — Register always creates trial; Stripe is the tier authority

**Status:** accepted · **Date:** 2026 (billing build; security audit)

## Context
A register flow that creates paid tiers from a form field lets anyone name
their own tier. A free admin "renew" endpoint is a payment bypass waiting
for a leaked token.

## Decision
`/auth/register` always creates carriers on `trial` — the plan pick at
register is intent only. A paid `subscription_tier` comes exclusively from
the Stripe webhook syncing the real subscription (tier from price id,
real `current_period_end`). No operator-facing free renew endpoint exists;
any future comp path sits behind the cron secret, never `CurrentUser`.

## Consequences
Reactivation requires a real payment. Support "comps" are a deliberate,
audited backend action.

## References
CLAUDE.md billing gotcha (security invariants 1–2), `src/services/billing.py`.
