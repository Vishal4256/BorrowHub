# BorrowHub — Trust & Safety Footer Links & GitHub Sync Report

**Date:** December 9, 2026  
**Workspace:** `c:\Users\visha\OneDrive\Desktop\Borrowhub`  
**Git Branch:** `main` (synced with `origin/main` at `0d0e274`; pre-sync local Trust & Safety work backed up at `backup/trust-safety-pre-sync-20261209` `214eb64`)

---

## 1. GitHub Sync Summary (`origin/main`)

Before finalizing the Trust & Safety fix, local `main` (`eb9ebb0`) was synchronized with the latest commits on GitHub `origin/main` (`eb9ebb0..0d0e274`) without discarding local work:

- **`c1753db`** — *Updated User Dashboard*
- **`98e09ad`** — *Resolved merge conflicts and integrated main branch*
- **`0d0e274`** — *Updated BorrowHub features* (adds persistent Wishlist, Verified Ratings & Reviews, Booking/Review Notifications, Socket.IO real-time messaging, Profile Management, Reporting & Admin AuditLog moderation, transactional booking concurrency, Indian Rupee `₹` `formatCurrency` formatting, and semantic `@theme` tokens in `client/src/index.css`)

Updated dependencies (`socket.io-client` in `client` and `socket.io` in `server`) were installed cleanly (`npm install`).

---

## 2. Root Cause of the Trust & Safety Footer Issue

1. All five **Trust & Safety** links in `client/src/components/Footer.jsx` (and the BorrowGuard™ footer badge link) pointed to the single route `/trust-safety` using URL fragment hashes (`#borrowguard`, `#id-verification`, `#smart-lockers`, `#deposit-protection`, `#guidelines`), opening only one combined summary list inside `client/src/pages/InfoPage.jsx` instead of dedicated topic guides.
2. There were no dedicated routes in `client/src/App.jsx` or standalone guide pages tailored to each Trust & Safety topic.
3. The combined `InfoPage.jsx` summary did not yet reflect the merged email verification (`isEmailVerified`, `/verify-email/:token`), forgot/reset password (`tokenVersion` session invalidation), transactional booking concurrency, `₹5.00` (`formatCurrency(5)`) fee display, or in-app moderation/reporting (`/api/reports`).

---

## 3. Files Changed & Created

| File | Action | Purpose |
| --- | --- | --- |
| `client/src/pages/TrustSafetyTopicPage.jsx` | Created | Dedicated, theme-aligned topic guide page for all 5 Trust & Safety sections (`borrowguard`, `account-verification`, `smart-locker`, `deposit-condition`, `community-guidelines`), including simulation disclosures, live account verification CTA, GSAP reveal with cleanup, and guide switcher. |
| `client/src/components/Footer.jsx` | Modified | Updated the BorrowGuard™ badge link and all 5 Trust & Safety links to point directly to their independent routes while preserving semantic color tokens (`primary`, `primary-container`, `on-surface`). |
| `client/src/App.jsx` | Modified | Imported `TrustSafetyTopicPage` and registered all 5 dedicated `/trust-safety/*` routes alongside preserved `/trust-safety`, `/terms`, `/privacy`, `/security`, `/profile`, `/wishlist`, `/notifications`, `/admin`, and `/admin-dashboard` routes. |
| `client/src/pages/InfoPage.jsx` | Modified | Updated the `/trust-safety` overview blocks with accurate `₹5.00` fee, email verification, simulated locker/condition status, and reporting wording, plus added `"Read full guide →"` links to each dedicated route. |
| `client/src/tests/UITransformation.test.jsx` | Modified | Added assertions verifying all 5 Trust & Safety `href` attributes in `Footer` and rendering + truthful disclosure checks for all 5 views of `TrustSafetyTopicPage` alongside all existing tests from `origin/main`. |

---

## 4. Routes Created & Preserved

### Dedicated Routes Created
- `/trust-safety/borrowguard` — **BorrowGuard™ Escrow Workflow** (`POST /api/bookings` fee math: `dailyRate × days + ₹5.00 + 8%`, `paymentStatus` lifecycle, transactional overlap reservation, explicit sandbox disclaimer)
- `/trust-safety/account-verification` — **Account & Email Verification** (`isEmailVerified`, 10-minute verification token & 60s cooldown via Brevo HTTP API, `403 EMAIL_NOT_VERIFIED` restrictions, 2-minute single-use password resets, `tokenVersion` JWT/socket revocation, interactive Sign-In / Verify modal trigger)
- `/trust-safety/smart-locker` — **Smart Locker Handover Workflow** (approval/Instant-Book gating, `sanitizeBooking()` PIN hiding on `pending` bookings, 4-digit PIN assignment, 4-stage lifecycle, explicit physical-hardware simulation disclosure)
- `/trust-safety/deposit-condition` — **Deposit & Condition Check** (`equipment.deposit` / `depositHeld` separation from lender earnings, 3-point `handoverChecklist`, strict `isValidImageUrl` check rejecting SVGs/unsafe schemes, completed return settlement & verification boundaries)
- `/trust-safety/community-guidelines` — **Community Guidelines** (respectful participant-scoped chat up to 2,000 chars, honest listings/GPS/manual locations, active-booking deletion locks, `/api/reports` & Admin Moderation / `AuditLog` / `trustTier: Suspended` session locks)

### Preserved Routes
- `/trust-safety` (overview hub with links to each dedicated guide), `/terms`, `/privacy`, `/security`, `/profile`, `/wishlist`, `/notifications`, `/admin`, `/admin-dashboard`, and existing app routes.
- Direct URL access & browser refresh on nested `/trust-safety/*` paths remain supported via `client/vercel.json` (`"rewrites": [{ "source": "/(.*)", "destination": "/index.html" }]`) and global `<ScrollToTop />`.

---

## 5. Tests Executed (Actual Results After Final Edits)

1. **Frontend Unit & Component Tests (`npm --prefix client test` / Vitest):**
   - **39 / 39 passed** across **10 test files** (`apiConfig.test.js` 5, `ReportForm.test.jsx` 2, `WishlistContext.test.jsx` 3, `ReviewForm.test.jsx` 2, `NotificationsPage.test.jsx` 2, `CommunityMessagingPage.test.jsx` 2, `ProfilePage.test.jsx` 2, `AdminDashboardPage.test.jsx` 4, `LocationSystem.test.jsx` 7, `UITransformation.test.jsx` 10).
2. **Frontend Linter (`npm --prefix client run lint` / OxLint):**
   - **0 errors**, 16 pre-existing warnings across `origin/main` files (0 warnings or errors in Trust & Safety files).
3. **Frontend Production Build (`npm --prefix client run build` / Vite):**
   - **Passed** (`2036` modules transformed in `2.88s`; generated `dist/index.html`, `dist/assets/index-D-nkmcqR.js` `399.48 kB`).
4. **Live Chrome Verification (`launch_trust_safety_qa.mjs` against `vite preview`):**
   - Clicked all 5 footer Trust & Safety links from `/`: all 5 navigated to exact routes with `scroll (0, 0)`.
   - Direct navigation/reload check on all 5 `/trust-safety/*` URLs: **5 / 5 passed**.
   - Browser `goBack()` / `goForward()` history navigation: **passed**.
   - Preserved `/trust-safety` overview route check: **passed**.
   - Mobile `375px` horizontal overflow check across all 5 routes: **0 failures**.
   - Runtime `consoleErrors` and `pageErrors`: **0**.
5. **Backend Tests (`npm --prefix server test` against local `mongodb://127.0.0.1:27017/borrowhub_test`):**
   - **15 / 23 passed**, **8 failed** (all 8 failures are inside `origin/main`'s `server/tests/api.test.js`, while **6 / 6** `location.test.js` suites + **9 / 17** `api.test.js` subtests passed).
   - **Root causes of the 8 backend test failures on local standalone MongoDB:**
     - `server/utils/transactionRunner.js` requires a MongoDB replica set; standalone local `127.0.0.1:27017` returns `503 TRANSACTIONS_UNAVAILABLE` on booking creation (`POST /api/bookings` in Tests 4, 4j, 5, 6, 12), which leaves `bookingId = null` in dependent subtests (`4j`, `5`, `6`).
     - Test 4 asserts `400` for lender self-booking, whereas updated `POST /api/bookings` enforces `req.user.role === 'borrower'` (`403`) before checking ownership.
     - Tests 8, 11, and 11-Security assert equipment count `4` where `5` documents existed (`5 !== 4`).

---

## 6. Remaining Simulated Services & Limitations

- **Simulated Services (Explicitly Disclosed on Pages):**
  - `paymentStatus` (`simulated_authorized`, `simulated_captured`, `simulated_refunded`) — no live Stripe/Razorpay card gateway or bank escrow custody.
  - `smartLockerStatus` (`simulated_ready`, `simulated_unlocked`, `simulated_locked_return`) — 4-digit PINs and authorization persist in MongoDB, while physical locker hardware/relays are simulated.
  - `conditionScan.status` (`simulated_verified`) — image URLs validate and persist on the booking record without computer-vision hardware inspection.
- **Verification Scope:**
  - Account verification validates registered email addresses via Brevo transactional links; government/campus photo ID upload verification is not yet implemented.
- **Pre-Deploy Note:**
  - Changes have **not** been committed, pushed to `origin/main`, or deployed to Vercel/Render pending your explicit approval.
  - In production, MongoDB Atlas provides replica-set transaction support required by `bookingRoutes.js`; local test runs require a replica-set MongoDB URI in `MONGO_TEST_URI` for booking transaction tests (`4`, `4j`, `5`, `6`, `12`) to pass.
