import React, { useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { formatCurrency } from '../utils/formatCurrency';
import { runGsapContext } from '../utils/gsapAnimations';

const WORKFLOW_FEE_FORMATTED = formatCurrency(5);

const SECTIONS_BY_MODE = {
  trust: {
    eyebrow: 'Trust & Safety Architecture',
    title: 'How BorrowHub Protects Every Share',
    subtitle:
      'Built for transparent peer-to-peer lending with role-based permissions, date-conflict prevention, email verification, and controlled locker PIN handovers.',
    blocks: [
      {
        id: 'borrowguard',
        topicPath: '/trust-safety/borrowguard',
        icon: 'verified_user',
        title: 'BorrowGuard™ Escrow Workflow',
        body: `Every booking calculates a transparent breakdown of daily rental rate, ${WORKFLOW_FEE_FORMATTED} workflow fee, 8% service fee, and refundable deposit. In the current platform release, escrow holds and captures are simulated in sandbox mode while booking records persist in MongoDB.`
      },
      {
        id: 'id-verification',
        topicPath: '/trust-safety/account-verification',
        icon: 'badge',
        title: 'Account & Email Verification',
        body: 'Accounts are authenticated via bcrypt hashing and signed 7-day JWT sessions. Users verify email ownership via single-use SHA-256 hashed links before creating listings or bookings, and password resets revoke active sessions via tokenVersion.'
      },
      {
        id: 'smart-lockers',
        topicPath: '/trust-safety/smart-locker',
        icon: 'lock',
        title: 'Smart Locker PIN Isolation',
        body: 'Pickup passcodes are generated in MongoDB only after lender approval (or Instant Book confirmation) and remain hidden from borrowers while pending. Physical smart-locker door hardware is currently simulated in prototype mode.'
      },
      {
        id: 'deposit-protection',
        topicPath: '/trust-safety/deposit-condition',
        icon: 'account_balance_wallet',
        title: 'Deposit Protection & Condition Check',
        body: 'Borrowers complete a 3-point pre-return checklist and optional image-validated inspection proof before a rental transitions to Completed and the simulated deposit hold is released.'
      },
      {
        id: 'guidelines',
        topicPath: '/trust-safety/community-guidelines',
        icon: 'handshake',
        title: 'Community Guidelines',
        body: 'List accurate equipment descriptions, verify pickup locations honestly via GPS or manual search, communicate respectfully in direct messaging, report issues via /api/reports, and return gear on schedule.'
      }
    ]
  },
  terms: {
    eyebrow: 'Legal',
    title: 'Terms of Service',
    subtitle: 'Clear terms governing equipment listings, bookings, and community participation on BorrowHub.',
    blocks: [
      {
        id: 'listings',
        icon: 'inventory_2',
        title: '1. Accurate Listings & Ownership',
        body: 'Lenders must only list equipment they own or are authorized to share, with accurate daily pricing, condition descriptions, and pickup locations.'
      },
      {
        id: 'bookings',
        icon: 'event_available',
        title: '2. Reservations & Availability',
        body: 'Confirmed and active bookings lock overlapping dates to prevent double-booking. Listings with active or pending bookings cannot be deleted until settled.'
      },
      {
        id: 'sandbox',
        icon: 'science',
        title: '3. Prototype Escrow Disclosure',
        body: 'Payment authorizations, locker passcodes, and condition scans currently operate in simulated sandbox mode for demonstration and community testing.'
      }
    ]
  },
  privacy: {
    eyebrow: 'Privacy',
    title: 'Privacy Policy',
    subtitle: 'How BorrowHub handles authentication data, equipment media, and user location information.',
    blocks: [
      {
        id: 'location-privacy',
        icon: 'location_on',
        title: '1. GPS & Preferred Location Privacy',
        body: 'Browser GPS permission is never requested on page load and is triggered only when you click Use Current Location. Preferred user coordinates are never returned in peer directory (/api/auth/users) or public lender responses.'
      },
      {
        id: 'messaging-privacy',
        icon: 'forum',
        title: '2. Private Neighbor Messaging',
        body: 'Direct messages between borrowers and lenders are scoped strictly to authenticated conversation participants.'
      },
      {
        id: 'media',
        icon: 'cloud_upload',
        title: '3. Media & Credentials',
        body: 'Equipment photos are validated for safe raster formats and stored via Cloudinary CDN in production. Passwords are salted and hashed with bcrypt and never returned by API endpoints.'
      }
    ]
  },
  security: {
    eyebrow: 'Engineering & Security',
    title: 'Security Audit Overview',
    subtitle: 'Key technical safeguards enforced across the BorrowHub MERN stack.',
    blocks: [
      {
        id: 'api-hardening',
        icon: 'security',
        title: 'HTTP Hardening & Rate Limiting',
        body: 'Express uses Helmet security headers, strict origin CORS policies, payload size caps, and dedicated rate limiters for authentication, general API routes, and geocoding lookups.'
      },
      {
        id: 'input-validation',
        icon: 'fact_check',
        title: 'Input & GeoJSON Validation',
        body: 'Image URLs reject unsafe protocols (such as javascript:) and SVG scripts. Geographic coordinates validate finite latitude [-90, 90] and longitude [-180, 180] bounds in GeoJSON [lng, lat] order.'
      },
      {
        id: 'authorization',
        icon: 'admin_panel_settings',
        title: 'Strict Ownership & State Transitions',
        body: 'Only listing owners or admins can edit/delete equipment, only lenders or admins can approve requests, and booking status transitions follow a validated state machine.'
      }
    ]
  }
};

export default function InfoPage({ mode = 'trust' }) {
  const { hash } = useLocation();
  const containerRef = useRef(null);
  const content = SECTIONS_BY_MODE[mode] || SECTIONS_BY_MODE.trust;

  useEffect(() => {
    if (hash) {
      const target = document.getElementById(hash.replace('#', ''));
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    } else {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [hash, mode]);

  useEffect(() => {
    return runGsapContext(containerRef, (gsap) => {
      gsap.from('.info-reveal', {
        y: 18,
        opacity: 0,
        duration: 0.45,
        stagger: 0.08,
        ease: 'power2.out',
        clearProps: 'transform,opacity'
      });
    });
  }, [mode]);

  return (
    <div ref={containerRef} className="max-w-4xl mx-auto px-4 sm:px-6 md:px-8 py-12 space-y-8">
      <div className="info-reveal space-y-3 border-b border-outline-variant pb-6">
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-primary-soft text-primary text-xs font-semibold">
          {content.eyebrow}
        </span>
        <h1 className="text-3xl sm:text-4xl font-bold text-on-surface">{content.title}</h1>
        <p className="text-sm sm:text-base text-on-surface-variant max-w-2xl leading-relaxed">{content.subtitle}</p>
      </div>

      <div className="grid grid-cols-1 gap-4">
        {content.blocks.map((block) => (
          <section
            key={block.id}
            id={block.id}
            className="info-reveal scroll-mt-24 bg-surface-bright rounded-2xl border border-outline-variant p-6 shadow-2xs space-y-2"
          >
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-primary-soft text-primary flex items-center justify-center flex-shrink-0">
                <span className="material-symbols-outlined text-[20px]">{block.icon}</span>
              </div>
              <h2 className="text-base font-bold text-on-surface">{block.title}</h2>
            </div>
            <p className="text-sm text-on-surface-variant leading-relaxed pl-11">{block.body}</p>
            {block.topicPath && (
              <div className="pl-11 pt-1">
                <Link
                  to={block.topicPath}
                  className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:text-primary-container transition-colors"
                >
                  <span>Read full guide</span>
                  <span className="material-symbols-outlined text-sm">arrow_forward</span>
                </Link>
              </div>
            )}
          </section>
        ))}
      </div>

      <div className="info-reveal flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-outline-variant">
        <div className="flex flex-wrap gap-3 text-xs font-semibold">
          <Link to="/trust-safety" className="text-primary hover:text-primary-container">Trust & Safety</Link>
          <span className="text-outline-variant">•</span>
          <Link to="/terms" className="text-primary hover:text-primary-container">Terms of Service</Link>
          <span className="text-outline-variant">•</span>
          <Link to="/privacy" className="text-primary hover:text-primary-container">Privacy Policy</Link>
          <span className="text-outline-variant">•</span>
          <Link to="/security" className="text-primary hover:text-primary-container">Security Audit</Link>
        </div>
        <Link
          to="/explore"
          className="px-5 py-2.5 rounded-xl bg-primary hover:bg-primary-container text-on-primary text-xs font-bold transition-colors"
        >
          Back to Marketplace
        </Link>
      </div>
    </div>
  );
}
