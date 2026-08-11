# ADR-0005 — Phone GPS is the location source, not ELD

**Status:** accepted · **Date:** 2026-07

## Context
Ezlogz (the pilot's ELD) exposes only an API key — the developer confirmed
no X-Client-Key/whitelist path exists, so live ELD GPS is not reachable.
Waiting on a different ELD would have made location a launch blocker.

## Decision
The driver app's phone GPS is the location source, Uber-style — the
intended launch behaviour, not a stopgap. Ezlogz live-GPS is deferred;
Motive/Samsara integration (Phase D) will add ELD GPS as a second source.

## Consequences
- Location quality depends on the driver app running — which aligns
  incentives with driver-app adoption, the pilot's actual bottleneck.
- Background GPS + battery behaviour became a mobile-app requirement
  rather than a nice-to-have.

## References
CLAUDE.md "Resolved decisions 2026-07", `docs/integrations/eld.md`.
