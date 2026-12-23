# BorrowHub — Multi-Agent Community Equipment-Sharing Marketplace

> **"Borrow More. Buy Less. Share Better."**  
> A production-oriented **MERN** peer-to-peer equipment sharing marketplace powered by **MongoDB Atlas (`2dsphere` GeoJSON + Vector Search)**, **Google Gemini 2.5 RAG & Multi-Agent Negotiation**, **Real-Time Socket.IO Messaging**, **Login-First Email Verification**, **Cloudinary Media Storage**, and **GSAP ScrollTrigger Animations**.

---

## Live Architecture Overview

- **Frontend (`client/`)**: React 19, Vite 8, Tailwind CSS 4, React Router 7, GSAP 3 (+ ScrollTrigger), Lucide React, Socket.IO Client (deployed on **Vercel**)
- **Backend (`server/`)**: Node.js, Express 4, Socket.IO 4, Mongoose 8, JWT + `bcryptjs`, Helmet, Express Rate Limit, Multer (deployed on **Render**)
- **Database**: MongoDB Atlas with replica-set transactions, GeoJSON `2dsphere` spatial indexes, and Atlas `$vectorSearch` embeddings
- **AI & Search**: `@google/generative-ai` (`gemini-2.5-flash` + `gemini-embedding-001` 768-dim vectors) with structured RAG and automatic MongoDB catalog fallback
- **Integrations**: Cloudinary CDN image uploads, Brevo transactional email API, OpenStreetMap Nominatim geocoding (with optional LocationIQ / Geoapify support)

---

## Key Features

### 1. Login-First Security & Mandatory Email Verification
- **Strict Verification Gate:** Newly registered accounts initialize with `isEmailVerified: false`. Registration sends a verification email and **never issues an authenticated JWT** or dashboard session until email ownership is confirmed.
- **Confirmed Email Action:** Tokens are single-use cryptographic strings stored only as SHA-256 hashes (10-minute expiration, 60-second resend cooldown). Opening `/verify-email/:token` requires clicking **Confirm Email Verification** so email security scanners cannot accidentally consume tokens.
- **Login & Protected Routes:** Unverified accounts attempting login receive `403 EMAIL_NOT_VERIFIED` with a resend option. Reusable `ProtectedRoute` enforces login and role checks (`borrower`, `lender`, `admin`) across Explore, AI Planner, Dashboards, Messaging, Wishlist, Notifications, and Profile.
- **Password Reset & Session Revocation:** Forgot-password requests return enumeration-safe generic responses (`2-minute` single-use reset tokens on `/reset-password/:token`). Resetting or changing a password increments `tokenVersion` on the `User` record, invalidating older JWT and Socket.IO sessions.

### 2. Smart GPS & Manual Location Discovery (`2dsphere`)
- **Reusable `LocationSelector`:**
  - **Use Current Location:** Requests browser `navigator.geolocation` permission *only* after an explicit button click, reverse-geocodes coordinates on the backend, and lets users confirm or change the resolved address.
  - **Manual Location Search:** Searchable city, locality, area, or postal code autocomplete returning verified coordinates (arbitrary unverified text is never accepted as GPS coordinates).
- **MongoDB `2dsphere` Nearby Search:** Explore supports radius filtering (`5`, `10`, `25`, `50`, `100` km), distance sorting, exact distance badges (`"2.4 km away"`), and saved preferred user locations (`PreferredLocationModal`).
- **Location Privacy:** User `preferredLocation` coordinates are never returned in public user directory endpoints (`/api/auth/users`) or public equipment listings.
- **Geocoding Providers:** Defaults to backend-proxied OpenStreetMap Nominatim with caching, rate limiting, and configurable `GEOCODER_USER_AGENT`; optionally supports `locationiq` or `geoapify` via `GEOCODING_API_KEY`.

### 3. Multi-Agent AI Rental Marketplace & RAG Pipeline
- **RAG Vector Pipeline:**
  - Normalizes public-safe equipment metadata into `EquipmentEmbedding` documents (`768`-dimensional `gemini-embedding-001` vectors) synchronized automatically on equipment create, edit, admin availability/moderation updates, and deletion.
  - Supports MongoDB Atlas `$vectorSearch` (`MONGODB_VECTOR_SEARCH_ENABLED=true`) with transparent automatic fallback to local cosine vector ranking or structured MongoDB catalog queries (`atlas_vector`, `cosine_vector`, `structured_keyword`) when disabled or offline.
  - Includes a cursor-batched, lock-guarded CLI backfill script (`server/scripts/reindexEquipmentEmbeddings.js`) with exponential backoff, error isolation, version skipping, and `--resume` checkpoints.
- **Borrower AI Agent (`/ai-planner`):**
  - Parses natural-language project needs (equipment keywords, BorrowHub category with alias matching, daily budget cap, dates, pickup preference, and location) without fabricating unavailable items, dates, or locations.
  - Executes only validated read/prep actions via a central `agentToolRegistry` (`searchEquipment`, `getEquipmentDetails`, `checkAvailability`, `compareEquipment`, `findSuitableLenders`, `prepareRentalInquiry`, `getNegotiationStatus`).
- **Lender AI Agent (`Lender Hub -> AI Agent & Negotiations`):**
  - Supports lender-wide defaults and equipment-specific configurations across `manual`, `assisted`, and `autonomous` modes.
  - Enforces a deterministic backend policy engine (`agentPolicyService.js`): private minimum price floor, maximum discount percentage, min/max rental days, blocked dates, pickup/delivery rules, and max negotiation rounds. Private floors are strictly excluded from public APIs, RAG context, embeddings, Socket.IO payloads, and logs.
  - Includes an interactive offer dry-run simulator and sanitized execution activity history.
- **Orchestrated Negotiations & Dual Approval:**
  - Borrower inquiries and counter-offers route through `agentOrchestrator.js` + `negotiationService.js`, persisting turns in MongoDB and pushing live offer cards (`Borrower AI Agent`, `Lender AI Agent`, `BorrowHub Orchestrator` badges) into Community Messaging via Socket.IO.
  - Real bookings are created inside MongoDB transactions **only after both the borrower and lender approve final terms** and availability passes a final conflict recheck.

### 4. Equipment Marketplace, Transactional Booking & Locker PIN Workflow
- **Marketplace & Equipment CRUD:** Category filters (`Photography & Video`, `Power Tools`, `Camping & Outdoor`, `Lawn & Garden`, `Tech & Audio`, `Kitchen & Party`), search, price-per-day budget slider, sort options, Instant Book vs manual approval toggle, smart AI rate suggestion, and Cloudinary CDN uploads (with local disk fallback in development).
- **Double-Booking Prevention:** `bookingService.js` executes MongoDB transactions with `bookingVersion` concurrency guards and overlap conflict checks on `approved` and `active` reservations. Listings with active/pending bookings cannot be deleted.
- **Lifecycle & Privacy Gating:**
  - Stages: `pending` ➔ `approved` ➔ `active` ➔ `completed` (or `cancelled`).
  - Dynamic 4-digit locker passcodes (`lockerPin`) remain stripped for borrowers while `pending` and unlock only upon lender approval (or Instant Book).
  - Transparent breakdown on `BookingFlowPage`: Rental Subtotal, Delivery Fee (when negotiated), flat workflow fee (`₹5`), 8% platform fee, refundable deposit, and direct peer chat deep link (`/messages?withUser=...`).
- **Prototype Disclosure:** Payment states (`simulated_authorized`, `simulated_captured`, `simulated_refunded`) and physical locker hardware transitions (`smartLockerStatus`) are explicitly documented in-app as **prototype simulations** rather than live payment processor/IoT hardware integrations.

### 5. Real-Time Messaging, Notifications, Wishlist & Reviews
- **Community Messaging (`/messages`):** Socket.IO live message delivery (`message:new`, `message:read`), presence indicators (`presence:update`), typing status, message container-scoped scrolling (preventing whole-page jumps), independent per-conversation unread badges, synchronized Navbar unread counts, and responsive mobile thread switching.
- **Notifications & Wishlist:** Live notification bell + dedicated `/notifications` page (type filters, mark read / mark all read, delete) and synced `/wishlist` across cards and details pages.
- **Verified Reviews & Reporting:** Completed rental participants can submit, edit, or delete verified reviews (`/reviews`) shown on Equipment Details and User Profiles, and report listings/users/reviews (`/reports`).

### 6. Role Dashboards & Trust/Safety Hub
- **Borrower Console (`/borrower-dashboard`)**: Active, pending, and completed rentals, rental savings telemetry, locker PIN status, handover reviews, and AI Negotiations management.
- **Lender Hub (`/lender-dashboard`)**: Inventory CRUD, incoming booking approvals/declines, payout/escrow telemetry, preferred location modal, and AI Agent Studio.
- **Admin Dashboard (`/admin-dashboard`)**: Platform KPIs, user suspension management, listing availability & moderation, booking oversight, review moderation, user report resolution, and immutable `AuditLog` inspection.
- **Trust, Legal & UI Experience**: Editorial typography (`Fraunces` + `Plus Jakarta Sans`), GSAP animations honoring `prefers-reduced-motion`, global `ScrollToTop`, neighborhood digest subscription, and dedicated guide pages for BorrowGuard™, Account Verification, Smart Locker Handover, Deposit & Condition Check, Community Guidelines, Terms, Privacy, and Security Audit.

---

## Project Structure

```text
Borrowhub/
├── client/                                 # React 19 + Vite 8 + Tailwind CSS 4 Frontend
│   ├── src/
│   │   ├── components/                     # Navbar, Footer, EquipmentCard, LocationSelector, AuthModal,
│   │   │                                   # ListItemModal, PreferredLocationModal, VerifyAccountModal,
│   │   │                                   # ProtectedRoute, ScrollToTop, LenderAgentPanel,
│   │   │                                   # BorrowerNegotiationsPanel, ReviewForm/List/Card, ReportForm, StarRating
│   │   ├── config/                         # Centralized VITE_API_URL startup validation & config
│   │   ├── context/                        # AuthContext, SocketContext, NotificationContext, WishlistContext
│   │   ├── data/                           # Shared BorrowHub categories list
│   │   ├── pages/                          # HomePage, ExplorePage, EquipmentDetailsPage, BookingFlowPage,
│   │   │                                   # AIAssistantPage, BorrowerDashboardPage, LenderDashboardPage,
│   │   │                                   # AdminDashboardPage, CommunityMessagingPage, WishlistPage,
│   │   │                                   # NotificationsPage, ProfilePage, VerifyEmailPage,
│   │   │                                   # ResetPasswordPage, TrustSafetyTopicPage, InfoPage
│   │   ├── services/                       # REST API client (api.js) & Socket.IO helper (messagingSocket.js)
│   │   ├── tests/                          # 13 Vitest unit & component suites
│   │   ├── utils/                          # Currency formatting & GSAP ScrollTrigger context helpers
│   │   ├── App.jsx                         # Role-aware routes & login-first gating
│   │   └── main.jsx
│   ├── .env.example
│   ├── .oxlintrc.json
│   ├── vercel.json                         # SPA fallback rewrite rules
│   └── package.json
│
└── server/                                 # Node.js + Express + Socket.IO + MongoDB Backend
    ├── docs/
    │   └── ATLAS_VECTOR_SEARCH_SETUP.md    # Vector index schema & setup guide
    ├── middleware/
    │   ├── auth.js                         # JWT verification, tokenVersion check, email verification & role guards
    │   └── rateLimiter.js                  # General API, auth, email security, geocoding & AI limiters
    ├── models/                             # User, Equipment, EquipmentEmbedding, Booking, Negotiation,
    │   │                                   # NegotiationOffer, AgentConfiguration, AgentExecutionLog,
    │   │                                   # Message, Notification, Wishlist, Review, Report, AuditLog,
    │   │                                   # Subscriber, LocationSchema
    ├── routes/                             # authRoutes, equipmentRoutes, locationRoutes, bookingRoutes,
    │   │                                   # aiRoutes, agentRoutes, negotiationRoutes, messageRoutes,
    │   │                                   # notificationRoutes, wishlistRoutes, reviewRoutes,
    │   │                                   # reportRoutes, adminRoutes, uploadRoutes, statsRoutes
    ├── scripts/
    │   └── reindexEquipmentEmbeddings.js   # Cursor-batched, lock-guarded & resumable embedding backfill CLI
    ├── services/
    │   ├── bookingService.js               # Transactional overlap locking & authoritative pricing calculator
    │   ├── geocodingService.js             # Cached Nominatim / LocationIQ / Geoapify geocoder
    │   └── ai/                             # embeddingService, retrievalService, ragService, borrowerAgentService,
    │                                       # lenderAgentService, agentPolicyService, agentToolRegistry,
    │                                       # agentOrchestrator, negotiationService, agentApprovalService
    ├── tests/                              # api.test.js, location.test.js, rag.test.js, agents.test.js, negotiations.test.js
    ├── utils/                              # locationValidator, messageService, notifications, realtime,
    │                                       # sendEmail (Brevo), transactionRunner, urlValidator
    ├── seed.js                             # Opt-in seed helper (never runs automatically on startup)
    ├── server.js                           # Express + HTTP + Socket.IO server entry point
    ├── .env.example
    └── package.json
```

---

## Frontend Routes

| Access | Route(s) | Page |
| :--- | :--- | :--- |
| **Public** | `/` | Homepage (Live telemetry, budget slider, featured gear, AI showcase) |
| **Public** | `/verify-email`, `/verify-email/:token` | Email verification confirmation flow |
| **Public** | `/reset-password/:token` | Password reset form |
| **Public** | `/trust-safety`, `/trust-safety/borrowguard`, `/trust-safety/account-verification`, `/trust-safety/smart-locker`, `/trust-safety/deposit-condition`, `/trust-safety/community-guidelines` | Trust & Safety guides & disclosures |
| **Public** | `/terms`, `/privacy`, `/security` | Terms of Service, Privacy Policy & Security Overview |
| **Authenticated (Verified)** | `/explore`, `/equipment/:id`, `/booking/:id` | Marketplace search + GPS filter, item details & booking workflow |
| **Authenticated (Verified)** | `/ai-planner`, `/messages`, `/wishlist`, `/notifications`, `/profile` | Borrower AI Planner, live messaging, saved gear, alerts & profile |
| **Role-Restricted** | `/borrower-dashboard`, `/lender-dashboard`, `/admin`, `/admin-dashboard` | Borrower Console, Lender Hub, Admin Moderation Console |

---

## API Overview

Base prefix: `/api` (with Helmet security headers, strict CORS allowlists, and `apiLimiter` capped at `1000 req / 15 min` per IP alongside tighter per-feature limiters):

- **`/api/health`**: Service and MongoDB readiness check.
- **`/api/auth`**: Registration (`authLimiter`), login (`authLimiter`), session check (`/me`), email verification (`/verify-email/:token`, `/resend-verification` via `emailSecurityLimiter`), password reset (`/forgot-password`, `/reset-password/:token` via `emailSecurityLimiter`), profile/location updates, password change, and peer directory.
- **`/api/equipment`**: Standard catalog search/filter, `/nearby` MongoDB `$geoNear` (`2dsphere`) endpoint, CRUD with GeoJSON validation and automatic embedding sync, and smart price estimation.
- **`/api/location`**: Geocoding search and reverse-geocoding (`geocodeLimiter`: `30 req / min`).
- **`/api/bookings`**: Transactional booking creation (`requireVerifiedEmail`), listing, detail retrieval (PIN-isolated while pending), and lifecycle status updates.
- **`/api/ai`**: RAG semantic search (`/rag/search`), Borrower AI Agent (`/agent/chat`), and Gear Planner (`/plan`) (`aiLimiter`: `30 req / min`).
- **`/api/agent`**: Lender AI Agent tool registry, policy configuration (`manual`/`assisted`/`autonomous`), dry-run offer evaluator, and activity logs.
- **`/api/negotiations`**: Negotiation initiation, messages, counter-offers, dual approval (creating bookings atomically), reject, and cancel (`requireVerifiedEmail`, `aiLimiter` on mutations).
- **`/api/messages`**: Unread counts, conversation list with unread counts, paginated threads, mark-read, and message creation.
- **`/api/notifications`**, **`/api/wishlist`**, **`/api/reviews`**, **`/api/reports`**, **`/api/admin`**, **`/api/upload`**, **`/api/stats`**.

---

## Local Development Quickstart

### Prerequisites
- **Node.js** >= 18.0.0 (tested on Node 22)
- **MongoDB** >= 6.0 configured as a replica set (`rs0`) for booking transactions — or a MongoDB Atlas cluster URI

### 1. Install Dependencies
```bash
git clone https://github.com/Vishal4256/BorrowHub.git
cd Borrowhub

cd server && npm install
cd ../client && npm install
```

### 2. Configure Environment Variables
Create `server/.env` based on [server/.env.example](file:///C:/Users/visha/OneDrive/Desktop/Borrowhub/server/.env.example):

```env
PORT=5000
NODE_ENV=development
MONGO_URI=mongodb://127.0.0.1:27017/borrowhub?replicaSet=rs0
MONGO_DB_NAME=borrowhub
JWT_SECRET=replace_with_32_plus_char_secret
ADMIN_SECRET_KEY=replace_with_admin_secret
CLIENT_URL=http://localhost:5173
FRONTEND_URL=http://localhost:5173

# Geocoding (Nominatim default needs no key; provide valid app contact in User-Agent)
GEOCODING_PROVIDER=nominatim
GEOCODER_USER_AGENT=BorrowHub/1.0 (https://your-app.vercel.app; contact@example.com)

# Optional Services (app falls back cleanly if omitted during local dev)
GEMINI_API_KEY=
GEMINI_MODEL=gemini-2.5-flash
GEMINI_EMBEDDING_MODEL=gemini-embedding-001
EMBEDDING_DIMENSIONS=768
MONGODB_VECTOR_SEARCH_ENABLED=false
MONGODB_VECTOR_INDEX_NAME=equipment_vector_index

CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=

BREVO_API_KEY=
BREVO_SENDER_EMAIL=
BREVO_SENDER_NAME=BorrowHub
```

Create `client/.env.development` (or copy [client/.env.example](file:///C:/Users/visha/OneDrive/Desktop/Borrowhub/client/.env.example) to `client/.env`):

```env
VITE_API_URL=http://localhost:5000/api
# Optional: VITE_SOCKET_URL=http://localhost:5000
```

### 3. Start Backend & Frontend
```bash
# Terminal 1 — Backend API + Socket.IO (http://localhost:5000)
npm --prefix server run dev

# Terminal 2 — Frontend Vite Dev Server (http://localhost:5173)
npm --prefix client run dev
```

---

## Testing, Linting & Production Build

### Frontend (`client/`)
```bash
# Run all 13 Vitest unit & UI test suites (52 tests)
npm --prefix client test

# Run OxLint check (0 errors)
npm --prefix client run lint

# Build production bundle
npm --prefix client run build
```

### Backend (`server/`)
> **Note:** Backend integration tests use MongoDB multi-document transactions (`bookingService.js`, `adminRoutes.js`, `agentApprovalService.js`), so `MONGO_TEST_URI` / `MONGO_URI` must point to an isolated MongoDB **replica set** (`?replicaSet=rs0`) or dedicated test cluster — never point tests at your production database.

```bash
# Run all 5 backend integration suites sequentially (36 tests total)
npm --prefix server test

# Individual suites:
npm --prefix server run test:location
npm --prefix server run test:rag
npm --prefix server run test:agents
npm --prefix server run test:negotiations
```

---

## Production Deployment & Safe RAG Activation

### 1. Frontend — Vercel
- Import repository in Vercel with **Root Directory** set to `client` (uses [client/vercel.json](file:///C:/Users/visha/OneDrive/Desktop/Borrowhub/client/vercel.json)).
- Build Command: `npm run build` | Output Directory: `dist`.
- Set Vercel Environment Variable:
  - `VITE_API_URL=https://<your-render-service>.onrender.com/api`

### 2. Backend — Render
- Create a **Web Service** on Render with **Root Directory** set to `server`.
- Build Command: `npm install` | Start Command: `npm start` | Health Check Path: `/api/health`.
- Configure production environment variables (`NODE_ENV=production`, `MONGO_URI`, `MONGO_DB_NAME=borrowhub`, `JWT_SECRET`, `ADMIN_SECRET_KEY`, `CLIENT_URL`, `FRONTEND_URL`, `CLOUDINARY_*`, `GEMINI_API_KEY`, `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME`, `GEOCODING_PROVIDER`, `GEOCODER_USER_AGENT`).
- Verify your Render outbound IP addresses are authorized in Brevo (or Brevo IP allowlisting configured) and test signup + password reset email delivery live from Render.

### 3. Safe MongoDB Atlas Vector Search Activation Sequence
Follow this order when enabling semantic Atlas `$vectorSearch` on production without disrupting live searches (see [ATLAS_VECTOR_SEARCH_SETUP.md](file:///C:/Users/visha/OneDrive/Desktop/Borrowhub/server/docs/ATLAS_VECTOR_SEARCH_SETUP.md) for the JSON index definition):

1. Deploy backend to Render with `MONGODB_VECTOR_SEARCH_ENABLED=false` (live traffic safely uses structured/cosine ranking).
2. Confirm your Atlas Vector Search index on `borrowhub.equipmentembeddings` is `READY` (`numDimensions: 768`, `similarity: "cosine"`).
3. Run the hardened backfill from `server/` (cursor-batched, safe retries, lock-guarded, resumable):
   ```bash
   node scripts/reindexEquipmentEmbeddings.js
   # Resume after an interruption:
   node scripts/reindexEquipmentEmbeddings.js --resume
   ```
4. Verify `equipmentembeddings` documents contain synced `768`-dim vectors and confirm `MONGODB_VECTOR_INDEX_NAME` on Render matches your exact Atlas index name (e.g., `autoembed_index` or `equipment_vector_index`).
5. Set `MONGODB_VECTOR_SEARCH_ENABLED=true` on Render and verify `/api/ai/agent/chat` reports `retrievalMode: "atlas_vector"` and `providerStatus: "active"`.

---

## License
ISC License — Built for open, trustworthy community equipment sharing.
