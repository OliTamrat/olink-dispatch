#!/usr/bin/env bash
# Pre-onboarding preflight — sandbox-verifiable readiness checks for the API.
# Runs offline (dummy DB env); DB-backed tests self-skip. Does NOT verify prod
# deploy/migration/mobile-build — those need cloud access (see summary).
#
# Usage:  cd api && bash ../scripts/preflight.sh
set -uo pipefail

export DATABASE_URL="postgresql+asyncpg://x:x@localhost:5432/x"
export DATABASE_DIRECT_URL="postgresql://x:x@localhost:5432/x"
export SUPABASE_URL="https://example.supabase.co"
export SUPABASE_SERVICE_ROLE_KEY="dummy"

pass=0; fail=0; skip=0
ok(){   echo "  ✅ $1"; pass=$((pass+1)); }
no(){   echo "  ❌ $1"; fail=$((fail+1)); }
warn(){ echo "  ⚠️  $1"; skip=$((skip+1)); }

echo "════════ Olink Dispatch — Pre-Onboarding Preflight ════════"

echo "── 1. API boots (imports cleanly) ──"
if uv run python -c "import src.main" 2>/tmp/imp.err; then ok "src.main imports — app boots"; else no "import failed:"; sed 's/^/       /' /tmp/imp.err | tail -6; fi

echo "── 2. Backend test suite ──"
out=$(uv run pytest -q 2>&1); echo "$out" | tail -1 | sed 's/^/       /'
echo "$out" | tail -1 | grep -qE "[0-9]+ passed" && ! echo "$out" | tail -1 | grep -q "failed" && ok "pytest green" || no "pytest not green"

echo "── 3. Migrations = exactly ONE head (upgrade head must be unambiguous) ──"
heads=$(uv run alembic heads 2>/dev/null | grep -c "(head)")
if [ "$heads" = "1" ]; then ok "single migration head ($heads)"; else no "multi/zero heads ($heads) — 'alembic upgrade head' is ambiguous"; uv run alembic heads 2>/dev/null | sed 's/^/       /'; fi

echo "── 4. Migration history is loadable (no broken down_revision links) ──"
if uv run alembic history >/dev/null 2>/tmp/hist.err; then ok "alembic history parses"; else no "history broken:"; sed 's/^/       /' /tmp/hist.err | tail -4; fi

echo "── 5. Multi-tenancy isolation test (carrier_id) ──"
if echo "$out" | grep -qiE "multitenan.*passed"; then ok "multitenancy test passed"; \
elif echo "$out" | grep -qiE "skip"; then warn "multitenancy test SKIPPED (needs TEST_DATABASE_URL) — run against a real PG before go-live"; \
else warn "multitenancy result unclear — verify manually"; fi

echo "── 6. Secrets hygiene ──"
if git ls-files | grep -qE "(^|/)\.env$"; then no ".env is committed!"; else ok "no committed .env"; fi
git ls-files | grep -qE "\.env\.example$" && ok ".env.example present" || warn "no .env.example"

echo "── 7. Lint / types (informational — non-blocking) ──"
rc=$(uv run ruff check . 2>/dev/null | grep -cE "^\s*[0-9]+ |error"); echo "       ruff findings present (pre-existing debt) — informational"
uv run mypy --strict src >/dev/null 2>&1 && ok "mypy --strict clean" || warn "mypy --strict has findings (informational)"

echo "════════ SUMMARY ════════"
echo "  PASS=$pass  FAIL=$fail  WARN/SKIP=$skip"
echo ""
echo "  ⛔ NOT checked here (need cloud access — verify before onboarding):"
echo "     • API deployed to Cloud Run with latest code"
echo "     • Migrations applied to PROD DB (alembic upgrade head against prod)"
echo "     • E2E email test against deployed stack (broker email → draft → approval)"
echo "     • Mobile apps built (EAS) + dashboard live on Vercel"
[ "$fail" = "0" ] && echo "  → Sandbox checks GREEN." || echo "  → $fail sandbox check(s) FAILED — fix before onboarding."
