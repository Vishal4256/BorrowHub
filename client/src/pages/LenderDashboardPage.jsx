import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { api, resolveImageUrl } from '../services/api';
import { useAuth } from '../context/AuthContext';
import PreferredLocationModal from '../components/PreferredLocationModal';
import ReviewForm from '../components/ReviewForm';
import { runGsapContext, animateNumberCount } from '../utils/gsapAnimations';

export default function LenderDashboardPage({ onOpenListItemModal, onOpenAuthModal, onOpenVerifyModal, refreshTrigger }) {
  const { user, refreshUser } = useAuth();
  const [inventory, setInventory] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [locationModalOpen, setLocationModalOpen] = useState(false);
  const [reviewBookingId, setReviewBookingId] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  const pageRef = useRef(null);
  const kpiRefs = useRef({});

  useEffect(() => {
    const fetchLenderData = async () => {
      if (!user) {
        setLoading(false);
        return;
      }
      try {
        setLoading(true);
        const [items, lenderBookings] = await Promise.all([
          api.getEquipment({ lender: user.role === 'admin' ? undefined : user._id }),
          api.getBookings('lender').catch(() => [])
        ]);
        setInventory(Array.isArray(items) ? items : []);
        setBookings(Array.isArray(lenderBookings) ? lenderBookings : []);
      } catch (err) {
        console.error('Failed to load lender dashboard data:', err.message);
      } finally {
        setLoading(false);
      }
    };

    fetchLenderData();
  }, [user, refreshTrigger]);

  const pendingRequests = bookings.filter((b) => b.status === 'pending');
  const activeBookings = bookings.filter((b) => b.status === 'active' || b.status === 'approved');
  const completedBookings = bookings.filter((b) => b.status === 'completed');

  const totalEarnings = completedBookings.reduce((sum, b) => sum + (b.subtotal || b.totalPaid || 0), 0);
  const pendingPayout = activeBookings.reduce((sum, b) => sum + (b.subtotal || b.totalPaid || 0), 0);

  useEffect(() => {
    if (!user || loading || !pageRef.current) return;
    return runGsapContext(pageRef, (gsap) => {
      gsap.from('.lender-stat-card', {
        y: 16,
        opacity: 0,
        duration: 0.4,
        stagger: 0.07,
        ease: 'power2.out',
        clearProps: 'transform,opacity'
      });

      animateNumberCount(kpiRefs.current.earned, totalEarnings, { prefix: '$', decimals: 2 });
      animateNumberCount(kpiRefs.current.escrow, pendingPayout, { prefix: '$', decimals: 2 });
      animateNumberCount(kpiRefs.current.listings, inventory.length);
      animateNumberCount(kpiRefs.current.pending, pendingRequests.length);
    });
  }, [user, loading, totalEarnings, pendingPayout, inventory.length, pendingRequests.length]);

  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-20 text-center flex flex-col items-center gap-4">
        <div className="w-14 h-14 rounded-2xl bg-[#E8F5EE] text-[#18A874] flex items-center justify-center">
          <span className="material-symbols-outlined text-3xl">storefront</span>
        </div>
        <h2 className="text-xl font-bold font-display text-[#202B27]">Sign in to Lender Hub</h2>
        <p className="text-xs text-[#78857F]">Manage your equipment listings, review rental requests, and track payouts.</p>
        <button
          type="button"
          onClick={() => onOpenAuthModal && onOpenAuthModal('login')}
          className="px-6 py-3 rounded-xl bg-[#123C32] text-white text-xs font-bold shadow-xs hover:bg-[#18A874] transition-colors cursor-pointer"
        >
          Sign In / Create Account
        </button>
      </div>
    );
  }

  const handleApproveRequest = async (bookingId) => {
    try {
      setActionError(null);
      const updated = await api.updateBookingStatus(bookingId, { status: 'approved' });
      setBookings((prev) => prev.map((b) => (b._id === bookingId ? updated : b)));
    } catch (err) {
      setActionError('Failed to approve request: ' + err.message);
    }
  };

  const handleDeclineRequest = async (bookingId) => {
    try {
      setActionError(null);
      const updated = await api.updateBookingStatus(bookingId, {
        status: 'cancelled',
        reason: 'Declined by lender due to scheduling conflict'
      });
      setBookings((prev) => prev.map((b) => (b._id === bookingId ? updated : b)));
    } catch (err) {
      setActionError('Failed to decline request: ' + err.message);
    }
  };

  const handleDeleteEquipment = async (itemId) => {
    try {
      setActionError(null);
      await api.deleteEquipment(itemId);
      setInventory((prev) => prev.filter((it) => (it._id || it.id) !== itemId));
      setConfirmDeleteId(null);
    } catch (err) {
      setActionError('Failed to delete equipment: ' + err.message);
      setConfirmDeleteId(null);
    }
  };

  return (
    <div ref={pageRef} className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full flex flex-col gap-8">
      
      {/* Top Banner */}
      <div className="bg-white rounded-2xl p-6 border border-[#E2EAE5] shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-display font-bold text-[#202B27]">Lender Studio & Hub</h1>
            <span className="px-2.5 py-0.5 rounded-md bg-[#E8F5EE] text-[#123C32] text-xs font-bold">
              {user.role === 'lender' ? 'Host Console' : user.role === 'admin' ? 'Admin Hub' : 'Member Studio'}
            </span>
          </div>
          <p className="text-xs text-[#78857F] mt-1 flex flex-wrap items-center gap-2">
            <span>
              Signed in as <strong className="text-[#202B27]">{user.name}</strong> ({user.email})
              {user.location && <span> • {user.location}</span>}
            </span>
            <button
              type="button"
              onClick={() => setLocationModalOpen(true)}
              className="text-[#18A874] font-bold hover:underline cursor-pointer"
            >
              {user.location ? 'Edit Location' : 'Set Location'}
            </button>
          </p>
        </div>

        <button
          type="button"
          onClick={() => onOpenListItemModal && onOpenListItemModal(null)}
          className="px-5 py-3 rounded-xl bg-[#123C32] hover:bg-[#18A874] text-white font-bold text-xs shadow-2xs transition-colors flex items-center gap-2 self-start md:self-auto cursor-pointer"
        >
          <span className="material-symbols-outlined text-[18px]">add_circle</span>
          <span>List New Gear</span>
        </button>
      </div>

      {/* 4 Telemetry Metrics */}
      {actionError && (
        <div role="alert" className="p-4 rounded-xl bg-[#FFF1F0] border border-[#BA1A1A]/25 text-xs text-[#BA1A1A] font-medium">
          {actionError}
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="lender-stat-card bg-white rounded-2xl p-4 border border-[#E2EAE5] shadow-2xs">
          <span className="text-xs text-[#78857F] font-semibold block mb-1">Total Earned (Captured)</span>
          <div ref={(el) => { kpiRefs.current.earned = el; }} className="text-2xl font-extrabold font-display text-[#18A874] tabular-nums">
            ${totalEarnings.toFixed(2)}
          </div>
          <span className="text-[10px] text-[#78857F]">From completed loans</span>
        </div>

        <div className="lender-stat-card bg-white rounded-2xl p-4 border border-[#E2EAE5] shadow-2xs">
          <span className="text-xs text-[#78857F] font-semibold block mb-1">Active / Pending Escrow</span>
          <div ref={(el) => { kpiRefs.current.escrow = el; }} className="text-2xl font-extrabold font-display text-[#202B27] tabular-nums">
            ${pendingPayout.toFixed(2)}
          </div>
          <span className="text-[10px] text-[#18A874] font-bold">Simulated Sandbox Escrow</span>
        </div>

        <div className="lender-stat-card bg-white rounded-2xl p-4 border border-[#E2EAE5] shadow-2xs">
          <span className="text-xs text-[#78857F] font-semibold block mb-1">Active Gear Listings</span>
          <div ref={(el) => { kpiRefs.current.listings = el; }} className="text-2xl font-extrabold font-display text-[#202B27] tabular-nums">
            {inventory.length}
          </div>
          <span className="text-[10px] text-[#78857F]">Stored in MongoDB</span>
        </div>

        <div className="lender-stat-card bg-white rounded-2xl p-4 border border-[#E2EAE5] shadow-2xs">
          <span className="text-xs text-[#78857F] font-semibold block mb-1">Pending Requests</span>
          <div
            ref={(el) => { kpiRefs.current.pending = el; }}
            className={`text-2xl font-extrabold font-display tabular-nums ${pendingRequests.length > 0 ? 'text-[#BA1A1A]' : 'text-[#202B27]'}`}
          >
            {pendingRequests.length}
          </div>
          <span className="text-[10px] text-[#78857F]">{pendingRequests.length > 0 ? 'Requires action' : 'Up to date'}</span>
        </div>
      </div>

      {/* 1. PENDING BORROW REQUESTS */}
      <section className="bg-white rounded-2xl border border-[#E2EAE5] p-6 shadow-2xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E2EAE5]">
          <h2 className="font-display font-bold text-base text-[#202B27] flex items-center gap-2">
            <span className="material-symbols-outlined text-[#18A874]">notifications</span>
            <span>Pending Borrow Requests ({pendingRequests.length})</span>
          </h2>
          <span className="text-xs text-[#78857F]">Incoming borrower requests for your gear</span>
        </div>

        {pendingRequests.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#78857F] bg-[#FAFBF8] rounded-xl border border-dashed border-[#D3DFD8]">
            <span className="material-symbols-outlined text-3xl text-[#18A874] mb-1">check_circle</span>
            <p className="font-bold text-[#202B27]">No pending requests</p>
            <p>New borrow requests from neighbors will appear here for review.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {pendingRequests.map((req) => (
              <div
                key={req._id || req.bookingCode}
                className="p-4 rounded-xl border border-[#F4C76B] bg-[#F4C76B]/10 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-xl bg-white border border-[#F4C76B] flex items-center justify-center flex-shrink-0">
                    <span className="material-symbols-outlined text-2xl text-[#18A874]">handyman</span>
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-bold text-sm text-[#202B27] truncate">{req.equipmentTitle}</h3>
                    <p className="text-xs text-[#414845]">
                      Borrower: <strong>{req.borrowerName}</strong> • {req.pickupDate} to {req.returnDate}
                    </p>
                    <p className="text-[11px] text-[#123C32] font-bold mt-0.5 tabular-nums">
                      Rental Payout: ${req.subtotal || req.totalPaid} • Deposit Escrow: ${req.depositHeld}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-shrink-0">
                  <button
                    type="button"
                    onClick={() => handleApproveRequest(req._id)}
                    className="px-4 py-2.5 rounded-xl bg-[#18A874] hover:bg-[#123C32] text-white text-xs font-bold transition-colors flex items-center gap-1 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[16px]">check</span>
                    <span>Approve</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeclineRequest(req._id)}
                    className="px-3.5 py-2.5 rounded-xl border border-[#BA1A1A] text-[#BA1A1A] hover:bg-[#FFF1F0] text-xs font-bold transition-colors cursor-pointer"
                  >
                    Decline
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="bg-white rounded-3xl border border-[#dbe5dc] p-6 shadow-xs space-y-4">
        <div className="flex items-center justify-between border-b border-[#e1ebe1] pb-3">
          <h2 className="font-display font-bold text-base text-[#00261d]">Completed loans ({completedBookings.length})</h2>
          <span className="text-xs text-[#717975]">Leave feedback for your borrowers</span>
        </div>
        {completedBookings.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-[#dbe5dc] bg-[#FAFBF8] p-6 text-center text-xs text-[#717975]">
            Completed loans will appear here.
          </p>
        ) : (
          <div className="space-y-3">
            {completedBookings.map((booking) => (
              <div key={booking._id} className="flex flex-col gap-3 rounded-2xl border border-[#dbe5dc] p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-bold text-[#00261d]">{booking.equipmentTitle}</p>
                  <p className="text-xs text-[#717975]">Borrower: {booking.borrowerName} · {booking.returnDate}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setReviewBookingId(booking._id)}
                  className="w-fit rounded-full border border-[#006c48] px-4 py-2 text-xs font-bold text-[#006c48] hover:bg-[#f2fcf2]"
                >
                  Write / Edit Review
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 2. INVENTORY MANAGEMENT */}
      <section className="bg-white rounded-2xl border border-[#E2EAE5] p-6 shadow-2xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E2EAE5]">
          <h2 className="font-display font-bold text-base text-[#202B27]">
            Your Equipment Catalog ({inventory.length} {inventory.length === 1 ? 'item' : 'items'})
          </h2>
          <span className="text-xs text-[#78857F]">Synced with MongoDB</span>
        </div>

        {loading ? (
          <div className="p-6 space-y-3">
            <div className="h-12 bg-[#F3F7F4] rounded-xl animate-pulse" />
            <div className="h-12 bg-[#F3F7F4] rounded-xl animate-pulse" />
          </div>
        ) : inventory.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#78857F] bg-[#FAFBF8] rounded-xl border border-dashed border-[#D3DFD8] flex flex-col items-center gap-2">
            <span className="material-symbols-outlined text-3xl text-[#78857F]">inventory_2</span>
            <p className="font-bold text-[#202B27]">No equipment listings yet</p>
            <p className="max-w-xs">List your camera gear, workshop tools, or camping equipment to start sharing.</p>
            <button
              type="button"
              onClick={() => onOpenListItemModal && onOpenListItemModal(null)}
              className="mt-2 px-5 py-2.5 rounded-xl bg-[#123C32] text-white text-xs font-bold hover:bg-[#18A874] transition-colors cursor-pointer"
            >
              List an Item Now
            </button>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E2EAE5] text-[#78857F] uppercase text-[10px] tracking-wider font-bold">
                    <th className="pb-3">Equipment</th>
                    <th className="pb-3">Category</th>
                    <th className="pb-3">Location</th>
                    <th className="pb-3">Daily Rate</th>
                    <th className="pb-3">Deposit</th>
                    <th className="pb-3">Mode</th>
                    <th className="pb-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F3F7F4]">
                  {inventory.map((item) => {
                    const itemId = item._id || item.id;
                    return (
                      <tr key={itemId} className="hover:bg-[#FAFBF8] transition-colors">
                        <td className="py-3 font-bold text-[#202B27] flex items-center gap-2.5">
                          <img
                            src={resolveImageUrl(item.images?.[0]) || 'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&w=100&q=80'}
                            alt={item.title}
                            loading="lazy"
                            className="w-9 h-9 rounded-lg object-cover flex-shrink-0"
                          />
                          <Link to={`/equipment/${itemId}`} className="hover:text-[#18A874] line-clamp-1 max-w-xs">
                            {item.title}
                          </Link>
                        </td>
                        <td className="py-3 text-[#414845]">{item.category}</td>
                        <td className="py-3 text-[#78857F]">{item.location}</td>
                        <td className="py-3 font-bold text-[#202B27] tabular-nums">${item.pricePerDay}/day</td>
                        <td className="py-3 text-[#78857F] tabular-nums">${item.deposit || 0}</td>
                        <td className="py-3">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                              item.instantBook ? 'bg-[#E8F5EE] text-[#123C32]' : 'bg-[#F4C76B]/30 text-[#7A5406]'
                            }`}
                          >
                            {item.instantBook ? 'Instant Book' : 'Request Only'}
                          </span>
                        </td>
                        <td className="py-3 text-right space-x-3">
                          <Link to={`/equipment/${itemId}`} className="text-[#18A874] font-bold hover:underline">
                            View
                          </Link>
                          <button
                            type="button"
                            onClick={() => onOpenListItemModal && onOpenListItemModal(item)}
                            className="text-[#123C32] font-bold hover:underline cursor-pointer"
                          >
                            Edit
                          </button>
                          {confirmDeleteId === itemId ? (
                            <span className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleDeleteEquipment(itemId)}
                                className="text-[#BA1A1A] font-extrabold hover:underline cursor-pointer"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="text-[#78857F] font-semibold hover:underline cursor-pointer"
                              >
                                Cancel
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(itemId)}
                              className="text-[#BA1A1A] font-bold hover:underline cursor-pointer"
                            >
                              Delete
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List (375px / 430px friendly) */}
            <div className="md:hidden space-y-3">
              {inventory.map((item) => {
                const itemId = item._id || item.id;
                return (
                  <div key={itemId} className="p-4 rounded-xl border border-[#E2EAE5] bg-[#FAFBF8] space-y-3">
                    <div className="flex items-center gap-3">
                      <img
                        src={resolveImageUrl(item.images?.[0]) || 'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&w=100&q=80'}
                        alt={item.title}
                        className="w-12 h-12 rounded-xl object-cover flex-shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <Link to={`/equipment/${itemId}`} className="font-bold text-sm text-[#202B27] line-clamp-1">
                          {item.title}
                        </Link>
                        <p className="text-[11px] text-[#78857F] truncate">{item.category} • {item.location}</p>
                        <p className="text-xs font-extrabold text-[#123C32] mt-0.5 tabular-nums">${item.pricePerDay}/day</p>
                      </div>
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-[#E2EAE5] text-xs">
                      <Link to={`/equipment/${itemId}`} className="font-bold text-[#18A874]">View</Link>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => onOpenListItemModal && onOpenListItemModal(item)}
                          className="font-bold text-[#123C32]"
                        >
                          Edit
                        </button>
                        {confirmDeleteId === itemId ? (
                          <span className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleDeleteEquipment(itemId)}
                              className="font-extrabold text-[#BA1A1A]"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="font-semibold text-[#78857F]"
                            >
                              Cancel
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(itemId)}
                            className="font-bold text-[#BA1A1A]"
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>

      {/* 3. ACTIVE & COMPLETED RENTALS */}
      {(activeBookings.length > 0 || completedBookings.length > 0) && (
        <section className="bg-white rounded-2xl border border-[#E2EAE5] p-6 shadow-2xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E2EAE5]">
            <h2 className="font-display font-bold text-base text-[#202B27]">
              Active & Completed Loans ({activeBookings.length + completedBookings.length})
            </h2>
            <span className="text-xs text-[#78857F]">Manage handover and returns</span>
          </div>

          <div className="space-y-3">
            {[...activeBookings, ...completedBookings].map((b) => (
              <div
                key={b._id || b.bookingCode}
                className="p-4 rounded-xl border border-[#E2EAE5] bg-[#FAFBF8] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-xs text-[#18A874]">#{b.bookingCode}</span>
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase bg-[#E8F5EE] text-[#123C32]">
                      {b.status}
                    </span>
                  </div>
                  <p className="font-bold text-sm text-[#202B27] mt-0.5 truncate">{b.equipmentTitle}</p>
                  <p className="text-xs text-[#78857F]">
                    Borrower: {b.borrowerName} • {b.pickupDate} → {b.returnDate}
                  </p>
                </div>
                <div className="flex items-center gap-3 flex-shrink-0">
                  <span className="font-bold text-sm text-[#123C32] tabular-nums">${b.subtotal || b.totalPaid}</span>
                  <Link
                    to={`/booking/${b._id}`}
                    className="px-3.5 py-2 rounded-xl bg-[#123C32] hover:bg-[#18A874] text-white text-xs font-bold transition-colors"
                  >
                    Manage →
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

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
