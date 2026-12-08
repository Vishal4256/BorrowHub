# BorrowHub Updates

This timeline summarizes the completed updates visible in the repository history through December 2, 2026, plus modules completed in this work session. It does not treat planned features as completed work.

## Update 1 — Application foundation

- Set up the React/Vite client and Express/MongoDB server.
- Added the core marketplace screens and flows for authentication, equipment listings, exploration, booking, borrower and lender dashboards, messaging, and the AI assistant.
- Added API routes, database models, seed data, and backend tests.
- Added deployment configuration and environment-variable examples for the client and server.

## Update 2 — Deployment and authentication improvements

- Added production build and deployment support for the Vercel/Render setup.
- Improved registration and login validation, role-based redirects, and user-facing error messages.
- Added password visibility controls and a confirm-password field.
- Fixed authentication modal state and hook ordering issues.

## Update 3 — Booking and interface fixes

- Improved the mobile messaging interface.
- Added booking date limits and additional booking edge-case validation.
- Fixed listing updates so equipment details refresh after an edit.
- Improved in-app authentication validation.

## Update 4 — Location discovery

- Added GPS-based and manual location discovery, location preferences, and location-aware equipment search.
- Added geocoding support and location validation on the server.
- Added location-related automated tests.

## Update 5 — Production API configuration

- Centralized frontend API URL selection so production builds use the configured backend URL.
- Updated the environment example and Vite development proxy configuration.
- Added tests for API URL configuration.

## Update 6 — Password reset and email verification

- Added email verification flows and verification pages.
- Added forgot-password and reset-password flows.
- Added email delivery support and token handling for these account flows.
- Tightened relevant authentication and account-related request handling.

## Update 7 — Profile management

- Added editable borrower/lender profile details, profile photo upload, and verified preferred-location editing.
- Added profile ratings, review counts, completed-rental counts, account role, verification status, and join date.
- Added secure password changes that clear outstanding reset tokens and invalidate existing sessions.
- Added authenticated profile and change-password API endpoints, plus a My Profile route and navigation links.
- Profile UI tests, all client tests, production build, and backend syntax checks pass. Backend integration tests still need rerunning against an isolated test MongoDB; the local MongoDB service is unavailable in this environment.

## Update 8 — Persistent wishlist

- Added a MongoDB wishlist model with a unique user/equipment index and authenticated, paginated endpoints.
- Added batched saved-ID loading, synchronized heart buttons across equipment cards and details, and wishlist page/counter navigation.
- Added guest login prompting and retained wishlist entries for temporarily unavailable listings.
- All client tests, production build, and backend syntax checks pass. Backend integration tests remain pending an isolated test MongoDB.

## Update 9 — Verified ratings and reviews

- Added booking-linked reviews for equipment and rental participants, with verified-email and completed-booking checks.
- Added review create/edit/delete and admin moderation endpoints, public paginated review lists, and rating recalculation for equipment and users.
- Added review forms, rating summaries, and review displays on equipment details and profiles, with completed-booking entry points in both dashboards.
- All 19 client tests, the production build, and backend syntax checks pass. Backend review integration tests are present but remain unexecuted because no isolated local MongoDB service is available.

## Update 10 — Booking notifications

- Added persistent booking notifications for new requests and booking lifecycle updates.
- Added authenticated, user-scoped notification APIs with pagination, per-item read state, and mark-all-as-read.
- Added a notifications page, unread badge, and refreshes after booking actions.
- All 21 client tests, the production build, backend syntax checks, and diagnostics pass. Backend integration tests remain unexecuted because no isolated local MongoDB service is available.

## Update 11 — Real-time messaging

- Added shared authenticated Socket.IO state for presence, unread counts, typing indicators, read receipts, and session revocation.
- Added persisted, idempotent message delivery, conversation history/read APIs, pagination, reconnect synchronization, and REST fallback.
- Lazy-loaded the messaging page. Client tests and the production build passed at the time; MongoDB-backed API tests remained blocked because the isolated local MongoDB service was unavailable.

## Update 12 — Admin dashboard

- Expanded the administrator-only dashboard with user search/details/suspension, listing moderation, booking management, reports, analytics, and audit history.
- Added protected admin APIs and audit records for management actions. Suspension invalidates tokens and disconnects active user sockets; last-admin suspension is guarded against concurrent changes.
- Added reporting for equipment, messages, reviews, and users, with user-facing report forms and administrator report handling.
- Test-mode database selection uses only `MONGO_TEST_URI` or local `borrowhub_test`, never the configured application database.

## Update 13 — Booking availability and concurrency

- Pending booking requests may overlap; only approved/active bookings reserve dates.
- Booking creation and approval recheck availability transactionally. Transaction-required operations return a controlled service-unavailable response when the MongoDB deployment does not support transactions; no process-local concurrency fallback is used.
- Date-aware marketplace searches exclude dates reserved by approved/active bookings. Availability edits and moderation update the shared booking version used by booking transactions.
- API integration coverage was updated for overlapping pending requests and conflicting approvals, but could not be executed because local MongoDB is unavailable.

## Update 14 — Current client and backend work

- Added review notifications and expanded notification UI with filtering, deletion, unread counts, and REST polling fallback.
- Added message retry protection with `clientMessageId`, conflict detection for reused IDs, recipient/booking authorization checks, message size limits, read state, conversation previews, and unread counts.
- Added report and audit-log storage, protected report APIs, administrator review/moderation workflows, and user-facing report submission.
- Client tests: **29 passed across 9 files**. The production build passes but reports a 541.59 KB main chunk, above Vite's 500 KB warning threshold. Client lint exits successfully with warnings.
- Server JavaScript syntax checks and `git diff --check` pass. MongoDB-backed API tests remain unverified: the local test database is unavailable (`ECONNREFUSED 127.0.0.1:27017`).

## Current working-tree note

The package manifests and lockfiles contain Socket.IO dependencies required by the messaging implementation. The API integration test bootstrap is guarded to use only an isolated test database; do not point destructive test runs at the configured application database.
