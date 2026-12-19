import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { api, resolveImageUrl } from '../services/api';
import { useAuth } from '../context/AuthContext';
import PreferredLocationModal from '../components/PreferredLocationModal';
import ReviewForm from '../components/ReviewForm';
import BorrowerNegotiationsPanel from '../components/BorrowerNegotiationsPanel';
import { runGsapContext, animateNumberCount, gsap, prefersReducedMotion } from '../utils/gsapAnimations';
import { formatCurrency } from '../utils/formatCurrency';

export default function BorrowerDashboardPage({ onOpenAuthModal, onOpenVerifyModal }) {
  const { user, refreshUser } = useAuth();
  const [activeTab, setActiveTab] = useState('active'); // 'active' | 'pending' | 'completed'
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [locationModalOpen, setLocationModalOpen] = useState(false);
  const [reviewBookingId, setReviewBookingId] = useState(null);
  const [reloadTick, setReloadTick] = useState(0);

  const pageRef = useRef(null);
  const listPanelRef = useRef(null);
  const kpiRefs = useRef({});

  useEffect(() => {
    const fetchBorrowerBookings = async () => {
      if (!user) {
        setLoading(false);
        return;
      }
      try {
        setLoading(true);
        const data = await api.getBookings('borrower');
        setBookings(Array.isArray(data) ? data : []);
      } catch (err) {
        console.error('Failed to load bookings:', err.message);
      } finally {
        setLoading(false);
      }
    };

    fetchBorrowerBookings();
  }, [user, reloadTick]);

  const activeBookings = bookings.filter((b) => b.status === 'active' || b.status === 'approved');
  const completedBookings = bookings.filter((b) => b.status === 'completed');
  const pendingBookings = bookings.filter((b) => b.status === 'pending');

  const totalSaved = bookings.reduce((sum, b) => {
    const estRetail = (b.dailyRate || 0) * 25;
    return sum + Math.max(0, estRetail - (b.totalPaid || 0));
  }, 0);

  const activeEscrow = activeBookings.reduce((sum, b) => sum + (b.depositHeld || 0), 0);

  // Staggered card entrance + count-up when data loads
  useEffect(() => {
    if (!user || loading || !pageRef.current) return;
    return runGsapContext(pageRef, (g) => {
      g.from('.borrower-stat-card', {
        y: 16,
        opacity: 0,
        duration: 0.4,
        stagger: 0.07,
        ease: 'power2.out',
        clearProps: 'transform,opacity'
      });

      animateNumberCount(kpiRefs.current.active, activeBookings.length);
      animateNumberCount(kpiRefs.current.saved, Math.round(totalSaved), { prefix: '₹' });
      animateNumberCount(kpiRefs.current.escrow, activeEscrow, { prefix: '₹' });
      animateNumberCount(kpiRefs.current.completed, completedBookings.length);
    });
  }, [user, loading, activeBookings.length, totalSaved, activeEscrow, completedBookings.length]);

  // Smooth tab transition
  useEffect(() => {
    if (!listPanelRef.current || prefersReducedMotion()) return;
    const tween = gsap.fromTo(
      listPanelRef.current,
      { opacity: 0, y: 8 },
      { opacity: 1, y: 0, duration: 0.25, ease: 'power2.out', clearProps: 'transform,opacity' }
    );
    return () => tween.kill();
  }, [activeTab]);

  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-20 text-center flex flex-col items-center gap-4">
        <div className="w-14 h-14 rounded-2xl bg-primary-soft text-primary-container flex items-center justify-center">
          <span className="material-symbols-outlined text-3xl">account_circle</span>
        </div>
        <h2 className="text-xl font-bold font-display text-on-surface">Sign in to View Your Rentals</h2>
        <p className="text-xs text-on-surface-variant">Access active reservations, locker passcodes, and return timelines.</p>
        <button
          type="button"
          onClick={() => onOpenAuthModal && onOpenAuthModal('login')}
          className="px-6 py-3 rounded-xl bg-primary text-on-primary text-xs font-bold shadow-xs hover:bg-primary-container transition-colors cursor-pointer"
        >
          Sign In / Create Account
        </button>
      </div>
    );
  }

  const displayedBookings =
    activeTab === 'active'
      ? activeBookings
      : activeTab === 'pending'
      ? pendingBookings
      : completedBookings;

  const userInitial = user.name ? user.name.charAt(0).toUpperCase() : 'U';

  return (
    <div ref={pageRef} className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">

        {/* LEFT SIDEBAR */}
        <aside className="lg:col-span-3 bg-surface-bright rounded-2xl border border-outline-variant p-5 shadow-2xs space-y-5 lg:sticky lg:top-24">
          <div className="flex items-center gap-3.5 pb-4 border-b border-outline-variant">
            <div className="relative flex-shrink-0">
              <div className="w-12 h-12 rounded-xl bg-primary text-on-primary flex items-center justify-center font-bold text-lg overflow-hidden">
                {user.avatar ? (
                  <img src={resolveImageUrl(user.avatar)} alt={user.name} className="w-full h-full object-cover" />
                ) : (
                  <span>{userInitial}</span>
                )}
              </div>
              <span className="absolute -bottom-1 -right-1 bg-primary-container text-on-primary rounded-md p-0.5 border-2 border-surface-bright flex items-center justify-center">
                <span className="material-symbols-outlined text-[10px]" style={{ fontVariationSettings: "'FILL' 1" }}>verified</span>
              </span>
            </div>
            <div className="min-w-0">
              <h1 className="font-display font-bold text-base text-on-surface truncate">{user.name}</h1>
              <span className="inline-block px-2 py-0.5 rounded-md bg-primary-soft text-primary text-[10px] font-bold mt-0.5">
                {user.trustTier || 'Borrower'}
              </span>
            </div>
          </div>

          <div className="space-y-2 text-xs">
            <p className="text-on-surface-variant flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[15px] text-primary-container">location_on</span>
              <span className="truncate">{user.location || 'No preferred location set'}</span>
            </p>
            <button
              type="button"
              onClick={() => setLocationModalOpen(true)}
              className="text-xs font-bold text-primary-container hover:underline cursor-pointer"
            >
              {user.location ? 'Edit Preferred Location' : 'Set Preferred Location'}
            </button>
          </div>

          <nav aria-label="Borrower dashboard views" className="space-y-1 pt-2 border-t border-outline-variant">
            <button
              type="button"
              onClick={() => setActiveTab('active')}
              className={`w-full text-left px-3 py-2.5 rounded-xl text-xs font-bold flex items-center justify-between transition-colors cursor-pointer ${
                activeTab === 'active' ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:bg-surface-container-low'
              }`}
            >
              <span>Active & Ready</span>
              <span className="tabular-nums">{activeBookings.length}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('pending')}
              className={`w-full text-left px-3 py-2.5 rounded-xl text-xs font-bold flex items-center justify-between transition-colors cursor-pointer ${
                activeTab === 'pending' ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:bg-surface-container-low'
              }`}
            >
              <span>Pending Approval</span>
              <span className="tabular-nums">{pendingBookings.length}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('completed')}
              className={`w-full text-left px-3 py-2.5 rounded-xl text-xs font-bold flex items-center justify-between transition-colors cursor-pointer ${
                activeTab === 'completed' ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:bg-surface-container-low'
              }`}
            >
              <span>Past / Completed</span>
              <span className="tabular-nums">{completedBookings.length}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('negotiations')}
              className={`w-full text-left px-3 py-2.5 rounded-xl text-xs font-bold flex items-center justify-between transition-colors cursor-pointer ${
                activeTab === 'negotiations' ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:bg-surface-container-low'
              }`}
            >
              <span>AI Negotiations</span>
              <span className="material-symbols-outlined text-[16px]">handshake</span>
            </button>
          </nav>

          <div className="pt-3 border-t border-outline-variant flex flex-col gap-2">
            <Link
              to="/wishlist"
              className="w-full py-2.5 rounded-xl border border-outline-variant hover:border-primary text-primary text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
            >
              <span className="material-symbols-outlined text-sm">favorite</span>
              <span>Wishlist</span>
            </Link>
            <Link
              to="/explore"
              className="w-full py-2.5 rounded-xl bg-primary-container hover:bg-primary text-on-primary text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
            >
              <span className="material-symbols-outlined text-sm">search</span>
              <span>Browse Gear</span>
            </Link>
            <Link
              to="/ai-planner"
              className="w-full py-2.5 rounded-xl bg-secondary-container/25 hover:bg-secondary-container/45 border border-secondary-container/60 text-on-surface text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
            >
              <span className="material-symbols-outlined text-sm text-secondary" style={{ fontVariationSettings: "'FILL' 1" }}>auto_awesome</span>
              <span>AI Plan</span>
            </Link>
          </div>
        </aside>

        {/* MAIN CONTENT */}
        <main className="lg:col-span-9 flex flex-col gap-6 min-w-0">
          {/* Header Banner */}
          <div className="bg-surface-bright rounded-2xl p-5 sm:p-6 border border-outline-variant shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <span className="text-xs font-bold text-primary-container uppercase tracking-wider">Borrower Console</span>
              <h2 className="text-xl sm:text-2xl font-display font-bold text-on-surface mt-0.5">
                My Equipment Rentals
              </h2>
              <p className="text-xs text-on-surface-variant mt-0.5">
                Member Rating: {user.rating > 0 ? `${user.rating} ★` : 'New'} • Track pickup PINs and return timelines
              </p>
            </div>
            <Link
              to="/messages"
              className="px-4 py-2.5 rounded-xl border border-outline-variant hover:border-primary text-xs font-bold text-on-surface flex items-center gap-1.5 w-fit"
            >
              <span className="material-symbols-outlined text-[16px] text-primary-container">chat</span>
              <span>Messages</span>
            </Link>
          </div>

          {/* 4 KPI Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="borrower-stat-card bg-surface-bright rounded-2xl p-4 border border-outline-variant shadow-2xs">
              <span className="text-xs text-on-surface-variant font-semibold block mb-1">Active Rentals</span>
              <div ref={(el) => { kpiRefs.current.active = el; }} className="text-2xl font-extrabold font-display text-on-surface tabular-nums">
                {activeBookings.length}
              </div>
              <span className="text-[10px] text-primary-container font-bold">Approved / In use</span>
            </div>

            <div className="borrower-stat-card bg-surface-bright rounded-2xl p-4 border border-outline-variant shadow-2xs">
              <span className="text-xs text-on-surface-variant font-semibold block mb-1">Total Est. Saved</span>
              <div ref={(el) => { kpiRefs.current.saved = el; }} className="text-2xl font-extrabold font-display text-primary-container tabular-nums">
                {formatCurrency(Math.round(totalSaved), 0)}
              </div>
              <span className="text-[10px] text-on-surface-variant">vs buying retail</span>
            </div>

            <div className="borrower-stat-card bg-surface-bright rounded-2xl p-4 border border-outline-variant shadow-2xs">
              <span className="text-xs text-on-surface-variant font-semibold block mb-1">Escrow Deposit Held</span>
              <div ref={(el) => { kpiRefs.current.escrow = el; }} className="text-2xl font-extrabold font-display text-on-surface tabular-nums">
                {formatCurrency(activeEscrow, 0)}
              </div>
              <span className="text-[10px] text-on-surface-variant">Simulated Sandbox</span>
            </div>

            <div className="borrower-stat-card bg-surface-bright rounded-2xl p-4 border border-outline-variant shadow-2xs">
              <span className="text-xs text-on-surface-variant font-semibold block mb-1">Completed Loans</span>
              <div ref={(el) => { kpiRefs.current.completed = el; }} className="text-2xl font-extrabold font-display text-on-surface tabular-nums">
                {completedBookings.length}
              </div>
              <span className="text-[10px] text-primary-container font-bold">Returned cleanly</span>
            </div>
          </div>

          {/* Bookings Panel */}
          <div className="bg-surface-bright rounded-2xl border border-outline-variant p-5 sm:p-6 shadow-2xs space-y-5">
            <div className="flex flex-wrap items-center gap-2 pb-4 border-b border-outline-variant">
              <button
                type="button"
                onClick={() => setActiveTab('active')}
                className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                  activeTab === 'active' ? 'bg-primary text-on-primary' : 'bg-surface-container-low text-on-surface-variant hover:bg-primary-soft'
                }`}
              >
                Active & Ready ({activeBookings.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('pending')}
                className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                  activeTab === 'pending' ? 'bg-primary text-on-primary' : 'bg-surface-container-low text-on-surface-variant hover:bg-primary-soft'
                }`}
              >
                Pending Approval ({pendingBookings.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('completed')}
                className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                  activeTab === 'completed' ? 'bg-primary text-on-primary' : 'bg-surface-container-low text-on-surface-variant hover:bg-primary-soft'
                }`}
              >
                Past / Completed ({completedBookings.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('negotiations')}
                className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer ${
                  activeTab === 'negotiations' ? 'bg-primary text-on-primary' : 'bg-surface-container-low text-on-surface-variant hover:bg-primary-soft'
                }`}
              >
                <span className="material-symbols-outlined text-[15px]">handshake</span>
                <span>AI Negotiations</span>
              </button>
            </div>

            <div ref={listPanelRef}>
              {activeTab === 'negotiations' ? (
                <BorrowerNegotiationsPanel
                  onBookingCreated={() => {
                    setReloadTick((t) => t + 1);
                  }}
                />
              ) : loading ? (
                <div className="space-y-4">
                  {[1, 2].map((i) => (
                    <div key={i} className="h-28 bg-surface-container-low rounded-2xl animate-pulse" />
                  ))}
                </div>
              ) : displayedBookings.length === 0 ? (
                <div className="p-10 text-center flex flex-col items-center gap-3">
                  <span className="material-symbols-outlined text-4xl text-on-surface-variant">inventory_2</span>
                  <h3 className="text-base font-bold text-on-surface">No {activeTab} bookings in database</h3>
                  <p className="text-xs text-on-surface-variant max-w-sm">
                    Explore cameras, tools, and outdoor gear shared by neighbors near you.
                  </p>
                  <Link
                    to="/explore"
                    className="mt-2 px-5 py-2.5 rounded-xl bg-primary-container text-on-primary text-xs font-bold hover:bg-primary transition-colors"
                  >
                    Find Equipment Now
                  </Link>
                </div>
              ) : (
                <div className="space-y-3.5">
                  {displayedBookings.map((b) => (
                    <div
                      key={b._id || b.bookingCode}
                      className="p-4 sm:p-5 rounded-2xl border border-outline-variant hover:border-primary-container transition-colors flex flex-col md:flex-row md:items-center justify-between gap-4 bg-background"
                    >
                      <div className="flex items-center gap-4 min-w-0">
                        <div className="w-16 h-16 rounded-xl overflow-hidden bg-primary-soft flex-shrink-0">
                          <img
                            src={resolveImageUrl(b.equipmentImage) || 'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&w=600&q=80'}
                            alt={b.equipmentTitle}
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-xs text-primary-container">#{b.bookingCode}</span>
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                                b.status === 'completed'
                                  ? 'bg-primary-soft text-primary'
                                  : 'bg-secondary-container/30 text-on-secondary-container'
                              }`}
                            >
                              {b.status}
                            </span>
                          </div>
                          <h4 className="font-bold text-sm text-on-surface mt-0.5 truncate">{b.equipmentTitle}</h4>
                          <p className="text-xs text-on-surface-variant truncate">Lender: {b.lenderName} • Pickup: {b.pickupDate}</p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between md:justify-end gap-4 flex-shrink-0">
                        <div className="text-left md:text-right tabular-nums">
                          <p className="text-sm font-extrabold text-on-surface">{formatCurrency(b.totalPaid)}</p>
                          {b.lockerPin && <p className="text-[11px] font-semibold text-primary-container">PIN: {b.lockerPin}</p>}
                        </div>
                        <Link
                          to={`/booking/${b._id || b.bookingCode}`}
                          className="px-4 py-2.5 rounded-xl bg-primary hover:bg-primary-container text-on-primary text-xs font-bold transition-colors"
                        >
                          Manage / Status
                        </Link>
                        {b.status === 'completed' && (
                          <button
                            type="button"
                            onClick={() => setReviewBookingId(b._id)}
                            className="px-4 py-2.5 rounded-xl border border-primary-container text-primary text-xs font-bold hover:bg-primary-soft"
                          >
                            Write / Edit Review
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </main>
      </div>

      {reviewBookingId && (
        <ReviewForm
          bookingId={reviewBookingId}
          onClose={() => setReviewBookingId(null)}
          onSaved={() => refreshUser().catch((err) => console.error('Failed to refresh account ratings:', err.message))}
          onOpenVerifyModal={onOpenVerifyModal}
        />
      )}

      <PreferredLocationModal
        key={locationModalOpen ? 'open' : 'closed'}
        isOpen={locationModalOpen}
        onClose={() => setLocationModalOpen(false)}
      />
    </div>
  );
}
