# ADR-0004 — Multi-tenancy by carrier_id, asserted by a test

**Status:** accepted · **Date:** 2026 (inception)

## Context
Multi-tenant SaaS from day one; a cross-carrier leak exposes one company's
loads, rates and drivers to a competitor.

## Decision
Every query touching tenant data filters by `carrier_id`, and an
integration test asserts the isolation. The test is the contract — "don't
break it" is written into the workflow rules.

## Consequences
Same doctrine later applied to bank-assist (`bank_id`). Migration 0021
hardened this further.

## References
`api/tests/test_multitenancy.py`, CLAUDE.md workflow rule 4.
