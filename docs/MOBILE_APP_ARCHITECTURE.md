# Olink Dispatch — Native Mobile App Architecture

## Apple-Inspired Dispatch App for Drivers & Operators

---

**Prepared by:** Olink Technologies PLC
**Date:** June 21, 2026
**Status:** Architecture Plan — Awaiting Approval

---

## 1. Vision

A single Expo React Native app that serves **both drivers and operators** with role-based navigation. The app should feel native, fast, and premium — matching the quality bar of apps like Uber Freight, Motive, and Apple's own design language.

**Design Principles:**
- SF Pro-inspired typography (Inter as cross-platform equivalent)
- iOS-native feel: large titles, card-based layouts, haptic-quality interactions
- System dark/light mode support
- Bottom tab navigation (not hamburger drawer)
- Gesture-based interactions (swipe to dismiss, pull to refresh)
- Smooth 60fps animations via React Native Reanimated
- Offline-first for driver features (load status, GPS)

---

## 2. Tech Stack

| Layer | Choice | Why |
|---|---|---|
| **Framework** | Expo SDK 53 (managed workflow) | EAS Build for both stores, OTA updates, no native config headaches |
| **Navigation** | Expo Router (file-based) | Matches Next.js mental model, deep linking built-in |
| **State** | Zustand + React Query (TanStack) | Lightweight global state + server cache with offline support |
| **UI Components** | Custom design system (no external lib) | Full control over Apple-quality design. No NativeBase/Tamagui bloat |
| **Animations** | React Native Reanimated 3 | 60fps native thread animations |
| **Gestures** | React Native Gesture Handler | Swipe, pan, pinch interactions |
| **Maps** | react-native-maps (Google Maps) | Native map performance, driver GPS tracking |
| **Push Notifications** | expo-notifications (FCM + APNs) | Cross-platform push with custom sounds |
| **Background GPS** | expo-location (background task) | Battery-efficient location reporting |
| **Storage** | expo-secure-store + MMKV | Secure token storage + fast key-value cache |
| **Network** | Axios + React Query | Typed API client with retry, cache, offline queue |
| **i18n** | i18next + react-i18next | English + Spanish (driver app requirement) |
| **Icons** | Lucide React Native | Consistent with web dashboard |
| **Haptics** | expo-haptics | Tactile feedback on actions |

---

## 3. App Structure

### Single App, Two Experiences

```
Login (OTP for drivers, email/password for operators)
    |
    +-- Role: driver --> Driver Tab Navigation
    |
    +-- Role: operator/owner/dispatcher --> Operator Tab Navigation
```

### 3.1 Driver Experience — 5 Tabs

```
[Home]    [Loads]    [Map]    [Pay]    [Profile]
```

**Home Tab**
- Current load card (if assigned) with status pipeline
- Quick action buttons: At Pickup / Loaded / At Delivery / Delivered
- Next load preview
- Daily summary (miles, hours, earnings estimate)
- Notification bell with badge

**Loads Tab**
- Active loads list (assigned to this driver)
- Load detail: route, dates, broker, rate, documents
- Status update with haptic confirmation
- Load history (completed loads)
- Pull-to-refresh

**Map Tab**
- Full-screen Google Map centered on driver location
- Active load route overlay (pickup → delivery)
- ETA display
- Fuel station finder nearby
- Traffic layer toggle

**Pay Tab**
- Current period earnings
- Settlement history list
- Per-load breakdown (route, date, pay)
- Deductions breakdown
- PDF download for settlement statements

**Profile Tab**
- Driver info (name, phone, CDL, truck assignment)
- Language toggle (EN/ES)
- Notification preferences
- GPS tracking toggle
- App version + support link
- Sign out

### 3.2 Operator Experience — 5 Tabs

```
[Dashboard]    [Find Loads]    [Loads]    [Fleet]    [More]
```

**Dashboard Tab**
- KPI cards (active loads, available drivers, weekly revenue, response time)
- Approval queue preview (latest 3 items with swipe-to-approve)
- Recent email threads
- AI activity feed ("Replied to NFI Industries", "Counter-offered at $4,200")

**Find Loads Tab (AI Hub)**
- Natural language search bar at top
- Quick filter chips (equipment, region)
- Ranked results list with score badges
- Load detail → bid rate input → draft email → send
- Saved search profiles
- Market rate tooltips

**Loads Tab**
- All loads with status filters (active, dispatched, delivered)
- Load detail slide-up: route, dates, rate, assigned driver, documents
- Assign driver action
- Create load manually
- Document upload (camera + gallery)

**Fleet Tab**
- Driver list with status indicators (available/on-load/off-duty)
- Driver detail: location, current load, phone, CDL, weekly stats
- Truck list with assignments
- Fleet map (all drivers on one map)
- Tap driver → call/message actions

**More Tab**
- Inbox (email threads)
- Approvals (full queue with edit/approve/reject/counter)
- Payroll & Settlements
- Analytics
- Settings (carrier profile, Gmail OAuth, notifications)
- Support

---

## 4. Design System

### Colors

```typescript
const colors = {
  // Primary
  brand: '#7c3aed',        // Purple — Olink brand
  brandLight: '#a78bfa',
  brandDark: '#5b21b6',

  // Semantic
  success: '#10B981',
  warning: '#F59E0B',
  error: '#EF4444',
  info: '#3B82F6',

  // Neutrals (light mode)
  bg: '#FFFFFF',
  surface: '#F9FAFB',
  card: '#FFFFFF',
  border: '#E5E7EB',
  textPrimary: '#111827',
  textSecondary: '#6B7280',
  textTertiary: '#9CA3AF',

  // Neutrals (dark mode)
  bgDark: '#09090B',
  surfaceDark: '#18181B',
  cardDark: '#1E1E22',
  borderDark: '#27272A',
  textPrimaryDark: '#FAFAFA',
  textSecondaryDark: '#A1A1AA',
  textTertiaryDark: '#52525B',
}
```

### Typography

```typescript
const typography = {
  // Large title (screen headers)
  largeTitle: { fontSize: 34, fontWeight: '700', letterSpacing: -0.5 },
  // Title
  title: { fontSize: 22, fontWeight: '700', letterSpacing: -0.3 },
  // Headline
  headline: { fontSize: 17, fontWeight: '600' },
  // Body
  body: { fontSize: 17, fontWeight: '400' },
  // Callout
  callout: { fontSize: 16, fontWeight: '400' },
  // Subhead
  subhead: { fontSize: 15, fontWeight: '400' },
  // Footnote
  footnote: { fontSize: 13, fontWeight: '400' },
  // Caption
  caption: { fontSize: 12, fontWeight: '400' },
  // Mono (rates, numbers)
  mono: { fontSize: 17, fontWeight: '600', fontFamily: 'SpaceMono' },
}
```

### Component Patterns

- **Cards:** 16px border radius, subtle shadow, 16px padding
- **Buttons:** 12px border radius, 50px height (primary), 44px (secondary)
- **Inputs:** 12px border radius, 50px height, 16px horizontal padding
- **List items:** 60px min height, chevron disclosure indicator, swipe actions
- **Bottom sheets:** Handle indicator, spring animation, snap points
- **Tab bar:** 49px height (iPhone standard), 5 items max, SF Symbols-style icons
- **Status bar:** Adapts to dark/light mode automatically
- **Safe areas:** Respect notch, home indicator, status bar on all screens

---

## 5. Project Structure

```
olink-mobile/
├── app/                          # Expo Router (file-based navigation)
│   ├── _layout.tsx               # Root layout (auth gate + theme provider)
│   ├── (auth)/
│   │   ├── login.tsx             # Role selection → OTP or email/password
│   │   ├── otp.tsx               # Driver OTP verification
│   │   └── _layout.tsx
│   ├── (driver)/                 # Driver tab group
│   │   ├── _layout.tsx           # Bottom tab navigator
│   │   ├── index.tsx             # Home
│   │   ├── loads.tsx             # Loads list
│   │   ├── load/[id].tsx         # Load detail
│   │   ├── map.tsx               # Full-screen map
│   │   ├── pay.tsx               # Earnings & settlements
│   │   └── profile.tsx           # Driver profile
│   ├── (operator)/               # Operator tab group
│   │   ├── _layout.tsx           # Bottom tab navigator
│   │   ├── index.tsx             # Dashboard
│   │   ├── find-loads.tsx        # AI Load Finder
│   │   ├── loads.tsx             # Load management
│   │   ├── load/[id].tsx         # Load detail
│   │   ├── fleet.tsx             # Drivers + trucks + map
│   │   ├── driver/[id].tsx       # Driver detail
│   │   └── more.tsx              # Inbox, approvals, payroll, settings
│   └── +not-found.tsx
├── components/
│   ├── ui/                       # Design system primitives
│   │   ├── Button.tsx
│   │   ├── Card.tsx
│   │   ├── Input.tsx
│   │   ├── Badge.tsx
│   │   ├── BottomSheet.tsx
│   │   ├── StatusPill.tsx
│   │   ├── ScoreRing.tsx
│   │   ├── MarketRateBar.tsx
│   │   └── LoadPipeline.tsx
│   ├── driver/                   # Driver-specific components
│   │   ├── LoadCard.tsx
│   │   ├── QuickActions.tsx
│   │   └── DailySummary.tsx
│   └── operator/                 # Operator-specific components
│       ├── KPICard.tsx
│       ├── ApprovalCard.tsx
│       ├── LoadSearchResult.tsx
│       └── DriverListItem.tsx
├── lib/
│   ├── api.ts                    # Typed API client (shared with web types)
│   ├── auth.ts                   # Token management (SecureStore)
│   ├── theme.ts                  # Colors, typography, spacing
│   ├── i18n.ts                   # English + Spanish
│   └── store.ts                  # Zustand global store
├── hooks/
│   ├── useAuth.ts
│   ├── useLocation.ts            # Background GPS
│   ├── usePushNotifications.ts
│   └── useLoadStatus.ts
├── assets/
│   ├── icon.png                  # 1024x1024 app icon
│   ├── splash.png                # Splash screen
│   └── adaptive-icon.png         # Android adaptive icon
├── app.json                      # Expo config
├── eas.json                      # EAS Build config
└── package.json
```

---

## 6. Build & Distribution

### EAS Build Configuration

```json
// eas.json
{
  "cli": { "version": ">= 13.0.0" },
  "build": {
    "development": {
      "distribution": "internal",
      "ios": { "simulator": true },
      "android": { "buildType": "apk" }
    },
    "preview": {
      "distribution": "internal",
      "ios": { "simulator": false },
      "android": { "buildType": "apk" }
    },
    "production": {
      "ios": { "autoIncrement": true },
      "android": { "autoIncrement": true, "buildType": "app-bundle" }
    }
  },
  "submit": {
    "production": {
      "ios": { "appleId": "olitamrat@gmail.com", "ascAppId": "TBD" },
      "android": { "serviceAccountKeyPath": "./google-play-key.json" }
    }
  }
}
```

### Store Requirements

| Requirement | iOS (App Store) | Android (Play Store) |
|---|---|---|
| Developer account | $99/year (Apple Developer Program) | $25 one-time |
| App icon | 1024x1024 PNG (no alpha) | 512x512 PNG + adaptive icon |
| Screenshots | 6.7" + 5.5" (min 3 each) | Phone + 7" tablet (min 2 each) |
| Privacy policy URL | Required | Required |
| App review | 1-7 days | 1-3 days |
| Age rating | 4+ (no objectionable content) | Everyone |
| Bundle ID | `us.olinkgo.dispatch` | `us.olinkgo.dispatch` |

---

## 7. Development Phases

### Phase 1 — Foundation (Week 1)
- Expo project setup with Expo Router
- Design system: theme, colors, typography, base components (Button, Card, Input, Badge)
- Auth flow: login screen, OTP verification, token storage
- API client with React Query
- Tab navigation shells (driver + operator)

### Phase 2 — Driver App (Week 2)
- Home screen with load card + quick actions
- Loads list + load detail
- Status update flow with haptics
- Background GPS tracking
- Push notifications setup
- Pay/settlements screen
- Profile + language toggle

### Phase 3 — Operator App (Week 3-4)
- Dashboard with KPI cards
- Find Loads (AI Hub) — search + results + bid
- Load management + assign driver
- Fleet view (driver list + map)
- Approvals (swipe to approve)
- Inbox + settings

### Phase 4 — Polish & Submit (Week 5)
- App icon + splash screen design
- Store screenshots (device frames)
- Privacy policy page
- Performance optimization (lazy loading, image caching)
- EAS production build
- App Store + Play Store submission

**Total: 5 weeks to both stores.**

---

## 8. Key Decisions Needed

Before starting code, I need your input on:

1. **Apple Developer Account** — Do you have one? If not, you need to enroll at developer.apple.com ($99/year). This takes 24-48 hours to approve.

2. **Google Play Developer Account** — Do you have one? $25 one-time at play.google.com/console.

3. **Bundle ID** — I suggest `us.olinkgo.dispatch`. Good?

4. **App Name on stores** — "Olink Dispatch" or "Olink Dispatch - Fleet Manager" or something else?

5. **App Icon** — Should match the web branding (dark bg + truck icon)? Or something different?

6. **Privacy Policy URL** — We need a public URL. Can add a page to olinkgo.us.

Please confirm these and I'll start building Phase 1 (foundation + design system + auth).
