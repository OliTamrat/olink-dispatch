# ADR-0011 — Expo SDK 56 pin: never downgrade

**Status:** accepted · **Date:** 2026 (mobile build, commit b4b6991)

## Context
The mobile scaffold was originally pinned to Expo ~53. The upgrade to
SDK 56 (react 19.x / react-native 0.85.x) is what made the builds work;
an agent "helpfully" restoring the older pin breaks both apps.

## Decision
Both apps build on Expo SDK 56. Never downgrade. New native deps go in via
`npx expo install` so versions stay aligned to the SDK.

## Consequences
Commit `b4b6991` is the source of truth for the dependency set. The
CLAUDE.md warning exists because this regression is attractive to
automated tooling reading the stale scaffold.

## References
CLAUDE.md Phase B ("SDK PIN — DO NOT DOWNGRADE").
