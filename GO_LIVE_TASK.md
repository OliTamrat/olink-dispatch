# GO-LIVE TASK — Deploy + verify the 3 pre-onboarding gates

**For: a terminal agent (or human) with `gcloud` + prod DB access.**
The build sandbox cannot run this (no `gcloud`, no prod network, no DB). Run from a machine with creds.

**Objective:** deploy latest `main` to prod, migrate the DB, and verify the 3
gates that must pass before onboarding a carrier:
1. Deploy live + migration applied
2. E2E email pipeline (broker email → AI classify/draft → approval queue)
3. Multi-tenancy isolation (carrier_id) against a real Postgres

Related tooling in this repo: `scripts/preflight.sh` (sandbox checks — already
green) and `scripts/postdeploy_smoke.sh` (the 3 gates — run in Step 2 below).

---

## Preconditions (verify first; stop if any is missing)
- On latest `main`: `git checkout main && git pull`
- `gcloud` authenticated to project `olink-dispatch`: `gcloud config get-value project`
- `DATABASE_DIRECT_URL` = the **session-pooler** URL (port **5432**, `…pooler.supabase.com`) — NOT the 6543 transaction pooler, NOT the IPv6 `db.<ref>` direct host.

## Step 1 — Migrate FIRST, then deploy (order matters — new code reads new columns)
```bash
cd api
# 1a. migrate prod
DATABASE_DIRECT_URL="<session-pooler-5432-url>" uv run alembic upgrade head
DATABASE_DIRECT_URL="<session-pooler-5432-url>" uv run alembic current   # expect latest 00xx head
# 1b. deploy (source deploy, port 8000, keep runtime service account)
gcloud run deploy olink-dispatch-api --source . \
  --region us-east1 --port 8000 --min-instances 1 \
  --service-account olink-dispatch-api@olink-dispatch.iam.gserviceaccount.com \
  --project olink-dispatch --quiet
```
Alternative (if repo secrets `GCP_SA_KEY` + `DATABASE_DIRECT_URL` are set):
`gh workflow run deploy-api.yml --ref main` then `gh run watch` — CI does 1a+1b.

## Step 2 — Verify the 3 gates
> ⚠️ **SAFETY — `TEST_DATABASE_URL` MUST be a throwaway/empty database.**
> The multi-tenancy test creates **and DROPS ALL TABLES** on whatever DB it points at
> (conftest `create_all`/`drop_all`). **NEVER point it at prod** — it would wipe prod.
> Use a scratch Postgres (local Docker or a separate Supabase project).

```bash
cd <repo-root>
export API_URL="https://olink-dispatch-api-77787515848.us-east1.run.app"
export OP_EMAIL="nehmtrucking@gmail.com"
export OP_PASSWORD="<operator password>"
export TEST_DATABASE_URL="postgresql+asyncpg://<THROWAWAY-db>/olink_test"   # NOT prod
bash scripts/postdeploy_smoke.sh
```

## Report back (paste verbatim)
1. `alembic current` output (confirms migration head reached)
2. Cloud Run deploy result line (new revision URL)
3. Full `postdeploy_smoke.sh` summary (`PASS=… FAIL=…` + each gate)

## If a gate is RED
- **Gate 1** endpoint `404` → old revision still serving; deploy didn't land — re-check the deploy step / revision.
- **Gate 2** login fails → wrong `OP_EMAIL/OP_PASSWORD`; empty classification → pipeline regression — capture the `simulate-email` response body.
- **Gate 3** fails → carrier_id isolation broken — **DO NOT ONBOARD**; paste the pytest failure.
- Never force-onboard on a red gate. Report specifics and stop.

## Definition of done
`alembic current` at latest head + Cloud Run on a new revision + `postdeploy_smoke.sh`
prints `FAIL=0`. → The 3 gates pass against the live stack → clear to onboard Nehm on the dashboard.
