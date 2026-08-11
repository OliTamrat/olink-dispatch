# ADR-0009 — Driver routes are never billing-gated

**Status:** accepted · **Date:** 2026 (billing build)

## Context
If a carrier's card fails while their driver is mid-load, gating driver
routes would strand a truck on the road to punish an office billing
problem.

## Decision
Every driver route is exempt from subscription enforcement, by design and
forever. Drivers authenticate via driver-auth anyway; the 402 gate applies
only to operator value-generating writes.

## Consequences
The pressure of a lapsed subscription lands on the dispatcher's tools,
where the buyer is — never on safety-adjacent driver workflows.

## References
CLAUDE.md billing gotcha ("left open on purpose").
