# BorrowHub — Complete Project Inventory & Architecture Audit

**Audit Date:** December 2, 2026  
**Stack:** React 19 + Vite + Tailwind CSS v4 + GSAP 3 / ScrollTrigger | Node.js + Express + MongoDB / Mongoose | Cloudinary | Google Gemini API

---

## 1. Frontend Routes Inventory (`client/src/App.jsx`)

| Route | Component | Auth / Role Required | Implementation Status | Notes |
| --- | --- | --- | --- | --- |
| `/` | `HomePage.jsx` | Public | Complete | Live `/api/equipment` + `/api/stats`, GSAP hero stagger/parallax/count-up |
| `/explore` | `ExplorePage.jsx` | Public (save location requires auth) | Complete | `LocationSelector` (GPS + Nominatim), 5–100 km radius filter, category/price/instant/condition filters, Grid/Map pin view |
| `/equipment/:id` | `EquipmentDetailsPage.jsx` | Public browse; reserve requires auth | Fixed & Complete | Gallery, synced price breakdown (`$5` BorrowGuard + `8%` service fee), date validation, lender message link |
| `/booking/:id` | `BookingFlowPage.jsx` | Authenticated party (`borrower`, `lender`, or `admin`) | Fixed & Complete | Animated 4-step lifecycle (`pending` → `approved` → `active` → `completed` / `cancelled`), PIN isolation |
| `/borrower-dashboard` | `BorrowerDashboardPage.jsx` | Authenticated | Complete | KPI count-ups, Active / Pending / Completed tabs, preferred location modal |
| `/lender-dashboard` | `LenderDashboardPage.jsx` | Authenticated | Improved | KPI count-ups, approve/decline requests, inventory table + mobile cards, Active & Completed loans list, inline delete confirm |
| `/admin-dashboard` | `AdminDashboardPage.jsx` | Authenticated + `role === 'admin'` | Newly Added | Users trust-tier moderation, listing visibility moderation, bookings oversight |
| `/ai-planner` | `AIAssistantPage.jsx` | Public | Complete | Presets + custom prompt grounded strictly in MongoDB catalog |
| `/messages` | `CommunityMessagingPage.jsx` | Authenticated | Improved | Direct threads with `?withUser=` deep link support & trust overview tab |
| `/trust-safety`, `/terms`, `/privacy`, `/security` | `InfoPage.jsx` | Public | Complete | Hash-anchor navigation, truthful prototype & privacy disclosures |
| `*` | `<Navigate to="/" replace />` | Public | Complete | Fallback redirect |

---

## 2. Shared Components & Utilities Inventory

| File | Purpose | Status / Changes |
| --- | --- | --- |
| `client/src/components/ScrollToTop.jsx` | Global navigation scroll reset & `ScrollTrigger.refresh()` | **Created** — fixes mid-page opening across internal & footer links |
| `client/src/components/Navbar.jsx` | Sticky responsive header, dropdown, mobile drawer | Fixed menu close on route change without extra effect renders; conditional Admin link |
| `client/src/components/Footer.jsx` | Platform links, Trust & Safety anchors, Digest signup | Wired `POST /api/stats/subscribe` with duplicate `409` feedback |
| `client/src/components/AuthModal.jsx` | Login / Register modal with password toggle | Complete; preserves pending actions (`openListItemModal`) |
| `client/src/components/ListItemModal.jsx` | Create / Edit equipment with `LocationSelector` + upload | Connected `AI Price Suggest` button to `POST /api/ai/smart-price` |
| `client/src/components/LocationSelector.jsx` | Opt-in GPS + reverse geocode + Nominatim search | Complete; GeoJSON `[lng, lat]` order enforced |
| `client/src/components/PreferredLocationModal.jsx` | Update user profile preferred location | Complete |
| `client/src/components/EquipmentCard.jsx` | Marketplace item card with distance/instant badges | Updated `decoding="async"` for immediate mobile scroll rendering |
| `client/src/utils/gsapAnimations.js` | Safe `gsap.context`, `ScrollTrigger`, `animateNumberCount`, `prefersReducedMotion` | Complete |
| `client/src/config/apiConfig.js` | Centralized `VITE_API_URL` resolver with localhost prod guard | Complete |

---

## 3. Backend API & Models Inventory (`server/`)

### Models (`server/models/`)
- `User.js` — bcrypt pre-save hashing, `role` (`borrower | lender | admin`), `trustTier` (`Community Member | Verified Member | Suspended`), `preferredLocation` (2dsphere index).
- `Equipment.js` — pricing/deposit, `isAvailable`, `locationDetails` (2dsphere index), text + category compound indexes, `lender` ref + snapshot.
- `Booking.js` — `bookingCode`, strict dates, fee breakdown (`subtotal`, `serviceFee`, `insuranceFee`, `depositHeld`, `totalPaid`), `handoverMethod`, simulated escrow/locker/condition-scan metadata.
- `Message.js` — indexed sender/recipient/booking message documents.
- `Review.js` — schema defined for post-booking ratings (UI/API submission endpoints not yet exposed).
- `Subscriber.js` — **Created** for persistent Campus & Neighborhood Digest emails with unique lowercase index.
- `LocationSchema.js` — reusable GeoJSON `Point` subschema.

### Endpoints (`server/routes/`)
- `/api/auth`: `POST /register`, `POST /login`, `GET /me`, `PUT/PATCH /location`, `GET /users` (rate-limited auth; enforces `Suspended` check).
- `/api/equipment`: `GET /nearby` (`$geoNear`), `GET /`, `GET /:id`, `POST /`, `PUT /:id` (mass-assignment whitelist hardened), `DELETE /:id` (booking lock enforced).
- `/api/bookings`: `GET /`, `GET /:id`, `POST /` (availability + self-book + overlap conflict checks), `PATCH /:id/status` (RBAC state machine + proof URL validation).
- `/api/admin` (**Created**): `GET /overview`, `PATCH /users/:id/moderation`, `PATCH /equipment/:id/availability` (all strictly behind `protect, adminOnly`).
- `/api/ai`: `POST /plan` (Gemini + deterministic MongoDB fallback), `POST /smart-price` (heuristic rate suggester).
- `/api/messages`: `GET /` (participant scoped), `POST /` (2000-char max enforced).
- `/api/stats`: `GET /`, `POST /subscribe` (**Created**, validates email & returns `409` on duplicate).
- `/api/upload`: `POST /` (Cloudinary stream in production, local disk fallback in dev/test; SVG blocked).
- `/api/location`: `GET /search`, `GET /reverse` (Nominatim/Geoapify/LocationIQ cached + rate-limited).
- `/api/health`: live DB state, uptime, environment telemetry.

---

## 4. Real vs Simulated Features

| Feature | Implementation Reality | Disclosure Status |
| --- | --- | --- |
| Equipment CRUD, Search, 2dsphere Nearby Filter | Real MongoDB persistence & `$geoNear` aggregation | Live |
| Auth, Passwords, JWT, Ownership & Admin Moderation | Real bcrypt, 7-day JWT, Express RBAC middleware | Live |
| Cloudinary / Disk Media Upload | Real stream upload when env vars set | Live |
| Geocoding & Reverse Geocoding | Real Nominatim HTTP requests with cache & limiter | Live |
| Messaging & Digest Subscription | Real MongoDB collections (`Message`, `Subscriber`) | Live |
| Email Verification & Password Reset | Real Brevo HTTP v3 transactional API (`sendEmail.js`), SHA-256 token hashing, cooldowns & `tokenVersion` invalidation | Live (requires `BREVO_API_KEY` & `BREVO_SENDER_EMAIL`) |
| Escrow Payments & Security Deposits | **Simulated Sandbox** (`simulated_authorized`, `simulated_captured`, `simulated_refunded`) | Explicitly labeled in UI & schema |
| Smart Locker PIN Hardware & Return Condition Scan | **Simulated Prototype** PIN issuance + mock photo match | Explicitly labeled in UI & schema |
| Wishlist / Saved Gear Button (`EquipmentCard` & Details) | Local React component state (not persisted to DB) | UI convenience state |
| Government / Campus Photo ID KYC | **Not Implemented** (Account trust tiers moderated via `/admin-dashboard`) | Explicitly disclosed in Admin Console & Audit |
