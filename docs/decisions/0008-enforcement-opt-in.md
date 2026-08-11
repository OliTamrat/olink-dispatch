# ADR-0008 — Billing enforcement is opt-in per carrier

**Status:** accepted · **Date:** 2026 (billing build)

## Context
Billing machinery had to ship before billing was commercially live —
without locking out the pilot carrier mid-validation.

## Decision
`subscription_enforced` defaults **false**; the 402-gating dependency is
attached to the 17 value-generating write routes but inert until the flag
is flipped per carrier. GETs, billing/subscription routes, carrier profile
and push-token stay open regardless.

## Consequences
Ship-then-switch: enforcement can be tested on a test carrier while the
pilot runs untouched. The flip is the go-live act
(`runbooks/billing-go-live.md`), not a deploy.

## References
`src/auth/deps.py: require_active_subscription`, CLAUDE.md billing gotcha.
