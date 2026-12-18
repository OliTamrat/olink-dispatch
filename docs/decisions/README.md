# Architecture Decision Records

The *why* behind Olink Dispatch's load-bearing choices, distilled so it
survives sessions and PR bodies. Append-only: reversed decisions get a new
ADR naming what they supersede.

| # | Decision |
|---|---|
| 0001 | Tool output is truth — agents never invent data |
| 0002 | Auto-reply allowlist — three intents, everything else queues |
| 0003 | No rate commitments — LoadAgent never accepts a dollar figure |
| 0004 | Multi-tenancy by carrier_id, asserted by a test |
| 0005 | Phone GPS is the location source, not ELD |
| 0006 | Products never share repos |
| 0007 | Register always creates trial; Stripe is the tier authority |
| 0008 | Billing enforcement is opt-in per carrier |
| 0009 | Driver routes are never billing-gated |
| 0010 | Stripe webhook idempotency is claim-first |
| 0011 | Expo SDK 56 pin — never downgrade |
| 0012 | Design tokens are the single source of colour |
| 0013 | Settlements are never model-generated |
| 0014 | Office staff roles are enforced centrally, from the database |
| 0015 | Office staff pay is recorded in Olink, not run through it |
| 0016 | One pay statement template everywhere; tax IDs stored as last four only |
| 0017 | "Blue Hour" brand direction for the apps |
| 0018 | 7-day free trial: reminder 2 days out, locked when it ends |
| 0019 | Web dashboard in English and Spanish, checked in CI |
| 0020 | The mobile apps are built for the phone, not copied from the dashboard |
| 0021 | Driver location history is deleted after 90 days |
| 0022 | Each carrier can add its own logo and brand colour |
