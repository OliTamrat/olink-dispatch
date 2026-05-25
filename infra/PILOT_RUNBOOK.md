# Olink Dispatch — Pilot Runbook

> Run these commands **once** to complete the production setup before Nehim Trucking pilot.
> All gcloud commands assume: `gcloud config set project olink-dispatch`

---

## STEP 0 — Prerequisites

```bash
gcloud config set project olink-dispatch
gcloud config set run/region us-east1

export PROJECT_ID=olink-dispatch
export CLOUD_RUN_URL=https://olink-dispatch-api-77787515848.us-east1.run.app
export SA=olink-dispatch-api@olink-dispatch.iam.gserviceaccount.com
```

---

## STEP 1 — Push all secrets to Secret Manager

Run each command. If a secret already exists, the command updates it.

```bash
# Database
echo -n "postgresql://postgres.gbjbfpgktxiubjbcsyul:Ncr\$uck\$@2026\!@aws-1-us-east-1.pooler.supabase.com:6543/postgres" \
  | gcloud secrets create olink-dispatch-database-url --data-file=- 2>/dev/null \
  || echo -n "postgresql://postgres.gbjbfpgktxiubjbcsyul:Ncr\$uck\$@2026\!@aws-1-us-east-1.pooler.supabase.com:6543/postgres" \
  | gcloud secrets versions add olink-dispatch-database-url --data-file=-

echo -n "postgresql://postgres:Ncr\$uck\$@2026\!@db.gbjbfpgktxiubjbcsyul.supabase.co:5432/postgres" \
  | gcloud secrets create olink-dispatch-database-direct-url --data-file=- 2>/dev/null \
  || echo -n "postgresql://postgres:Ncr\$uck\$@2026\!@db.gbjbfpgktxiubjbcsyul.supabase.co:5432/postgres" \
  | gcloud secrets versions add olink-dispatch-database-direct-url --data-file=-

# Google / Gemini
echo -n "AQ.Ab8RN6K2mGAAmSOZSQ7vqUwJyYFsqWr7zEU5JPFbjwweTljsdg" \
  | gcloud secrets create olink-dispatch-gemini-api-key --data-file=- 2>/dev/null \
  || echo -n "AQ.Ab8RN6K2mGAAmSOZSQ7vqUwJyYFsqWr7zEU5JPFbjwweTljsdg" \
  | gcloud secrets versions add olink-dispatch-gemini-api-key --data-file=-

echo -n "AIzaSyCj9nQyvSbFjpIwib64Rui1bFjvLEW_z5Q" \
  | gcloud secrets create olink-dispatch-maps-api-key --data-file=- 2>/dev/null \
  || echo -n "AIzaSyCj9nQyvSbFjpIwib64Rui1bFjvLEW_z5Q" \
  | gcloud secrets versions add olink-dispatch-maps-api-key --data-file=-

# Gmail OAuth
echo -n "77787515848-nh93unntjppbq2m1gsmkhvkr0ki4fpq7.apps.googleusercontent.com" \
  | gcloud secrets create olink-dispatch-gmail-client-id --data-file=- 2>/dev/null \
  || echo -n "77787515848-nh93unntjppbq2m1gsmkhvkr0ki4fpq7.apps.googleusercontent.com" \
  | gcloud secrets versions add olink-dispatch-gmail-client-id --data-file=-

echo -n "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" \
  | gcloud secrets create olink-dispatch-gmail-client-secret --data-file=- 2>/dev/null \
  || echo -n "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" \
  | gcloud secrets versions add olink-dispatch-gmail-client-secret --data-file=-

# JWT
echo -n "rml1bDcUB_5FVqPr0LsnznCZeh3eQvNdaU4vBcTGkhhUsTixEUvnlpvJairHocm7" \
  | gcloud secrets create olink-dispatch-jwt-secret --data-file=- 2>/dev/null \
  || echo -n "rml1bDcUB_5FVqPr0LsnznCZeh3eQvNdaU4vBcTGkhhUsTixEUvnlpvJairHocm7" \
  | gcloud secrets versions add olink-dispatch-jwt-secret --data-file=-

# Cron secret (for watch renewal)
echo -n "mXBfhkZ-bFOG6bu7-DxpARwPL-Eg0N0RvOH8Lk9mC7E" \
  | gcloud secrets create olink-dispatch-cron-secret --data-file=- 2>/dev/null \
  || echo -n "mXBfhkZ-bFOG6bu7-DxpARwPL-Eg0N0RvOH8Lk9mC7E" \
  | gcloud secrets versions add olink-dispatch-cron-secret --data-file=-

# Resend (email notifications to operator)
# ⚠ Replace YOUR_RESEND_API_KEY with your key from resend.com
echo -n "YOUR_RESEND_API_KEY" \
  | gcloud secrets create olink-dispatch-resend-api-key --data-file=- 2>/dev/null \
  || echo -n "YOUR_RESEND_API_KEY" \
  | gcloud secrets versions add olink-dispatch-resend-api-key --data-file=-

# Twilio
echo -n "AC7b686a18aaaee21a2ad7bac79a4d2d4b" \
  | gcloud secrets create olink-dispatch-twilio-account-sid --data-file=- 2>/dev/null \
  || echo -n "AC7b686a18aaaee21a2ad7bac79a4d2d4b" \
  | gcloud secrets versions add olink-dispatch-twilio-account-sid --data-file=-

echo -n "a103621827f92b249a11c0f39453ea97" \
  | gcloud secrets create olink-dispatch-twilio-auth-token --data-file=- 2>/dev/null \
  || echo -n "a103621827f92b249a11c0f39453ea97" \
  | gcloud secrets versions add olink-dispatch-twilio-auth-token --data-file=-

echo -n "+18788678086" \
  | gcloud secrets create olink-dispatch-twilio-phone-number --data-file=- 2>/dev/null \
  || echo -n "+18788678086" \
  | gcloud secrets versions add olink-dispatch-twilio-phone-number --data-file=-

echo -n "MG449dcdcf69e8fc6b6294cf882ff014dd" \
  | gcloud secrets create olink-dispatch-twilio-messaging-service-sid --data-file=- 2>/dev/null \
  || echo -n "MG449dcdcf69e8fc6b6294cf882ff014dd" \
  | gcloud secrets versions add olink-dispatch-twilio-messaging-service-sid --data-file=-

# Operator contacts
echo -n "olitamratoli@gmail.com" \
  | gcloud secrets create olink-dispatch-operator-email --data-file=- 2>/dev/null \
  || echo -n "olitamratoli@gmail.com" \
  | gcloud secrets versions add olink-dispatch-operator-email --data-file=-

echo -n "kassaget75@gmail.com" \
  | gcloud secrets create olink-dispatch-operator-notify-cc --data-file=- 2>/dev/null \
  || echo -n "kassaget75@gmail.com" \
  | gcloud secrets versions add olink-dispatch-operator-notify-cc --data-file=-

# Ezlogz ELD
echo -n "UY7UzJAsWp-4uPBzpMa8yQKlX6rUOJ" \
  | gcloud secrets create olink-dispatch-ezlogz-app-key --data-file=- 2>/dev/null \
  || echo -n "UY7UzJAsWp-4uPBzpMa8yQKlX6rUOJ" \
  | gcloud secrets versions add olink-dispatch-ezlogz-app-key --data-file=-

echo -n "59215" \
  | gcloud secrets create olink-dispatch-ezlogz-app-id --data-file=- 2>/dev/null \
  || echo -n "59215" \
  | gcloud secrets versions add olink-dispatch-ezlogz-app-id --data-file=-

# Supabase
echo -n "https://gbjbfpgktxiubjbcsyul.supabase.co" \
  | gcloud secrets create olink-dispatch-supabase-url --data-file=- 2>/dev/null \
  || echo -n "https://gbjbfpgktxiubjbcsyul.supabase.co" \
  | gcloud secrets versions add olink-dispatch-supabase-url --data-file=-

echo -n "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImdiamJmcGdrdHhpdWJqYmNzeXVsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzkxMjkwMTcsImV4cCI6MjA5NDcwNTAxN30.242sVrfiwX-sMv3ZWevQLoym1UWwjXnXb6i-W965T5s" \
  | gcloud secrets create olink-dispatch-supabase-anon-key --data-file=- 2>/dev/null \
  || echo -n "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImdiamJmcGdrdHhpdWJqYmNzeXVsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzkxMjkwMTcsImV4cCI6MjA5NDcwNTAxN30.242sVrfiwX-sMv3ZWevQLoym1UWwjXnXb6i-W965T5s" \
  | gcloud secrets versions add olink-dispatch-supabase-anon-key --data-file=-

echo -n "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImdiamJmcGdrdHhpdWJqYmNzeXVsIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc3OTEyOTAxNywiZXhwIjoyMDk0NzA1MDE3fQ.bvg0oAE46qU1Jpo-E-cyG32P1xjLoYH_nifipC9CXXI" \
  | gcloud secrets create olink-dispatch-supabase-service-role-key --data-file=- 2>/dev/null \
  || echo -n "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImdiamJmcGdrdHhpdWJqYmNzeXVsIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc3OTEyOTAxNywiZXhwIjoyMDk0NzA1MDE3fQ.bvg0oAE46qU1Jpo-E-cyG32P1xjLoYH_nifipC9CXXI" \
  | gcloud secrets versions add olink-dispatch-supabase-service-role-key --data-file=-
```

---

## STEP 2 — Grant Cloud Run SA access to all secrets

```bash
for SECRET in \
  olink-dispatch-database-url \
  olink-dispatch-database-direct-url \
  olink-dispatch-gemini-api-key \
  olink-dispatch-maps-api-key \
  olink-dispatch-gmail-client-id \
  olink-dispatch-gmail-client-secret \
  olink-dispatch-jwt-secret \
  olink-dispatch-cron-secret \
  olink-dispatch-resend-api-key \
  olink-dispatch-twilio-account-sid \
  olink-dispatch-twilio-auth-token \
  olink-dispatch-twilio-phone-number \
  olink-dispatch-twilio-messaging-service-sid \
  olink-dispatch-operator-email \
  olink-dispatch-operator-notify-cc \
  olink-dispatch-ezlogz-app-key \
  olink-dispatch-ezlogz-app-id \
  olink-dispatch-supabase-url \
  olink-dispatch-supabase-anon-key \
  olink-dispatch-supabase-service-role-key; do
  gcloud secrets add-iam-policy-binding $SECRET \
    --member="serviceAccount:$SA" \
    --role="roles/secretmanager.secretAccessor"
done
```

---

## STEP 3 — Fix Pub/Sub subscription → Cloud Run

The subscription must push to the Cloud Run URL, not localhost.

```bash
# Delete old subscription if it exists pointing to localhost
gcloud pubsub subscriptions delete gmail-push-sub --project=$PROJECT_ID 2>/dev/null || true

# Recreate pointing to Cloud Run
gcloud pubsub subscriptions create gmail-push-sub \
  --project=$PROJECT_ID \
  --topic=gmail-push \
  --push-endpoint="${CLOUD_RUN_URL}/webhooks/gmail" \
  --ack-deadline=30 \
  --push-auth-service-account="$SA"

echo "✅ Pub/Sub subscription updated → $CLOUD_RUN_URL/webhooks/gmail"
```

---

## STEP 4 — Rebuild + redeploy Cloud Run with all secrets

```bash
cd /path/to/olink-dispatch/api

# Build
docker build -t us-east1-docker.pkg.dev/olink-dispatch/olink-dispatch/api:latest .

# Push
docker push us-east1-docker.pkg.dev/olink-dispatch/olink-dispatch/api:latest

# Deploy with new cloud-run.yaml
gcloud run services replace ../infra/cloud-run.yaml \
  --project=$PROJECT_ID \
  --region=us-east1

echo "✅ Cloud Run redeployed"
```

---

## STEP 5 — Renew Nehim Gmail watch (URGENT — expires 2026-05-27)

Get a JWT first (from the dashboard login), then:

```bash
# Get JWT
TOKEN=$(curl -s -X POST "${CLOUD_RUN_URL}/auth/token" \
  -d "username=olitamratoli@gmail.com&password=<YOUR_OPERATOR_PASSWORD>" \
  -H "Content-Type: application/x-www-form-urlencoded" | jq -r .access_token)

# Renew all watches
curl -s -X POST "${CLOUD_RUN_URL}/gmail/watch/renew-all" \
  -H "X-Cron-Secret: mXBfhkZ-bFOG6bu7-DxpARwPL-Eg0N0RvOH8Lk9mC7E" \
  | jq .

echo "✅ Gmail watch renewed — good for 7 more days"
```

---

## STEP 6 — Set up Cloud Scheduler (auto-renew every 6 days)

```bash
# Create a service account for the scheduler to invoke Cloud Run
gcloud iam service-accounts create olink-scheduler-sa \
  --display-name="Olink Scheduler SA" \
  --project=$PROJECT_ID 2>/dev/null || true

# Grant it Cloud Run invoker
gcloud run services add-iam-policy-binding olink-dispatch-api \
  --region=us-east1 \
  --member="serviceAccount:olink-scheduler-sa@${PROJECT_ID}.iam.gserviceaccount.com" \
  --role="roles/run.invoker"

# Create the cron job (every 6 days at 06:00 UTC)
gcloud scheduler jobs create http olink-gmail-watch-renewal \
  --project=$PROJECT_ID \
  --location=us-east1 \
  --schedule="0 6 */6 * *" \
  --uri="${CLOUD_RUN_URL}/gmail/watch/renew-all" \
  --http-method=POST \
  --headers="X-Cron-Secret=mXBfhkZ-bFOG6bu7-DxpARwPL-Eg0N0RvOH8Lk9mC7E,Content-Type=application/json" \
  --message-body="{}" \
  --oidc-service-account-email="olink-scheduler-sa@${PROJECT_ID}.iam.gserviceaccount.com" \
  --oidc-token-audience="${CLOUD_RUN_URL}"

echo "✅ Cloud Scheduler set — watch auto-renews every 6 days"
```

---

## STEP 7 — End-to-end pipeline test (no real email needed)

```bash
# Test the simulate-email endpoint with a load offer
curl -s -X POST "${CLOUD_RUN_URL}/operator/simulate-email" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "from_email": "test@nfiindustries.com",
    "subject": "Load Available: Rockville MD to Atlanta GA",
    "body": "Hi, We have a load available from Rockville MD to Atlanta GA. Pickup 05/26, delivery 05/27. Rate: $2,800 flat. 42,000 lbs dry goods. Please confirm availability. - NFI Carrier Team"
  }' | jq .

echo ""
echo "Now check /operator/approvals to see the AI-drafted reply:"
curl -s "${CLOUD_RUN_URL}/operator/approvals" \
  -H "Authorization: Bearer $TOKEN" | jq '.[0] | {intent, action_summary, draft_reply}'
```

---

## STEP 8 — Connect Get It Trucking Gmail (after custom domain is live)

```bash
# Open this URL in a browser (must be logged in as olitamratoli@gmail.com)
echo "${CLOUD_RUN_URL}/gmail/auth?carrier_id=<GET_IT_TRUCKING_CARRIER_ID>&email=olitamratoli@gmail.com"

# After OAuth, start the watch:
GET_IT_CARRIER_ID="<paste carrier UUID here>"
curl -s -X POST "${CLOUD_RUN_URL}/gmail/watch/${GET_IT_CARRIER_ID}" \
  -H "Authorization: Bearer $TOKEN" | jq .
```

---

## STEP 9 — Invite drivers to PWA

From the Operator Dashboard → Drivers → open any driver → click **"Invite to Driver App"**.
This sends an SMS via Twilio to the driver's phone with the PWA install link.

Or via API:
```bash
curl -s -X POST "${CLOUD_RUN_URL}/operator/drivers/<DRIVER_UUID>/invite" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{}' | jq .
```

**Nehim drivers to invite:**
| Driver | Phone | Truck |
|--------|-------|-------|
| Mesfin Tebbeno | +1 (717) 330-3104 | 180 |
| Getu Michael | +1 (301) 258-9700 | 1012 |
| Ayele Kassaye | +1 (202) 945-8518 | 1616 |
| Sisay Beyene | +1 (202) 345-1588 | 124 |

---

## STEP 10 — Deploy operator dashboard + driver PWA

```bash
# Operator dashboard
cd operator-dashboard
NEXT_PUBLIC_API_URL=https://olink-dispatch-api-77787515848.us-east1.run.app \
  vercel --prod

# Driver PWA
cd ../driver-pwa
NEXT_PUBLIC_API_URL=https://olink-dispatch-api-77787515848.us-east1.run.app \
  vercel --prod
```

---

## ✅ Pilot Checklist

- [ ] All secrets in Secret Manager (Step 1)
- [ ] Cloud Run SA has secret access (Step 2)
- [ ] Pub/Sub → Cloud Run URL (Step 3)
- [ ] Cloud Run redeployed with full env (Step 4)
- [ ] Nehim watch renewed (Step 5) — **must be done before May 27**
- [ ] Cloud Scheduler cron running (Step 6)
- [ ] End-to-end email test passing (Step 7)
- [ ] All 4 Nehim drivers invited to PWA (Step 9)
- [ ] Dashboard deployed to production Vercel (Step 10)
- [ ] Ayele confirmed email + dashboard access

## ⚠️ Known Blockers

| Item | Blocker | Who |
|------|---------|-----|
| Ezlogz live GPS | IP whitelist — Ayele must call Ezlogz support | Ayele Kassaye |
| Get It Trucking Gmail OAuth | Custom domain needed for production redirect URI | Oli |
| Resend `dispatch@olink.ai` | Domain must be verified in Resend dashboard | Oli |
