# ADR-0015 — Office staff pay is recorded in Olink, not run through it

**Status:** accepted · **Date:** 2026-09-30

## Context
Payroll covered drivers only. With office employees joining carriers
(ADR-0014), the pilot needed to pay its first dispatcher: a 1099 contractor,
weekly, on salary + hourly + a percentage of loads dispatched + bonuses.
Nothing recorded which dispatcher handled a load.

## Decision
- **Records, not money movement.** Olink stores a pay setup per person and
  builds weekly pay stubs (branded, printable). It does not withhold tax,
  file forms or pay anyone. A payroll-service integration (Gusto, ADP,
  QuickBooks Payroll) is deferred to Phase D; the stub data is shaped so it
  can feed one later.
- **Dispatcher credit is stamped, not inferred.** `loads.dispatched_by_user_id`
  is set when someone assigns the first driver or creates a load by hand.
  Loads before 2026-09-30 are NULL, so a pay setup can instead base
  commission on all carrier loads (right for a one-dispatcher fleet).
- **The server owns the math.** Hourly and commission amounts and every
  total are recomputed server-side from the lines; a negative net is refused.
  Paid stubs are locked.
- **Pay is private.** Other people's pay is readable only by owner and
  accountant (`READ_POLICY` in `src/auth/roles.py` — the first read
  restriction); each person sees their own finalized stubs. Only an owner may
  set or pay themselves.

## Consequences
Year-to-date paid per person gives the 1099-NEC figure, but the carrier still
files it. Commission is only as accurate as the stamp: reassigning a load
later does not move the credit.

## References
`src/routes/staff_pay_api.py`, `src/services/staff_pay.py`,
migration `0028_staff_pay.py`, `tests/test_staff_pay.py`,
`operator-dashboard/src/components/StaffPayroll.tsx`.
