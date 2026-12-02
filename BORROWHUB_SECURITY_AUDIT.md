# BorrowHub — Application Security Audit Report

## 1. Security Controls Audited & Verified

| Domain | Mechanism & Findings | Status |
| --- | --- | --- |
| **Authentication & Passwords** | `User.js` pre-save bcrypt hashing (`saltRounds: 10`), `-password` projection across `/me`, `/users`, and `/admin/overview`; 7-day HMAC JWT signed with `JWT_SECRET` (throws if missing in `production`). | Verified |
| **Role Escalation Defense** | Public `POST /api/auth/register` rejects `role: 'admin'` unless `x-admin-key` matches `process.env.ADMIN_SECRET_KEY` (`403 Forbidden`). Tested in `api.test.js` Test 2. | Verified |
| **Admin RBAC & Moderation** | New `/api/admin/*` router strictly applies `protect, adminOnly` (`401` unauthenticated, `403` non-admin). Prevents self-moderation; enforces `'Suspended'` lock inside `protect` and `POST /login`. | Fixed & Verified |
| **Mass-Assignment Defense** | Discovered `PUT /api/equipment/:id` previously merged `req.body` via `Object.assign`, allowing spoofing of `rating` / `reviewsCount`. Fixed with explicit field whitelist and non-negative numeric checks (`Test 11c`). | Fixed & Verified |
| **IDOR & Ownership Isolation** | Equipment edit/delete checks `item.lender === req.user._id || admin`; booking view/status checks borrower/lender/admin party; `/api/messages` strictly filters `$or: [{ sender: req.user._id }, { recipient: req.user._id }]`. | Verified |
| **Locker PIN Confidentiality** | `sanitizeBooking()` strips `lockerPin` for borrowers while `status === 'pending'`; PIN generated only on approval or instant-book. | Verified |
| **Booking State & Availability Locks** | Added `equipment.isAvailable === false` rejection on `POST /api/bookings`, ObjectId guard on `PATCH /api/bookings/:id/status`, `isValidImageUrl()` validation on `conditionScanProof`, plus existing overlap (`409`) & self-book (`400`) checks. | Fixed & Verified |
| **Upload & XSS Hygiene** | `uploadRoutes.js` restricts MIME + extension to `.jpg/.jpeg/.png/.webp/.gif` (blocks `.svg` & scripts), enforces 5 MB max; `urlValidator.js` blocks `javascript:`, `data:`, traversal, and `.svg` image URLs. | Verified |
| **API Hardening & Rate Limits** | Helmet headers (`X-Content-Type-Options: nosniff`), origin-checked CORS (`vercel.app` & `CLIENT_URL`), 2 MB body cap, rate limiters for auth (`50/15m`), general API (`300/15m`), and geocoding (`30/1m`). Express error handler now propagates `err.status` cleanly (`4xx` on invalid JSON). | Fixed & Verified |
| **Location Privacy** | Browser GPS triggered only on button click; `User.preferredLocation` excluded from `/api/auth/users` and `/api/admin/overview`. | Verified |

---

## 2. Known Security & Verification Gaps (Updated Post PR #1 Integration)
1. **Email Verification & Password Reset Live Status:** Implemented via Brevo (`BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `FRONTEND_URL`), hashed tokens (`sha256`), cooldowns (`60s`), `requireVerifiedEmail` middleware (`403 EMAIL_NOT_VERIFIED`), and `tokenVersion` JWT invalidation on password reset (fixed Mongoose `.select('-password +tokenVersion')` projection bug in `auth.js` and `authRoutes.js` `/login`). Note: Live inbox delivery depends on valid Brevo credentials and sender domain configuration on Render.
2. **Government / Campus ID Document Check (KYC) Not Implemented:** Verification validates email ownership rather than government/student photo ID documents. Admins can adjust `trustTier` or suspend accounts in `/admin-dashboard`.
3. **Public Unauthenticated AI Endpoint:** `POST /api/ai/plan` is intentionally open for guest planning and sits under the global `300 req / 15 min` API rate limiter; high production traffic against a paid Gemini key should add a tighter dedicated limiter on `/api/ai`.
