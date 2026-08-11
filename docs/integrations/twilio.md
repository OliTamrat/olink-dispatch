# Twilio (SMS)

Driver check-in and inbound SMS parsing (EN + ES).

- **Inbound webhooks are form-encoded, not JSON** — `request.form()` in
  FastAPI. A JSON parse of a Twilio POST fails on every message.
- Outbound: driver invites (`driver.olinkgo.us` link) and check-call
  nudges.
- SMS compliance handling lives in `src/services/sms_compliance.py`.
