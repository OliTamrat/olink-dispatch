# ADR-0003 — No rate commitments

**Status:** accepted · **Date:** 2026 (inception doctrine)

## Context
Rate acceptance is a contract. An AI that "accepts" $2.10/mi has negotiated
on the carrier's behalf without authority — the one email mistake that
directly costs money.

## Decision
LoadAgent never drafts acceptance of a specific dollar rate. Default
phrasing: "Truck available, please send rate confirmation for review."
Counter-offers are an operator action (approval queue v2 added the
operator counter-offer input — the human makes the number).

## Consequences
The AI does lane analysis and drafts context; a person commits money.
LoadAgent v2's rate-analysis cards inform that person rather than replace
them.

## References
CLAUDE.md workflow rule 7, approval queue v2.
