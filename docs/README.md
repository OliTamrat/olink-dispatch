# The knowledge base — OKM Phase 1

This tree is the durable knowledge for Olink Dispatch, following the OKM
taxonomy proven in olink-bank-assist and aggregated by the
`OliTamrat/olink-knowledge` portal. The founding principle (ADR-0013 in
bank-assist): **knowledge you can rely on is knowledge something checks** —
`api/tests/test_docs_truth.py` grades the checkable claims here against the
code.

Three rules keep this tree true:

1. **One source per fact.** Pages link to the code that owns a value
   (`src/services/plans.py` owns prices; `src/agents/classifier.py` owns the
   auto-reply allowlist) rather than repeating it. Where prose must state a
   checkable fact, a test holds it.
2. **Decisions are append-only.** `decisions/` holds ADRs — dated, numbered,
   superseded but never edited — so the record shows what we believed and
   when.
3. **CLAUDE.md remains the agent briefing** — current phase, gotchas,
   operational quick-reference. Durable knowledge graduates here; CLAUDE.md
   points rather than duplicates.

## Map

| Where | What |
|---|---|
| `overview.md` | What the product is, the pilot, the safety rules |
| `architecture.md` | Stack, agents, data flow, the mobile apps |
| `runbooks/` | Deploy, Gmail watch renewal, billing go-live, carrier onboarding |
| `integrations/` | One page per external service, centred on what fails silently |
| `decisions/` | ADRs — the *why*, with references |
| `MARKET_ANALYSIS.md`, `LOAD_FINDER_ARCHITECTURE.md`, `MOBILE_APP_ARCHITECTURE.md`, `MOBILE_ENHANCEMENT_PLAN.md`, `APP_STORE_SUBMISSION_GUIDE.md`, strategic roadmap | Pre-OKM strategy documents, kept in place |
