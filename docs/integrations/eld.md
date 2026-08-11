# ELD / driver location

**Current source of truth for location: the driver app's phone GPS,
Uber-style (ADR-0005).** This is the intended launch behaviour, not a
stopgap apology.

- **Ezlogz**: only an API key exists; the developer confirmed there is no
  X-Client-Key / whitelist path, so live-ELD GPS via Ezlogz is deferred.
  Not a launch blocker.
- **Phase D**: Motive + Samsara integration (covers 70%+ of small
  carriers) — when one is onboarded, ELD GPS becomes an additional source,
  not a replacement for the app.
