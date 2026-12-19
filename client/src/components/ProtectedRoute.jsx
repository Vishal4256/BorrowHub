import React, { useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export const LOGIN_REQUIRED_MESSAGE = 'Please log in or create an account to access this feature.';

export function getDashboardPathForRole(role) {
  if (role === 'admin') return '/admin-dashboard';
  if (role === 'lender') return '/lender-dashboard';
  return '/borrower-dashboard';
}

export default function ProtectedRoute({
  children,
  allowedRoles = null,
  onRequireAuth,
  onRequireVerify
}) {
  const { user, isAuthenticated, loading } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const promptedPathRef = useRef('');

  const intendedPath = `${location.pathname}${location.search}${location.hash}`;
  const isVerifiedUser = Boolean(user && user.isEmailVerified === true);

  useEffect(() => {
    if (loading) return;
    if (!user || !isAuthenticated) {
      if (promptedPathRef.current !== intendedPath) {
        promptedPathRef.current = intendedPath;
        onRequireAuth?.(intendedPath);
      }
      return;
    }
    if (!isVerifiedUser) {
      onRequireVerify?.(user.email);
      return;
    }
    promptedPathRef.current = '';
  }, [loading, user, isAuthenticated, isVerifiedUser, intendedPath, onRequireAuth, onRequireVerify]);

  if (loading) {
    return (
      <main className="max-w-lg mx-auto px-4 py-16">
        <div
          role="status"
          aria-live="polite"
          className="bg-surface-bright rounded-2xl border border-outline-variant p-8 text-center shadow-2xs space-y-3"
        >
          <span className="material-symbols-outlined text-3xl text-primary-container animate-spin">progress_activity</span>
          <p className="text-sm font-semibold text-on-surface">Checking your BorrowHub session...</p>
          <p className="text-xs text-on-surface-variant">Verifying account authentication before loading protected data.</p>
        </div>
      </main>
    );
  }

  if (!user || !isAuthenticated) {
    return (
      <main className="max-w-lg mx-auto px-4 py-16">
        <section className="bg-surface-bright rounded-3xl border border-outline-variant p-7 sm:p-8 text-center shadow-sm space-y-5">
          <div className="w-12 h-12 rounded-full bg-primary text-tertiary-container flex items-center justify-center mx-auto">
            <span className="material-symbols-outlined text-2xl" style={{ fontVariationSettings: "'FILL' 1" }}>lock</span>
          </div>
          <div className="space-y-2">
            <h1 className="text-2xl font-bold font-editorial text-on-surface">Sign In Required</h1>
            <p className="text-sm text-on-surface-variant">{LOGIN_REQUIRED_MESSAGE}</p>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 justify-center pt-1">
            <button
              type="button"
              onClick={() => onRequireAuth?.(intendedPath)}
              className="px-6 py-3 rounded-full bg-primary hover:bg-[#272B30] text-on-primary text-xs font-bold transition-colors cursor-pointer"
            >
              Sign In / Create Account
            </button>
            <Link
              to="/"
              className="px-6 py-3 rounded-full border border-outline-variant hover:border-primary text-on-surface text-xs font-bold transition-colors"
            >
              Return Home
            </Link>
          </div>
        </section>
      </main>
    );
  }

  if (!isVerifiedUser) {
    return (
      <main className="max-w-lg mx-auto px-4 py-16">
        <section className="bg-surface-bright rounded-2xl border border-outline-variant p-7 sm:p-8 text-center shadow-sm space-y-5">
          <div className="w-12 h-12 rounded-xl bg-warning-container text-warning flex items-center justify-center mx-auto">
            <span className="material-symbols-outlined text-2xl">mark_email_unread</span>
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-bold font-display text-on-surface">Email Verification Required</h1>
            <p className="text-sm text-on-surface-variant">
              Please verify your email address before logging in and accessing protected BorrowHub features.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 justify-center pt-1">
            <button
              type="button"
              onClick={() => onRequireAuth?.(intendedPath)}
              className="px-5 py-3 rounded-xl bg-primary hover:bg-primary-container text-on-primary text-xs font-bold transition-colors cursor-pointer"
            >
              Verify & Sign In
            </button>
            <Link
              to="/"
              className="px-5 py-3 rounded-xl border border-outline-variant hover:border-primary text-on-surface text-xs font-bold transition-colors"
            >
              Return Home
            </Link>
          </div>
        </section>
      </main>
    );
  }

  if (Array.isArray(allowedRoles) && allowedRoles.length > 0 && !allowedRoles.includes(user.role)) {
    const dashboardPath = getDashboardPathForRole(user.role);
    return (
      <main className="max-w-lg mx-auto px-4 py-16">
        <section className="bg-surface-bright rounded-2xl border border-outline-variant p-7 sm:p-8 text-center shadow-sm space-y-5">
          <div className="w-12 h-12 rounded-xl bg-error-container text-error flex items-center justify-center mx-auto">
            <span className="material-symbols-outlined text-2xl">gpp_bad</span>
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-bold font-display text-on-surface">Role Access Restricted</h1>
            <p className="text-sm text-on-surface-variant">
              Your signed-in role (<span className="font-semibold capitalize">{user.role}</span>) cannot access this route.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 justify-center pt-1">
            <button
              type="button"
              onClick={() => navigate(dashboardPath, { replace: true })}
              className="px-6 py-3 rounded-full bg-primary hover:bg-[#272B30] text-on-primary text-xs font-bold transition-colors cursor-pointer"
            >
              Open My Dashboard
            </button>
            <Link
              to="/explore"
              className="px-6 py-3 rounded-full border border-outline-variant hover:border-primary text-on-surface text-xs font-bold transition-colors"
            >
              Explore Gear
            </Link>
          </div>
        </section>
      </main>
    );
  }

  return children;
}
