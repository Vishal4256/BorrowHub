import React, { useState, useEffect, useRef } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { api, resolveImageUrl } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useWishlist } from '../context/WishlistContext';
import ReviewForm from '../components/ReviewForm';
import ReviewList from '../components/ReviewList';
import ReportForm from '../components/ReportForm';
import { runGsapContext, gsap, prefersReducedMotion } from '../utils/gsapAnimations';
import { formatCurrency } from '../utils/formatCurrency';

export default function EquipmentDetailsPage({ onOpenAuthModal, onOpenListItemModal, onOpenVerifyModal }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { isSaved, toggleWishlist, busyIds } = useWishlist();
  const pageRef = useRef(null);
  const mainImageRef = useRef(null);

  const [item, setItem] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [pickupDate, setPickupDate] = useState(() => new Date(Date.now() + 86400000).toISOString().split('T')[0]);
  const [returnDate, setReturnDate] = useState(() => new Date(Date.now() + 86400000 * 3).toISOString().split('T')[0]);
  const [handoverOption, setHandoverOption] = useState('locker');

  const rawDiffMs = new Date(returnDate).getTime() - new Date(pickupDate).getTime();
  const hasInvalidDateRange = Number.isNaN(rawDiffMs) || rawDiffMs < 0;
  const days = Math.max(1, Math.ceil(Math.max(1, rawDiffMs) / 86400000));
  const [wishlistError, setWishlistError] = useState('');
  const [bookingInProgress, setBookingInProgress] = useState(false);
  const [bookingConflictError, setBookingConflictError] = useState(null);
  const [equipmentReviewData, setEquipmentReviewData] = useState(null);
  const [lenderReviewData, setLenderReviewData] = useState(null);
  const [reviewsLoading, setReviewsLoading] = useState(false);
  const [reviewsError, setReviewsError] = useState('');
  const [reviewToEdit, setReviewToEdit] = useState(null);
  const [reviewRefresh, setReviewRefresh] = useState(0);

  useEffect(() => {
    const fetchDetails = async () => {
      try {
        setLoading(true);
        setError(null);
        const data = await api.getEquipmentById(id);
        setItem(data);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };

    fetchDetails();
  }, [id]);

  useEffect(() => {
    if (!item?._id) return undefined;
    let active = true;
    const fetchReviews = async () => {
      const lenderId = item.lender?._id || item.lender;
      try {
        setReviewsLoading(true);
        setReviewsError('');
        const [equipmentData, lenderData] = await Promise.all([
          api.getEquipmentReviews(item._id),
          lenderId
            ? api.getUserReviews(lenderId)
            : Promise.resolve({ reviews: [], summary: null })
        ]);
        if (active) {
          setEquipmentReviewData(equipmentData);
          setLenderReviewData(lenderData);
        }
      } catch (err) {
        if (active) setReviewsError(err.message || 'Failed to load reviews.');
      } finally {
        if (active) setReviewsLoading(false);
      }
    };

    fetchReviews();
    return () => {
      active = false;
    };
  }, [item?._id, item?.lender?._id, item?.lender, reviewRefresh]);

  // Entrance animations for details and booking panel
  useEffect(() => {
    if (loading || !item || !pageRef.current) return;
    return runGsapContext(pageRef, (g) => {
      g.from('.detail-reveal', {
        y: 18,
        opacity: 0,
        duration: 0.45,
        stagger: 0.08,
        ease: 'power2.out',
        clearProps: 'transform,opacity'
      });
    });
  }, [loading, item]);

  // Subtle image gallery fade transition when switching thumbnails
  useEffect(() => {
    if (!mainImageRef.current || prefersReducedMotion()) return;
    const tween = gsap.fromTo(
      mainImageRef.current,
      { opacity: 0.55, scale: 1.015 },
      { opacity: 1, scale: 1, duration: 0.28, ease: 'power2.out', clearProps: 'transform,opacity' }
    );
    return () => tween.kill();
  }, [activePhotoIdx]);

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-16 text-center">
        <div className="animate-pulse space-y-4 max-w-lg mx-auto">
          <div className="h-64 bg-primary-soft rounded-2xl" />
          <div className="h-6 bg-outline-variant rounded w-3/4 mx-auto" />
          <div className="h-4 bg-outline-variant rounded w-1/2 mx-auto" />
        </div>
      </div>
    );
  }

  if (error || !item) {
    return (
      <div className="max-w-xl mx-auto px-4 py-20 text-center flex flex-col items-center gap-4">
        <span className="material-symbols-outlined text-5xl text-error">error</span>
        <h2 className="text-xl font-bold text-on-surface">Equipment Listing Not Found</h2>
        <p className="text-xs text-on-surface-variant">{error || 'This listing does not exist in the database or has been unlisted.'}</p>
        <Link to="/explore" className="px-6 py-2.5 rounded-xl bg-primary text-on-primary text-xs font-bold">
          Back to Explore
        </Link>
      </div>
    );
  }

  // Price calculations synchronized strictly with backend bookingRoutes.js
  const basePrice = item.pricePerDay * days;
  const protectionFee = 5.0; // Flat BorrowGuard underwriting workflow fee
  const serviceFee = Math.round(basePrice * 0.08 * 100) / 100;
  const totalEscrow = Math.round((basePrice + serviceFee + protectionFee) * 100) / 100;
  const refundableDeposit = item.deposit || 0;

  const handleBookingSubmit = async (e) => {
    e.preventDefault();

    if (!user) {
      if (onOpenAuthModal) onOpenAuthModal('login', null, 'Sign in to reserve this equipment.');
      return;
    }

    if (hasInvalidDateRange) {
      setBookingConflictError('Return date must be on or after the pickup date.');
      return;
    }
    if (user.role !== 'borrower' && user.role !== 'admin') {
      setBookingConflictError('Only borrower accounts can create booking requests.');
      return;
    }
    if (user.isEmailVerified !== true) {
      if (onOpenVerifyModal) onOpenVerifyModal();
      return;
    }

    setBookingConflictError(null);
    setBookingInProgress(true);

    try {
      const newBooking = await api.createBooking({
        equipmentId: item._id || item.id,
        startDate: pickupDate,
        endDate: returnDate,
        pickupDate: `${pickupDate} - 10:00 AM`,
        returnDate: `${returnDate} - 6:00 PM`,
        handoverMethod: handoverOption
      });

      navigate(`/booking/${newBooking._id || newBooking.bookingCode}`);
    } catch (err) {
      if (err.code === 'EMAIL_NOT_VERIFIED') {
        if (onOpenVerifyModal) onOpenVerifyModal();
        return;
      }
      setBookingConflictError(err.message);
    } finally {
      setBookingInProgress(false);
    }
  };

  const itemId = item._id || item.id;
  const wishlistSaved = isSaved(itemId);
  const wishlistBusy = busyIds.has(String(itemId));
  const lenderId = item.lender?._id || (typeof item.lender === 'string' ? item.lender : '');
  const handleWishlistClick = async () => {
    setWishlistError('');
    try {
      await toggleWishlist(itemId, () => onOpenAuthModal?.('login'));
    } catch (err) {
      setWishlistError(err.message || 'Could not update your wishlist.');
    }
  };
  const handleReviewDelete = async (review) => {
    try {
      await api.deleteReview(review._id);
      setReviewRefresh((current) => current + 1);
    } catch (err) {
      setReviewsError(err.message || 'Failed to delete review.');
    }
  };
  const handleReviewSaved = () => {
    setReviewToEdit(null);
    setReviewRefresh((current) => current + 1);
  };

  const lenderName = item.lender?.name || item.lenderSnapshot?.name || 'Community Lender';
  const lenderAvatar = item.lender?.avatar || item.lenderSnapshot?.avatar || '';
  const lenderInitial = lenderName.charAt(0).toUpperCase();
  const lenderTrust = item.lender?.trustTier || item.lenderSnapshot?.trustTier || 'Community Member';

  const isOwner = user && item && item.lender && (
    user._id === (item.lender._id || item.lender) ||
    user.id === (item.lender._id || item.lender)
  );

  return (
    <div ref={pageRef} className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full flex flex-col gap-8">
      
      {/* Breadcrumb & Actions */}
      <div className="detail-reveal flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-outline-variant">
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-xs text-on-surface-variant">
          <Link to="/" className="hover:text-primary-container">Home</Link>
          <span>/</span>
          <Link to="/explore" className="hover:text-primary-container">Explore</Link>
          <span>/</span>
          <span>{item.category}</span>
          <span>/</span>
          <span className="font-semibold text-on-surface truncate max-w-xs">{item.title}</span>
        </nav>

        <div className="flex items-center gap-2">
          {isOwner && (
            <button
              type="button"
              onClick={() => onOpenListItemModal && onOpenListItemModal(item)}
              className="px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 border border-primary-container text-primary hover:bg-primary-soft transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px]">edit</span>
              <span>Edit Listing</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleWishlistClick}
            disabled={wishlistBusy}
            aria-label={wishlistSaved ? 'Remove from wishlist' : 'Save to wishlist'}
            aria-pressed={wishlistSaved}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 border transition-colors cursor-pointer disabled:opacity-60 ${
              wishlistSaved ? 'bg-error-container text-error border-error/40' : 'bg-surface-bright text-on-surface-variant border-outline-variant hover:bg-surface-container-low'
            }`}
          >
            <span className="material-symbols-outlined text-[16px]" style={{ fontVariationSettings: wishlistSaved ? "'FILL' 1" : "'FILL' 0" }}>
              favorite
            </span>
            <span>{wishlistSaved ? 'Saved' : 'Save'}</span>
          </button>
          {wishlistError && <p role="alert" className="text-[11px] text-on-error-container">{wishlistError}</p>}
        </div>
      </div>

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        
        {/* LEFT MAIN COLUMN */}
        <div className="lg:col-span-8 flex flex-col gap-8">
          
          {/* Photo Gallery */}
          <div className="detail-reveal flex flex-col gap-3">
            <div className="relative aspect-[16/10] bg-surface-container-low rounded-2xl overflow-hidden shadow-2xs border border-outline-variant">
              <img
                ref={mainImageRef}
                src={resolveImageUrl(item.images?.[activePhotoIdx] || item.images?.[0]) || 'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&w=1000&q=80'}
                alt={item.title}
                className="w-full h-full object-cover"
              />

              <div className="absolute top-4 left-4 flex flex-wrap gap-2">
                <span className="bg-surface-bright/95 backdrop-blur-md px-3 py-1 rounded-lg text-xs font-bold text-primary flex items-center gap-1 shadow-xs">
                  <span className="material-symbols-outlined text-sm text-primary-container">location_on</span>
                  {item.location}
                </span>
                {item.instantBook && (
                  <span className="bg-primary/95 backdrop-blur-md px-3 py-1 rounded-lg text-xs font-bold text-primary-soft flex items-center gap-1 shadow-xs">
                    <span className="material-symbols-outlined text-sm text-secondary" style={{ fontVariationSettings: "'FILL' 1" }}>bolt</span>
                    Instant Book
                  </span>
                )}
              </div>
            </div>

            {item.images && item.images.length > 1 && (
              <div className="flex items-center gap-3 overflow-x-auto pb-1">
                {item.images.map((img, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setActivePhotoIdx(idx)}
                    aria-label={`View photo ${idx + 1}`}
                    className={`relative w-20 h-16 rounded-xl overflow-hidden flex-shrink-0 border-2 transition-all cursor-pointer ${
                      activePhotoIdx === idx ? 'border-primary-container' : 'border-transparent opacity-70 hover:opacity-100'
                    }`}
                  >
                    <img src={resolveImageUrl(img)} alt={`${item.title} thumbnail ${idx + 1}`} loading="lazy" className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Title & Highlights */}
          <div className="detail-reveal flex flex-col gap-3 pb-6 border-b border-outline-variant">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-md bg-primary-soft text-primary text-xs font-bold uppercase tracking-wider">
                {item.category}
              </span>
              <span className="text-xs text-on-surface-variant">• {item.condition}</span>
            </div>

            <h1 className="text-2xl sm:text-3xl font-display font-extrabold text-on-surface">
              {item.title}
            </h1>
            <ReportForm targetType="equipment" targetId={item._id || item.id} />

            <div className="flex flex-wrap items-center gap-4 text-xs text-on-surface-variant pt-1">
              <div className="flex items-center gap-1 font-bold text-on-surface">
                <span className="material-symbols-outlined text-secondary text-base" style={{ fontVariationSettings: "'FILL' 1" }}>star</span>
                {item.reviewsCount > 0 ? (
                  <>
                    <span>{item.rating}</span>
                    <span className="text-on-surface-variant font-normal">({item.reviewsCount} reviews)</span>
                  </>
                ) : (
                  <span className="text-on-surface-variant font-normal">New listing (no reviews yet)</span>
                )}
              </div>
              <span className="text-outline-variant">•</span>
              <div className="flex items-center gap-1">
                <span className="material-symbols-outlined text-primary-container text-base">location_on</span>
                <span>{item.location}</span>
              </div>
              {item.retailValue > 0 && (
                <>
                  <span className="text-outline-variant">•</span>
                  <div className="flex items-center gap-1 text-primary font-bold">
                    <span className="material-symbols-outlined text-base text-primary-container">verified_user</span>
                    <span>Est. retail value {formatCurrency(item.retailValue, 0)}</span>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Verified Lender Card */}
          <div className="detail-reveal bg-surface-bright rounded-2xl border border-outline-variant p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-2xs">
            <div className="flex items-center gap-4">
              <div className="relative">
                <div className="w-14 h-14 rounded-xl bg-primary text-on-primary flex items-center justify-center font-bold text-lg overflow-hidden">
                  {lenderAvatar ? (
                    <img src={resolveImageUrl(lenderAvatar)} alt={lenderName} className="w-full h-full object-cover" />
                  ) : (
                    <span>{lenderInitial}</span>
                  )}
                </div>
                <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-md bg-primary-container text-on-primary flex items-center justify-center border-2 border-surface-bright">
                  <span className="material-symbols-outlined text-[12px]">verified</span>
                </span>
              </div>

              <div>
                <h3 className="font-bold text-sm text-on-surface">Lender: {lenderName}</h3>
                <p className="text-xs text-primary-container font-semibold">{lenderTrust}</p>
                <p className="text-[11px] text-on-surface-variant mt-0.5">Pickup Area: {item.location}</p>
              </div>
            </div>

            <Link
              to={lenderId ? `/messages?withUser=${lenderId}` : '/messages'}
              className="px-4 py-2.5 rounded-xl border border-outline-variant hover:border-primary hover:bg-background text-xs font-bold text-on-surface flex items-center justify-center gap-1.5 transition-colors self-start sm:self-auto"
            >
              <span className="material-symbols-outlined text-[16px] text-primary-container">chat</span>
              <span>Message Lender</span>
            </Link>
          </div>

          {/* Description & Accessories */}
          <div className="detail-reveal space-y-4">
            <h3 className="font-display font-bold text-lg text-on-surface">About This Equipment</h3>
            <p className="text-sm text-on-surface-variant leading-relaxed whitespace-pre-line">
              {item.description || 'Equipment available for community borrow.'}
            </p>

            {item.includedAccessories && item.includedAccessories.length > 0 && (
              <div className="pt-2">
                <h4 className="text-xs font-bold text-on-surface uppercase tracking-wider mb-2">Included Accessories</h4>
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-on-surface-variant">
                  {item.includedAccessories.map((acc, i) => (
                    <li key={i} className="flex items-center gap-2">
                      <span className="material-symbols-outlined text-sm text-primary-container">check_circle</span>
                      <span>{acc}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          <section className="space-y-4">
            <div>
              <h3 className="font-display text-lg font-bold text-on-primary-soft">Equipment Reviews</h3>
              <p className="text-xs text-on-surface-variant">Ratings from verified completed rentals.</p>
            </div>
            <ReviewList
              reviews={equipmentReviewData?.reviews || []}
              summary={equipmentReviewData?.summary}
              currentUserId={user?._id}
              onEdit={(review) => setReviewToEdit(review)}
              onDelete={handleReviewDelete}
              loading={reviewsLoading}
              error={reviewsError}
            />
          </section>

          <section className="space-y-4">
            <div>
              <h3 className="font-display text-lg font-bold text-on-primary-soft">Reviews for {lenderName}</h3>
              <p className="text-xs text-on-surface-variant">Borrower feedback about this lender.</p>
            </div>
            <ReviewList
              reviews={lenderReviewData?.reviews || []}
              summary={lenderReviewData?.summary}
              currentUserId={user?._id}
              onEdit={(review) => setReviewToEdit(review)}
              onDelete={handleReviewDelete}
              loading={reviewsLoading}
              error={reviewsError}
            />
          </section>

        </div>

        {/* RIGHT STICKY BOOKING WIDGET */}
        <aside className="detail-reveal lg:col-span-4 lg:sticky lg:top-24 bg-surface-bright rounded-2xl border border-outline-variant p-6 shadow-sm flex flex-col gap-5">
          <div className="flex items-baseline justify-between pb-4 border-b border-outline-variant">
            <div className="tabular-nums">
              <span className="text-3xl font-extrabold text-on-surface font-display">{formatCurrency(item.pricePerDay, 0)}</span>
              <span className="text-xs text-on-surface-variant"> / day</span>
            </div>
            <span className="text-xs font-bold text-primary bg-primary-soft px-3 py-1 rounded-lg tabular-nums">
              Deposit: {formatCurrency(refundableDeposit, 0)}
            </span>
          </div>

          {bookingConflictError && (
            <div role="alert" className="p-3 bg-error-container border border-error/25 text-error rounded-xl text-xs font-semibold flex items-start gap-2">
              <span className="material-symbols-outlined text-base flex-shrink-0">warning</span>
              <div>
                <p className="font-bold">Booking Request Conflict</p>
                <p className="text-[11px] font-normal">{bookingConflictError}</p>
              </div>
            </div>
          )}

          {isOwner ? (
            <div className="space-y-3 pt-1">
              <div className="p-4 bg-primary-soft rounded-xl border border-primary-container/25 text-xs text-on-surface space-y-1">
                <p className="font-bold flex items-center gap-1.5 text-sm text-primary">
                  <span className="material-symbols-outlined text-[18px] text-primary-container">verified</span>
                  <span>You Own This Listing</span>
                </p>
                <p className="text-[11px] text-on-surface-variant">
                  You cannot borrow your own equipment. Update daily price, details, or verified pickup location below.
                </p>
              </div>

              <button
                type="button"
                onClick={() => onOpenListItemModal && onOpenListItemModal(item)}
                className="w-full py-3.5 rounded-xl bg-primary hover:bg-primary-container text-on-primary text-xs font-bold transition-colors flex items-center justify-center gap-2 cursor-pointer min-h-[44px]"
              >
                <span className="material-symbols-outlined text-base">edit</span>
                <span>Edit Equipment Listing</span>
              </button>

              <Link
                to="/lender-dashboard"
                className="w-full py-3 rounded-xl border border-outline-variant hover:bg-background text-on-surface text-xs font-bold transition-colors flex items-center justify-center gap-2 min-h-[44px]"
              >
                <span className="material-symbols-outlined text-base">dashboard</span>
                <span>Open Lender Dashboard</span>
              </Link>
            </div>
          ) : (
            <form onSubmit={handleBookingSubmit} className="space-y-4">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="booking-pickup" className="block text-[11px] font-bold text-on-surface-variant uppercase mb-1">
                    Pickup Date
                  </label>
                  <input
                    id="booking-pickup"
                    type="date"
                    value={pickupDate}
                    onChange={(e) => setPickupDate(e.target.value)}
                    className="w-full bg-background border border-outline-variant rounded-xl px-2.5 py-2.5 text-xs font-semibold text-on-surface focus:outline-none focus:border-primary-container"
                    required
                  />
                </div>

                <div>
                  <label htmlFor="booking-return" className="block text-[11px] font-bold text-on-surface-variant uppercase mb-1">
                    Return Date
                  </label>
                  <input
                    id="booking-return"
                    type="date"
                    value={returnDate}
                    onChange={(e) => setReturnDate(e.target.value)}
                    className="w-full bg-background border border-outline-variant rounded-xl px-2.5 py-2.5 text-xs font-semibold text-on-surface focus:outline-none focus:border-primary-container"
                    required
                  />
                </div>
              </div>

              <div>
                <span className="block text-[11px] font-bold text-on-surface-variant uppercase mb-1.5">Pickup Method</span>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setHandoverOption('locker')}
                    className={`p-2.5 rounded-xl border text-left font-semibold flex flex-col justify-between cursor-pointer ${
                      handoverOption === 'locker' ? 'border-primary-container bg-primary-soft text-primary' : 'border-outline-variant text-on-surface-variant'
                    }`}
                  >
                    <span className="flex items-center gap-1 text-[11px]">
                      <span className="material-symbols-outlined text-sm text-primary-container">lock</span>
                      Smart Locker
                    </span>
                    <span className="text-[10px] font-normal text-on-surface-variant">Digital PIN pickup</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setHandoverOption('delivery')}
                    className={`p-2.5 rounded-xl border text-left font-semibold flex flex-col justify-between cursor-pointer ${
                      handoverOption === 'delivery' ? 'border-primary-container bg-primary-soft text-primary' : 'border-outline-variant text-on-surface-variant'
                    }`}
                  >
                    <span className="flex items-center gap-1 text-[11px]">
                      <span className="material-symbols-outlined text-sm text-primary-container">handshake</span>
                      Direct Handover
                    </span>
                    <span className="text-[10px] font-normal text-on-surface-variant">Meet at location</span>
                  </button>
                </div>
              </div>

              <div className="space-y-2 pt-3 border-t border-outline-variant text-xs tabular-nums">
                <div className="flex justify-between text-on-surface-variant">
                  <span>{formatCurrency(item.pricePerDay, 0)} × {days} days</span>
                  <span className="font-semibold text-on-surface">{formatCurrency(basePrice)}</span>
                </div>
                <div className="flex justify-between text-on-surface-variant">
                  <span>BorrowGuard™ Workflow Fee</span>
                  <span className="font-semibold text-on-surface">{formatCurrency(protectionFee)}</span>
                </div>
                <div className="flex justify-between text-on-surface-variant">
                  <span>Platform Service Fee (8%)</span>
                  <span className="font-semibold text-on-surface">{formatCurrency(serviceFee)}</span>
                </div>
                <div className="flex justify-between text-on-surface-variant">
                  <span>Refundable Deposit (Held)</span>
                  <span className="font-semibold text-primary-container">{formatCurrency(refundableDeposit)}</span>
                </div>
                <div className="flex justify-between text-sm font-bold text-primary pt-2 border-t border-outline-variant">
                  <span>Total Escrow Hold (Simulated)</span>
                  <span>{formatCurrency(totalEscrow)}</span>
                </div>
                <p className="text-[10px] text-on-surface-variant leading-tight pt-1">
                  Payment authorization is simulated in test sandbox; a real MongoDB booking record is created.
                </p>
              </div>

              <button
                type="submit"
                disabled={bookingInProgress}
                className="w-full py-3.5 rounded-xl bg-primary-container hover:bg-primary text-on-primary font-bold text-sm shadow-xs transition-colors flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer min-h-[46px]"
              >
                {bookingInProgress ? (
                  <span>Submitting Reservation...</span>
                ) : (
                  <>
                    <span className="material-symbols-outlined text-lg">bolt</span>
                    <span>{user ? 'Reserve & Generate Booking' : 'Sign In to Reserve Equipment'}</span>
                  </>
                )}
              </button>
            </form>
          )}
        </aside>
      </div>
      {reviewToEdit && (
        <ReviewForm
          initialReview={reviewToEdit}
          onClose={() => setReviewToEdit(null)}
          onSaved={handleReviewSaved}
          onOpenVerifyModal={onOpenVerifyModal}
        />
      )}

    </div>
  );
}
