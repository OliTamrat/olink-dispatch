# ADR-0006 — Products never share repos

**Status:** accepted · **Date:** 2026-08-04 (founder decision)

## Context
Olink Bank Assist briefly incubated inside this repo (`bank-assist/`,
PR #12). Two products in one repo means tangled CI, tangled deploy
credentials, and knowledge that cannot be scoped.

## Decision
One product, one repo. Bank Assist's PR #12 was closed unmerged and the
product moved to `olink-bank-assist`. Patterns are copied between repos
(the reuse map in AGENTS.md); code never is.

## Consequences
The OKM portal aggregates knowledge across repos precisely because the
repos stay separate.

## References
AGENTS.md reuse map; bank-assist AGENTS.md ("this repo is the product's
only home").
