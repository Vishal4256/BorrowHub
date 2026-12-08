import React, { useState, useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useWishlist } from '../context/WishlistContext';
import { useNotifications } from '../context/NotificationContext';
import { useSocket } from '../context/SocketContext';
import { api, resolveImageUrl } from '../services/api';
import { gsap, prefersReducedMotion } from '../utils/gsapAnimations';

export default function Navbar({ onOpenListItemModal, onOpenAuthModal, onOpenVerifyModal }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const { count: wishlistCount } = useWishlist();
  const { unreadMessageCount } = useSocket();
  const {
    notifications,
    unreadCount: notificationCount,
    error: notificationError,
    refreshUnreadCount
  } = useNotifications();
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileMenuPath, setMobileMenuPath] = useState(null);
  const [userMenuPath, setUserMenuPath] = useState(null);
  const mobileMenuOpen = mobileMenuPath === location.pathname;
  const userMenuOpen = userMenuPath === location.pathname;
  const setMobileMenuOpen = (value) => {
    const next = typeof value === 'function' ? value(mobileMenuOpen) : value;
    setMobileMenuPath(next ? location.pathname : null);
  };
  const setUserMenuOpen = (value) => {
    const next = typeof value === 'function' ? value(userMenuOpen) : value;
    setUserMenuPath(next ? location.pathname : null);
  };
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notificationActionError, setNotificationActionError] = useState('');

  const dropdownRef = useRef(null);
  const userMenuContainerRef = useRef(null);
  const mobileDrawerRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (userMenuContainerRef.current && !userMenuContainerRef.current.contains(e.target)) {
        setUserMenuPath(null);
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') {
        setUserMenuPath(null);
        setMobileMenuPath(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, []);

  useEffect(() => {
    if (!userMenuOpen || !dropdownRef.current || prefersReducedMotion()) return;
    const tween = gsap.fromTo(
      dropdownRef.current,
      { opacity: 0, y: -8, scale: 0.98 },
      { opacity: 1, y: 0, scale: 1, duration: 0.2, ease: 'power2.out', clearProps: 'transform,opacity' }
    );
    return () => tween.kill();
  }, [userMenuOpen]);

  useEffect(() => {
    if (!mobileMenuOpen || !mobileDrawerRef.current || prefersReducedMotion()) return;
    const tween = gsap.fromTo(
      mobileDrawerRef.current,
      { opacity: 0, y: -10 },
      { opacity: 1, y: 0, duration: 0.22, ease: 'power2.out', clearProps: 'transform,opacity' }
    );
    return () => tween.kill();
  }, [mobileMenuOpen]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setMobileMenuOpen(false);
    if (searchQuery.trim()) {
      navigate(`/explore?search=${encodeURIComponent(searchQuery.trim())}`);
    } else {
      navigate('/explore');
    }
  };

  const handleListGearClick = () => {
    if (!user) {
      if (onOpenAuthModal) onOpenAuthModal('login', 'openListItemModal');
      return;
    }
    if (onOpenListItemModal) onOpenListItemModal();
  };

  const isActive = (path) => {
    if (path === '/' && location.pathname === '/') return true;
    if (path !== '/' && location.pathname.startsWith(path)) return true;
    return false;
  };

  const userInitial = user?.name ? user.name.charAt(0).toUpperCase() : 'U';

  const openNotification = async (notification) => {
    setNotificationActionError('');
    if (!notification.readAt) {
      try {
        await api.markNotificationRead(notification._id);
        await refreshUnreadCount();
      } catch (err) {
        setNotificationActionError(err.message || 'Could not mark notification as read.');
        return;
      }
    }
    const link = notification.link?.startsWith('/') && !notification.link.startsWith('//')
      ? notification.link
      : '/notifications';
    setNotificationsOpen(false);
    navigate(link);
  };

  return (
    <header className="bg-[#FAFBF8]/95 backdrop-blur-md border-b border-[#E2EAE5] top-0 sticky z-50">
      <div className="flex justify-between items-center w-full px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto h-18">
        
        {/* Brand & Quick Search */}
        <div className="flex items-center gap-4 lg:gap-7 flex-1 min-w-0">
          <Link to="/" className="text-xl sm:text-2xl font-bold text-[#202B27] tracking-tight flex items-center gap-2.5 group flex-shrink-0">
            <span className="w-9 h-9 rounded-xl bg-[#123C32] flex items-center justify-center text-[#18A874] shadow-2xs group-hover:scale-105 transition-transform">
              <span className="material-symbols-outlined text-[20px]" style={{ fontVariationSettings: "'FILL' 1" }}>sync_saved_locally</span>
            </span>
            <span className="font-display font-extrabold text-[#123C32]">
              Borrow<span className="text-[#18A874]">Hub</span>
            </span>
          </Link>

          <form onSubmit={handleSearchSubmit} className="hidden lg:flex items-center relative w-64 xl:w-72">
            <span className="material-symbols-outlined absolute left-3.5 text-[#78857F] text-[18px]">search</span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search cameras, tools, tents..."
              aria-label="Search marketplace equipment"
              className="w-full bg-white border border-[#D3DFD8] rounded-xl pl-10 pr-3.5 py-2 text-xs font-medium text-[#202B27] placeholder:text-[#78857F] focus:outline-none focus:border-[#18A874] focus:ring-2 focus:ring-[#18A874]/15 transition-all"
            />
          </form>
        </div>

        {/* Desktop Navigation Links */}
        <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-1 lg:gap-1.5">
          <Link
            to="/explore"
            data-active={isActive('/explore')}
            className={`nav-link-underline px-3 py-2 rounded-lg text-xs lg:text-sm font-semibold transition-colors ${
              isActive('/explore') ? 'text-[#123C32] bg-[#E8F5EE]/70' : 'text-[#414845] hover:text-[#123C32]'
            }`}
          >
            Explore
          </Link>

          <Link
            to="/ai-planner"
            data-active={isActive('/ai-planner')}
            className={`nav-link-underline px-3 py-2 rounded-lg text-xs lg:text-sm font-semibold transition-colors flex items-center gap-1.5 ${
              isActive('/ai-planner')
                ? 'bg-[#123C32] text-white'
                : 'text-[#202B27] bg-[#F4C76B]/25 hover:bg-[#F4C76B]/40 border border-[#F4C76B]/60'
            }`}
          >
            <span className="material-symbols-outlined text-[16px] text-[#9E6E10]" style={{ fontVariationSettings: "'FILL' 1" }}>auto_awesome</span>
            <span>AI Planner</span>
          </Link>

          <Link
            to="/borrower-dashboard"
            data-active={isActive('/borrower-dashboard')}
            className={`nav-link-underline px-3 py-2 rounded-lg text-xs lg:text-sm font-semibold transition-colors ${
              isActive('/borrower-dashboard') ? 'text-[#123C32] bg-[#E8F5EE]/70' : 'text-[#414845] hover:text-[#123C32]'
            }`}
          >
            My Rentals
          </Link>

          <Link
            to="/lender-dashboard"
            data-active={isActive('/lender-dashboard')}
            className={`nav-link-underline px-3 py-2 rounded-lg text-xs lg:text-sm font-semibold transition-colors ${
              isActive('/lender-dashboard') ? 'text-[#123C32] bg-[#E8F5EE]/70' : 'text-[#414845] hover:text-[#123C32]'
            }`}
          >
            Lender Hub
          </Link>

          {user?.role === 'admin' && (
            <Link
              to="/admin-dashboard"
              data-active={isActive('/admin-dashboard')}
              className={`nav-link-underline px-3 py-2 rounded-lg text-xs lg:text-sm font-semibold transition-colors ${
                isActive('/admin-dashboard') ? 'text-[#123C32] bg-[#E8F5EE]/70' : 'text-[#414845] hover:text-[#123C32]'
              }`}
            >
              Admin
            </Link>
          )}
        </nav>

        {/* Action Controls Right */}
        <div className="flex items-center gap-2 sm:gap-2.5 ml-2">
          <button
            type="button"
            onClick={handleListGearClick}
            className="hidden sm:inline-flex items-center gap-1.5 bg-[#123C32] hover:bg-[#18A874] text-white px-4 py-2 rounded-xl font-semibold text-xs transition-colors shadow-2xs cursor-pointer"
          >
            <span className="material-symbols-outlined text-[17px]">add_circle</span>
            <span>List Gear</span>
          </button>

          <Link
            to="/wishlist"
            className="p-2 text-[#414845] hover:text-[#151e18] hover:bg-[#e6f1e7] rounded-full transition-colors relative"
            title="Wishlist"
            aria-label={`Wishlist${wishlistCount ? `, ${wishlistCount} saved items` : ''}`}
          >
            <span className="material-symbols-outlined text-[22px]" style={{ fontVariationSettings: "'FILL' 1" }}>favorite</span>
            {wishlistCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-[#ba1a1a] text-white text-[9px] font-bold flex items-center justify-center">
                {wishlistCount > 99 ? '99+' : wishlistCount}
              </span>
            )}
          </Link>

          {user && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotificationsOpen((open) => !open)}
                className="p-2 text-[#414845] hover:text-[#151e18] hover:bg-[#e6f1e7] rounded-full transition-colors relative"
                title={notificationError || 'Notifications'}
                aria-label={`Notifications${notificationCount ? `, ${notificationCount} unread` : ''}${notificationError ? ', count unavailable' : ''}`}
                aria-expanded={notificationsOpen}
                aria-controls="navbar-notification-menu"
              >
                <span className="material-symbols-outlined text-[22px]">notifications</span>
                {notificationCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-[#ba1a1a] text-white text-[9px] font-bold flex items-center justify-center">
                    {notificationCount > 99 ? '99+' : notificationCount}
                  </span>
                )}
              </button>
              {notificationsOpen && (
                <div
                  id="navbar-notification-menu"
                  className="absolute right-0 mt-2 w-80 max-w-[90vw] overflow-hidden rounded-2xl border border-[#e1ebe1] bg-white shadow-xl z-50"
                  aria-label="Recent notifications"
                >
                  <div className="flex items-center justify-between border-b border-[#e1ebe1] px-4 py-3">
                    <span className="text-xs font-bold text-[#00261d]">Recent notifications</span>
                    <Link
                      to="/notifications"
                      onClick={() => setNotificationsOpen(false)}
                      className="text-[11px] font-semibold text-[#006c48] hover:underline"
                    >
                      View all
                    </Link>
                  </div>
                  {notificationActionError && (
                    <p role="alert" className="px-4 py-2 text-[11px] text-[#93000a]">{notificationActionError}</p>
                  )}
                  {notifications.length ? notifications.map((notification) => (
                    <button
                      type="button"
                      key={notification._id || notification.eventId}
                      onClick={() => openNotification(notification)}
                      className={`block w-full border-b border-[#f2fcf2] px-4 py-3 text-left hover:bg-[#f2fcf2] ${
                        notification.readAt ? '' : 'bg-[#f2fcf2]'
                      }`}
                    >
                      <span className="block truncate text-xs font-bold text-[#00261d]">{notification.title}</span>
                      <span className="mt-1 block line-clamp-2 text-[11px] text-[#414845]">{notification.message}</span>
                    </button>
                  )) : (
                    <p className="px-4 py-5 text-center text-xs text-[#717975]">No recent notifications.</p>
                  )}
                </div>
              )}
            </div>
          )}

          <Link
            to="/messages"
            className={`p-2 rounded-xl transition-colors relative min-w-[40px] min-h-[40px] flex items-center justify-center ${
              isActive('/messages')
                ? 'bg-[#E8F5EE] text-[#123C32]'
                : 'text-[#414845] hover:text-[#123C32] hover:bg-[#E8F5EE]/60'
            }`}
            title={`Community Messages${unreadMessageCount ? `, ${unreadMessageCount} unread` : ''}`}
            aria-label={`Community Messages${unreadMessageCount ? `, ${unreadMessageCount} unread` : ''}`}
          >
            <span className="material-symbols-outlined text-[20px]">chat_bubble_outline</span>
            {unreadMessageCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-[#ba1a1a] text-white text-[9px] font-bold flex items-center justify-center">
                {unreadMessageCount > 99 ? '99+' : unreadMessageCount}
              </span>
            )}
          </Link>

          {user ? (
            <div ref={userMenuContainerRef} className="relative">
              <button
                type="button"
                onClick={() => setUserMenuOpen((prev) => !prev)}
                aria-expanded={userMenuOpen}
                aria-haspopup="menu"
                aria-label="Account menu"
                className="flex items-center gap-2 pl-1 pr-2 py-1 rounded-xl hover:bg-[#E8F5EE]/60 transition-colors cursor-pointer"
              >
                <div className="w-8 h-8 rounded-lg bg-[#123C32] text-white flex items-center justify-center font-bold text-xs border border-[#18A874] overflow-hidden">
                  {user.avatar ? (
                    <img src={resolveImageUrl(user.avatar)} alt={user.name} className="w-full h-full object-cover" />
                  ) : (
                    <span>{userInitial}</span>
                  )}
                </div>
                <div className="hidden xl:flex flex-col text-left">
                  <span className="text-xs font-bold text-[#202B27] leading-tight flex items-center gap-1">
                    {user.name}
                    {user.isEmailVerified === true && (
                      <span className="material-symbols-outlined text-[13px] text-[#18A874]" title="Email verified">verified</span>
                    )}
                  </span>
                  <span className="text-[10px] uppercase font-bold tracking-wider text-[#78857F]">
                    {user.role === 'lender' ? 'Lender' : user.role === 'admin' ? 'Admin' : 'Borrower'}
                  </span>
                </div>
                <span className="material-symbols-outlined text-[18px] text-[#78857F]">
                  {userMenuOpen ? 'expand_less' : 'expand_more'}
                </span>
              </button>

              {userMenuOpen && (
                <div
                  ref={dropdownRef}
                  role="menu"
                  className="absolute right-0 mt-2 w-64 bg-white rounded-2xl shadow-xl border border-[#E2EAE5] p-3 z-50"
                >
                  <div className="pb-3 border-b border-[#E2EAE5]">
                    <p className="text-[10px] text-[#78857F] uppercase font-bold tracking-wider">Signed In Account</p>
                    <p className="font-bold text-[#202B27] text-sm mt-0.5 truncate">{user.name}</p>
                    <p className="text-xs text-[#18A874] font-medium truncate">{user.email}</p>
                    {user.location && (
                      <p className="text-[11px] text-[#78857F] mt-1 flex items-center gap-1 truncate">
                        <span className="material-symbols-outlined text-[13px] text-[#18A874]">location_on</span>
                        <span className="truncate">{user.location}</span>
                      </p>
                    )}
                    {user.isEmailVerified !== true && onOpenVerifyModal && (
                      <button
                        type="button"
                        onClick={() => {
                          setUserMenuPath(null);
                          onOpenVerifyModal();
                        }}
                        className="mt-2 w-full px-2.5 py-1.5 rounded-lg bg-[#F4C76B]/25 hover:bg-[#F4C76B]/40 text-[#7A5406] text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-[14px]">mark_email_unread</span>
                        <span>Verify Email Address</span>
                      </button>
                    )}
                  </div>

                  <div className="py-2 space-y-1">
                    <Link
                      to="/wishlist"
                      onClick={() => setUserMenuOpen(false)}
                      className="w-full text-left px-3 py-2 rounded-xl text-xs font-semibold text-[#151e18] hover:bg-[#f2fcf2] flex items-center justify-between"
                    >
                      <span className="flex items-center gap-2">
                        <span className="material-symbols-outlined text-[16px] text-[#006c48]">favorite</span>
                        <span>Wishlist</span>
                      </span>
                      <span className="text-[10px] text-[#717975]">{wishlistCount}</span>
                    </Link>

                    <Link
                      to="/profile"
                      onClick={() => setUserMenuOpen(false)}
                      className="w-full text-left px-3 py-2 rounded-xl text-xs font-semibold text-[#151e18] hover:bg-[#f2fcf2] flex items-center gap-2"
                    >
                      <span className="material-symbols-outlined text-[16px] text-[#006c48]">account_circle</span>
                      <span>My Profile</span>
                    </Link>

                    <Link
                      to="/borrower-dashboard"
                      onClick={() => setUserMenuOpen(false)}
                      className="w-full text-left px-3 py-2 rounded-xl text-xs font-semibold text-[#202B27] hover:bg-[#E8F5EE]/70 flex items-center gap-2"
                    >
                      <span className="material-symbols-outlined text-[16px] text-[#18A874]">inventory_2</span>
                      <span>My Rentals</span>
                    </Link>

                    <Link
                      to="/lender-dashboard"
                      onClick={() => setUserMenuOpen(false)}
                      className="w-full text-left px-3 py-2 rounded-xl text-xs font-semibold text-[#202B27] hover:bg-[#E8F5EE]/70 flex items-center gap-2"
                    >
                      <span className="material-symbols-outlined text-[16px] text-[#18A874]">storefront</span>
                      <span>Lender Studio</span>
                    </Link>

                    <Link
                      to="/messages"
                      onClick={() => setUserMenuOpen(false)}
                      className="w-full text-left px-3 py-2 rounded-xl text-xs font-semibold text-[#202B27] hover:bg-[#E8F5EE]/70 flex items-center gap-2"
                    >
                      <span className="material-symbols-outlined text-[16px] text-[#18A874]">chat</span>
                      <span>Community Messages</span>
                    </Link>

                    <Link
                      to="/notifications"
                      onClick={() => setUserMenuOpen(false)}
                      className="w-full text-left px-3 py-2 rounded-xl text-xs font-semibold text-[#123C32] hover:bg-[#E8F5EE]/70 flex items-center justify-between"
                    >
                      <span className="flex items-center gap-2">
                        <span className="material-symbols-outlined text-[16px] text-[#18A874]">notifications</span>
                        <span>Notifications</span>
                      </span>
                      <span className="text-[10px] text-[#78857F]">{notificationCount}</span>
                    </Link>

                    {user.role === 'admin' && (
                      <Link
                        to="/admin"
                        onClick={() => setUserMenuOpen(false)}
                        className="w-full text-left px-3 py-2 rounded-xl text-xs font-semibold text-[#123C32] hover:bg-[#E8F5EE]/70 flex items-center gap-2"
                      >
                        <span className="material-symbols-outlined text-[16px] text-[#18A874]">admin_panel_settings</span>
                        <span>Admin Dashboard</span>
                      </Link>
                    )}
                  </div>

                  <div className="pt-2 border-t border-[#E2EAE5]">
                    <button
                      type="button"
                      onClick={() => {
                        logout();
                        setUserMenuOpen(false);
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl text-xs font-semibold text-[#BA1A1A] hover:bg-[#FFF1F0] flex items-center gap-2 cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[16px]">logout</span>
                      <span>Sign Out</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="hidden sm:flex items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenAuthModal && onOpenAuthModal('login')}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold text-[#202B27] hover:bg-[#E8F5EE]/70 transition-colors cursor-pointer"
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => onOpenAuthModal && onOpenAuthModal('register')}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-[#18A874] hover:bg-[#123C32] text-white shadow-2xs transition-colors cursor-pointer"
              >
                Sign Up
              </button>
            </div>
          )}

          {/* Mobile Menu Hamburger */}
          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-expanded={mobileMenuOpen}
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="md:hidden p-2 text-[#202B27] hover:bg-[#E8F5EE] rounded-xl transition-colors min-w-[44px] min-h-[44px] flex items-center justify-center"
          >
            <span className="material-symbols-outlined text-[24px]">
              {mobileMenuOpen ? 'close' : 'menu'}
            </span>
          </button>
        </div>
      </div>

      {/* Mobile Drawer Menu */}
      {mobileMenuOpen && (
        <div ref={mobileDrawerRef} className="md:hidden border-t border-[#E2EAE5] bg-[#FAFBF8] px-4 py-4 space-y-3 shadow-lg">
          <form onSubmit={handleSearchSubmit} className="relative w-full">
            <span className="material-symbols-outlined absolute left-3.5 top-2.5 text-[#78857F] text-[18px]">search</span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search equipment..."
              aria-label="Search equipment"
              className="w-full bg-white border border-[#D3DFD8] rounded-xl pl-10 pr-4 py-2.5 text-sm text-[#202B27] focus:outline-none focus:border-[#18A874]"
            />
          </form>

          <div className="flex flex-col gap-1 pt-1">
            <Link
              to="/wishlist"
              onClick={() => setMobileMenuOpen(false)}
              className="px-4 py-2.5 rounded-xl text-sm font-semibold text-[#151e18] hover:bg-[#e6f1e7] flex items-center justify-between"
            >
              <span className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[20px] text-[#006c48]">favorite</span>
                <span>Wishlist</span>
              </span>
              {wishlistCount > 0 && <span className="rounded-full bg-[#ba1a1a] px-2 py-0.5 text-[10px] text-white">{wishlistCount}</span>}
            </Link>

            {user && (
              <Link
                to="/profile"
                onClick={() => setMobileMenuOpen(false)}
                className="px-4 py-2.5 rounded-xl text-sm font-semibold text-[#151e18] hover:bg-[#e6f1e7] flex items-center gap-2"
              >
                <span className="material-symbols-outlined text-[20px] text-[#006c48]">account_circle</span>
                <span>My Profile</span>
              </Link>
            )}

            {user && (
              <Link
                to="/notifications"
                onClick={() => setMobileMenuOpen(false)}
                className="px-4 py-2.5 rounded-xl text-sm font-semibold text-[#151e18] hover:bg-[#e6f1e7] flex items-center justify-between"
              >
                <span className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-[20px] text-[#006c48]">notifications</span>
                  <span>Notifications</span>
                </span>
                {notificationCount > 0 && <span className="rounded-full bg-[#ba1a1a] px-2 py-0.5 text-[10px] text-white">{notificationCount}</span>}
              </Link>
            )}

            {user?.role === 'admin' && (
              <Link
                to="/admin"
                onClick={() => setMobileMenuOpen(false)}
                className="px-4 py-2.5 rounded-xl text-sm font-semibold text-[#151e18] hover:bg-[#e6f1e7] flex items-center gap-2"
              >
                <span className="material-symbols-outlined text-[20px] text-[#006c48]">admin_panel_settings</span>
                <span>Admin Dashboard</span>
              </Link>
            )}

            <Link
              to="/explore"
              onClick={() => setMobileMenuOpen(false)}
              className="px-4 py-3 rounded-xl text-sm font-semibold text-[#202B27] hover:bg-[#E8F5EE] flex items-center gap-2.5 min-h-[44px]"
            >
              <span className="material-symbols-outlined text-[20px] text-[#18A874]">explore</span>
              <span>Explore Marketplace</span>
            </Link>

            <Link
              to="/ai-planner"
              onClick={() => setMobileMenuOpen(false)}
              className="px-4 py-3 rounded-xl text-sm font-semibold text-[#202B27] bg-[#F4C76B]/20 border border-[#F4C76B]/50 flex items-center gap-2.5 min-h-[44px]"
            >
              <span className="material-symbols-outlined text-[20px] text-[#9E6E10]">auto_awesome</span>
              <span>AI Rig Planner</span>
            </Link>

            <Link
              to="/borrower-dashboard"
              onClick={() => setMobileMenuOpen(false)}
              className="px-4 py-3 rounded-xl text-sm font-semibold text-[#202B27] hover:bg-[#E8F5EE] flex items-center gap-2.5 min-h-[44px]"
            >
              <span className="material-symbols-outlined text-[20px] text-[#18A874]">inventory_2</span>
              <span>My Rentals</span>
            </Link>

            <Link
              to="/lender-dashboard"
              onClick={() => setMobileMenuOpen(false)}
              className="px-4 py-3 rounded-xl text-sm font-semibold text-[#202B27] hover:bg-[#E8F5EE] flex items-center gap-2.5 min-h-[44px]"
            >
              <span className="material-symbols-outlined text-[20px] text-[#18A874]">storefront</span>
              <span>Lender Hub</span>
            </Link>

            <Link
              to="/messages"
              onClick={() => setMobileMenuOpen(false)}
              className="px-4 py-3 rounded-xl text-sm font-semibold text-[#202B27] hover:bg-[#E8F5EE] flex items-center gap-2.5 min-h-[44px]"
            >
              <span className="material-symbols-outlined text-[20px] text-[#18A874]">chat</span>
              <span>Community & Messaging</span>
            </Link>

            {user?.role === 'admin' && (
              <Link
                to="/admin-dashboard"
                onClick={() => setMobileMenuOpen(false)}
                className="px-4 py-3 rounded-xl text-sm font-semibold text-[#123C32] bg-[#E8F5EE]/60 hover:bg-[#E8F5EE] flex items-center gap-2.5 min-h-[44px]"
              >
                <span className="material-symbols-outlined text-[20px] text-[#18A874]">admin_panel_settings</span>
                <span>Admin Moderation</span>
              </Link>
            )}

            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                handleListGearClick();
              }}
              className="w-full mt-2 px-4 py-3 bg-[#123C32] text-white rounded-xl text-sm font-semibold flex items-center justify-center gap-2 min-h-[44px]"
            >
              <span className="material-symbols-outlined text-[20px]">add_circle</span>
              <span>List an Item for Rent</span>
            </button>

            {user ? (
              <button
                type="button"
                onClick={() => {
                  logout();
                  setMobileMenuOpen(false);
                }}
                className="w-full mt-1 px-4 py-3 rounded-xl border border-[#BA1A1A]/30 text-[#BA1A1A] hover:bg-[#FFF1F0] text-sm font-semibold flex items-center justify-center gap-2 min-h-[44px]"
              >
                <span className="material-symbols-outlined text-[18px]">logout</span>
                <span>Sign Out ({user.name})</span>
              </button>
            ) : (
              <div className="pt-2 border-t border-[#E2EAE5] grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    if (onOpenAuthModal) onOpenAuthModal('login');
                  }}
                  className="py-3 rounded-xl border border-[#D3DFD8] text-xs font-bold text-[#202B27] min-h-[44px]"
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    if (onOpenAuthModal) onOpenAuthModal('register');
                  }}
                  className="py-3 rounded-xl bg-[#18A874] text-white text-xs font-bold min-h-[44px]"
                >
                  Create Account
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
