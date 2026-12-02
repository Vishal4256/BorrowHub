# BorrowHub — Functional & Automated Test Report

**Environment:** Isolated local QA backend + `mongodb://127.0.0.1:27017/borrowhub_test` (no production records touched).

---

## 1. Automated Test Suites Summary (Executed After Final Edit)

| Suite | Command | Result | Coverage |
| --- | --- | --- | --- |
| Frontend Unit & Integration | `npm --prefix client test` | **17 / 17 passed** (`3` files) | `apiConfig.test.js` (5), `UITransformation.test.jsx` (5), `LocationSystem.test.jsx` (7) |
| Frontend Linter | `npm --prefix client run lint` | **0 errors**, 1 warning | Pre-existing `react(only-export-components)` warning on `useAuth` in `AuthContext.jsx:83` |
| Frontend Production Build | `npm --prefix client run build` | **Passed (`1.87s`)** | `52` modules transformed cleanly with split `vendor-react` & `vendor-gsap` chunks |
| Backend Integration & Security | `npm --prefix server test` | **17 / 17 passed** (`2` suites) | `api.test.js` (11), `location.test.js` (6) |

---

## 2. Live Headless Chrome End-to-End Verification (`task-762`)

Executed via Playwright Chromium against live Express (`localhost:5056`) + Vite (`localhost:5175`):
1. **Navigation Scroll Reset (`ScrollToTop`):**
   - Scrolled Homepage to footer, clicked `Terms of Service` -> arrived at `/terms` at **`(x: 0, y: 0)`**.
   - Scrolled `/terms` to bottom, clicked `Explore` -> arrived at `/explore` at **`(x: 0, y: 0)`**.
2. **Footer Digest Persistence & Duplicate Handling:**
   - Invalid email (`not-valid`) rejected inline with `"Please enter a valid email address."`.
   - New email saved via `POST /api/stats/subscribe` (`201 Created`) -> `"Subscribed ... to local digest alerts."`.
   - Duplicate submission (case-insensitive) handled via `409 Conflict` -> `"... is already subscribed to digest alerts."`.
3. **End-to-End Booking Lifecycle & Pricing Parity:**
   - Verified pre-booking checkout math on `EquipmentDetailsPage`: 2 days × `$55/day` (`$110.00`) + `$5.00` BorrowGuard + `8%` fee (`$8.80`) = **`$123.80`** matching saved backend booking record.
   - Borrower submission created `PENDING` booking on `/booking/:id` with **locker PIN hidden** (`"Generated upon approval"`).
   - Lender logged in on `/lender-dashboard` and clicked `Approve`, generating the dynamic 4-digit locker PIN.
   - Borrower opened `/booking/:id` (`Status: APPROVED`), confirmed pickup (`Status: ACTIVE`), attached condition photo proof, and completed return (`Status: COMPLETED`).
4. **Lender AI Price Suggest:**
   - Opened `ListItemModal` (`List New Gear`), clicked `AI Price Suggest`, verified backend `POST /api/ai/smart-price` populated suggested daily rate and methodology hint.
5. **Admin RBAC & Moderation UI:**
   - Non-admin borrower visiting `/admin-dashboard` rendered `"Administrative Privileges Required"`.
   - Admin user logged into `/admin-dashboard`, viewed real DB KPIs, hid listing via `Hide Listing`, and restored via `Restore Listing`.
6. **Responsive Breakpoints, Images & Console Checks (`375px`, `430px`, `768px`, `1280px`, `1440px` across 5 routes = 25 checks):**
   - **Horizontal overflow failures:** `0` (`overflowFailures: []`).
   - **Broken visible images:** `0` (`brokenImages: []`).
   - **Uncaught page errors & HTTP 5xx:** `0` (`pageErrors: []`, `http5xx: []`).
   - **Console:** `0` unexpected errors (one intentional HTTP `409 Conflict` network log from testing duplicate newsletter signup).

---

## 3. Observations & Sandbox Notes
- During offline/sandbox runs of `server test`, Gemini API calls time out/fail to reach `generativelanguage.googleapis.com` as expected without internet access, and `POST /api/ai/plan` transparently returns the `local-db-catalog-matcher` fallback disclosure (`Test 7` passed).
- Live interactive GPS (`navigator.geolocation` prompt) was unit-tested via mocked browser geolocation (`LocationSystem.test.jsx`); manual Nominatim search (`"Phagwara"`) and radius filtering (`5 km` – `50 km`) were verified in Chrome.
