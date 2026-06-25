# Deploy & Test Runbook

How the three surfaces ship, what's automated, and the exact commands to do it
by hand. **`⚠️` marks the credentialed steps only a human with the accounts can run.**

## The model: three surfaces, one backend

| Surface | Hosting | Deploys how |
|---|---|---|
| Operator dashboard (web) | Vercel | **Auto** on every push (preview per branch) |
| API (FastAPI) | Cloud Run `us-east1` | `gcloud` build + deploy (CI or manual) |
| Driver + Dispatch apps | Expo / EAS cloud | `eas build` (manual — consumes credits) |

All of them talk to the **same** Cloud Run API + Supabase DB, so a change is
"live" once the API is deployed and the migration is applied.

> **Order always matters:** migrate the DB **before** deploying API code that
> reads new columns, or the new code 500s on the missing column.

---

## Option A — Automated (GitHub Actions)

Three workflows in `.github/workflows/`:

| Workflow | Trigger | Does |
|---|---|---|
| `ci.yml` | every PR / push to main | backend `pytest` (blocking) + `ruff`/`mypy` (informational) + mobile & web `tsc` |
| `deploy-api.yml` | push to `main` (api changes) **or** manual | `alembic upgrade head` → Cloud Build → Cloud Run deploy |
| `eas-build.yml` | **manual only** | EAS build, pick app / platform / profile |

### ⚠️ One-time setup (you — needs your accounts)

**1. GitHub repo secrets** (Settings → Secrets and variables → Actions):

| Secret | What it is | Where to get it |
|---|---|---|
| `GCP_SA_KEY` | JSON key of a **deployer** service account | GCP IAM → create SA → grant `run.admin`, `iam.serviceAccountUser`, `cloudbuild.builds.editor`, `storage.admin` → create JSON key |
| `DATABASE_DIRECT_URL` | Supabase **direct** (port **5432**) URL | Supabase → Settings → Database → Connection string → URI (the 5432 one, not 6543) |
| `EXPO_TOKEN` | Expo access token | expo.dev → Account → Access Tokens |

**2. EAS project link** (needed before any EAS build, CI or local):
```powershell
cd C:\path\to\olink-dispatch\mobile\apps\dispatch
eas init            # writes extra.eas.projectId into app.json
cd ..\driver
eas init
git add app.json    # (in each app) and commit — CI needs the projectId
```

Once secrets + projectIds exist: pushing to `main` deploys the API automatically,
and you trigger mobile builds from the **Actions tab → EAS Build → Run workflow**.

---

## Option B — Manual (PowerShell)

### 0. Get the branch
```powershell
cd C:\path\to\olink-dispatch
git fetch origin claude/olink-dispatch-status-tue00b
git checkout claude/olink-dispatch-status-tue00b
git pull origin claude/olink-dispatch-status-tue00b
```

### ⚠️ 1. Migrate the DB FIRST (direct 5432 connection)
```powershell
cd C:\path\to\olink-dispatch\api
uv run alembic current        # where prod is now
uv run alembic upgrade head   # applies device_tokens (0011) + receipt_path (0012)
uv run alembic current        # confirm → 0012_fuel_receipt_path
```
If `DATABASE_DIRECT_URL` isn't already in `api\.env`:
```powershell
$env:DATABASE_DIRECT_URL = "postgresql://postgres:<PASSWORD>@db.<project-ref>.supabase.co:5432/postgres"
uv run alembic upgrade head
```

### ⚠️ 2. Build + deploy the API (no local Docker needed)
```powershell
cd C:\path\to\olink-dispatch\api
gcloud builds submit --tag gcr.io/olink-dispatch/olink-dispatch-api:latest --project olink-dispatch

gcloud run deploy olink-dispatch-api `
  --image gcr.io/olink-dispatch/olink-dispatch-api:latest `
  --region us-east1 `
  --port 8000 `
  --min-instances 1 `
  --service-account olink-dispatch-api@olink-dispatch.iam.gserviceaccount.com `
  --project olink-dispatch `
  --quiet
```
Smoke-check (expect `401` = endpoint exists & needs auth; `404` = old revision):
```powershell
curl.exe -s -o NUL -w "%{http_code}`n" "https://olink-dispatch-api-77787515848.us-east1.run.app/operator/activity"
```

### ⚠️ 3. EAS builds (Android APK for quick device testing)
```powershell
npm install -g eas-cli   # one-time
eas login                # one-time

cd C:\path\to\olink-dispatch\mobile\apps\dispatch
eas build --profile preview --platform android

cd ..\driver
eas build --profile preview --platform android
```
EAS prints an install URL + QR. iOS `preview` is non-simulator → needs the Apple
Developer account (pending), so use `--platform android` until that's set up.
The apps hardcode the Cloud Run URL, so they hit the new endpoints automatically
once Step 2 deploys — no app-side env to set.

### 4. Verify
- **Web:** open the Vercel preview → dashboard **Recent Activity** populates once the API is live. Approve/counter something to generate audit events.
- **Mobile:** install the APK → log in → Command feed populates; fuel-receipt photos now persist (Step 1's column).

---

## Gotchas
- **Migrate before deploy** (Step 1 before Step 2). Always.
- **Direct vs pooler:** migrations need port **5432** (`DATABASE_DIRECT_URL`); the pooler (6543) rejects DDL.
- **Migration chain:** `0009 → 0011 → 0012` — `0010` is intentionally reserved/uncommitted, so the chain skips it.
- **EAS monorepo:** apps live in an npm-workspaces monorepo; EAS installs in the cloud, but if `@olink/ui`/`@olink/shared` fail to resolve, that's the monorepo/metro config.
- **CI ruff/mypy are informational** for now — `api/` carries ~56 pre-existing ruff + 4 mypy issues. Clear those, then flip the two `continue-on-error: true` lines in `ci.yml` to make them blocking.
