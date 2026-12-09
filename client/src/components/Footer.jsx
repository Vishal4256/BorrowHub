import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../services/api';
import { runGsapContext } from '../utils/gsapAnimations';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CURRENT_YEAR = new Date().getFullYear();

export default function Footer() {
  const footerRef = useRef(null);
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState(null); // { type: 'success' | 'info' | 'error', message: string }

  useEffect(() => {
    return runGsapContext(footerRef, (gsap) => {
      gsap.from('.footer-reveal', {
        y: 16,
        opacity: 0,
        duration: 0.5,
        stagger: 0.08,
        ease: 'power2.out',
        clearProps: 'transform,opacity',
        scrollTrigger: {
          trigger: footerRef.current,
          start: 'top 92%',
          once: true
        }
      });
    });
  }, []);

  const handleSubscribe = async (e) => {
    e.preventDefault();
    const trimmed = email.trim().toLowerCase();
    if (!EMAIL_REGEX.test(trimmed)) {
      setStatus({ type: 'error', message: 'Please enter a valid email address.' });
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.subscribeDigest(trimmed);
      setEmail('');
      setStatus({
        type: 'success',
        message: res?.message || `Subscribed ${trimmed} to local digest alerts.`
      });
    } catch (err) {
      if (err?.status === 409 || err?.alreadySubscribed) {
        setStatus({
          type: 'info',
          message: err.message || `${trimmed} is already subscribed to digest alerts.`
        });
      } else {
        setStatus({
          type: 'error',
          message: err.message || 'Unable to save subscription right now.'
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <footer ref={footerRef} className="bg-surface-container-low border-t border-outline-variant mt-auto">
      <div className="w-full px-4 sm:px-6 lg:px-8 py-12 max-w-7xl mx-auto flex flex-col gap-10">
        
        {/* Top Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-8">
          
          {/* Brand Identity & Mission */}
          <div className="footer-reveal sm:col-span-2 flex flex-col gap-3">
            <Link to="/" className="flex items-center gap-2.5 w-fit">
              <div className="w-9 h-9 rounded-xl bg-primary flex items-center justify-center text-primary-container">
                <span className="material-symbols-outlined text-lg" style={{ fontVariationSettings: "'FILL' 1" }}>sync_saved_locally</span>
              </div>
              <span className="text-2xl font-bold font-display text-primary">
                Borrow<span className="text-primary-container">Hub</span>
              </span>
            </Link>

            <p className="text-sm text-on-surface-variant max-w-sm leading-relaxed">
              Circulating tools, cameras, and outdoor gear across local communities. Borrow what you need, lend what sits idle.
            </p>

            <Link
              to="/trust-safety/borrowguard"
              className="inline-flex items-center gap-2 pt-1 text-xs font-semibold text-primary hover:text-primary-container transition-colors w-fit"
            >
              <span className="material-symbols-outlined text-base text-primary-container" style={{ fontVariationSettings: "'FILL' 1" }}>verified_user</span>
              <span>BorrowGuard™ Escrow & Locker Workflow</span>
            </Link>
          </div>

          {/* Platform Links */}
          <div className="footer-reveal flex flex-col gap-3">
            <h4 className="font-display font-bold text-xs text-on-surface tracking-wider uppercase">Platform</h4>
            <ul className="space-y-2.5 text-sm text-on-surface-variant">
              <li>
                <Link to="/explore" className="hover:text-primary-container transition-colors">Equipment Marketplace</Link>
              </li>
              <li>
                <Link to="/ai-planner" className="hover:text-primary-container transition-colors inline-flex items-center gap-1.5">
                  <span>AI Gear Planner</span>
                  <span className="px-1.5 py-0.5 rounded-md bg-secondary-container/30 text-on-secondary-container text-[10px] font-bold">Smart</span>
                </Link>
              </li>
              <li>
                <Link to="/borrower-dashboard" className="hover:text-primary-container transition-colors">Active Rentals</Link>
              </li>
              <li>
                <Link to="/lender-dashboard" className="hover:text-primary-container transition-colors">Lender Studio</Link>
              </li>
              <li>
                <Link to="/messages" className="hover:text-primary-container transition-colors">Community Messaging</Link>
              </li>
            </ul>
          </div>

          {/* Trust & Safety Links */}
          <div className="footer-reveal flex flex-col gap-3">
            <h4 className="font-display font-bold text-xs text-on-surface tracking-wider uppercase">Trust & Safety</h4>
            <ul className="space-y-2.5 text-sm text-on-surface-variant">
              <li>
                <Link to="/trust-safety/borrowguard" className="hover:text-primary-container transition-colors">BorrowGuard™ Escrow</Link>
              </li>
              <li>
                <Link to="/trust-safety/account-verification" className="hover:text-primary-container transition-colors">Account Verification</Link>
              </li>
              <li>
                <Link to="/trust-safety/smart-locker" className="hover:text-primary-container transition-colors">Smart Locker Handover</Link>
              </li>
              <li>
                <Link to="/trust-safety/deposit-condition" className="hover:text-primary-container transition-colors">Deposit & Condition Check</Link>
              </li>
              <li>
                <Link to="/trust-safety/community-guidelines" className="hover:text-primary-container transition-colors">Community Guidelines</Link>
              </li>
            </ul>
          </div>

          {/* Campus & Neighborhood Digest */}
          <div className="footer-reveal flex flex-col gap-3">
            <h4 className="font-display font-bold text-xs text-on-surface tracking-wider uppercase">Campus & Neighborhood Digest</h4>
            <p className="text-xs text-on-surface-variant leading-relaxed">
              Save your email for local equipment alerts when new cameras and workshop gear are shared nearby.
            </p>
            <form onSubmit={handleSubscribe} className="space-y-2" noValidate>
              <div className="flex items-center gap-1.5 bg-surface-bright rounded-xl p-1 border border-outline-variant shadow-2xs focus-within:border-primary-container">
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Enter your email"
                  aria-label="Email address for neighborhood digest"
                  className="bg-transparent border-none text-xs text-on-surface placeholder:text-on-surface-variant focus:outline-none px-2.5 py-1.5 w-full min-w-0"
                />
                <button
                  type="submit"
                  disabled={submitting}
                  className="bg-primary text-on-primary rounded-lg px-3 py-2 hover:bg-primary-container transition-colors flex items-center justify-center flex-shrink-0 cursor-pointer disabled:opacity-50"
                  aria-label="Subscribe to digest"
                  title="Subscribe"
                >
                  <span className="material-symbols-outlined text-[16px]">send</span>
                </button>
              </div>
              {status && (
                <p
                  role="status"
                  className={`text-[11px] font-medium ${
                    status.type === 'success'
                      ? 'text-primary'
                      : status.type === 'info'
                      ? 'text-on-secondary-container'
                      : 'text-error'
                  }`}
                >
                  {status.message}
                </p>
              )}
            </form>
          </div>
        </div>

        {/* Bottom Legal Bar */}
        <div className="pt-6 border-t border-outline-variant flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-on-surface-variant">
          <div>
            © {CURRENT_YEAR} BorrowHub. Community equipment sharing platform.
          </div>
          <div className="flex flex-wrap items-center justify-center gap-4">
            <span className="inline-flex items-center gap-1 text-primary font-medium">
              <span className="material-symbols-outlined text-xs text-primary-container" style={{ fontVariationSettings: "'FILL' 1" }}>lock</span>
              TLS & JWT Protected
            </span>
            <Link to="/terms" className="hover:text-on-surface hover:underline">Terms of Service</Link>
            <Link to="/privacy" className="hover:text-on-surface hover:underline">Privacy Policy</Link>
            <Link to="/security" className="hover:text-on-surface hover:underline">Security Audit</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
