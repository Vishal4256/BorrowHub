import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { runGsapContext, animateNumberCount } from '../utils/gsapAnimations';

const TRUST_TIERS = ['Community Member', 'Verified Member', 'Suspended'];

export default function AdminDashboardPage({ onOpenAuthModal }) {
  const { user } = useAuth();
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionMessage, setActionMessage] = useState(null);
  const [activeTab, setActiveTab] = useState('users'); // 'users' | 'equipment' | 'bookings'

  const pageRef = useRef(null);
  const kpiRefs = useRef({});

  const isAdmin = user?.role === 'admin';

  useEffect(() => {
    const loadOverview = async () => {
      if (!user || !isAdmin) {
        setLoading(false);
        return;
      }
      try {
        setLoading(true);
        setError(null);
        const data = await api.getAdminOverview();
        setOverview(data);
      } catch (err) {
        setError(err.message || 'Failed to load administrative overview.');
      } finally {
        setLoading(false);
      }
    };

    loadOverview();
  }, [user, isAdmin]);

  useEffect(() => {
    if (!isAdmin || loading || !overview || !pageRef.current) return;
    return runGsapContext(pageRef, (gsap) => {
      gsap.from('.admin-stat-card', {
        y: 16,
        opacity: 0,
        duration: 0.4,
        stagger: 0.07,
        ease: 'power2.out',
        clearProps: 'transform,opacity'
      });

      animateNumberCount(kpiRefs.current.users, overview.stats?.users?.total || 0);
      animateNumberCount(kpiRefs.current.equipment, overview.stats?.equipment?.total || 0);
      animateNumberCount(kpiRefs.current.bookings, overview.stats?.bookings?.total || 0);
      animateNumberCount(kpiRefs.current.subscribers, overview.stats?.totalSubscribers || 0);
    });
  }, [isAdmin, loading, overview]);

  const handleUserTierChange = async (targetUserId, nextTier) => {
    try {
      setActionMessage(null);
      setError(null);
      const res = await api.moderateUser(targetUserId, nextTier);
      if (res?.user) {
        setOverview((prev) => ({
          ...prev,
          users: prev.users.map((u) => (u._id === targetUserId ? res.user : u))
        }));
        setActionMessage(`Updated account tier for ${res.user.name} to ${nextTier}.`);
      }
    } catch (err) {
      setError(err.message || 'Failed to update user status.');
    }
  };

  const handleToggleEquipmentVisibility = async (itemId, currentAvailable) => {
    try {
      setActionMessage(null);
      setError(null);
      const nextAvailable = !(currentAvailable !== false);
      const res = await api.moderateEquipmentAvailability(itemId, nextAvailable);
      if (res?.equipment) {
        setOverview((prev) => ({
          ...prev,
          equipment: prev.equipment.map((eq) => (eq._id === itemId ? res.equipment : eq)),
          stats: {
            ...prev.stats,
            equipment: {
              ...prev.stats.equipment,
              available: nextAvailable
                ? prev.stats.equipment.available + 1
                : Math.max(0, prev.stats.equipment.available - 1),
              unavailable: nextAvailable
                ? Math.max(0, prev.stats.equipment.unavailable - 1)
                : prev.stats.equipment.unavailable + 1
            }
          }
        }));
        setActionMessage(
          `${res.equipment.title} marked ${nextAvailable ? 'visible in marketplace' : 'hidden from public marketplace'}.`
        );
      }
    } catch (err) {
      setError(err.message || 'Failed to update listing visibility.');
    }
  };

  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-20 text-center flex flex-col items-center gap-4">
        <div className="w-14 h-14 rounded-2xl bg-[#E8F5EE] text-[#18A874] flex items-center justify-center">
          <span className="material-symbols-outlined text-3xl">admin_panel_settings</span>
        </div>
        <h2 className="text-xl font-bold font-display text-[#202B27]">Administrator Sign In Required</h2>
        <p className="text-xs text-[#78857F]">
          This moderation console is restricted to verified administrators.
        </p>
        <button
          type="button"
          onClick={() => onOpenAuthModal && onOpenAuthModal('login', null, 'Sign in with an administrator account.')}
          className="px-6 py-3 rounded-xl bg-[#123C32] text-white text-xs font-bold shadow-xs hover:bg-[#18A874] transition-colors cursor-pointer"
        >
          Sign In
        </button>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="max-w-xl mx-auto px-4 py-20 text-center flex flex-col items-center gap-4">
        <div className="w-14 h-14 rounded-2xl bg-[#FFF1F0] text-[#BA1A1A] flex items-center justify-center">
          <span className="material-symbols-outlined text-3xl">gpp_bad</span>
        </div>
        <h2 className="text-xl font-bold font-display text-[#202B27]">Administrative Privileges Required</h2>
        <p className="text-xs text-[#78857F]">
          Signed in as <strong>{user.name}</strong> ({user.role}). Only accounts with the <code>admin</code> role can access platform moderation tools.
        </p>
        <Link to="/" className="px-6 py-3 rounded-xl bg-[#123C32] text-white text-xs font-bold">
          Return Home
        </Link>
      </div>
    );
  }

  const stats = overview?.stats;
  const usersList = overview?.users || [];
  const equipmentList = overview?.equipment || [];
  const bookingsList = overview?.bookings || [];

  return (
    <div ref={pageRef} className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full flex flex-col gap-8">
      <div className="bg-white rounded-2xl p-6 border border-[#E2EAE5] shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-xs font-bold text-[#18A874] uppercase tracking-wider">Platform Governance</span>
          <h1 className="text-2xl font-display font-bold text-[#202B27] mt-0.5">Admin Moderation Console</h1>
          <p className="text-xs text-[#78857F] mt-1">
            Protected by backend JWT + <code>adminOnly</code> RBAC middleware • Signed in as {user.email}
          </p>
        </div>
        <Link
          to="/explore"
          className="px-4 py-2.5 rounded-xl border border-[#D3DFD8] hover:border-[#123C32] text-xs font-bold text-[#202B27] w-fit"
        >
          View Marketplace
        </Link>
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-xl bg-[#FFF1F0] border border-[#BA1A1A]/25 text-xs text-[#BA1A1A] font-medium">
          {error}
        </div>
      )}

      {actionMessage && (
        <div role="status" className="p-4 rounded-xl bg-[#E8F5EE] border border-[#18A874]/30 text-xs text-[#123C32] font-semibold">
          {actionMessage}
        </div>
      )}

      {/* 4 Telemetry Metrics */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="admin-stat-card bg-white rounded-2xl p-4 border border-[#E2EAE5] shadow-2xs">
          <span className="text-xs text-[#78857F] font-semibold block mb-1">Total Users</span>
          <div ref={(el) => { kpiRefs.current.users = el; }} className="text-2xl font-extrabold font-display text-[#202B27] tabular-nums">
            {stats?.users?.total || 0}
          </div>
          <span className="text-[10px] text-[#78857F]">
            {stats?.users?.lenders || 0} lenders • {stats?.users?.borrowers || 0} borrowers
          </span>
        </div>

        <div className="admin-stat-card bg-white rounded-2xl p-4 border border-[#E2EAE5] shadow-2xs">
          <span className="text-xs text-[#78857F] font-semibold block mb-1">Total Listings</span>
          <div ref={(el) => { kpiRefs.current.equipment = el; }} className="text-2xl font-extrabold font-display text-[#123C32] tabular-nums">
            {stats?.equipment?.total || 0}
          </div>
          <span className="text-[10px] text-[#18A874] font-bold">
            {stats?.equipment?.available || 0} visible • {stats?.equipment?.unavailable || 0} hidden
          </span>
        </div>

        <div className="admin-stat-card bg-white rounded-2xl p-4 border border-[#E2EAE5] shadow-2xs">
          <span className="text-xs text-[#78857F] font-semibold block mb-1">Total Bookings</span>
          <div ref={(el) => { kpiRefs.current.bookings = el; }} className="text-2xl font-extrabold font-display text-[#202B27] tabular-nums">
            {stats?.bookings?.total || 0}
          </div>
          <span className="text-[10px] text-[#78857F]">
            {stats?.bookings?.pending || 0} pending • {stats?.bookings?.completed || 0} completed
          </span>
        </div>

        <div className="admin-stat-card bg-white rounded-2xl p-4 border border-[#E2EAE5] shadow-2xs">
          <span className="text-xs text-[#78857F] font-semibold block mb-1">Digest Subscribers</span>
          <div ref={(el) => { kpiRefs.current.subscribers = el; }} className="text-2xl font-extrabold font-display text-[#18A874] tabular-nums">
            {stats?.totalSubscribers || 0}
          </div>
          <span className="text-[10px] text-[#78857F]">{stats?.totalMessages || 0} messages stored</span>
        </div>
      </div>

      {/* Interactive Moderation Tabs */}
      <section className="bg-white rounded-2xl border border-[#E2EAE5] p-6 shadow-2xs space-y-5">
        <div className="flex flex-wrap items-center gap-2 pb-4 border-b border-[#E2EAE5]">
          <button
            type="button"
            onClick={() => setActiveTab('users')}
            className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
              activeTab === 'users' ? 'bg-[#123C32] text-white' : 'bg-[#F3F7F4] text-[#414845] hover:bg-[#E8F5EE]'
            }`}
          >
            Users ({usersList.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('equipment')}
            className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
              activeTab === 'equipment' ? 'bg-[#123C32] text-white' : 'bg-[#F3F7F4] text-[#414845] hover:bg-[#E8F5EE]'
            }`}
          >
            Equipment Moderation ({equipmentList.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('bookings')}
            className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
              activeTab === 'bookings' ? 'bg-[#123C32] text-white' : 'bg-[#F3F7F4] text-[#414845] hover:bg-[#E8F5EE]'
            }`}
          >
            Bookings Oversight ({bookingsList.length})
          </button>
        </div>

        {loading ? (
          <div className="space-y-3">
            <div className="h-12 bg-[#F3F7F4] rounded-xl animate-pulse" />
            <div className="h-12 bg-[#F3F7F4] rounded-xl animate-pulse" />
          </div>
        ) : activeTab === 'users' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E2EAE5] text-[#78857F] uppercase text-[10px] tracking-wider font-bold">
                  <th className="pb-3">User</th>
                  <th className="pb-3">Email</th>
                  <th className="pb-3">Email Verified</th>
                  <th className="pb-3">Role</th>
                  <th className="pb-3">Trust Tier</th>
                  <th className="pb-3 text-right">Moderation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3F7F4]">
                {usersList.map((u) => (
                  <tr key={u._id} className="hover:bg-[#FAFBF8]">
                    <td className="py-3 font-bold text-[#202B27]">{u.name}</td>
                    <td className="py-3 text-[#414845]">{u.email}</td>
                    <td className="py-3">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                          u.isEmailVerified === true
                            ? 'bg-[#E8F5EE] text-[#123C32]'
                            : 'bg-[#F4C76B]/30 text-[#7A5406]'
                        }`}
                      >
                        {u.isEmailVerified === true ? 'Verified' : 'Unverified'}
                      </span>
                    </td>
                    <td className="py-3 uppercase text-[10px] font-bold text-[#123C32]">{u.role}</td>
                    <td className="py-3">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                          u.trustTier === 'Suspended'
                            ? 'bg-[#FFF1F0] text-[#BA1A1A]'
                            : u.trustTier === 'Verified Member'
                            ? 'bg-[#E8F5EE] text-[#123C32]'
                            : 'bg-[#F3F7F4] text-[#414845]'
                        }`}
                      >
                        {u.trustTier || 'Community Member'}
                      </span>
                    </td>
                    <td className="py-3 text-right">
                      {u._id === user._id ? (
                        <span className="text-[11px] text-[#78857F]">Current Admin</span>
                      ) : (
                        <select
                          aria-label={`Moderation tier for ${u.name}`}
                          value={u.trustTier || 'Community Member'}
                          onChange={(e) => handleUserTierChange(u._id, e.target.value)}
                          className="bg-white border border-[#D3DFD8] rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[#202B27]"
                        >
                          {TRUST_TIERS.map((tier) => (
                            <option key={tier} value={tier}>{tier}</option>
                          ))}
                        </select>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : activeTab === 'equipment' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E2EAE5] text-[#78857F] uppercase text-[10px] tracking-wider font-bold">
                  <th className="pb-3">Equipment</th>
                  <th className="pb-3">Lender</th>
                  <th className="pb-3">Location</th>
                  <th className="pb-3">Status</th>
                  <th className="pb-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3F7F4]">
                {equipmentList.map((eq) => (
                  <tr key={eq._id} className="hover:bg-[#FAFBF8]">
                    <td className="py-3 font-bold text-[#202B27]">
                      <Link to={`/equipment/${eq._id}`} className="hover:text-[#18A874]">{eq.title}</Link>
                    </td>
                    <td className="py-3 text-[#414845]">{eq.lender?.name || eq.lenderSnapshot?.name || 'Member'}</td>
                    <td className="py-3 text-[#78857F]">{eq.location}</td>
                    <td className="py-3">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                          eq.isAvailable !== false ? 'bg-[#E8F5EE] text-[#123C32]' : 'bg-[#FFF1F0] text-[#BA1A1A]'
                        }`}
                      >
                        {eq.isAvailable !== false ? 'Visible' : 'Hidden'}
                      </span>
                    </td>
                    <td className="py-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleToggleEquipmentVisibility(eq._id, eq.isAvailable)}
                        className="px-3 py-1.5 rounded-lg border border-[#D3DFD8] hover:border-[#123C32] text-xs font-bold text-[#202B27] cursor-pointer"
                      >
                        {eq.isAvailable !== false ? 'Hide Listing' : 'Restore Listing'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E2EAE5] text-[#78857F] uppercase text-[10px] tracking-wider font-bold">
                  <th className="pb-3">Booking</th>
                  <th className="pb-3">Borrower</th>
                  <th className="pb-3">Lender</th>
                  <th className="pb-3">Status</th>
                  <th className="pb-3">Escrow Total</th>
                  <th className="pb-3 text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3F7F4]">
                {bookingsList.map((b) => (
                  <tr key={b._id} className="hover:bg-[#FAFBF8]">
                    <td className="py-3 font-bold text-[#202B27]">
                      #{b.bookingCode} • {b.equipmentTitle}
                    </td>
                    <td className="py-3 text-[#414845]">{b.borrowerName}</td>
                    <td className="py-3 text-[#414845]">{b.lenderName}</td>
                    <td className="py-3 uppercase text-[10px] font-bold">{b.status}</td>
                    <td className="py-3 font-bold tabular-nums">${b.totalPaid}</td>
                    <td className="py-3 text-right">
                      <Link to={`/booking/${b._id}`} className="text-[#18A874] font-bold hover:underline">
                        Open →
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Honest Verification Gap Notice */}
      <div className="bg-[#FAFBF8] rounded-2xl border border-[#D3DFD8] p-5 text-xs text-[#414845] space-y-1">
        <p className="font-bold text-[#123C32]">Security & Verification Audit Note</p>
        <p>
          Email verification and password reset use Brevo transactional email (configured via BREVO_API_KEY and BREVO_SENDER_EMAIL). Creating listings and booking equipment require verified email status. Use the Users moderation controls above to update trust tiers or suspend flagged accounts.
        </p>
      </div>
    </div>
  );
}
