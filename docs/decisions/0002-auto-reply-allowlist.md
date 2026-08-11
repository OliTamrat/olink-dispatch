# ADR-0002 — Auto-reply allowlist

**Status:** accepted · **Date:** 2026 (inception doctrine)

## Context
Auto-sending email as a carrier is high-trust: a wrong auto-reply to a load
offer can commit a truck. But routine requests (status, check calls,
document requests) are exactly where the product saves dispatcher time.

## Decision
Only allowlisted intents auto-send. The authority is
`DEFAULT_AUTO_REPLY_INTENTS` in `src/agents/classifier.py` —
`info_request`, `check_call`, `document_request` — with per-tenant
overrides via `carriers.auto_reply_intents` resolved by
`get_auto_reply_intents()`. Everything else lands in the approval queue.

## Consequences
- New auto-sendable intents are a code review, not a config drift.
- `test_docs_truth.py` asserts this ADR names exactly the code's default
  set — the doc cannot drift from the frozenset.

## References
`src/agents/classifier.py`, CLAUDE.md workflow rule 6.
