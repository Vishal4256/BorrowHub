# BorrowHub — UI/UX, GSAP Animation & Navigation Report

## 1. Visual Design System & Page Coverage
BorrowHub consistently applies the product palette and typography across all 12 application routes:
- **Colors:** Deep Forest Green (`#123C32`), Emerald (`#18A874`), Soft Mint (`#E8F5EE`), Warm Off-White (`#FAFBF8`), Golden Accent (`#F4C76B`), Charcoal (`#202B27`), Muted Grey (`#78857F`).
- **Typography:** `Plus Jakarta Sans` (`--font-sans` / `--font-display`) with tabular numerals (`tabular-nums`) on currency, ratings, distances, and KPIs.
- **UI Refinements Completed:**
  - Removed blocking browser `alert()` and `window.confirm()` dialogs in `LenderDashboardPage`, `BookingFlowPage`, and `CommunityMessagingPage`, replacing them with accessible inline alerts (`role="alert"`) and inline two-step `"Confirm / Cancel"` delete controls.
  - Added an **Active & Completed Loans** list section on `LenderDashboardPage` with direct `"Manage →"` links to `/booking/:id`.
  - Wired `"Message Lender"` on `EquipmentDetailsPage` to `/messages?withUser=<lenderId>` so borrower inquiries open the right conversation automatically.
  - Added `/admin-dashboard` (`AdminDashboardPage.jsx`) for admin users with KPI cards, user moderation table, equipment visibility toggle, and booking oversight table.

---

## 2. GSAP & ScrollTrigger Implementation
Implemented safely through `client/src/utils/gsapAnimations.js` using `gsap.context()` cleanup on unmount:
- **Homepage (`HomePage.jsx`):** Staggered hero typography and CTA timeline (`.hero-stagger`), composed showcase card entrance (`.hero-showcase`), desktop-only subtle hero parallax (`>= 768px` only via `isSmallViewport()`), scroll-triggered section reveals (`.home-reveal`), and scroll-triggered `animateNumberCount` KPI counters.
- **Marketplace (`ExplorePage.jsx`):** Staggered entrance on `.equipment-card` results and filter transitions without layout shift.
- **Equipment Details (`EquipmentDetailsPage.jsx`):** Gallery thumbnail fade/scale transition and sticky booking summary entrance.
- **Dashboards (`BorrowerDashboardPage.jsx`, `LenderDashboardPage.jsx`, `AdminDashboardPage.jsx`):** Staggered KPI stat-card entrances and `animateNumberCount` numeric roll-ups.
- **Booking Hub (`BookingFlowPage.jsx`):** Animated progress bar + stage card transitions across `pending` → `approved` → `active` → `completed`.
- **Navbar & Footer (`Navbar.jsx`, `Footer.jsx`):** Account dropdown and mobile drawer transitions, CSS underline transitions (`.nav-link-underline`), and Footer scroll reveal.
- **Reduced Motion Compliance:** Both `prefersReducedMotion()` in JS and `@media (prefers-reduced-motion: reduce)` in `client/src/index.css` disable animations cleanly so all elements settle visibly (`opacity: 1`).

---

## 3. Navigation & Scroll-to-Top Fix Verification
- **Root Cause Found:** Navigating from tall pages (such as scrolled Homepage bottom or Footer links) left destination views scrolled halfway down due to missing global scroll restoration and browser scroll-anchoring/focus retention on persistent `<Navbar>` / `<Footer>` links.
- **Fix Implemented:**
  - Created `client/src/components/ScrollToTop.jsx` mounted inside `<Router>` in `client/src/App.jsx`.
  - Uses `useLocation()` (`pathname`, `hash`) with `useLayoutEffect` (blurs retained link focus, calls `ScrollTrigger.clearScrollMemory?.()`, resets `(0, 0)`) and `useEffect` (double `requestAnimationFrame` + `ScrollTrigger.refresh()`).
  - Explicitly set `scroll-behavior: auto` and `overflow-anchor: none` on `html` in `client/src/index.css` so browsers do not anchor scroll offsets to the persistent footer.
  - Preserves `#hash` fragment scrolling for `/trust-safety#<section>` footer anchors.
- **Verified Browser Results:** Scrolling Homepage to bottom and navigating via Footer (`Terms of Service` -> `/terms`) and Navbar (`Explore` -> `/explore`) consistently landed at `{ x: 0, y: 0 }` in headless Google Chrome.
