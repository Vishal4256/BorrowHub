import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import { runGsapContext, animateNumberCount } from '../utils/gsapAnimations';

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'users', label: 'Users' },
  { id: 'listings', label: 'Listings' },
  { id: 'bookings', label: 'Bookings' },
  { id: 'reviews', label: 'Reviews' },
  { id: 'reports', label: 'Reports' },
  { id: 'audit', label: 'Audit log' }
];
const PAGE_SIZE = 20;
const TRUST_TIERS = ['Community Member', 'Verified Member', 'Suspended'];

const formatDate = (date) => (
  date ? new Date(date).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '—'
);

export default function AdminDashboardPage({ onOpenAuthModal }) {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState(() => (
    TABS.some((tab) => tab.id === searchParams.get('section'))
      ? searchParams.get('section')
      : 'overview'
  ));
  const [page, setPage] = useState(1);
  const [userRole, setUserRole] = useState('');
  const [overview, setOverview] = useState(null);
  const [users, setUsers] = useState([]);
  const [listings, setListings] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [reports, setReports] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [moderationReason, setModerationReason] = useState('');
  const [listingReason, setListingReason] = useState('');
  const [userSearch, setUserSearch] = useState('');
  const [userStatus, setUserStatus] = useState('');
  const [bookingStatus, setBookingStatus] = useState('');
  const [reportStatus, setReportStatus] = useState('');
  const [reportDrafts, setReportDrafts] = useState({});
  const [selectedUserDetails, setSelectedUserDetails] = useState(null);
  const [suspendTarget, setSuspendTarget] = useState(null);
  const [suspendReason, setSuspendReason] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const pageRef = useRef(null);
  const kpiRefs = useRef({});

  const loadData = useCallback(async (isActive = () => true) => {
    if (user?.role !== 'admin') return undefined;
    setLoading(true);
    setError('');
    try {
      if (activeTab === 'overview') {
        const data = await api.getAdminOverview();
        if (isActive()) setOverview(data);
      } else if (activeTab === 'users') {
        const data = await api.getAdminUsers({
          page,
          limit: PAGE_SIZE,
          role: userRole,
          search: userSearch,
          status: userStatus
        });
        if (isActive()) {
          setUsers(data.users);
          setPagination(data.pagination);
        }
      } else if (activeTab === 'listings') {
        const data = await api.getAdminListings({ page, limit: PAGE_SIZE });
        if (isActive()) {
          setListings(data.listings);
          setPagination(data.pagination);
        }
      } else if (activeTab === 'bookings') {
        const data = await api.getAdminBookings({ page, limit: PAGE_SIZE, status: bookingStatus });
        if (isActive()) {
          setBookings(data.bookings);
          setPagination(data.pagination);
        }
      } else {
        if (activeTab === 'reviews') {
          const data = await api.getAdminReviews({ page, limit: PAGE_SIZE });
          if (isActive()) {
            setReviews(data.reviews);
            setPagination(data.pagination);
          }
        } else if (activeTab === 'reports') {
          const data = await api.getAdminReports({ page, limit: PAGE_SIZE, status: reportStatus });
          if (isActive()) {
            setReports(data.reports);
            setPagination(data.pagination);
          }
        } else if (activeTab === 'audit') {
          const data = await api.getAdminAuditLogs({ page, limit: PAGE_SIZE });
          if (isActive()) {
            setAuditLogs(data.auditLogs);
            setPagination(data.pagination);
          }
        }
      }
    } catch (err) {
      if (isActive()) setError(err.message || 'Failed to load admin data.');
    } finally {
      if (isActive()) setLoading(false);
    }
    return undefined;
  }, [activeTab, bookingStatus, page, reportStatus, user?.role, userRole, userSearch, userStatus]);

  useEffect(() => {
    let active = true;
    loadData(() => active);
    return () => {
      active = false;
    };
  }, [loadData, refreshKey]);

  useEffect(() => {
    if (loading || !overview || !pageRef.current) return;
    return runGsapContext(pageRef, (gsap) => {
      gsap.from('.admin-stat-card', {
        y: 16,
        opacity: 0,
        duration: 0.4,
        stagger: 0.07,
        ease: 'power2.out',
        clearProps: 'transform,opacity'
      });
      animateNumberCount(kpiRefs.current.users, overview.counts?.totalUsers || 0);
      animateNumberCount(kpiRefs.current.listings, overview.counts?.totalListings || 0);
      animateNumberCount(kpiRefs.current.bookings, overview.counts?.totalBookings || 0);
      animateNumberCount(kpiRefs.current.subscribers, overview.stats?.totalSubscribers || 0);
    });
  }, [loading, overview]);

  const handleTabChange = (nextTab) => {
    setMessage('');
    setError('');
    setPage(1);
    setActiveTab(nextTab);
  };

  const handleUserTierChange = async (member, trustTier) => {
    setBusyId(String(member._id));
    setError('');
    setMessage('');
    try {
      const result = await api.moderateUser(member._id, trustTier);
      setUsers((current) => current.map((userRecord) => (
        String(userRecord._id) === String(member._id)
          ? { ...userRecord, ...result.user }
          : userRecord
      )));
      setMessage(`Updated account tier for ${member.name} to ${trustTier}.`);
    } catch (err) {
      setError(err.message || 'Could not update account tier.');
    } finally {
      setBusyId('');
    }
  };

  const handleListingAvailability = async (listing) => {
    setBusyId(String(listing._id));
    setError('');
    setMessage('');
    try {
      const result = await api.setAdminListingAvailability(listing._id, !listing.isAvailable);
      setListings((current) => current.map((item) => (
        String(item._id) === String(listing._id)
          ? { ...item, isAvailable: result.listing.isAvailable }
          : item
      )));
      setMessage(`${listing.title} is now ${result.listing.isAvailable ? 'available' : 'unavailable'}.`);
    } catch (err) {
      setError(err.message || 'Could not update listing availability.');
    } finally {
      setBusyId('');
    }
  };

  const handleListingModeration = async (listing) => {
    const status = listing.moderationStatus === 'hidden' ? 'active' : 'hidden';
    if (status === 'hidden' && !listingReason.trim()) {
      setError('Enter a reason before hiding a listing.');
      return;
    }
    setBusyId(String(listing._id));
    setError('');
    setMessage('');
    try {
      const result = await api.setAdminListingModeration(listing._id, status, listingReason);
      setListings((current) => current.map((item) => (
        String(item._id) === String(listing._id)
          ? { ...item, moderationStatus: result.listing.moderationStatus, moderationReason: result.listing.moderationReason }
          : item
      )));
      setListingReason('');
      setMessage(status === 'hidden' ? 'Listing hidden from public search.' : 'Listing restored to public search.');
    } catch (err) {
      setError(err.message || 'Could not update listing moderation.');
    } finally {
      setBusyId('');
    }
  };

  const handleUserDetails = async (member) => {
    setBusyId(String(member._id));
    setError('');
    try {
      setSelectedUserDetails(await api.getAdminUserDetails(member._id));
    } catch (err) {
      setError(err.message || 'Could not load user history.');
    } finally {
      setBusyId('');
    }
  };

  const handleSuspension = async () => {
    if (!suspendTarget) return;
    const nextSuspended = !suspendTarget.isSuspended;
    if (nextSuspended && !suspendReason.trim()) {
      setError('Enter a reason before suspending this account.');
      return;
    }
    setBusyId(String(suspendTarget._id));
    setError('');
    setMessage('');
    try {
      const result = await api.setAdminUserSuspension(
        suspendTarget._id,
        nextSuspended,
        suspendReason
      );
      setUsers((current) => current.map((member) => (
        String(member._id) === String(suspendTarget._id)
          ? { ...member, isSuspended: result.user.isSuspended, suspensionReason: result.user.suspensionReason }
          : member
      )));
      setMessage(`${suspendTarget.name} was ${nextSuspended ? 'suspended' : 'reactivated'}.`);
      setSuspendTarget(null);
      setSuspendReason('');
    } catch (err) {
      setError(err.message || 'Could not update account suspension.');
    } finally {
      setBusyId('');
    }
  };

  const handleBookingStatus = async (booking, status) => {
    setBusyId(String(booking._id));
    setError('');
    setMessage('');
    try {
      await api.updateBookingStatus(booking._id, {
        status,
        ...(status === 'cancelled' ? { reason: 'Cancelled by an administrator.' } : {})
      });
      setBookings((current) => current.map((item) => (
        String(item._id) === String(booking._id) ? { ...item, status } : item
      )));
      setMessage(`Booking ${booking.bookingCode} updated to ${status}.`);
    } catch (err) {
      setError(err.message || 'Could not update booking.');
    } finally {
      setBusyId('');
    }
  };

  const handleReportUpdate = async (report) => {
    const draft = reportDrafts[report._id] || {
      status: report.status,
      adminNotes: report.adminNotes || ''
    };
    setBusyId(String(report._id));
    setError('');
    setMessage('');
    try {
      const result = await api.updateAdminReport(report._id, draft.status, draft.adminNotes);
      setReports((current) => current.map((item) => (
        String(item._id) === String(report._id) ? result.report : item
      )));
      setMessage('Report updated.');
    } catch (err) {
      setError(err.message || 'Could not update report.');
    } finally {
      setBusyId('');
    }
  };

  const handleReviewModeration = async (review) => {
    const nextHidden = !review.isHidden;
    if (nextHidden && !moderationReason.trim()) {
      setError('Enter a reason before hiding a review.');
      return;
    }

    setBusyId(String(review._id));
    setError('');
    setMessage('');
    try {
      await api.moderateReview(review._id, nextHidden, moderationReason);
      setReviews((current) => current.map((item) => (
        String(item._id) === String(review._id)
          ? { ...item, isHidden: nextHidden, moderationReason: nextHidden ? moderationReason.trim() : '' }
          : item
      )));
      setMessage(nextHidden ? 'Review hidden from public listings.' : 'Review restored to public listings.');
      setModerationReason('');
    } catch (err) {
      setError(err.message || 'Could not update review moderation.');
    } finally {
      setBusyId('');
    }
  };

  if (!user) {
    return (
      <main className="mx-auto max-w-xl px-4 py-20 text-center">
        <h1 className="font-display text-xl font-bold text-on-primary-soft">Sign in to access administration</h1>
        <button
          type="button"
          onClick={() => onOpenAuthModal?.('login')}
          className="mt-4 rounded-full bg-primary px-6 py-2.5 text-xs font-bold text-on-primary"
        >
          Sign In
        </button>
      </main>
    );
  }

  if (user.role !== 'admin') {
    return (
      <main className="mx-auto max-w-xl px-4 py-20 text-center">
        <h1 className="font-display text-xl font-bold text-on-error-container">Administrator access required</h1>
        <p className="mt-2 text-sm text-on-surface-variant">Your account is not permitted to view this dashboard.</p>
        <Link to="/" className="mt-4 inline-block font-bold text-primary">Return to BorrowHub</Link>
      </main>
    );
  }

  const counts = overview?.counts || {};

  return (
    <main ref={pageRef} className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-8 sm:px-6 md:px-8">
      <header className="flex flex-col gap-3 rounded-3xl border border-outline-variant bg-surface-bright p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-primary">Platform controls</p>
          <h1 className="mt-1 font-display text-2xl font-bold text-on-primary-soft">Admin Dashboard</h1>
          <p className="mt-1 text-sm text-on-surface-variant">Review platform activity, manage accounts and bookings, and moderate content and reports.</p>
        </div>
        <button
          type="button"
          onClick={() => setRefreshKey((current) => current + 1)}
          disabled={loading}
          className="w-fit rounded-full border border-primary px-4 py-2 text-xs font-bold text-primary disabled:opacity-50"
        >
          Refresh
        </button>
      </header>

      <nav aria-label="Admin sections" className="flex flex-wrap gap-2">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            aria-pressed={activeTab === tab.id}
            onClick={() => handleTabChange(tab.id)}
            className={`rounded-full px-4 py-2 text-xs font-bold ${
              activeTab === tab.id ? 'bg-primary text-on-primary' : 'border border-outline-variant bg-surface-bright text-on-surface-variant'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      {error && <p role="alert" className="rounded-xl bg-error-container p-3 text-sm text-on-error-container">{error}</p>}
      {message && <p role="status" className="rounded-xl bg-primary-soft p-3 text-sm text-primary">{message}</p>}
      {loading && <p className="text-sm text-on-surface-variant">Loading admin data...</p>}

      {!loading && activeTab === 'overview' && overview && (
        <>
          <section aria-label="Platform metrics" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ['Users', counts.totalUsers, 'users'],
              ['Email verified', counts.verifiedUsers],
              ['Listings', counts.totalListings, 'listings'],
              ['Unavailable listings', counts.unavailableListings],
              ['Bookings', counts.totalBookings, 'bookings'],
              ['Pending bookings', counts.pendingBookings],
              ['Active bookings', counts.activeBookings],
              ['Completed bookings', counts.completedBookings],
              ['Reviews', counts.totalReviews],
              ['Hidden reviews', counts.hiddenReviews],
              ['Unread notifications', counts.unreadNotifications],
              ['Open reports', counts.openReports],
              ['Digest subscribers', overview.stats?.totalSubscribers, 'subscribers']
            ].map(([label, value, metricRef]) => (
              <article key={label} className="admin-stat-card rounded-2xl border border-outline-variant bg-surface-bright p-4">
                <p className="text-xs text-on-surface-variant">{label}</p>
                <p
                  ref={metricRef ? (element) => { kpiRefs.current[metricRef] = element; } : undefined}
                  className="mt-1 text-2xl font-bold text-on-primary-soft"
                >
                  {value ?? '—'}
                </p>
              </article>
            ))}
          </section>

          <section className="rounded-3xl border border-outline-variant bg-surface-bright p-6">
            <h2 className="font-display text-lg font-bold text-on-primary-soft">Recent bookings</h2>
            {overview.recentBookings?.length ? (
              <div className="mt-4 divide-y divide-outline-variant">
                {overview.recentBookings.map((booking) => (
                  <div key={booking._id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-sm font-bold text-on-surface">{booking.equipmentTitle} · {booking.bookingCode}</p>
                      <p className="text-xs text-on-surface-variant">{booking.borrowerName} → {booking.lenderName}</p>
                    </div>
                    <span className="text-xs font-semibold capitalize text-primary">{booking.status}</span>
                  </div>
                ))}
              </div>
            ) : <p className="mt-3 text-sm text-on-surface-variant">No bookings yet.</p>}
          </section>
        </>
      )}

      {!loading && activeTab === 'users' && (
        <section className="overflow-hidden rounded-3xl border border-outline-variant bg-surface-bright">
          <div className="flex flex-col gap-3 border-b border-outline-variant p-5 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="font-display text-lg font-bold text-on-primary-soft">User directory</h2>
            <div className="flex flex-wrap gap-2">
              <input
                aria-label="Search users"
                value={userSearch}
                onChange={(event) => {
                  setPage(1);
                  setUserSearch(event.target.value);
                }}
                placeholder="Search name or email"
                className="rounded-lg border border-outline-variant bg-surface-bright px-3 py-1.5 text-xs"
              />
              <label className="flex items-center gap-2 text-xs font-semibold text-on-surface-variant">
                Role
                <select
                  value={userRole}
                  onChange={(event) => {
                    setPage(1);
                    setUserRole(event.target.value);
                  }}
                  className="rounded-lg border border-outline-variant bg-surface-bright px-2 py-1.5"
                >
                  <option value="">All roles</option>
                  <option value="borrower">Borrowers</option>
                  <option value="lender">Lenders</option>
                  <option value="admin">Admins</option>
                </select>
              </label>
              <label className="flex items-center gap-2 text-xs font-semibold text-on-surface-variant">
                Status
                <select
                  value={userStatus}
                  onChange={(event) => {
                    setPage(1);
                    setUserStatus(event.target.value);
                  }}
                  className="rounded-lg border border-outline-variant bg-surface-bright px-2 py-1.5"
                >
                  <option value="">All accounts</option>
                  <option value="active">Active</option>
                  <option value="suspended">Suspended</option>
                </select>
              </label>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[650px] text-left text-xs">
              <thead className="bg-primary-soft text-on-surface-variant">
                <tr><th className="p-3">Member</th><th className="p-3">Role</th><th className="p-3">Account status</th><th className="p-3">Email status</th><th className="p-3">Rating</th><th className="p-3">Joined</th><th className="p-3">Actions</th></tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {users.map((member) => (
                  <tr key={member._id}>
                    <td className="p-3"><strong>{member.name}</strong><br /><span className="text-on-surface-variant">{member.email}</span></td>
                    <td className="p-3 capitalize">{member.role}</td>
                    <td className="p-3">{member.isSuspended ? 'Suspended' : 'Active'}</td>
                    <td className="p-3">{member.isEmailVerified ? 'Verified' : 'Unverified'}</td>
                    <td className="p-3">{member.rating ? Number(member.rating).toFixed(1) : 'New'} · {member.reviewsCount || 0} reviews</td>
                    <td className="p-3">{formatDate(member.createdAt)}</td>
                    <td className="p-3">
                      <div className="flex flex-wrap gap-2">
                        {String(member._id) !== String(user._id) && (
                          <select
                            aria-label={`Moderation tier for ${member.name}`}
                            value={member.trustTier || 'Community Member'}
                            disabled={busyId === String(member._id)}
                            onChange={(event) => handleUserTierChange(member, event.target.value)}
                            className="rounded-lg border border-outline-variant bg-surface-bright px-2 py-1 text-[11px] font-semibold disabled:opacity-50"
                          >
                            {TRUST_TIERS.map((tier) => (
                              <option key={tier} value={tier}>{tier}</option>
                            ))}
                          </select>
                        )}
                        <button
                          type="button"
                          disabled={busyId === String(member._id)}
                          onClick={() => handleUserDetails(member)}
                          className="rounded-full border border-primary px-2 py-1 font-bold text-primary disabled:opacity-50"
                        >
                          History
                        </button>
                        {String(member._id) !== String(user._id) && (
                          <button
                            type="button"
                            onClick={() => {
                              setSuspendTarget(member);
                              setSuspendReason('');
                            }}
                            className={`rounded-full px-2 py-1 font-bold ${
                              member.isSuspended ? 'border border-primary text-primary' : 'bg-error text-on-primary'
                            }`}
                          >
                            {member.isSuspended ? 'Reactivate' : 'Suspend'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {users.length === 0 && <p className="p-6 text-center text-sm text-on-surface-variant">No matching users.</p>}
          </div>
          {selectedUserDetails && (
            <div className="border-t border-outline-variant p-5">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-sm text-on-primary-soft">History: {selectedUserDetails.user.name}</h3>
                <button type="button" onClick={() => setSelectedUserDetails(null)} className="text-xs font-semibold text-primary">Close</button>
              </div>
              <p className="mt-2 text-xs text-on-surface-variant">
                {selectedUserDetails.bookings.length} recent bookings · {selectedUserDetails.listings.length} listings · {selectedUserDetails.auditLogs.length} admin actions
              </p>
              <ul className="mt-2 space-y-1 text-xs text-on-surface-variant">
                {selectedUserDetails.bookings.slice(0, 5).map((booking) => (
                  <li key={booking._id}>{booking.bookingCode} · {booking.equipmentTitle} · {booking.status}</li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {!loading && activeTab === 'listings' && (
        <section className="space-y-3">
          <h2 className="font-display text-lg font-bold text-on-primary-soft">Equipment listings</h2>
          <label className="block text-xs font-semibold text-on-surface-variant">
            Reason for moderation
            <input
              value={listingReason}
              onChange={(event) => setListingReason(event.target.value)}
              maxLength={500}
              className="mt-1 w-full rounded-lg border border-outline-variant bg-surface-bright px-3 py-2"
            />
          </label>
          {listings.length === 0 ? <p className="rounded-2xl bg-surface-bright p-6 text-sm text-on-surface-variant">No listings found.</p> : listings.map((listing) => (
            <article key={listing._id} className="flex flex-col gap-3 rounded-2xl border border-outline-variant bg-surface-bright p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-sm font-bold text-on-primary-soft">{listing.title}</h3>
                <p className="text-xs text-on-surface-variant">{listing.category} · Lender: {listing.lender?.name || 'Unknown'}</p>
              </div>
              <div className="flex items-center gap-3">
                <span className={`text-xs font-bold ${listing.moderationStatus === 'hidden' ? 'text-on-error-container' : 'text-primary'}`}>
                  {listing.moderationStatus === 'hidden' ? 'Hidden' : 'Public'}
                </span>
                <span className={`text-xs font-bold ${listing.isAvailable ? 'text-primary' : 'text-on-error-container'}`}>
                  {listing.isAvailable ? 'Available' : 'Unavailable'}
                </span>
                <button
                  type="button"
                  disabled={busyId === String(listing._id)}
                  onClick={() => handleListingAvailability(listing)}
                  className="rounded-full border border-primary px-3 py-1.5 text-xs font-bold text-primary disabled:opacity-50"
                >
                  {listing.isAvailable ? 'Mark unavailable' : 'Restore availability'}
                </button>
                <button
                  type="button"
                  disabled={busyId === String(listing._id) || (listing.moderationStatus !== 'hidden' && !listingReason.trim())}
                  onClick={() => handleListingModeration(listing)}
                  className="rounded-full bg-error px-3 py-1.5 text-xs font-bold text-on-primary disabled:opacity-50"
                >
                  {listing.moderationStatus === 'hidden' ? 'Restore listing' : 'Hide listing'}
                </button>
              </div>
            </article>
          ))}
        </section>
      )}

      {!loading && activeTab === 'bookings' && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-on-primary-soft">Booking management</h2>
            <select
              aria-label="Filter bookings by status"
              value={bookingStatus}
              onChange={(event) => {
                setPage(1);
                setBookingStatus(event.target.value);
              }}
              className="rounded-lg border border-outline-variant bg-surface-bright px-2 py-1.5 text-xs"
            >
              <option value="">All statuses</option>
              {['pending', 'approved', 'active', 'completed', 'cancelled'].map((status) => <option key={status} value={status}>{status}</option>)}
            </select>
          </div>
          {bookings.map((booking) => (
            <article key={booking._id} className="flex flex-col gap-3 rounded-2xl border border-outline-variant bg-surface-bright p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-sm font-bold text-on-primary-soft">{booking.equipmentTitle} · {booking.bookingCode}</h3>
                <p className="text-xs text-on-surface-variant">{booking.borrower?.name} → {booking.lender?.name} · {formatDate(booking.startDate)}–{formatDate(booking.endDate)}</p>
                <p className="text-xs font-semibold capitalize text-primary">{booking.status}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {booking.status === 'pending' && <button type="button" disabled={busyId === String(booking._id)} onClick={() => handleBookingStatus(booking, 'approved')} className="rounded-full bg-primary px-3 py-1.5 text-xs font-bold text-on-primary disabled:opacity-50">Approve</button>}
                {booking.status === 'approved' && <button type="button" disabled={busyId === String(booking._id)} onClick={() => handleBookingStatus(booking, 'active')} className="rounded-full bg-primary px-3 py-1.5 text-xs font-bold text-on-primary disabled:opacity-50">Mark active</button>}
                {booking.status === 'active' && <button type="button" disabled={busyId === String(booking._id)} onClick={() => handleBookingStatus(booking, 'completed')} className="rounded-full bg-primary px-3 py-1.5 text-xs font-bold text-on-primary disabled:opacity-50">Complete</button>}
                {['pending', 'approved', 'active'].includes(booking.status) && <button type="button" disabled={busyId === String(booking._id)} onClick={() => handleBookingStatus(booking, 'cancelled')} className="rounded-full border border-error px-3 py-1.5 text-xs font-bold text-error disabled:opacity-50">Cancel</button>}
              </div>
            </article>
          ))}
          {!bookings.length && <p className="rounded-2xl bg-surface-bright p-6 text-sm text-on-surface-variant">No bookings found.</p>}
        </section>
      )}

      {!loading && activeTab === 'reports' && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-on-primary-soft">Member reports</h2>
            <select
              aria-label="Filter reports by status"
              value={reportStatus}
              onChange={(event) => {
                setPage(1);
                setReportStatus(event.target.value);
              }}
              className="rounded-lg border border-outline-variant bg-surface-bright px-2 py-1.5 text-xs"
            >
              <option value="">All statuses</option>
              {['open', 'in_review', 'resolved', 'dismissed'].map((status) => <option key={status} value={status}>{status.replace('_', ' ')}</option>)}
            </select>
          </div>
          {reports.map((report) => {
            const draft = reportDrafts[report._id] || {
              status: report.status,
              adminNotes: report.adminNotes || ''
            };
            return (
              <article key={report._id} className="space-y-3 rounded-2xl border border-outline-variant bg-surface-bright p-4">
                <div>
                  <h3 className="text-sm font-bold text-on-primary-soft">
                    {report.targetType} report · {report.reason}
                  </h3>
                  <p className="text-xs text-on-surface-variant">
                    From {report.reporter?.name || 'Unknown member'} · {formatDate(report.createdAt)} · Target {String(report.targetId)}
                  </p>
                  <p className="mt-2 whitespace-pre-line text-sm text-on-surface-variant">{report.description}</p>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="text-xs font-semibold text-on-surface-variant">
                    Status
                    <select
                      value={draft.status}
                      onChange={(event) => setReportDrafts((current) => ({
                        ...current,
                        [report._id]: { ...draft, status: event.target.value }
                      }))}
                      className="mt-1 w-full rounded-lg border border-outline-variant bg-surface-bright px-3 py-2"
                    >
                      {['open', 'in_review', 'resolved', 'dismissed'].map((status) => <option key={status} value={status}>{status.replace('_', ' ')}</option>)}
                    </select>
                  </label>
                  <label className="text-xs font-semibold text-on-surface-variant">
                    Admin notes
                    <textarea
                      value={draft.adminNotes}
                      maxLength={2000}
                      onChange={(event) => setReportDrafts((current) => ({
                        ...current,
                        [report._id]: { ...draft, adminNotes: event.target.value }
                      }))}
                      className="mt-1 min-h-10 w-full rounded-lg border border-outline-variant px-3 py-2"
                    />
                  </label>
                </div>
                <button
                  type="button"
                  disabled={busyId === String(report._id)}
                  onClick={() => handleReportUpdate(report)}
                  className="rounded-full bg-primary px-4 py-2 text-xs font-bold text-on-primary disabled:opacity-50"
                >
                  Save report
                </button>
              </article>
            );
          })}
          {!reports.length && <p className="rounded-2xl bg-surface-bright p-6 text-sm text-on-surface-variant">No reports found.</p>}
        </section>
      )}

      {!loading && activeTab === 'audit' && (
        <section className="overflow-hidden rounded-3xl border border-outline-variant bg-surface-bright">
          <h2 className="border-b border-outline-variant p-5 font-display text-lg font-bold text-on-primary-soft">Administrator activity</h2>
          {auditLogs.length ? (
            <ul className="divide-y divide-outline-variant">
              {auditLogs.map((entry) => (
                <li key={entry._id} className="p-4">
                  <p className="text-sm font-bold text-on-primary-soft">{entry.action}</p>
                  <p className="mt-1 text-xs text-on-surface-variant">
                    {entry.actor?.name || 'Administrator'} · {entry.entityType} · {formatDate(entry.createdAt)}
                  </p>
                  {entry.details?.reason && <p className="mt-1 text-xs text-on-surface-variant">Reason: {entry.details.reason}</p>}
                </li>
              ))}
            </ul>
          ) : <p className="p-6 text-sm text-on-surface-variant">No administrator actions recorded.</p>}
        </section>
      )}

      {!loading && activeTab === 'reviews' && (
        <section className="space-y-3">
          <h2 className="font-display text-lg font-bold text-on-primary-soft">Review moderation</h2>
          {reviews.length === 0 ? <p className="rounded-2xl bg-surface-bright p-6 text-sm text-on-surface-variant">No reviews found.</p> : reviews.map((review) => (
            <article key={review._id} className="space-y-3 rounded-2xl border border-outline-variant bg-surface-bright p-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <p className="text-sm font-bold text-on-primary-soft">{review.equipment?.title || 'Equipment'} · {review.rating}/5</p>
                  <p className="text-xs text-on-surface-variant">By {review.reviewer?.name || review.reviewerName} · {review.reviewType || 'equipment'} · {formatDate(review.createdAt)}</p>
                  <p className="mt-2 whitespace-pre-line text-sm text-on-surface-variant">{review.comment}</p>
                </div>
                <span className={`w-fit rounded-full px-3 py-1 text-[11px] font-bold ${review.isHidden ? 'bg-error-container text-on-error-container' : 'bg-primary-soft text-primary'}`}>
                  {review.isHidden ? 'Hidden' : 'Public'}
                </span>
              </div>
              {review.isHidden && review.moderationReason && (
                <p className="text-xs text-on-surface-variant">Moderation reason: {review.moderationReason}</p>
              )}

              {suspendTarget && (
                <div className="fixed inset-0 z-[70] flex items-center justify-center bg-inverse-surface/40 p-4">
                  <section role="dialog" aria-modal="true" aria-labelledby="suspension-title" className="w-full max-w-md space-y-4 rounded-2xl bg-surface-bright p-6 shadow-xl">
                    <h2 id="suspension-title" className="font-display text-lg font-bold text-on-primary-soft">
                      {suspendTarget.isSuspended ? 'Reactivate account' : 'Suspend account'}
                    </h2>
                    <p className="text-sm text-on-surface-variant">{suspendTarget.name} · {suspendTarget.email}</p>
                    {!suspendTarget.isSuspended && (
                      <label className="block text-xs font-semibold text-on-surface-variant">
                        Reason
                        <textarea
                          value={suspendReason}
                          onChange={(event) => setSuspendReason(event.target.value)}
                          maxLength={500}
                          className="mt-1 min-h-20 w-full rounded-lg border border-outline-variant px-3 py-2"
                        />
                      </label>
                    )}
                    {error && <p role="alert" className="text-xs text-on-error-container">{error}</p>}
                    <div className="flex justify-end gap-2">
                      <button type="button" onClick={() => setSuspendTarget(null)} className="rounded-full border border-outline-variant px-4 py-2 text-xs font-semibold">Close</button>
                      <button type="button" disabled={busyId === String(suspendTarget._id)} onClick={handleSuspension} className="rounded-full bg-error px-4 py-2 text-xs font-bold text-on-primary disabled:opacity-50">
                        Confirm
                      </button>
                    </div>
                  </section>
                </div>
              )}
              {!review.isHidden && (
                <label className="block text-xs font-semibold text-on-surface-variant">
                  Reason for hiding
                  <input
                    value={moderationReason}
                    onChange={(event) => setModerationReason(event.target.value)}
                    maxLength={500}
                    className="mt-1 w-full rounded-lg border border-outline-variant px-3 py-2"
                  />
                </label>
              )}
              <button
                type="button"
                disabled={busyId === String(review._id) || (!review.isHidden && !moderationReason.trim())}
                onClick={() => handleReviewModeration(review)}
                className={`rounded-full px-4 py-2 text-xs font-bold disabled:opacity-50 ${review.isHidden ? 'border border-primary text-primary' : 'bg-error text-on-primary'}`}
              >
                {review.isHidden ? 'Restore review' : 'Hide review'}
              </button>
            </article>
          ))}
        </section>
      )}

      {!loading && activeTab !== 'overview' && pagination.totalPages > 1 && (
        <nav aria-label="Admin pages" className="flex items-center justify-center gap-3">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((current) => current - 1)}
            className="rounded-full border border-outline-variant px-4 py-2 text-xs font-semibold disabled:opacity-50"
          >
            Previous
          </button>
          <span className="text-xs text-on-surface-variant">Page {pagination.page} of {pagination.totalPages}</span>
          <button
            type="button"
            disabled={page >= pagination.totalPages}
            onClick={() => setPage((current) => current + 1)}
            className="rounded-full border border-outline-variant px-4 py-2 text-xs font-semibold disabled:opacity-50"
          >
            Next
          </button>
        </nav>
      )}
    </main>
  );
}
