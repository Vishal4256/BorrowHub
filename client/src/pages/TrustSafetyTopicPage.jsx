import React, { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { formatCurrency } from '../utils/formatCurrency';
import { runGsapContext } from '../utils/gsapAnimations';

const TOPIC_NAV = [
  { slug: 'borrowguard', path: '/trust-safety/borrowguard', label: 'BorrowGuard™ Escrow', icon: 'verified_user' },
  { slug: 'account-verification', path: '/trust-safety/account-verification', label: 'Account Verification', icon: 'badge' },
  { slug: 'smart-locker', path: '/trust-safety/smart-locker', label: 'Smart Locker Handover', icon: 'lock' },
  { slug: 'deposit-condition', path: '/trust-safety/deposit-condition', label: 'Deposit & Condition Check', icon: 'account_balance_wallet' },
  { slug: 'community-guidelines', path: '/trust-safety/community-guidelines', label: 'Community Guidelines', icon: 'handshake' }
];

const WORKFLOW_FEE_FORMATTED = formatCurrency(5);

const TOPICS = {
  borrowguard: {
    eyebrow: 'Trust & Safety • Payment & Escrow Workflow',
    icon: 'verified_user',
    title: 'BorrowGuard™ Escrow Workflow',
    subtitle:
      'Transparent fee calculation, booking persistence in MongoDB, and sandbox payment tracking from request placement to return settlement.',
    disclosure: {
      tone: 'warning',
      title: 'Prototype Simulation Notice',
      body: 'BorrowHub currently tracks payment authorizations, deposits, and escrow states in simulated sandbox mode (simulated_authorized, simulated_captured, simulated_refunded). No real payment card processor, third-party bank escrow, or commercial insurance policy is connected in this release.'
    },
    highlights: [
      { label: 'Workflow Fee', value: `${WORKFLOW_FEE_FORMATTED} flat`, desc: 'Applied once per booking record' },
      { label: 'Service Fee', value: '8% of subtotal', desc: 'Calculated transparently before submit' },
      { label: 'Overlap Check', value: 'Transactional', desc: 'Blocks double-booked confirmed dates' }
    ],
    sections: [
      {
        icon: 'payments',
        title: '1. Server-Verified Fee Calculation',
        body: `Checkout totals shown on the booking flow are recalculated authoritatively on the backend inside POST /api/bookings. Total booking charges equal (dailyRate × days) + ${WORKFLOW_FEE_FORMATTED} BorrowGuard™ Workflow Fee + 8% Platform Service Fee.`
      },
      {
        icon: 'sync_alt',
        title: '2. Booking Payment Status Lifecycle',
        body: 'When a booking is submitted, paymentStatus initializes as simulated_authorized in MongoDB. Pending requests may overlap until a lender approves one; approved or active bookings atomically reserve dates. If a lender declines or a booking is cancelled prior to completion, paymentStatus updates to simulated_refunded. Upon confirmed gear return (status: completed), paymentStatus transitions to simulated_captured.'
      },
      {
        icon: 'account_balance',
        title: '3. Escrow & Insurance Boundaries',
        body: 'All fee records, deposit amounts (depositHeld), and cancellation reasons persist cleanly in MongoDB for dispute reference. Because live payment clearing and underwriting are simulated for demonstration, borrowers and lenders should verify item condition together and avoid relying on automated financial reimbursement.'
      }
    ],
    primaryCta: { label: 'Explore Equipment', to: '/explore' },
    secondaryCta: { label: 'Deposit & Condition Check', to: '/trust-safety/deposit-condition' }
  },
  'account-verification': {
    eyebrow: 'Trust & Safety • Identity & Session Security',
    icon: 'badge',
    title: 'Account & Email Verification',
    subtitle:
      'Email confirmation, single-use password reset links, session invalidation, and clear rules for unverified accounts.',
    disclosure: {
      tone: 'info',
      title: 'Scope of Current Verification',
      body: 'Account verification validates ownership of the user’s registered email address using transactional email links (Brevo HTTP API) and bcrypt/JWT session security. Government ID uploads or automated campus photo ID checks are not implemented yet.'
    },
    highlights: [
      { label: 'Verify Link TTL', value: '10 minutes', desc: '60s cooldown between resend requests' },
      { label: 'Reset Link TTL', value: '2 minutes', desc: 'Invalidates old JWTs via tokenVersion' },
      { label: 'Password Hashing', value: 'bcrypt', desc: 'Salted cost-10 hashes + 7-day JWTs' }
    ],
    sections: [
      {
        icon: 'mark_email_read',
        title: '1. Email Verification & Delivery',
        body: 'Newly registered accounts begin with isEmailVerified: false. Users can request a confirmation email from the verification modal, profile settings, or account dropdown. Tokens are randomly generated, stored only as SHA-256 hashes, expire after 10 minutes, and require clicking "Confirm Email Verification" on /verify-email/:token so email link scanners cannot consume tokens accidentally. If email configuration fails, the attempt rolls back cleanly.'
      },
      {
        icon: 'gpp_maybe',
        title: '2. What Unverified Users Can & Cannot Do',
        body: 'Unverified users can still browse public marketplace listings, run the AI Gear Planner, update their profile and preferred search location, and view existing chats or dashboards. However, creating equipment listings (POST /api/equipment), placing bookings (POST /api/bookings), and posting verified reviews are blocked on both the UI and backend (403 EMAIL_NOT_VERIFIED) until email verification succeeds.'
      },
      {
        icon: 'lock_reset',
        title: '3. Forgot Password & Session Invalidation',
        body: 'The Sign In dialog includes a "Forgot Password?" option that returns a generic response regardless of whether an email exists to prevent account enumeration. Reset links on /reset-password/:token are single-use (2-minute expiry). Completing a reset or changing your password on /profile hashes the new password and increments tokenVersion on the user record, immediately revoking older JWT and real-time socket sessions.'
      }
    ],
    primaryCta: { label: 'Browse Marketplace', to: '/explore' },
    secondaryCta: { label: 'Community Guidelines', to: '/trust-safety/community-guidelines' }
  },
  'smart-locker': {
    eyebrow: 'Trust & Safety • Pickup & Return Flow',
    icon: 'lock',
    title: 'Smart Locker Handover Workflow',
    subtitle:
      'Approval-gated 4-digit locker passcodes, private PIN isolation during pending requests, and step-by-step pickup/return confirmation.',
    disclosure: {
      tone: 'warning',
      title: 'Simulated Hardware Notice',
      body: 'Physical smart-locker relays, keypad hardware, and IoT door sensors are simulated in prototype software (smartLockerStatus). The 4-digit PIN is generated and enforced securely in MongoDB to model real handover authorization.'
    },
    highlights: [
      { label: 'Pending State', value: 'PIN Hidden', desc: 'Stripped by server sanitizeBooking()' },
      { label: 'Approval', value: '4-Digit PIN', desc: 'Generated upon approval or Instant Book' },
      { label: 'Handover States', value: '4 Stages', desc: 'Pending → Approved → Active → Completed' }
    ],
    sections: [
      {
        icon: 'verified',
        title: '1. Request Approval & Conflict Check',
        body: 'Standard listings start in pending status until the lender approves or declines in Lender Studio. Listings with Instant Book enabled transition straight to approved inside a booking transaction if no overlapping approved/active booking exists for those dates.'
      },
      {
        icon: 'pin',
        title: '2. Dynamic PIN Generation & Isolation',
        body: 'While a request is pending, BorrowHub omits lockerPin from borrower API responses so unapproved requesters cannot access pickup codes. Upon lender approval, a random 4-digit PIN (1000–9999) is assigned alongside the equipment’s designated handover location.'
      },
      {
        icon: 'key',
        title: '3. Pickup & Return Confirmation',
        body: 'In Booking Hub (/booking/:id), the borrower confirms gear retrieval to transition from approved to active (smartLockerStatus: simulated_unlocked). After rental use, completing the pre-return checklist and return confirmation locks the booking as completed (smartLockerStatus: simulated_locked_return).'
      }
    ],
    primaryCta: { label: 'View My Rentals', to: '/borrower-dashboard' },
    secondaryCta: { label: 'BorrowGuard™ Escrow', to: '/trust-safety/borrowguard' }
  },
  'deposit-condition': {
    eyebrow: 'Trust & Safety • Pricing & Handover Inspection',
    icon: 'account_balance_wallet',
    title: 'Deposit & Condition Check',
    subtitle:
      'How refundable security deposits, rental fees, pre-return checklists, and condition inspection proofs work across each booking.',
    disclosure: {
      tone: 'info',
      title: 'Inspection & Settlement Reality',
      body: 'Condition inspection proofs validate image URLs and persist on the booking record, while deposit release and visual scan verification statuses (conditionScan.status: simulated_verified) currently run in simulated prototype mode.'
    },
    highlights: [
      { label: 'Security Deposit', value: 'Lender-Set', desc: 'Stored per listing (default ₹0+)' },
      { label: 'Checklist Items', value: '3 Checks', desc: 'Battery, Accessories, Operating Guide' },
      { label: 'URL Security', value: 'Strict Filter', desc: 'HTTPS/uploads raster images only; no SVG' }
    ],
    sections: [
      {
        icon: 'receipt_long',
        title: '1. Booking Charges & Refundable Deposits',
        body: `Each rental computes subtotal = pricePerDay × days, adds a flat ${WORKFLOW_FEE_FORMATTED} BorrowGuard™ workflow fee and an 8% service fee, and records equipment.deposit separately as depositHeld. Deposits are not counted as lender earnings; in the lender dashboard, earned totals come strictly from completed rental subtotals.`
      },
      {
        icon: 'checklist',
        title: '2. Pickup Condition & Handover Checklist',
        body: 'Every booking initializes a standard 3-point handover checklist: Battery & Charger Inspection, Accessories & Protective Case Check, and Operating Guide & Inspection Check. Both parties are encouraged to verify accessory counts and pre-existing cosmetic wear before marking a booking Active.'
      },
      {
        icon: 'photo_camera',
        title: '3. Return Inspection, Damage & Settlement',
        body: 'To transition an active rental to completed, the borrower or lender submits return confirmation (with optional conditionScanProof image URL validated against XSS/SVG schemes). Completed bookings update paymentStatus to simulated_captured and mark the simulated deposit hold as released. Completed participants can also submit verified rental reviews, or flag issues via Community Messaging and the Report flow.'
      }
    ],
    primaryCta: { label: 'Open Booking Hub / Rentals', to: '/borrower-dashboard' },
    secondaryCta: { label: 'Smart Locker Handover', to: '/trust-safety/smart-locker' }
  },
  'community-guidelines': {
    eyebrow: 'Trust & Safety • Community Standards',
    icon: 'handshake',
    title: 'Community Guidelines',
    subtitle:
      'Shared expectations for honest listings, respectful communication, safe gear care, and platform moderation.',
    disclosure: {
      tone: 'info',
      title: 'Platform Moderation & Reporting Authority',
      body: 'Members can report suspicious listings, reviews, messages, or accounts directly via /api/reports. BorrowHub administrators review flagged items inside the protected Admin Moderation Console (/admin-dashboard) with audit logging and may hide listings or suspend accounts.'
    },
    highlights: [
      { label: 'Direct Chat Limit', value: '2,000 chars', desc: 'Participant-isolated real-time threads' },
      { label: 'Listing Locks', value: 'Active Safe', desc: 'Items with active loans cannot be deleted' },
      { label: 'Enforcement', value: 'RBAC Audited', desc: 'Admin AuditLog & instant socket lock' }
    ],
    sections: [
      {
        icon: 'forum',
        title: '1. Respectful Communication & Privacy',
        body: 'Communicate clearly and courteously in Community Messaging (/messages) to coordinate pickup timing, accessories, and operating questions. Direct message threads are accessible strictly to the sender and recipient, and harassment, spam, or off-platform coercion is prohibited.'
      },
      {
        icon: 'fact_check',
        title: '2. Accurate Listings & Honest Locations',
        body: 'Only publish equipment you personally own or are authorized to share. Provide truthful condition tiers (Pristine, Like New, Excellent, Good Functional), clear photos, and verified pickup locations via GPS or manual search rather than misleading descriptions.'
      },
      {
        icon: 'build',
        title: '3. Responsible Equipment Care & Timely Return',
        body: 'Handle borrowed gear carefully within manufacturer specifications, follow lender instructions, pick up on schedule, and return all cables, batteries, cases, and accessories cleanly before the return date.'
      },
      {
        icon: 'report',
        title: '4. Damage Reporting, Misuse & Account Suspension',
        body: 'Report accidental damage, abusive messages, or fake reviews promptly through Messaging or the in-app Report action. Uploading malicious scripts/links, spoofing ratings, circumventing booking date locks, or abusing community trust can result in listing hiding (moderationStatus: hidden) or account suspension (trustTier: Suspended), which revokes JWT/socket sessions and blocks API access immediately.'
      }
    ],
    primaryCta: { label: 'Browse Community Gear', to: '/explore' },
    secondaryCta: { label: 'Open Community Messaging', to: '/messages' }
  }
};

export default function TrustSafetyTopicPage({ topic, onOpenAuthModal, onOpenVerifyModal }) {
  const { user } = useAuth();
  const containerRef = useRef(null);
  const content = TOPICS[topic] || TOPICS.borrowguard;

  useEffect(() => {
    return runGsapContext(containerRef, (gsap) => {
      gsap.from('.trust-reveal', {
        y: 16,
        opacity: 0,
        duration: 0.42,
        stagger: 0.07,
        ease: 'power2.out',
        clearProps: 'transform,opacity'
      });
    });
  }, [topic]);

  return (
    <div ref={containerRef} className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-12 space-y-8">
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="trust-reveal flex flex-wrap items-center gap-2 text-xs text-on-surface-variant">
        <Link to="/" className="hover:text-primary-container transition-colors">Home</Link>
        <span>/</span>
        <Link to="/trust-safety" className="hover:text-primary-container transition-colors">Trust & Safety</Link>
        <span>/</span>
        <span className="font-semibold text-on-surface">{content.title}</span>
      </nav>

      {/* Header */}
      <header className="trust-reveal bg-surface-bright rounded-3xl border border-outline-variant p-6 sm:p-8 shadow-2xs space-y-4">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-primary text-tertiary-container flex items-center justify-center flex-shrink-0">
            <span className="material-symbols-outlined text-2xl" style={{ fontVariationSettings: "'FILL' 1" }}>
              {content.icon}
            </span>
          </div>
          <div className="space-y-1.5 min-w-0">
            <span className="inline-flex items-center px-3 py-0.5 rounded-full bg-primary-soft text-primary-container text-[11px] font-bold">
              {content.eyebrow}
            </span>
            <h1 className="text-2xl sm:text-4xl font-editorial font-semibold text-on-surface">{content.title}</h1>
            <p className="text-sm text-on-surface-variant max-w-3xl leading-relaxed">{content.subtitle}</p>
          </div>
        </div>

        {/* Metrics Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
          {content.highlights.map((h) => (
            <div key={h.label} className="p-3.5 rounded-xl bg-background border border-outline-variant/70">
              <span className="text-[10px] font-bold uppercase tracking-wider text-on-surface-variant">{h.label}</span>
              <p className="text-base font-extrabold text-primary mt-0.5 tabular-nums">{h.value}</p>
              <p className="text-[11px] text-on-surface-variant mt-0.5">{h.desc}</p>
            </div>
          ))}
        </div>
      </header>

      {/* Honest Implementation Disclosure Banner */}
      <div
        role="note"
        className={`trust-reveal rounded-2xl p-5 border flex items-start gap-3 ${
          content.disclosure.tone === 'warning'
            ? 'bg-warning-container/60 border-warning/30 text-on-surface'
            : 'bg-primary-soft/50 border-primary/20 text-on-surface'
        }`}
      >
        <span
          className={`material-symbols-outlined text-xl flex-shrink-0 mt-0.5 ${
            content.disclosure.tone === 'warning' ? 'text-warning' : 'text-primary'
          }`}
        >
          {content.disclosure.tone === 'warning' ? 'science' : 'verified_user'}
        </span>
        <div className="space-y-1 text-xs leading-relaxed">
          <p className="font-bold text-sm text-on-surface">{content.disclosure.title}</p>
          <p className="text-on-surface-variant">{content.disclosure.body}</p>
        </div>
      </div>

      {/* Account Verification Live Action Box */}
      {topic === 'account-verification' && (
        <div className="trust-reveal bg-surface-bright rounded-2xl border border-outline-variant p-5 sm:p-6 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          {user ? (
            <>
              <div className="space-y-1">
                <p className="text-xs font-bold uppercase tracking-wider text-on-surface-variant">Your Current Account Status</p>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-on-surface">{user.email}</span>
                  <span
                    className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold ${
                      user.isEmailVerified === true
                        ? 'bg-success-container text-on-success-container'
                        : 'bg-warning-container text-warning'
                    }`}
                  >
                    {user.isEmailVerified === true ? 'Email Verified' : 'Unverified Email'}
                  </span>
                </div>
              </div>
              {user.isEmailVerified !== true && onOpenVerifyModal && (
                <button
                  type="button"
                  onClick={onOpenVerifyModal}
                  className="px-5 py-2.5 rounded-xl bg-primary hover:bg-primary-container text-on-primary text-xs font-bold transition-colors cursor-pointer flex-shrink-0"
                >
                  Send / Check Verification Email
                </button>
              )}
            </>
          ) : (
            <>
              <div className="space-y-1">
                <p className="text-sm font-bold text-on-surface">Need to verify your email or reset a password?</p>
                <p className="text-xs text-on-surface-variant">
                  Sign in to resend a verification email or select &ldquo;Forgot Password?&rdquo; inside the login modal.
                </p>
              </div>
              {onOpenAuthModal && (
                <button
                  type="button"
                  onClick={() => onOpenAuthModal('login', null, 'Sign in to check verification status or use Forgot Password.')}
                  className="px-5 py-2.5 rounded-xl bg-primary hover:bg-primary-container text-on-primary text-xs font-bold transition-colors cursor-pointer flex-shrink-0"
                >
                  Open Sign In / Reset
                </button>
              )}
            </>
          )}
        </div>
      )}

      {/* Detailed Sections */}
      <div className="grid grid-cols-1 gap-4">
        {content.sections.map((section) => (
          <section
            key={section.title}
            className="trust-reveal bg-surface-bright rounded-2xl border border-outline-variant p-6 shadow-2xs space-y-2.5"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-primary-soft text-primary flex items-center justify-center flex-shrink-0">
                <span className="material-symbols-outlined text-[20px]">{section.icon}</span>
              </div>
              <h2 className="text-base font-bold font-display text-on-surface">{section.title}</h2>
            </div>
            <p className="text-sm text-on-surface-variant leading-relaxed sm:pl-12">{section.body}</p>
          </section>
        ))}
      </div>

      {/* Topic Switcher & Marketplace CTAs */}
      <div className="trust-reveal bg-surface-bright rounded-2xl border border-outline-variant p-5 sm:p-6 shadow-2xs space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-on-surface-variant">All Trust & Safety Guides</h3>
          <Link to="/trust-safety" className="text-xs font-bold text-primary-container hover:underline">
            View Trust & Safety Overview
          </Link>
        </div>

        <div className="flex flex-wrap gap-2">
          {TOPIC_NAV.map((item) => (
            <Link
              key={item.slug}
              to={item.path}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors border ${
                item.slug === topic
                  ? 'bg-primary text-on-primary border-primary'
                  : 'bg-background text-on-surface border-outline-variant hover:border-primary-container'
              }`}
            >
              <span className="material-symbols-outlined text-[16px]">{item.icon}</span>
              <span>{item.label}</span>
            </Link>
          ))}
        </div>

        <div className="pt-4 border-t border-outline-variant flex flex-wrap items-center justify-between gap-3">
          <Link
            to={content.secondaryCta.to}
            className="text-xs font-bold text-primary hover:text-primary-container inline-flex items-center gap-1"
          >
            <span>Next: {content.secondaryCta.label}</span>
            <span className="material-symbols-outlined text-sm">arrow_forward</span>
          </Link>
          <Link
            to={content.primaryCta.to}
            className="px-6 py-2.5 rounded-full bg-primary hover:bg-[#272B30] text-on-primary text-xs font-bold transition-colors"
          >
            {content.primaryCta.label}
          </Link>
        </div>
      </div>
    </div>
  );
}
