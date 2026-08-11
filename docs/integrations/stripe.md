# Stripe

httpx REST, no SDK. Checkout is a server-side redirect; the publishable
key is unused. Only `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` matter.

## The two-credential trap (this exact mistake has burned us — twice,
counting the sibling gada-global-5k repo)

`STRIPE_SECRET_KEY` (`sk_…`) authenticates **us calling Stripe** (creating
Checkout sessions). `STRIPE_WEBHOOK_SECRET` (`whsec_…`) verifies **Stripe
calling us**. Checkout working proves only the first. Mixing them up
produces a successful payment with no subscription applied and no error
anywhere the customer can see.

## Test and live are parallel worlds

Separate API keys, separate webhook endpoints, **separate signing
secrets**. A live `whsec_` will not verify a test event: signature
verification throws, the route 400s, the payment succeeds, nothing is
recorded. Going live means a *second* webhook endpoint in live mode and
swapping the secret — not just the API key.

## Idempotency (ADR-0010)

Webhook event ids are claimed in `stripe_events` **before side effects**,
inside the transaction — redeliveries and races cannot double-extend a
subscription. Do not move the claim outside the transaction.

## Authority (ADR-0007)

The webhook syncs the real `current_period_end`, interval and paid tier
from the Stripe subscription — Stripe is the source of truth for tier.
There is no operator-facing free renew path, deliberately.
