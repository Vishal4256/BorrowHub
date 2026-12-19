import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowUpRight,
  Bell,
  Check,
  ChevronDown,
  Compass,
  Heart,
  Home,
  LogOut,
  Menu,
  MessageCircle,
  Package,
  Search,
  ShieldCheck,
  Sparkles,
  Store,
  UserRound,
  X
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useWishlist } from '../context/WishlistContext';
import { useNotifications } from '../context/NotificationContext';
import { useSocket } from '../context/SocketContext';
import { api, resolveImageUrl } from '../services/api';
import { gsap, prefersReducedMotion } from '../utils/gsapAnimations';

const iconButtonClass =
  'relative h-10 w-10 shrink-0 items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary';

const menuLinkClass =
  'flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-primary';

function CountBadge({ count }) {
  if (!count) return null;
  return (
    <span className="absolute -right-0.5 -top-0.5 flex min-h-4 min-w-4 items-center justify-center rounded-full bg-error px-1 text-[9px] font-bold leading-none text-on-primary">
      {count > 99 ? '99+' : count}
    </span>
  );
}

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
  const [searchOpen, setSearchOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notificationActionError, setNotificationActionError] = useState('');

  const searchInputRef = useRef(null);
  const searchTriggerRef = useRef(null);
  const searchPanelRef = useRef(null);
  const userMenuRef = useRef(null);
  const userMenuPanelRef = useRef(null);
  const userMenuTriggerRef = useRef(null);
  const notificationMenuRef = useRef(null);
  const notificationTriggerRef = useRef(null);
  const mobileDrawerRef = useRef(null);
  const mobileMenuTriggerRef = useRef(null);

  const role = user?.role;
  const canListGear = !user || role === 'lender' || role === 'admin';
  const userInitial = user?.name ? user.name.charAt(0).toUpperCase() : 'U';

  const navigationItems = [
    { to: '/', label: 'Home', icon: Home },
    { to: '/explore', label: 'Explore', icon: Compass },
    { to: '/ai-planner', label: 'AI Planner', icon: Sparkles, accent: true },
    ...(role === 'borrower' ? [{ to: '/borrower-dashboard', label: 'My Rentals', icon: Package }] : []),
    ...(role === 'lender' ? [{ to: '/lender-dashboard', label: 'Lender Hub', icon: Store }] : []),
    ...(role === 'admin' ? [{ to: '/admin-dashboard', label: 'Admin Dashboard', icon: ShieldCheck }] : [])
  ];

  const isActive = (path) => (
    path === '/' ? location.pathname === '/' : location.pathname.startsWith(path)
  );

  useEffect(() => {
    const handleOutsidePointer = (event) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target)) {
        setUserMenuOpen(false);
      }
      if (notificationMenuRef.current && !notificationMenuRef.current.contains(event.target)) {
        setNotificationsOpen(false);
      }
      if (
        searchPanelRef.current &&
        !searchPanelRef.current.contains(event.target) &&
        !searchTriggerRef.current?.contains(event.target)
      ) {
        setSearchOpen(false);
      }
      if (
        mobileDrawerRef.current &&
        !mobileDrawerRef.current.contains(event.target) &&
        !mobileMenuTriggerRef.current?.contains(event.target)
      ) {
        setMobileMenuOpen(false);
      }
    };

    const handleEscape = (event) => {
      if (event.key !== 'Escape') return;
      if (userMenuOpen) userMenuTriggerRef.current?.focus();
      if (notificationsOpen) notificationTriggerRef.current?.focus();
      if (mobileMenuOpen) mobileMenuTriggerRef.current?.focus();
      if (searchOpen) searchTriggerRef.current?.focus();
      setUserMenuOpen(false);
      setNotificationsOpen(false);
      setMobileMenuOpen(false);
      setSearchOpen(false);
    };

    document.addEventListener('pointerdown', handleOutsidePointer);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('pointerdown', handleOutsidePointer);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [mobileMenuOpen, notificationsOpen, searchOpen, userMenuOpen]);

  useEffect(() => {
    setMobileMenuOpen(false);
    setUserMenuOpen(false);
    setNotificationsOpen(false);
    setSearchOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!searchOpen) return;
    searchInputRef.current?.focus();
  }, [searchOpen]);

  useEffect(() => {
    if (!userMenuOpen || !userMenuPanelRef.current || prefersReducedMotion()) return undefined;
    const tween = gsap.fromTo(
      userMenuPanelRef.current,
      { opacity: 0, y: -8, scale: 0.98 },
      { opacity: 1, y: 0, scale: 1, duration: 0.18, ease: 'power2.out', clearProps: 'transform,opacity' }
    );
    return () => tween.kill();
  }, [userMenuOpen]);

  useEffect(() => {
    if (!mobileMenuOpen || !mobileDrawerRef.current || prefersReducedMotion()) return undefined;
    const tween = gsap.fromTo(
      mobileDrawerRef.current,
      { opacity: 0, y: -8 },
      { opacity: 1, y: 0, duration: 0.2, ease: 'power2.out', clearProps: 'transform,opacity' }
    );
    return () => tween.kill();
  }, [mobileMenuOpen]);

  const handleSearchSubmit = (event) => {
    event.preventDefault();
    setMobileMenuOpen(false);
    setSearchOpen(false);
    const query = searchQuery.trim();
    navigate(query ? `/explore?search=${encodeURIComponent(query)}` : '/explore');
  };

  const handleListGearClick = () => {
    if (!user) {
      onOpenAuthModal?.('login', 'openListItemModal', 'Please log in or create an account to access this feature.');
      return;
    }
    if (role === 'lender' || role === 'admin') onOpenListItemModal?.();
  };

  const openNotification = async (notification) => {
    setNotificationActionError('');
    if (!notification.readAt) {
      try {
        await api.markNotificationRead(notification._id);
        await refreshUnreadCount();
      } catch (error) {
        setNotificationActionError(error.message || 'Could not mark notification as read.');
        return;
      }
    }
    const target = notification.link?.startsWith('/') && !notification.link.startsWith('//')
      ? notification.link
      : '/notifications';
    setNotificationsOpen(false);
    navigate(target);
  };

  return (
    <header className="sticky top-0 z-50 border-b border-outline-variant/80 bg-surface-bright/92 backdrop-blur-xl px-3 sm:px-6">
      <div className="relative mx-auto max-w-[1360px]">
        <div className="relative z-20 flex h-[70px] items-center justify-between gap-2 sm:gap-4">
          <Link
            to="/"
            aria-label="BorrowHub home"
            className="group flex shrink-0 items-center gap-2.5 rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-primary text-tertiary-container shadow-xs transition-transform group-hover:scale-105">
              <span className="material-symbols-outlined text-[19px]" style={{ fontVariationSettings: "'FILL' 1" }}>
                sync_saved_locally
              </span>
            </span>
            <span className="font-display text-lg font-extrabold tracking-tight text-primary sm:text-xl">
              Borrow<span className="text-primary-container">Hub</span>
            </span>
          </Link>

          <nav aria-label="Primary navigation" className="hidden min-w-0 items-center justify-center gap-1 xl:flex">
            {navigationItems.map(({ to, label, icon: Icon, accent }) => (
              <Link
                key={to}
                to={to}
                aria-current={isActive(to) ? 'page' : undefined}
                data-active={isActive(to)}
                className={`inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold transition-colors ${
                  isActive(to)
                    ? 'bg-primary text-on-primary shadow-2xs'
                    : 'text-on-surface-variant hover:bg-surface-container-low hover:text-primary'
                }`}
              >
                {accent && <Icon aria-hidden="true" size={14} className={isActive(to) ? 'text-tertiary-container' : 'text-secondary'} />}
                {label}
              </Link>
            ))}
          </nav>

          <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
            <button
              ref={searchTriggerRef}
              type="button"
              onClick={() => setSearchOpen((open) => !open)}
              className={`${iconButtonClass} hidden sm:inline-flex`}
              aria-label={searchOpen ? 'Close marketplace search' : 'Open marketplace search'}
              aria-expanded={searchOpen}
            >
              {searchOpen ? <X size={19} aria-hidden="true" /> : <Search size={19} aria-hidden="true" />}
            </button>

            <Link
              to="/wishlist"
              className={`${iconButtonClass} hidden sm:inline-flex`}
              aria-label={`Wishlist${wishlistCount ? `, ${wishlistCount} saved items` : ''}`}
              title="Wishlist"
            >
              <Heart size={19} aria-hidden="true" />
              <CountBadge count={wishlistCount} />
            </Link>

            <Link
              to="/messages"
              className={`${iconButtonClass} inline-flex`}
              aria-label={`Community messages${unreadMessageCount ? `, ${unreadMessageCount} unread` : ''}`}
              title="Community messages"
            >
              <MessageCircle size={19} aria-hidden="true" />
              <CountBadge count={unreadMessageCount} />
            </Link>

            {user && (
              <div ref={notificationMenuRef} className="relative">
                <button
                  ref={notificationTriggerRef}
                  type="button"
                  onClick={() => {
                    setNotificationsOpen((open) => !open);
                    setUserMenuOpen(false);
                  }}
                  className={`${iconButtonClass} inline-flex`}
                  aria-label={`Notifications${notificationCount ? `, ${notificationCount} unread` : ''}${notificationError ? ', count unavailable' : ''}`}
                  aria-expanded={notificationsOpen}
                  aria-controls="navbar-notification-menu"
                  title={notificationError || 'Notifications'}
                >
                  <Bell size={19} aria-hidden="true" />
                  <CountBadge count={notificationCount} />
                </button>

                {notificationsOpen && (
                  <section
                    id="navbar-notification-menu"
                    aria-label="Recent notifications"
                    className="glass-dropdown absolute right-0 top-[calc(100%+12px)] z-50 w-[min(360px,calc(100vw-24px))] overflow-hidden"
                  >
                    <div className="flex items-center justify-between border-b border-outline-variant/70 px-4 py-3.5">
                      <div>
                        <h2 className="text-sm font-bold text-on-surface">Notifications</h2>
                        <p className="mt-0.5 text-xs text-on-surface-variant">
                          {notificationCount ? `${notificationCount} unread` : 'You’re all caught up'}
                        </p>
                      </div>
                      <Link
                        to="/notifications"
                        onClick={() => setNotificationsOpen(false)}
                        className="rounded-lg px-2.5 py-2 text-xs font-semibold text-primary-container hover:bg-surface-container-low focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-container"
                      >
                        View all
                      </Link>
                    </div>
                    {notificationActionError && (
                      <p role="alert" className="border-b border-error/15 bg-error-container/40 px-4 py-2.5 text-xs text-on-error-container">
                        {notificationActionError}
                      </p>
                    )}
                    <div className="max-h-[min(420px,65vh)] overflow-y-auto">
                      {notifications.length ? notifications.map((notification) => (
                        <button
                          type="button"
                          key={notification._id || notification.eventId}
                          onClick={() => openNotification(notification)}
                          className={`block min-h-[72px] w-full border-b border-outline-variant/50 px-4 py-3.5 text-left transition-colors hover:bg-surface-container-low ${
                            notification.readAt ? '' : 'bg-primary-soft/35'
                          }`}
                        >
                          <span className="flex items-start gap-2.5">
                            {!notification.readAt && (
                              <span aria-label="Unread" className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary-container" />
                            )}
                            <span className="min-w-0">
                              <span className="block truncate text-sm font-semibold text-on-surface">
                                {notification.title}
                              </span>
                              <span className="mt-1 block line-clamp-2 text-xs leading-relaxed text-on-surface-variant">
                                {notification.message}
                              </span>
                            </span>
                          </span>
                        </button>
                      )) : (
                        <div className="px-5 py-9 text-center">
                          <Bell size={21} className="mx-auto text-outline" aria-hidden="true" />
                          <p className="mt-2 text-sm font-semibold text-on-surface">No recent notifications</p>
                          <p className="mt-1 text-xs text-on-surface-variant">Updates about your rentals will appear here.</p>
                        </div>
                      )}
                    </div>
                  </section>
                )}
              </div>
            )}

            {canListGear && (
              <button
                type="button"
                onClick={handleListGearClick}
                className="hidden min-h-9 items-center gap-1.5 rounded-full border border-outline-variant bg-surface-bright px-3.5 text-[13px] font-semibold text-on-surface transition-colors hover:border-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary xl:inline-flex cursor-pointer"
              >
                <Package size={15} aria-hidden="true" />
                List Gear
              </button>
            )}

            {user ? (
              <div ref={userMenuRef} className="relative">
                <button
                  ref={userMenuTriggerRef}
                  type="button"
                  onClick={() => {
                    setUserMenuOpen((open) => !open);
                    setNotificationsOpen(false);
                  }}
                  aria-expanded={userMenuOpen}
                  aria-haspopup="menu"
                  aria-label="Account menu"
                  className="flex min-h-11 items-center gap-2 rounded-xl px-1.5 py-1 transition-colors hover:bg-surface-container-low focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-container"
                >
                  <span className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-xl border border-outline-variant bg-primary-soft text-sm font-bold text-primary">
                    {user.avatar ? (
                      <img src={resolveImageUrl(user.avatar)} alt="" className="h-full w-full object-cover" />
                    ) : userInitial}
                  </span>
                  <span className="hidden max-w-28 flex-col items-start xl:flex">
                    <span className="flex items-center gap-1 text-xs font-semibold leading-tight text-on-surface">
                      <span className="max-w-24 truncate">{user.name}</span>
                      {user.isEmailVerified === true && (
                        <Check size={13} className="shrink-0 text-success" aria-label="Email verified" />
                      )}
                    </span>
                    <span className="mt-0.5 text-[11px] capitalize text-on-surface-variant">{role}</span>
                  </span>
                  <ChevronDown size={15} className="hidden text-outline xl:block" aria-hidden="true" />
                </button>

                {userMenuOpen && (
                  <div
                    ref={userMenuPanelRef}
                    role="menu"
                    aria-label="Account menu"
                    className="glass-dropdown absolute right-0 top-[calc(100%+12px)] z-50 w-[min(300px,calc(100vw-24px))] p-2.5"
                  >
                    <div className="border-b border-outline-variant/70 px-3 py-3">
                      <p className="truncate text-sm font-bold text-on-surface">{user.name}</p>
                      <p className="mt-0.5 truncate text-xs text-on-surface-variant">{user.email}</p>
                      <p className={`mt-2 inline-flex items-center gap-1.5 text-[11px] font-medium ${
                        user.isEmailVerified === true ? 'text-success' : 'text-warning'
                      }`}>
                        {user.isEmailVerified === true ? <Check size={13} aria-hidden="true" /> : <ShieldCheck size={13} aria-hidden="true" />}
                        {user.isEmailVerified === true ? 'Email verified' : 'Email not verified'}
                      </p>
                      {user.isEmailVerified !== true && onOpenVerifyModal && (
                        <button
                          type="button"
                          onClick={() => {
                            setUserMenuOpen(false);
                            onOpenVerifyModal();
                          }}
                          className="mt-2 block w-full rounded-lg bg-warning-container px-2.5 py-2 text-left text-xs font-semibold text-warning hover:brightness-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-container"
                        >
                          Verify email address
                        </button>
                      )}
                    </div>

                    <div className="space-y-0.5 py-2">
                      <Link to="/profile" role="menuitem" onClick={() => setUserMenuOpen(false)} className={menuLinkClass}>
                        <UserRound size={17} aria-hidden="true" /> My Profile
                      </Link>
                      {role === 'borrower' && (
                        <Link to="/borrower-dashboard" role="menuitem" onClick={() => setUserMenuOpen(false)} className={menuLinkClass}>
                          <Package size={17} aria-hidden="true" /> My Rentals
                        </Link>
                      )}
                      {role === 'lender' && (
                        <Link to="/lender-dashboard" role="menuitem" onClick={() => setUserMenuOpen(false)} className={menuLinkClass}>
                          <Store size={17} aria-hidden="true" /> Lender Hub
                        </Link>
                      )}
                      <Link to="/wishlist" role="menuitem" onClick={() => setUserMenuOpen(false)} className={menuLinkClass}>
                        <Heart size={17} aria-hidden="true" />
                        <span className="flex-1">Wishlist</span>
                        {wishlistCount > 0 && <span className="text-xs tabular-nums text-on-surface-variant">{wishlistCount}</span>}
                      </Link>
                      <Link to="/notifications" role="menuitem" onClick={() => setUserMenuOpen(false)} className={menuLinkClass}>
                        <Bell size={17} aria-hidden="true" />
                        <span className="flex-1">Notifications</span>
                        {notificationCount > 0 && <span className="text-xs tabular-nums text-on-surface-variant">{notificationCount}</span>}
                      </Link>
                      {role === 'admin' && (
                        <Link to="/admin-dashboard" role="menuitem" onClick={() => setUserMenuOpen(false)} className={menuLinkClass}>
                          <ShieldCheck size={17} aria-hidden="true" /> Admin Dashboard
                        </Link>
                      )}
                    </div>

                    <div className="border-t border-outline-variant/70 pt-2">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          logout();
                          setUserMenuOpen(false);
                        }}
                        className={`${menuLinkClass} w-full text-error hover:bg-error-container/50 hover:text-error`}
                      >
                        <LogOut size={17} aria-hidden="true" /> Sign out
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="hidden items-center gap-2 sm:flex">
                <button
                  type="button"
                  onClick={() => onOpenAuthModal?.('login')}
                  className="min-h-9 rounded-full border border-outline-variant bg-surface-bright px-4 text-[13px] font-semibold text-on-surface transition-colors hover:border-primary cursor-pointer"
                >
                  Sign in
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAuthModal?.('register')}
                  className="min-h-9 rounded-full bg-primary px-4.5 text-[13px] font-semibold text-on-primary transition-colors hover:bg-[#272B30] cursor-pointer"
                >
                  Create account
                </button>
              </div>
            )}

            <button
              ref={mobileMenuTriggerRef}
              type="button"
              onClick={() => setMobileMenuOpen((open) => !open)}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-navigation"
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              className={`${iconButtonClass} inline-flex xl:hidden`}
            >
              {mobileMenuOpen ? <X size={21} aria-hidden="true" /> : <Menu size={21} aria-hidden="true" />}
            </button>
          </div>
        </div>

        {searchOpen && (
          <form
            ref={searchPanelRef}
            onSubmit={handleSearchSubmit}
            role="search"
            className="glass-dropdown absolute right-0 top-[calc(100%+10px)] z-30 flex w-[min(400px,calc(100vw-24px))] items-center gap-2 p-2.5"
          >
            <Search size={18} className="ml-1 shrink-0 text-outline" aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search cameras, tools, tents..."
              aria-label="Search marketplace equipment"
              className="min-w-0 flex-1 bg-transparent px-1 py-2 text-sm text-on-surface placeholder:text-outline focus:outline-none"
            />
            <button
              type="submit"
              className="flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-on-primary transition-colors hover:bg-primary-container"
            >
              Search <ArrowUpRight size={14} aria-hidden="true" />
            </button>
          </form>
        )}

        {mobileMenuOpen && (
          <div
            ref={mobileDrawerRef}
            id="mobile-navigation"
            className="glass-dropdown absolute left-0 right-0 top-[calc(100%+10px)] z-30 max-h-[calc(100vh-100px)] overflow-y-auto p-3 xl:hidden sm:p-4"
          >
            <form onSubmit={handleSearchSubmit} role="search" className="mb-3 flex items-center gap-2 rounded-xl border border-outline-variant bg-surface-bright px-3">
              <Search size={18} className="shrink-0 text-outline" aria-hidden="true" />
              <input
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Search equipment..."
                aria-label="Search equipment"
                className="min-h-11 min-w-0 flex-1 bg-transparent text-sm text-on-surface placeholder:text-outline focus:outline-none"
              />
              <button type="submit" className="rounded-lg px-2.5 py-2 text-xs font-semibold text-primary">
                Search
              </button>
            </form>

            <nav aria-label="Mobile navigation" className="grid gap-1 sm:grid-cols-2">
              {navigationItems.map(({ to, label, icon: Icon, accent }) => (
                <Link
                  key={to}
                  to={to}
                  aria-current={isActive(to) ? 'page' : undefined}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-semibold transition-colors ${
                    isActive(to) ? 'bg-primary-soft text-primary' : 'text-on-surface-variant hover:bg-surface-container-low'
                  }`}
                >
                  <Icon size={18} className={accent ? 'text-secondary' : ''} aria-hidden="true" />
                  {label}
                </Link>
              ))}
              <Link to="/wishlist" onClick={() => setMobileMenuOpen(false)} className={menuLinkClass}>
                <Heart size={18} aria-hidden="true" />
                <span className="flex-1">Wishlist</span>
                {wishlistCount > 0 && (
                  <span className="text-xs tabular-nums text-on-surface-variant">
                    {wishlistCount > 99 ? '99+' : wishlistCount}
                  </span>
                )}
              </Link>
              <Link to="/messages" onClick={() => setMobileMenuOpen(false)} className={menuLinkClass}>
                <MessageCircle size={18} aria-hidden="true" />
                <span className="flex-1">Messages</span>
                {unreadMessageCount > 0 && (
                  <span className="rounded-full bg-error px-2 py-0.5 text-[10px] font-bold text-on-primary">
                    {unreadMessageCount > 99 ? '99+' : unreadMessageCount}
                  </span>
                )}
              </Link>
              {user && (
                <>
                  <Link to="/profile" onClick={() => setMobileMenuOpen(false)} className={menuLinkClass}>
                    <UserRound size={18} aria-hidden="true" /> My Profile
                  </Link>
                  <Link to="/notifications" onClick={() => setMobileMenuOpen(false)} className={menuLinkClass}>
                    <Bell size={18} aria-hidden="true" />
                    <span className="flex-1">Notifications</span>
                    {notificationCount > 0 && (
                      <span className="rounded-full bg-error px-2 py-0.5 text-[10px] font-bold text-on-primary">
                        {notificationCount > 99 ? '99+' : notificationCount}
                      </span>
                    )}
                  </Link>
                </>
              )}
            </nav>

            {canListGear && (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  handleListGearClick();
                }}
                className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-on-primary transition-colors hover:bg-primary-container"
              >
                <Package size={17} aria-hidden="true" /> List Gear
              </button>
            )}

            {user ? (
              <button
                type="button"
                onClick={() => {
                  logout();
                  setMobileMenuOpen(false);
                }}
                className="mt-2 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-error/30 px-4 text-sm font-semibold text-error transition-colors hover:bg-error-container/50"
              >
                <LogOut size={17} aria-hidden="true" /> Sign out
              </button>
            ) : (
              <div className="mt-3 grid grid-cols-2 gap-2 border-t border-outline-variant/70 pt-3 sm:hidden">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenAuthModal?.('login');
                  }}
                  className="min-h-11 rounded-xl border border-outline-variant text-sm font-semibold text-on-surface"
                >
                  Sign in
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenAuthModal?.('register');
                  }}
                  className="min-h-11 rounded-xl bg-primary text-sm font-semibold text-on-primary"
                >
                  Create account
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
