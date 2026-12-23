import React, { useState, useEffect, useRef } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api, resolveImageUrl } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { runGsapContext, gsap, prefersReducedMotion } from '../utils/gsapAnimations';
import { formatCurrency } from '../utils/formatCurrency';

export default function BookingFlowPage({ onOpenAuthModal }) {
  const { id } = useParams();
  const { user } = useAuth();

  const [booking, setBooking] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [photoUploaded, setPhotoUploaded] = useState(false);
  const [actionInProgress, setActionInProgress] = useState(false);

  const pageRef = useRef(null);
  const stageCardRef = useRef(null);

  useEffect(() => {
    const fetchBooking = async () => {
      if (!user) {
        setLoading(false);
        return;
      }
      try {
        setLoading(true);
        setError(null);
        const data = await api.getBookingById(id);
        setBooking(data);
      } catch (err) {
        setError(err.message || 'Booking not found');
      } finally {
        setLoading(false);
      }
    };

    fetchBooking();
  }, [id, user]);

  const bookingStatus = booking?.status;

  // Animate stepper & stage card on status transition
  useEffect(() => {
    if (!bookingStatus || !pageRef.current) return;
    return runGsapContext(pageRef, () => {
      if (stageCardRef.current && !prefersReducedMotion()) {
        gsap.fromTo(
          stageCardRef.current,
          { opacity: 0, y: 12 },
          { opacity: 1, y: 0, duration: 0.3, ease: 'power2.out', clearProps: 'transform,opacity' }
        );
      }
    });
  }, [bookingStatus]);

  const handleUpdateStatus = async (newStatus, reason) => {
    if (!booking) return;
    try {
      setActionError(null);
      setActionInProgress(true);
      const updated = await api.updateBookingStatus(booking._id, {
        status: newStatus,
        reason,
        conditionScanProof: photoUploaded ? 'https://images.unsplash.com/photo-1516035069371-29a1b244cc32' : undefined
      });
      setBooking(updated);
    } catch (err) {
      setActionError(err.message || 'Status update failed.');
    } finally {
      setActionInProgress(false);
    }
  };

  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-20 text-center flex flex-col items-center gap-4">
        <div className="w-14 h-14 rounded-2xl bg-primary-soft text-primary-container flex items-center justify-center">
          <span className="material-symbols-outlined text-3xl">lock</span>
        </div>
        <h2 className="text-xl font-bold font-display text-on-surface">Sign in to View This Booking</h2>
        <p className="text-xs text-on-surface-variant">Booking details, escrow status, and locker passcodes are restricted to the borrower and lender.</p>
        <button
          type="button"
          onClick={() => onOpenAuthModal && onOpenAuthModal('login', null, 'Sign in to access your booking record.')}
          className="px-6 py-3 rounded-xl bg-primary text-on-primary text-xs font-bold shadow-xs hover:bg-primary-container transition-colors cursor-pointer"
        >
          Sign In / Create Account
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-16 text-center">
        <div className="animate-pulse space-y-4 max-w-lg mx-auto">
          <div className="h-40 bg-primary-soft rounded-2xl" />
          <div className="h-6 bg-outline-variant rounded w-1/2 mx-auto" />
        </div>
      </div>
    );
  }

  if (error || !booking) {
    return (
      <div className="max-w-xl mx-auto px-4 py-20 text-center flex flex-col items-center gap-4">
        <span className="material-symbols-outlined text-5xl text-error">error</span>
        <h2 className="text-xl font-bold text-on-surface">Booking Record Not Found</h2>
        <p className="text-xs text-on-surface-variant">{error || 'No booking matching this code exists in the database.'}</p>
        <Link to="/borrower-dashboard" className="px-6 py-2.5 rounded-xl bg-primary text-on-primary text-xs font-bold">
          Go to My Rentals
        </Link>
      </div>
    );
  }

  const currentUserId = user._id || user.id;
  const currentState = booking.status;
  const isLender = user && (booking.lender?._id === currentUserId || booking.lender === currentUserId || user.role === 'admin');
  const isBorrower = user && (booking.borrower?._id === currentUserId || booking.borrower === currentUserId);

  const progressWidth =
    currentState === 'pending'
      ? '25%'
      : currentState === 'approved'
      ? '50%'
      : currentState === 'active'
      ? '75%'
      : currentState === 'completed'
      ? '100%'
      : '0%';

  return (
    <div ref={pageRef} className="flex flex-col min-h-screen pb-16 bg-background">
      
      {/* Top Banner Bar */}
      <section className="bg-surface-bright border-b border-outline-variant py-3.5 sticky top-18 z-40 shadow-2xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              to={isLender ? '/lender-dashboard' : '/borrower-dashboard'}
              aria-label="Back to dashboard"
              className="p-2 hover:bg-primary-soft rounded-xl text-on-surface-variant hover:text-primary transition-colors flex-shrink-0"
            >
              <span className="material-symbols-outlined text-[20px]">arrow_back</span>
            </Link>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display font-bold text-base text-on-surface">Booking Hub — #{booking.bookingCode}</h1>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-bold ${
                    currentState === 'completed'
                      ? 'bg-primary-soft text-primary'
                      : currentState === 'cancelled'
                      ? 'bg-error-container text-error'
                      : 'bg-secondary-container/30 text-on-secondary-container'
                  }`}
                >
                  Status: {currentState.toUpperCase()}
                </span>
              </div>
              <p className="text-xs text-on-surface-variant truncate">
                {booking.equipmentTitle} • {booking.lockerLocation || 'Designated Pickup Location'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-1 md:pb-0 scrollbar-none">
            {currentState === 'pending' && isLender && (
              <button
                type="button"
                disabled={actionInProgress}
                onClick={() => handleUpdateStatus('approved')}
                className="whitespace-nowrap px-4 py-2 rounded-xl text-xs font-bold bg-primary-container hover:bg-primary text-on-primary flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <span className="material-symbols-outlined text-sm">check_circle</span>
                Approve Request (Lender)
              </button>
            )}

            {currentState === 'approved' && isBorrower && (
              <button
                type="button"
                disabled={actionInProgress}
                onClick={() => handleUpdateStatus('active')}
                className="whitespace-nowrap px-4 py-2 rounded-xl text-xs font-bold bg-primary-container hover:bg-primary text-on-primary flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <span className="material-symbols-outlined text-sm">key</span>
                Confirm Gear Picked Up
              </button>
            )}

            {currentState === 'active' && (isBorrower || isLender) && (
              <button
                type="button"
                disabled={actionInProgress}
                onClick={() => handleUpdateStatus('completed')}
                className="whitespace-nowrap px-4 py-2 rounded-xl text-xs font-bold bg-primary hover:bg-primary-container text-on-primary flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <span className="material-symbols-outlined text-sm">task_alt</span>
                Complete Return
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full flex flex-col gap-8">
        {actionError && (
          <div role="alert" className="p-4 rounded-xl bg-error-container border border-error/25 text-xs text-error font-medium">
            {actionError}
          </div>
        )}
        
        {/* Stage Timeline Stepper */}
        <div className="bg-surface-bright rounded-2xl p-6 border border-outline-variant shadow-2xs space-y-4">
          <div className="h-1.5 w-full bg-surface-container-low rounded-full overflow-hidden">
            <div
              className="h-full bg-primary-container transition-all duration-500 ease-out rounded-full"
              style={{ width: progressWidth }}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div className={`flex items-center gap-3 ${currentState !== 'pending' ? 'text-primary-container' : 'text-on-surface'}`}>
              <div className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs flex-shrink-0 ${
                currentState !== 'pending' ? 'bg-primary-container text-on-primary' : 'bg-primary text-on-primary'
              }`}>
                {currentState !== 'pending' ? <span className="material-symbols-outlined text-base">check</span> : '1'}
              </div>
              <div className="text-xs min-w-0">
                <span className="font-bold block">1. Request Placed</span>
                <span className="text-on-surface-variant text-[11px] truncate block">{booking.pickupDate}</span>
              </div>
            </div>

            <div className={`flex items-center gap-3 ${currentState === 'active' || currentState === 'completed' ? 'text-primary-container' : currentState === 'approved' ? 'text-on-surface' : 'text-on-surface-variant'}`}>
              <div className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs flex-shrink-0 ${
                currentState === 'active' || currentState === 'completed'
                  ? 'bg-primary-container text-on-primary'
                  : currentState === 'approved'
                  ? 'bg-primary text-on-primary'
                  : 'bg-surface-container-low text-on-surface-variant'
              }`}>
                {currentState === 'active' || currentState === 'completed' ? <span className="material-symbols-outlined text-base">check</span> : '2'}
              </div>
              <div className="text-xs min-w-0">
                <span className="font-bold block">2. Locker Passcode</span>
                <span className="text-on-surface-variant text-[11px] truncate block">
                  {currentState === 'pending' ? 'Generated upon approval' : `PIN: ${booking.lockerPin || '****'}`}
                </span>
              </div>
            </div>

            <div className={`flex items-center gap-3 ${currentState === 'completed' ? 'text-primary-container' : currentState === 'active' ? 'text-on-surface' : 'text-on-surface-variant'}`}>
              <div className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs flex-shrink-0 ${
                currentState === 'completed'
                  ? 'bg-primary-container text-on-primary'
                  : currentState === 'active'
                  ? 'bg-primary text-on-primary'
                  : 'bg-surface-container-low text-on-surface-variant'
              }`}>
                {currentState === 'completed' ? <span className="material-symbols-outlined text-base">check</span> : '3'}
              </div>
              <div className="text-xs min-w-0">
                <span className="font-bold block">3. In Active Use</span>
                <span className="text-on-surface-variant text-[11px] truncate block">{booking.returnDate}</span>
              </div>
            </div>

            <div className={`flex items-center gap-3 ${currentState === 'completed' ? 'text-primary-container' : 'text-on-surface-variant'}`}>
              <div className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs flex-shrink-0 ${
                currentState === 'completed' ? 'bg-primary-container text-on-primary' : 'bg-surface-container-low text-on-surface-variant'
              }`}>
                {currentState === 'completed' ? <span className="material-symbols-outlined text-base">check</span> : '4'}
              </div>
              <div className="text-xs min-w-0">
                <span className="font-bold block">4. Return & Deposit</span>
                <span className="text-on-surface-variant text-[11px] truncate block">
                  {currentState === 'completed' ? 'Deposit Released' : 'Pending Return'}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Dynamic 2-Panel Content */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div ref={stageCardRef} className="lg:col-span-7 space-y-6">
            {currentState === 'pending' && (
              <div className="bg-surface-bright rounded-2xl p-6 border border-outline-variant shadow-2xs space-y-4">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-xl bg-secondary-container/25 text-on-secondary-container flex items-center justify-center flex-shrink-0">
                    <span className="material-symbols-outlined text-2xl">hourglass_top</span>
                  </div>
                  <div>
                    <h2 className="font-display font-bold text-lg text-on-surface">
                      {isLender ? 'Action Required: Confirm Borrow Request' : `Awaiting ${booking.lenderName}'s Confirmation`}
                    </h2>
                    <p className="text-xs text-on-surface-variant">
                      {isLender
                        ? `${booking.borrowerName} requested this gear. Review and confirm dates below.`
                        : 'The lender will review your request. Escrow hold is simulated in prototype mode.'}
                    </p>
                  </div>
                </div>

                <div className="p-4 bg-primary-soft rounded-xl border border-primary-container/25 space-y-1.5 text-xs">
                  <span className="font-bold text-primary block">Next steps upon lender approval:</span>
                  <p className="text-on-surface-variant">1. Digital locker passcode is issued to the borrower.</p>
                  <p className="text-on-surface-variant">2. Handover point: {booking.lockerLocation}.</p>
                </div>

                <div className="flex flex-wrap gap-3">
                  {isLender ? (
                    <>
                      <button
                        type="button"
                        disabled={actionInProgress}
                        onClick={() => handleUpdateStatus('approved')}
                        className="flex-1 py-3 rounded-xl bg-primary-container hover:bg-primary text-on-primary text-xs font-bold transition-colors cursor-pointer"
                      >
                        Approve Request →
                      </button>
                      <button
                        type="button"
                        disabled={actionInProgress}
                        onClick={() => handleUpdateStatus('cancelled', 'Declined by lender')}
                        className="px-4 py-3 rounded-xl border border-error text-error hover:bg-error-container text-xs font-bold transition-colors cursor-pointer"
                      >
                        Decline
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={actionInProgress}
                      onClick={() => handleUpdateStatus('cancelled', 'Cancelled by borrower')}
                      className="px-4 py-3 rounded-xl border border-error text-error hover:bg-error-container text-xs font-bold transition-colors cursor-pointer"
                    >
                      Cancel Request
                    </button>
                  )}
                </div>
              </div>
            )}

            {currentState === 'approved' && (
              <div className="bg-surface-bright rounded-2xl p-6 border border-outline-variant shadow-2xs space-y-5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-xl bg-primary-soft text-primary-container flex items-center justify-center flex-shrink-0">
                      <span className="material-symbols-outlined text-2xl" style={{ fontVariationSettings: "'FILL' 1" }}>check_circle</span>
                    </div>
                    <div>
                      <h2 className="font-display font-bold text-lg text-on-surface">Booking Approved! Locker Passcode Ready</h2>
                      <p className="text-xs text-on-surface-variant">Handover Point: {booking.lockerLocation}</p>
                    </div>
                  </div>
                  <span className="px-3 py-1 rounded-md bg-primary-soft text-primary text-xs font-bold">Approved</span>
                </div>

                <div className="p-5 bg-primary text-on-primary rounded-2xl text-center space-y-2">
                  <span className="text-[11px] text-primary-soft font-semibold uppercase tracking-wider">
                    Digital Smart Locker Passcode (Prototype Simulation)
                  </span>
                  <div className="text-4xl font-mono font-bold tracking-widest text-secondary">
                    {booking.lockerPin || '----'}
                  </div>
                  <p className="text-xs text-primary-soft/85">
                    Simulated Smart Locker Integration • Enter PIN on digital locker to retrieve gear
                  </p>
                </div>

                {isBorrower && (
                  <button
                    type="button"
                    disabled={actionInProgress}
                    onClick={() => handleUpdateStatus('active')}
                    className="w-full py-3.5 rounded-xl bg-primary-container hover:bg-primary text-on-primary text-xs font-bold transition-colors flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-base">key</span>
                    <span>Confirm Gear Retrieved (Set to Active Rental)</span>
                  </button>
                )}
              </div>
            )}

            {currentState === 'active' && (
              <div className="bg-surface-bright rounded-2xl p-6 border border-outline-variant shadow-2xs space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 bg-primary-soft rounded-xl border border-primary-container/25">
                  <div className="flex items-center gap-3">
                    <span className="material-symbols-outlined text-primary-container text-3xl" style={{ fontVariationSettings: "'FILL' 1" }}>timer</span>
                    <div>
                      <h3 className="font-bold text-sm text-on-surface">Gear is In Active Use</h3>
                      <p className="text-xs text-on-surface-variant">Return due: <strong>{booking.returnDate}</strong></p>
                    </div>
                  </div>
                  <span className="px-3 py-1 rounded-md bg-primary text-on-primary text-xs font-bold w-fit">Active Loan</span>
                </div>

                <div className="space-y-3">
                  <h3 className="font-display font-bold text-sm text-on-surface">Pre-Return Checklist</h3>
                  <div className="space-y-2 text-xs">
                    {booking.handoverChecklist && booking.handoverChecklist.map((check, i) => (
                      <div key={i} className="flex items-center justify-between p-3 rounded-xl bg-background border border-outline-variant">
                        <span className="font-semibold text-on-surface flex items-center gap-2">
                          <span className="material-symbols-outlined text-sm text-primary-container">check</span>
                          {check.item}
                        </span>
                        <span className="text-[10px] text-primary-container font-bold">Required</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="p-4 bg-background rounded-xl border border-outline-variant space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-on-surface flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-sm text-primary-container">photo_camera</span>
                      <span>Return Condition Inspection (Prototype Feature)</span>
                    </span>
                    <span className="text-[10px] text-on-surface-variant">Simulation</span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setPhotoUploaded(true)}
                    className={`w-full py-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                      photoUploaded ? 'bg-primary-soft text-primary border-primary-container' : 'bg-surface-bright border-outline-variant text-on-surface-variant hover:bg-surface-container-low'
                    }`}
                  >
                    <span className="material-symbols-outlined text-sm">{photoUploaded ? 'check_circle' : 'upload_file'}</span>
                    <span>{photoUploaded ? 'Inspection Photo Attached' : 'Attach Condition Photo (Simulated)'}</span>
                  </button>
                </div>

                <button
                  type="button"
                  disabled={actionInProgress}
                  onClick={() => handleUpdateStatus('completed')}
                  className="w-full py-3.5 rounded-xl bg-primary hover:bg-primary-container text-on-primary text-xs font-bold transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span className="material-symbols-outlined text-base">lock</span>
                  <span>Confirm Return & Release Simulated Escrow Deposit</span>
                </button>
              </div>
            )}

            {currentState === 'completed' && (
              <div className="bg-surface-bright rounded-2xl p-6 border border-outline-variant shadow-2xs space-y-4">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-xl bg-primary-soft text-primary-container flex items-center justify-center flex-shrink-0">
                    <span className="material-symbols-outlined text-2xl">verified</span>
                  </div>
                  <div>
                    <h2 className="font-display font-bold text-lg text-on-surface">Rental Completed Successfully!</h2>
                    <p className="text-xs text-on-surface-variant">
                      Gear safely returned. Security deposit escrow of {formatCurrency(booking.depositHeld, 0)} released.
                    </p>
                  </div>
                </div>

                <div className="p-4 bg-primary-soft rounded-xl border border-primary-container/25 space-y-1 text-xs">
                  <p className="font-bold text-primary">Inspection Status:</p>
                  <p className="text-on-surface-variant">{booking.conditionScan?.notes || 'Clean return verified. Record persisted in MongoDB.'}</p>
                </div>

                <Link
                  to={isLender ? '/lender-dashboard' : '/borrower-dashboard'}
                  className="w-full py-3.5 rounded-xl bg-primary hover:bg-primary-container text-on-primary text-xs font-bold transition-colors flex items-center justify-center gap-2"
                >
                  <span>Return to Dashboard</span>
                  <span className="material-symbols-outlined text-sm">arrow_forward</span>
                </Link>
              </div>
            )}

            {currentState === 'cancelled' && (
              <div className="bg-surface-bright rounded-2xl p-6 border border-error/30 shadow-2xs space-y-4">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-xl bg-error-container text-error flex items-center justify-center flex-shrink-0">
                    <span className="material-symbols-outlined text-2xl">cancel</span>
                  </div>
                  <div>
                    <h2 className="font-display font-bold text-lg text-error">Booking Cancelled</h2>
                    <p className="text-xs text-on-surface-variant">{booking.cancellationReason || 'This booking has been cancelled.'}</p>
                  </div>
                </div>

                <div className="p-4 bg-error-container rounded-xl border border-error/20 text-xs text-on-surface-variant">
                  Escrow hold of {formatCurrency(booking.totalPaid, 0)} has been voided.
                </div>
              </div>
            )}
          </div>

          {/* RIGHT SUMMARY CARD */}
          <div className="lg:col-span-5 space-y-5">
            <div className="bg-surface-bright rounded-2xl p-6 border border-outline-variant shadow-2xs space-y-4">
              <div className="flex gap-4 items-center">
                <div className="w-20 h-20 rounded-xl overflow-hidden bg-surface-container-low flex-shrink-0">
                  <img
                    src={resolveImageUrl(booking.equipmentImage) || 'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&w=600&q=80'}
                    alt={booking.equipmentTitle}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="min-w-0">
                  <h3 className="font-bold text-sm text-on-surface line-clamp-2">{booking.equipmentTitle}</h3>
                  <p className="text-xs text-primary-container font-bold mt-1 tabular-nums">{formatCurrency(booking.dailyRate, 0)}/day • {booking.days} days</p>
                  <p className="text-[11px] text-on-surface-variant truncate">Lender: {booking.lenderName}</p>
                </div>
              </div>

              <div className="space-y-2 pt-3 border-t border-outline-variant text-xs tabular-nums">
                <div className="flex justify-between text-on-surface-variant">
                  <span>Rental Subtotal ({booking.days} days)</span>
                  <span className="font-semibold text-on-surface">{formatCurrency(booking.subtotal ?? booking.dailyRate * booking.days)}</span>
                </div>
                {Number(booking.deliveryFee) > 0 && (
                  <div className="flex justify-between text-on-surface-variant">
                    <span>Delivery Fee</span>
                    <span className="font-semibold text-on-surface">{formatCurrency(booking.deliveryFee)}</span>
                  </div>
                )}
                <div className="flex justify-between text-on-surface-variant">
                  <span>BorrowGuard™ Workflow Fee</span>
                  <span className="font-semibold text-on-surface">{formatCurrency(booking.insuranceFee ?? 5.0)}</span>
                </div>
                <div className="flex justify-between text-on-surface-variant">
                  <span>Platform Fee (8%)</span>
                  <span className="font-semibold text-on-surface">{formatCurrency(booking.serviceFee ?? 0)}</span>
                </div>
                <div className="flex justify-between text-on-surface-variant">
                  <span>Refundable Escrow Deposit</span>
                  <span className="font-semibold text-primary-container">{formatCurrency(booking.depositHeld ?? 0)} (Held)</span>
                </div>
                <div className="flex justify-between text-sm font-bold text-primary pt-2 border-t border-outline-variant">
                  <span>Total Escrow Hold</span>
                  <span>{formatCurrency(booking.totalPaid)}</span>
                </div>

                <div className="pt-2 text-[10px] text-on-surface-variant">
                  Payment Status: <strong className="text-primary-container">{booking.paymentStatus}</strong>
                  <br />
                  <span>(Prototype Sandbox Escrow Hold)</span>
                </div>
              </div>
            </div>

            <div className="bg-surface-bright rounded-2xl p-4 border border-outline-variant flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-primary-container">chat</span>
                <span className="text-xs font-bold text-on-surface">Questions about this booking?</span>
              </div>
              <Link
                to={(() => {
                  const peerId = isLender
                    ? booking.borrower?._id || booking.borrower
                    : booking.lender?._id || booking.lender;
                  return peerId ? `/messages?withUser=${encodeURIComponent(peerId)}` : '/messages';
                })()}
                className="text-xs font-bold text-primary-container hover:underline"
              >
                Open Chat →
              </Link>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
