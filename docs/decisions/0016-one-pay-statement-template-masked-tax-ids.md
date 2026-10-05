# ADR-0016 — One pay statement template everywhere; tax IDs stored as last four only

**Status:** accepted · **Date:** 2026-09-30 · **Supersedes:** the "three settlement PDFs kept in sync stylistically" rule in CLAUDE.md

## Context
Pay documents were drawn by four separate HTML templates: web driver
settlement, driver-app settlement, dispatch-app settlement, and the office
staff stub. They drifted, and the owner compared them unfavourably with a
gig-platform weekly statement (Lyft): one hero number, activity totals,
plain-language line explanations, a glossary, a masked tax ID.

## Decision
- **One template, three byte-identical copies.** `payStatement.ts` lives in
  `operator-dashboard/src/lib`, `mobile/apps/driver/lib` and
  `mobile/apps/dispatch/src/lib` (the packages cannot import each other).
  `api/tests/test_pay_statement_sync.py` fails if the copies differ. It is
  dependency-free so it runs in a browser print window and in expo-print.
  `driverSettlementStatement()` inside it maps a settlement the same way on
  every surface.
- **No signature lines** (owner's call — the statement reads as a record, not
  a contract).
- **Masked tax IDs, last four only.** `drivers` and `staff_pay_profiles` gain
  `tax_id_type` (`ssn`|`ein`) and `tax_id_last4`, with CHECK constraints that
  make storing more than four digits impossible (migration 0030). The API
  validates the same, and audit entries never contain the digits. Statements
  print "SSN: xxx-xx-1234".
- The driver app's official settlements become downloadable; its old
  load-based PDF stays, printed as a "Draft — not final" estimate.

## Consequences
Changing the statement design is one edit plus two copies. Olink never holds
a full SSN/EIN, so it cannot fill in a 1099 by itself — the carrier's
accountant still does.

## References
`operator-dashboard/src/lib/payStatement.ts`, `src/services/tax_id.py`,
migration `0030_masked_tax_ids.py`, `tests/test_tax_id.py`,
`tests/test_pay_statement_sync.py`.
