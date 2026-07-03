#!/usr/bin/env bash
# Post-deploy smoke — the 3 pre-onboarding gates against the DEPLOYED stack.
# Run this AFTER the API is deployed + migrated. It needs creds this sandbox
# doesn't have, so it's meant to be run from your machine / the terminal agent.
#
#   export API_URL="https://olink-dispatch-api-77787515848.us-east1.run.app"
#   export OP_EMAIL="nehmtrucking@gmail.com"  OP_PASSWORD="..."      # gate 2
#   export TEST_DATABASE_URL="postgresql+asyncpg://.../olink_test"    # gate 3 (THROWAWAY db)
#   bash scripts/postdeploy_smoke.sh
set -uo pipefail
API_URL="${API_URL:-https://olink-dispatch-api-77787515848.us-east1.run.app}"
pass=0; fail=0
ok(){ echo "  ✅ $1"; pass=$((pass+1)); }
no(){ echo "  ❌ $1"; fail=$((fail+1)); }

echo "════ Post-Deploy Smoke — $API_URL ════"

# ── GATE 1: deploy live + latest code present ────────────────────────────────
echo "── 1. Deploy live + latest code (migration applied) ──"
code=$(curl -sS -o /dev/null -w "%{http_code}" --max-time 15 "$API_URL/health" 2>/dev/null || echo ERR)
[ "$code" = "200" ] && ok "/health 200" || no "/health = $code"
# Endpoints introduced in this release. 401 = exists & needs auth (good); 404 = OLD revision (deploy/migrate didn't land).
for ep in /operator/activity /driver/fuel-entries /operator/eld/providers; do
  c=$(curl -sS -o /dev/null -w "%{http_code}" --max-time 15 "$API_URL$ep" 2>/dev/null || echo ERR)
  { [ "$c" = "401" ] || [ "$c" = "200" ]; } && ok "$ep present ($c)" || no "$ep -> $c  (old revision, or DB not migrated)"
done

# ── GATE 2: E2E email loop (broker email → AI classify/draft → approval queue) ─
echo "── 2. E2E email pipeline ──"
if [ -n "${OP_EMAIL:-}" ] && [ -n "${OP_PASSWORD:-}" ]; then
  TOKEN=$(curl -sS --max-time 20 -X POST "$API_URL/auth/token" \
    -H "Content-Type: application/x-www-form-urlencoded" \
    --data-urlencode "username=$OP_EMAIL" --data-urlencode "password=$OP_PASSWORD" 2>/dev/null \
    | python3 -c "import sys,json;print(json.load(sys.stdin).get('access_token',''))" 2>/dev/null)
  if [ -z "$TOKEN" ]; then
    no "operator login failed (check OP_EMAIL / OP_PASSWORD)"
  else
    ok "operator login"
    resp=$(curl -sS --max-time 45 -X POST "$API_URL/operator/simulate-email" \
      -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
      -d '{"from_email":"broker@smoketest.example","subject":"Load available Chicago to Dallas","body":"Dry van load Chicago IL to Dallas TX, ~1000 miles, $2200 flat. Can you cover it this week?"}' 2>/dev/null)
    echo "     simulate-email → $resp"
    echo "$resp" | grep -q '"intent"' && ok "email classified + pipeline ran" || no "no classification returned — pipeline broken"
    echo "$resp" | grep -qE '"queued"[: ]*true' && ok "load offer queued for approval" || echo "     (note: not queued — fine if intent wasn't a load offer)"
  fi
else
  no "SKIPPED — set OP_EMAIL + OP_PASSWORD to run the E2E email test"
fi

# ── GATE 3: multi-tenancy isolation against real Postgres ────────────────────
echo "── 3. Multi-tenancy isolation (carrier_id) against real Postgres ──"
if [ -n "${TEST_DATABASE_URL:-}" ]; then
  ( cd "$(dirname "$0")/../api" && TEST_DATABASE_URL="$TEST_DATABASE_URL" uv run pytest tests/test_multitenancy.py -q ) \
    && ok "multitenancy test PASSED against real PG" || no "multitenancy test FAILED — carrier data could leak"
else
  no "SKIPPED — set TEST_DATABASE_URL (a throwaway PG) to run the isolation test"
fi

echo "════ SUMMARY: PASS=$pass  FAIL=$fail ════"
if [ "$fail" = "0" ]; then echo "→ GREEN — the 3 onboarding gates pass against the deployed stack. Clear to onboard."; \
else echo "→ $fail gate(s) RED — do NOT onboard until resolved."; fi
