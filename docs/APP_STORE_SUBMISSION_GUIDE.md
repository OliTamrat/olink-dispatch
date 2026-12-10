# App Store Submission Guide — Olink Dispatch & Olink Driver

**Last Updated:** July 26, 2026

---

## Quick Reference

| Field | Olink Dispatch | Olink Driver |
|-------|---------------|--------------|
| Bundle ID | `us.olinkgo.dispatch` | `us.olinkgo.driver` |
| SKU | `olink-dispatch-ios` | `olink-driver-ios` |
| Apple ID | thatismysweetangel@hotmail.com | thatismysweetangel@hotmail.com |
| Apple Team ID | VMU339WDA5 | VMU339WDA5 |
| Version | 1.1.0 | 1.1.0 |
| Primary Category | Business | Business |
| Secondary Category | Productivity | Navigation |
| Content Rating | 4+ (no objectionable content) | 4+ (no objectionable content) |
| Primary Language | English (US) | English (US) |
| Supported Languages | English, Spanish | English, Spanish |

---

## 1. App Store Connect — App Review Notes

Paste this into the "Notes for Reviewer" field. **Provide this for BOTH apps.**

### Olink Dispatch — Review Notes

```
Olink Dispatch is a B2B dispatch management tool for US trucking fleet
operators. It requires a carrier account to function.

DEMO ACCOUNT (Operator):
  Email: <demo operator email, kept privately by Olink>
  Password: <demo operator password, kept privately by Olink>

After login you will see:
  - Command tab: dashboard with fleet map, KPI cards, approval queue
  - Find Loads tab: AI-powered load search
  - Loads tab: active and completed loads
  - Fleet tab: driver list with GPS locations
  - Activity tab: inbox, approvals, settlements, settings

The app requires an internet connection to function (all data is
fetched from our Cloud Run API).

CONTACT FOR REVIEW QUESTIONS:
  Name: Oli Tamrat
  Email: support@olinkgo.us
  Phone: +1 (202) 294-5648
```

### Olink Driver — Review Notes

```
Olink Driver is a companion app for truck drivers working with
carriers that use the Olink Dispatch platform. It requires a driver
account linked to a carrier.

DEMO ACCOUNT (Driver):
  Phone: +12022945648
  (An OTP code will be sent via SMS — contact us if needed)

  Alternative: Use the operator account to view the platform:
  Email: <demo operator email, kept privately by Olink>
  Password: <demo operator password, kept privately by Olink>
  (Log in at https://dispatch.olinkgo.us to see the operator side)

After login you will see:
  - Home tab: current load status, map
  - Loads tab: active and past loads
  - Fuel tab: fuel purchase log with receipt camera
  - Pay tab: settlement history with PDF download
  - Account tab: profile, truck info, CDL, settings

The app requires an internet connection. GPS location is shared
with the carrier's dispatch dashboard when enabled.

CONTACT FOR REVIEW QUESTIONS:
  Name: Oli Tamrat
  Email: support@olinkgo.us
  Phone: +1 (202) 294-5648
```

---

## 2. App Store Listings

### Olink Dispatch — App Store (iOS)

**App Name:** Olink Dispatch
**Subtitle:** AI Trucking Dispatch Manager
**Promotional Text:** (can be updated without a new build)
```
AI-powered dispatch for independent trucking carriers. Manage loads, track drivers, and run payroll — all from your phone.
```

**Description:**
```
Olink Dispatch is the AI-powered dispatch platform built for independent US trucking carriers with 1-20 trucks.

SMART EMAIL AUTOMATION
- AI reads broker emails, extracts load details, and drafts professional replies
- Auto-replies to info requests and check calls
- Load offers are queued for your approval — you stay in control

LIVE FLEET TRACKING
- Real-time GPS map showing all your drivers
- Status indicators: available, on load, off duty
- Driver detail panels with current load and contact info

LOAD MANAGEMENT
- Create, assign, and track loads from pickup to delivery
- Upload BOLs, rate confirmations, and PODs
- Full load history with status pipeline

SETTLEMENT & PAYROLL
- AI-suggested settlement amounts based on load history
- Generate branded PDF paystubs
- Track dispatch fees, deductions, and driver pay

DRIVER MANAGEMENT
- Invite drivers via SMS
- View CDL details, truck assignments, and fuel card charges
- Commission rate tracking per driver

SUBSCRIPTION BILLING
- Starter ($99/mo), Growth ($249/mo), Enterprise ($599/mo)
- Monthly or yearly billing with Stripe

Built by Olink Technologies for the working dispatcher.
```

**Keywords:** (100 character limit)
```
trucking,dispatch,fleet,GPS,tracking,loads,freight,carrier,settlement,payroll,broker,driver,logistics
```

### Olink Driver — App Store (iOS)

**App Name:** Olink Driver
**Subtitle:** Trucking Load & Pay Tracker
**Promotional Text:**
```
Accept loads, track deliveries, view settlements, and manage your trucking career — all in one app.
```

**Description:**
```
Olink Driver is the companion app for truck drivers working with carriers on the Olink Dispatch platform.

LOAD MANAGEMENT
- View assigned loads with pickup and delivery details
- Update load status: at pickup, picked up, in transit, at delivery, delivered
- Upload proof of delivery photos directly from the app

GPS LOCATION SHARING
- Share your position with dispatch in real time
- Location updates every 60 seconds when active
- Privacy control: disable GPS anytime in settings

SETTLEMENT & PAY
- View your complete settlement history
- Download branded PDF paystubs
- Track weekly earnings, deductions, and net pay

FUEL MANAGEMENT
- Log fuel purchases with amount, gallons, and location
- Scan fuel card barcodes with the camera
- Upload fuel receipt photos

ACCOUNT & COMPLIANCE
- CDL details, insurance info, and truck assignment
- Notification preferences and language settings
- English and Spanish language support

Olink Driver keeps you connected to your carrier without the paperwork.
```

**Keywords:**
```
truck,driver,loads,settlement,pay,GPS,fuel,CDL,freight,delivery,tracking,dispatch,carrier,fleet
```

---

## 3. App Privacy Questionnaire (Both Stores)

### Data Types Collected

| Data Type | Collected | Linked to Identity | Used for Tracking |
|-----------|-----------|-------------------|-------------------|
| **Contact Info** (name, email, phone) | Yes | Yes | No |
| **Location** (precise GPS) | Yes (Driver app only) | Yes | No |
| **Identifiers** (user ID) | Yes | Yes | No |
| **Usage Data** (crash logs) | Yes | No | No |
| **Financial Info** (settlement amounts) | Yes | Yes | No |
| **Sensitive Info** | No | — | — |
| **Health & Fitness** | No | — | — |
| **Contacts** | No | — | — |
| **Browsing History** | No | — | — |
| **Search History** | No | — | — |
| **Diagnostics** (crash data via Sentry) | Yes | No | No |
| **Photos** (fuel receipts, POD) | Yes (user-initiated only) | No | No |

### Data Use Purposes

| Data Type | Purpose |
|-----------|---------|
| Contact Info | Account creation, login, driver communication |
| Location | Fleet tracking on dispatch map (Driver app only) |
| Identifiers | Authentication, multi-tenant carrier isolation |
| Usage Data | App stability via Sentry crash reporting |
| Financial Info | Settlement generation and payroll tracking |
| Photos | Document upload (fuel receipts, proof of delivery) |

### Data NOT Collected
- Advertising identifiers (no ads)
- Payment card numbers (Stripe handles billing)
- Health/biometric data
- Browsing history
- Contact lists
- Social Security numbers

---

## 4. URLs Required by Both Stores

| URL | Value | Status |
|-----|-------|--------|
| Privacy Policy | https://olinkgo.us/privacy | LIVE |
| Support URL | https://olinkgo.us/support | LIVE |
| Marketing URL | https://olinkgo.us | LIVE |

---

## 5. App Store Screenshots Required

### iOS (App Store Connect)

| Device | Resolution | Required |
|--------|-----------|----------|
| iPhone 6.7" (15 Pro Max) | 1290 x 2796 | Yes (min 3) |
| iPhone 6.5" (14 Plus) | 1284 x 2778 | Recommended |
| iPad Pro 12.9" | 2048 x 2732 | Only if app supports tablet |

**Suggested screenshot screens for Olink Dispatch:**
1. Command dashboard (fleet map + KPIs)
2. Approval queue with AI draft
3. Loads list
4. Fleet map full screen
5. Settlement/payroll view

**Suggested screenshot screens for Olink Driver:**
1. Home map with active load
2. Load detail with status pipeline
3. Pay tab (settlement history)
4. Fuel log
5. Account/profile screen

### Google Play

| Asset | Resolution | Required |
|-------|-----------|----------|
| Phone screenshots | 1080 x 1920 (min 2) | Yes |
| Feature graphic | 1024 x 500 | Yes |
| App icon | 512 x 512 (auto from EAS) | Yes |

---

## 6. Google Play Store Listings

### Olink Dispatch — Google Play

**App Name:** Olink Dispatch
**Short Description:** (80 chars max)
```
AI dispatch manager for trucking fleets. Loads, GPS, payroll in one app.
```

**Full Description:**
```
Olink Dispatch is the AI-powered dispatch platform for independent US trucking carriers. Manage your entire fleet operation from one app.

AI EMAIL AUTOMATION
Olink reads broker emails, extracts load details (origin, destination, rate, dates), and drafts professional replies. Info requests auto-reply. Load offers go to your approval queue — you decide.

LIVE FLEET MAP
Track every driver in real time on an interactive map. See who's available, who's on a load, and where everyone is. GPS updates every 60 seconds.

LOAD MANAGEMENT
Create loads manually or let AI extract them from broker emails. Assign drivers, track status from offered to delivered, upload documents (BOLs, rate confirmations, PODs).

SETTLEMENTS & PAYROLL
Generate weekly driver settlements with AI-suggested amounts. Branded PDF paystubs. Track dispatch fees, fuel deductions, and driver commissions.

DRIVER MANAGEMENT
Invite drivers via SMS. View CDL details, truck assignments, and fuel card transactions. Set commission rates per driver.

PRICING
Starter: $99/month (1-3 trucks)
Growth: $249/month (4-10 trucks)
Enterprise: $599/month (11-20 trucks)
Annual billing saves ~2 months.

Built by Olink Technologies for the working dispatcher.
```

**Category:** Business
**Content Rating:** Everyone
**Tags:** trucking, dispatch, fleet management, GPS tracking, logistics

### Olink Driver — Google Play

**App Name:** Olink Driver
**Short Description:**
```
Truck driver app: loads, settlements, fuel log, GPS. Works with Olink.
```

**Full Description:**
```
Olink Driver is the companion app for truck drivers working with carriers on the Olink Dispatch platform.

LOAD TRACKING
View your assigned loads with full pickup and delivery details. Update your status as you move through the pipeline: at pickup, picked up, in transit, at delivery, delivered. Upload proof of delivery photos.

GPS SHARING
Share your location with dispatch so they always know where you are. Updates every 60 seconds. Disable GPS anytime in settings — you control your privacy.

SETTLEMENTS & PAY
View your complete settlement history. Download branded PDF paystubs. Track your weekly earnings, deductions, and net pay.

FUEL LOG
Log every fuel purchase with amount, gallons, price, and location. Scan fuel card barcodes with your camera. Upload receipt photos for your records.

ACCOUNT MANAGEMENT
Keep your CDL details, insurance info, and truck assignment up to date. Set notification preferences. Switch between English and Spanish.

Olink Driver keeps you connected to your carrier without the paperwork.
```

**Category:** Business
**Content Rating:** Everyone

---

## 7. Content Rating Questionnaire (Both Stores)

| Question | Answer |
|----------|--------|
| Does the app contain violence? | No |
| Does the app contain sexual content? | No |
| Does the app contain profanity? | No |
| Does the app allow user-generated content? | No |
| Does the app contain gambling? | No |
| Does the app allow purchases? | Yes (subscription via Stripe) |
| Is the app directed at children? | No (business tool for CDL holders) |
| Does the app share location with third parties? | No (only with the driver's own carrier) |
| Does the app contain ads? | No |

**Result:** 4+ (iOS) / Everyone (Android)

---

## 8. Data Safety (Google Play specific)

### Does your app collect or share any of the required data types?

| Category | Collected | Shared | Purpose | Optional |
|----------|-----------|--------|---------|----------|
| Location (precise) | Yes | No | App functionality (fleet tracking) | Yes (can disable) |
| Personal info (name, email, phone) | Yes | No | Account management | No |
| Financial info (settlement amounts) | Yes | No | App functionality | No |
| Photos (receipts, POD) | Yes | No | App functionality | Yes |
| App activity | No | — | — | — |
| Web browsing | No | — | — | — |
| App info & performance (crash logs) | Yes | Yes (Sentry) | Analytics | No |
| Device identifiers (push token) | Yes | Yes (Expo Push) | App functionality | No |

### Security
- Data encrypted in transit: **Yes** (HTTPS/TLS)
- Data encrypted at rest: **Yes** (Supabase encryption)
- Users can request data deletion: **Yes** (contact support@olinkgo.us)

---

## 9. Submission Checklist

### Before Submitting (verify these work)

- [ ] API health: `curl https://olink-dispatch-api-77787515848.us-east1.run.app/health` returns 200
- [ ] Demo login works (use the demo operator login kept privately by Olink; enter it only in App Store Connect / Play Console)
- [ ] Driver OTP works: +12022945648 receives SMS
- [ ] Privacy policy live: https://olinkgo.us/privacy
- [ ] Support page live: https://olinkgo.us/support
- [ ] Push notifications work on physical device

### After Submission

- [ ] Monitor App Store Connect for review status
- [ ] Respond to any reviewer questions within 24 hours
- [ ] If rejected, read the rejection reason carefully — most common:
  - Missing demo credentials (we included them)
  - Privacy policy issues (ours is comprehensive)
  - Metadata issues (fix and resubmit, no new build needed)
- [ ] After approval, verify the app appears in the store
- [ ] Monitor Sentry for crash reports from real users
