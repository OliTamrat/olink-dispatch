# 0013 — Settlements are never model-generated

**Status:** accepted · 2026-09-05

## Context

`GET /operator/settlements/suggest` built gross pay from real loads, then asked
Gemini for the deduction lines. A live call against the demo carrier returned:

> Occupational Accident Insurance $40 · Physical Damage Insurance $150 ·
> Trailer Rental $300 · Maintenance Escrow $150 · IFTA/Road Use Tax $75 ·
> Plate & Permit Fees $30 · Drug Testing Consortium $7 · Logbook $35

None of it came from carrier data. They are plausible-sounding numbers a
language model produced. A dispatcher accepting the suggestion would have
underpaid that driver by $787 on figures nobody entered. The model even invented
an IFTA line while real IFTA data exists in the database.

Two more figures were wrong in the same way:

- **Fuel** was guessed — `load_count * 500` in the fallback, or whatever the
  model returned — while `fuel_transactions` held the driver's actual fleet-card
  spend. Separately, both the driver's fuel-save endpoint and the operator's
  fuel lookup were returning 500, so real fuel could not reach a settlement at
  all even if it had been read.
- **The dispatch fee** was hardcoded at 9%. `drivers.commission_rate` has existed
  since migration 0014 and already held 7.00 / 8.00 / 10.00 for real drivers. The
  hardcoded rate silently overrode every one of them.

This contradicts [ADR 0001](0001-tool-output-is-truth.md). A settlement is the
sharpest case of it: the output is money paid to a person.

## Decision

**Nothing on a settlement is generated. Every figure is read from carrier data.**

1. **Dispatch fee is per driver.** It comes from `drivers.commission_rate` —
   rates differ by seniority and experience. There is no house default: with no
   rate on file, **no fee is charged** and a warning is returned. Falling back to
   a default would silently apply one driver's rate to another.
2. **Fuel is actual.** Summed from `fuel_transactions` for the period, restricted
   to `fleet_card = true` — money the carrier fronted. Fuel a driver bought on
   their own card is never deducted; it was not the carrier's money to recover.
3. **Expenses are configured, not guessed.** New `recurring_deductions` table
   (migration 0026), managed through `/operator/recurring-deductions`. A row with
   `driver_id` NULL applies to every driver; a driver-specific row overrides the
   carrier-wide row sharing its label. When none are configured, the settlement
   says so rather than inventing any.
4. **The model is no longer called.** The Gemini call is gone from the endpoint.

**Order is fixed:** dispatch fee off gross first, then fuel, then expenses. What
remains is net. This is the operator's stated rule and the waterfall the payroll
PDF prints.

The arithmetic lives in `src/services/settlement.py` as pure functions so it is
unit-testable without a database — `tests/test_settlement.py` asserts the order,
the per-driver rate, the refusal to invent a fee, and that fuel is never counted
twice.

## Consequences

- Carriers must configure their recurring deductions once before settlements
  include them. The response carries `warnings` so the UI can prompt for this
  instead of failing silently.
- Drivers with no `commission_rate` get no dispatch fee. This is intentional and
  visible; the alternative is charging them an arbitrary number.
- Settlements are reproducible. The same period now yields the same figures every
  time, which model-generated lines never did.
- The operator dashboard and Dispatch app need a screen to manage recurring
  deductions. The API is in place; the UI is not yet built.

## Alternatives rejected

- **Keep the model, tell it to be accurate.** Prompting cannot make a model know
  a carrier's trailer rent. Any number it returns is a guess wearing a label.
- **Default the dispatch fee to 9% when unset.** Quietly charges a driver a rate
  they never agreed to. A visible warning is safer than a plausible wrong number.
- **Seed default deductions per carrier.** Same failure in a different place: the
  amounts would still be ours, not theirs.
