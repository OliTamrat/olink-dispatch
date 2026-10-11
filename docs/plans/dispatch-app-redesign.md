# Dispatch app redesign (Olink Dispatch) — build plan

Owner: dispatch-app agent (main session) · Reviewer: Oli · Rules: ADR-0017,
ADR-0020, CLAUDE.md. Approved mockup: claude.ai artifact "Olink Dispatch
mobile redesign" (6 screens, 2026-10-11). Sibling plan:
`driver-app-redesign.md`.

## Tabs
**Map · Inbox · Loads · Fleet · Business** (Approvals merges into Inbox).

## Screens
1. **Map (home)** — full-bleed map of drivers (pins coloured by state),
   floating chips "N to approve · N on GPS · N late", sheet whose peek is the
   single most urgent item (plain summary + "Review & send"). Empty fleet →
   sheet opens to half by default.
2. **Inbox** — "Needs you · N" / "All mail · N". Cards: type · flag · title
   (human summary) · sender · age. Swipe right approve, left reject. Noise
   (newsletters, notices) folds into one quiet line.
3. **Approval** — question as title, flags as one-sentence callouts, full
   draft at 17 pt, original email behind a link, Approve & send / Edit /
   Reject pinned at the bottom.
4. **Loads** — Today · Week · Month; **Olink brief** (2 sentences + 3
   coloured points + sources); gross / $ per mile / loads with deltas; lanes
   ranked by $/mile; Market (offers in inbox, diesel, spot rates = Connect);
   "Ask about your loads"; list grouped Needs a driver (with suggested
   driver) · On the road · Delivered.
5. **Business** — summary card, "Payroll is ready" prompt, Money (Payroll,
   IFTA), Insights (Analytics), Company (Settings, Team, Billing).
6. **Payroll** — Drivers / Office staff, week stepper, one total, a row per
   driver, Finalize & send.

## Backend work
- `summary` (one human sentence) and `flags[]` on approval items, built from
  extracted fields — no new model call where fields suffice.
- Relevance: newsletters/notices never `escalated`.
- `GET /operator/brief?period=today|week|month` → facts computed in SQL, the
  model writes text around them; cached per carrier per period; grounding
  test (ADR-0020).
- `GET /operator/loads/summary?period=` (gross, $/mi, loads, deltas, lanes).
- Diesel: EIA weekly series, cached daily.
- Ask: read-only tool-calling over the carrier's own data (phase 3).

## Build order
1. Tokens/type scale, tab bar, Map home, Inbox + Approval (UI on existing
   endpoints).
2. Loads layout + Business + Payroll restyle.
3. Approval `summary`/`flags` + relevance fix.
4. Brief + loads summary + diesel.
5. Ask about your loads.

Each step: PR with EN + ES screenshots at 390×844; `tsc`, pytest, ruff,
mypy clean.
