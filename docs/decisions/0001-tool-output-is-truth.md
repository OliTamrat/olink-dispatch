# ADR-0001 — Tool output is truth: agents never invent data

**Status:** accepted · **Date:** 2026 (inception doctrine)

## Context
The agents draft emails to real brokers about real loads and drivers. A
hallucinated rate, weight or availability in a broker email is a business
commitment made by a machine.

## Decision
Agents may only state facts present in tool output. ReplyComposer's prompt
explicitly forbids generating field values not returned by tools; missing
data is asked for or escalated, never guessed.

## Consequences
Drafts sometimes say less than a human would — that is the point. This
doctrine was later ported to bank-assist as its "never invents a number"
eval gate, making it the fleet-wide agent rule.

## References
`src/agents/` prompts, AGENTS.md workflow rule 5.
