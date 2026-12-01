# ADR-0010 — Stripe webhook idempotency is claim-first

**Status:** accepted · **Date:** 2026 (billing build)

## Context
Stripe redelivers webhooks, and two deliveries racing can both read
"unprocessed" and both apply a renewal — double-extending a subscription.

## Decision
The event id is claimed in `stripe_events` **before side effects, inside
the same transaction**. A redelivery is a no-op; a mid-flight failure
rolls back the claim cleanly for retry.

## Consequences
The same pattern was adopted in gada-global-5k's registration webhook —
claim-inside-the-transaction is the fleet standard for payment webhooks.

## References
`src/routes/` Stripe webhook, AGENTS.md billing gotcha.
