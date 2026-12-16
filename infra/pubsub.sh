#!/bin/bash
# Set up Gmail Pub/Sub push notifications.
# Run once after Cloud Run is deployed.
#
# Prerequisites:
#   gcloud auth login
#   gcloud config set project YOUR_PROJECT_ID
#   Gmail service account needs roles/pubsub.publisher on the topic

set -euo pipefail

PROJECT_ID="${GOOGLE_PROJECT_ID:?Set GOOGLE_PROJECT_ID}"
TOPIC_NAME="gmail-push"
SUBSCRIPTION_NAME="gmail-push-sub"
CLOUD_RUN_URL="${CLOUD_RUN_URL:?Set CLOUD_RUN_URL (e.g. https://olink-dispatch-api-xxx-ue.a.run.app)}"

echo "Creating Pub/Sub topic: $TOPIC_NAME"
gcloud pubsub topics create "$TOPIC_NAME" \
  --project="$PROJECT_ID" || echo "Topic already exists — skipping"

echo "Granting Gmail publish rights..."
gcloud pubsub topics add-iam-policy-binding "$TOPIC_NAME" \
  --project="$PROJECT_ID" \
  --member="serviceAccount:gmail-api-push@system.gserviceaccount.com" \
  --role="roles/pubsub.publisher"

echo "Creating push subscription → Cloud Run webhook..."
gcloud pubsub subscriptions create "$SUBSCRIPTION_NAME" \
  --project="$PROJECT_ID" \
  --topic="$TOPIC_NAME" \
  --push-endpoint="${CLOUD_RUN_URL}/webhooks/gmail" \
  --ack-deadline=30 \
  --push-auth-service-account="olink-dispatch-sa@${PROJECT_ID}.iam.gserviceaccount.com" \
  || echo "Subscription already exists — skipping"

echo ""
echo "Done. Set GMAIL_PUBSUB_TOPIC=projects/${PROJECT_ID}/topics/${TOPIC_NAME} in Secret Manager."
echo "Then sign in to the dashboard as the owner and press Settings > Connections > Connect Gmail."
echo ""
echo "IMPORTANT: Gmail watch expires every 7 days."
echo "Set up a Cloud Scheduler job to POST to /operator/gmail/renew-watch daily."
