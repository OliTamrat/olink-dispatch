# Olink Dispatch — SMS & GPS Compliance

## A2P 10DLC Registration

Olink Dispatch sends outbound SMS to drivers for:

- **Load assignment notifications** — driver invited to a new load
- **Location check-in requests** — operator pings a driver for current position
- **Delivery confirmations** — status update acknowledgements

### Registration Details

| Field               | Value                                              |
|---------------------|----------------------------------------------------|
| Brand               | Olink Technologies LLC                             |
| Campaign Use Case   | Fleet management — outbound SMS to employed/contracted drivers for load assignment notifications, location check-ins, and delivery confirmations |
| Campaign Type       | Dispatch notifications + driver location requests  |
| Brand SID           | _PENDING_                                          |
| Campaign SID        | _PENDING_                                          |
| Registration Date   | _PENDING_                                          |
| Approval Status     | **PENDING — register before scaling beyond pilot** |

### How to Register

1. Go to Twilio Console > Messaging > Trust Hub > A2P 10DLC
2. Register the brand (Olink Technologies LLC)
3. Create a campaign with use case "Fleet Management"
4. Associate the Messaging Service SID with the campaign
5. Record Brand SID and Campaign SID in `.env` as `TWILIO_BRAND_SID` and `TWILIO_CAMPAIGN_SID`

### Opt-In / Opt-Out Compliance

All outbound driver SMS includes implicit opt-out instructions. The Twilio webhook handler
processes the following keywords before any other logic:

| Keyword          | Action                                              |
|------------------|-----------------------------------------------------|
| STOP             | Marks driver as opted out; no further SMS sent      |
| HELP             | Replies with company info and support contact        |
| START / UNSTOP   | Re-subscribes driver to SMS notifications           |

Driver SMS consent is tracked in the `drivers` table:

- `sms_consent_at` — timestamp when driver consented
- `sms_consent_language` — the consent text shown (audit trail)
- `sms_opted_out` — true if driver texted STOP
- `sms_opted_out_at` — when they opted out

All outbound SMS checks consent before sending. If no consent or driver is opted out,
the message is blocked and logged as `sms_blocked_no_consent`.

### Rate Limiting

To prevent SMS cost overruns and driver fatigue:

- **Daily cap:** 6 SMS per driver per day (configurable via `SMS_MAX_PER_DRIVER_PER_DAY`)
- **Cooldown:** 10 minutes minimum between SMS to the same driver (configurable via `SMS_COOLDOWN_SECONDS`)

Exceeded limits are logged as `sms_blocked_rate_limit`.

---

## GPS Battery Strategy

The driver PWA and mobile apps adjust GPS reporting frequency based on load status
to preserve battery life:

| Condition                                | Interval  | Config Key                     |
|------------------------------------------|-----------|--------------------------------|
| Active load in_transit, app foregrounded | 30 sec    | `GPS_ACTIVE_INTERVAL_SECONDS`  |
| No active load or app backgrounded      | 300 sec   | `GPS_PASSIVE_INTERVAL_SECONDS` |
| Driver is off_duty                       | No GPS    | N/A                            |

The driver app fetches its GPS config from `GET /driver/gps-config`, which returns the
appropriate interval based on the driver's current load status. This allows the backend
to adjust reporting frequency without app updates.

### Design Principles

- **Continuous GPS only while load is actively in_transit and app is foregrounded**
- **Significant-change / coarse interval when no active load** (5 min default)
- **No background GPS when driver is off_duty** — respect driver privacy
