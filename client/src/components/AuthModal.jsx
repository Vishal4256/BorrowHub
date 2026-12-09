import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import { gsap, prefersReducedMotion } from '../utils/gsapAnimations';

export default function AuthModal({
  isOpen,
  onClose,
  initialMode = 'login',
  contextMessage = '',
  onSuccess
}) {
  const { login, register } = useAuth();
  const [mode, setMode] = useState(initialMode); // 'login' | 'register' | 'forgot' | 'verify-required'
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [pendingEmail, setPendingEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [role, setRole] = useState('borrower');
  const [location, setLocation] = useState('');
  const [error, setError] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  const cardRef = useRef(null);

  useEffect(() => {
    if (!isOpen || !cardRef.current || prefersReducedMotion()) return;
    const tween = gsap.fromTo(
      cardRef.current,
      { opacity: 0, y: 16, scale: 0.97 },
      { opacity: 1, y: 0, scale: 1, duration: 0.24, ease: 'power2.out', clearProps: 'transform,opacity' }
    );
    return () => tween.kill();
  }, [isOpen]);

  useEffect(() => {
    if (!resendCooldown) return undefined;
    const timer = setInterval(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  if (!isOpen) return null;

  const switchMode = (nextMode, presetEmail = null) => {
    setMode(nextMode);
    if (presetEmail) setEmail(presetEmail);
    setError(null);
    setSuccessMsg(null);
    setConfirmPassword('');
    setShowPassword(false);
    setShowConfirmPassword(false);
  };

  const handleResendVerification = async () => {
    const targetEmail = (pendingEmail || email).trim().toLowerCase();
    if (!targetEmail) {
      setError('Please enter your email address first.');
      return;
    }

    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await api.resendVerification(targetEmail);
      setSuccessMsg(
        res?.message ||
          'Verification email sent successfully. Please check your inbox or spam folder. The verification link is valid for 10 minutes.'
      );
      setResendCooldown(60);
    } catch (err) {
      setError(err.message || 'Unable to send verification email.');
      if (err.retryAfter) setResendCooldown(err.retryAfter);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (mode === 'forgot') {
      if (!email.trim()) {
        setError('Please enter your email address.');
        return;
      }
      setSubmitting(true);
      try {
        const data = await api.forgotPassword(email.trim());
        setSuccessMsg(
          data.message || 'If an account exists with this email address, a password reset link will be sent.'
        );
      } catch (err) {
        setError(err.message || 'Unable to request a password reset.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (mode === 'register' && password !== confirmPassword) {
      setError('Passwords do not match. Please re-enter your password.');
      return;
    }

    setSubmitting(true);

    try {
      if (mode === 'login') {
        const loggedInUser = await login(email.trim(), password);
        setSuccessMsg('Signed in successfully.');
        if (onSuccess) onSuccess(loggedInUser);
        onClose();
      } else {
        const normalizedEmail = email.trim().toLowerCase();
        const result = await register({
          name: name.trim(),
          email: normalizedEmail,
          password,
          confirmPassword,
          role,
          location: location.trim()
        });

        setPendingEmail(result?.user?.email || normalizedEmail);
        setPassword('');
        setConfirmPassword('');
        setMode('verify-required');
        if (result?.emailSent === false) {
          setResendCooldown(0);
          setError(
            result?.message ||
              'Your account has been created, but verification email delivery failed. Click Send Verification Email before logging in.'
          );
        } else {
          setResendCooldown(60);
          setSuccessMsg(
            result?.message ||
              'Your account has been created. Please verify your email address before logging in.'
          );
        }
      }
    } catch (err) {
      if (err?.code === 'EMAIL_NOT_VERIFIED') {
        const target = (err.email || email.trim()).toLowerCase();
        setPendingEmail(target);
        setMode('verify-required');
        setError(err.message || 'Please verify your email address before logging in.');
      } else {
        setError(err.message || 'Authentication failed. Please check your credentials.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-primary/55 backdrop-blur-xs"
    >
      <div
        ref={cardRef}
        className="bg-surface-bright rounded-2xl max-w-md w-full p-6 sm:p-7 shadow-2xl border border-outline-variant relative max-h-[92vh] overflow-y-auto"
      >
        {/* Header & Close Button */}
        <div className="flex items-center justify-between pb-4 border-b border-outline-variant">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-xl bg-primary flex items-center justify-center text-primary-container">
              <span className="material-symbols-outlined text-[20px]" style={{ fontVariationSettings: "'FILL' 1" }}>
                {mode === 'login'
                  ? 'login'
                  : mode === 'forgot'
                  ? 'lock_reset'
                  : mode === 'verify-required'
                  ? 'mark_email_unread'
                  : 'person_add'}
              </span>
            </span>
            <div>
              <h2 id="auth-modal-title" className="text-lg font-bold font-display text-on-surface">
                {mode === 'login'
                  ? 'Welcome Back'
                  : mode === 'forgot'
                  ? 'Reset Password'
                  : mode === 'verify-required'
                  ? 'Verify Your Email'
                  : 'Join BorrowHub'}
              </h2>
              <p className="text-xs text-on-surface-variant">
                {mode === 'login'
                  ? 'Sign in with a verified email to access BorrowHub'
                  : mode === 'forgot'
                  ? 'We will email you a password reset link'
                  : mode === 'verify-required'
                  ? 'Email verification is required before logging in'
                  : 'Create an account to borrow or lend gear'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close authentication modal"
            className="w-9 h-9 rounded-xl hover:bg-primary-soft text-on-surface-variant hover:text-on-surface flex items-center justify-center transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        {/* Context notice for protected action redirect */}
        {contextMessage && (
          <div className="mt-4 p-3 rounded-xl bg-primary-soft border border-primary-container/30 text-xs text-primary font-medium flex items-center gap-2">
            <span className="material-symbols-outlined text-[16px] text-primary-container">info</span>
            <span>{contextMessage}</span>
          </div>
        )}

        {/* Tab Switcher */}
        {mode !== 'verify-required' && (
          <div className="grid grid-cols-2 p-1 my-4 rounded-xl bg-surface-container-low border border-outline-variant text-xs font-semibold">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className={`py-2.5 rounded-lg transition-all cursor-pointer ${
                mode === 'login' ? 'bg-surface-bright text-on-surface shadow-2xs font-bold' : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => switchMode('register')}
              className={`py-2.5 rounded-lg transition-all cursor-pointer ${
                mode === 'register' ? 'bg-surface-bright text-on-surface shadow-2xs font-bold' : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              Create Account
            </button>
          </div>
        )}

        {/* Feedback Alerts */}
        {error && (
          <div role="alert" className="mt-4 mb-4 p-3 bg-error-container border border-error/25 rounded-xl text-xs text-error flex items-start gap-2">
            <span className="material-symbols-outlined text-base flex-shrink-0">error</span>
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div role="status" className="mt-4 mb-4 p-3 bg-primary-soft border border-primary-container/30 rounded-xl text-xs text-primary flex items-start gap-2">
            <span className="material-symbols-outlined text-base text-primary-container flex-shrink-0">check_circle</span>
            <span>{successMsg}</span>
          </div>
        )}

        {/* Verification Required View */}
        {mode === 'verify-required' ? (
          <div className="mt-4 space-y-4">
            <div className="p-4 rounded-xl bg-background border border-outline-variant space-y-2">
              <p className="text-xs font-bold text-on-surface">
                Your account requires email verification before login
              </p>
              <p className="text-xs text-on-surface-variant leading-relaxed">
                Open the verification link sent to{' '}
                <strong className="text-primary">{pendingEmail || email}</strong>, click{' '}
                <strong>Confirm Email Verification</strong>, and then sign in below.
              </p>
              <p className="text-[11px] text-on-surface-variant">
                Verification links expire in 10 minutes. Check your spam folder if it does not arrive within a minute.
              </p>
            </div>

            <div className="grid gap-2.5">
              <button
                type="button"
                onClick={handleResendVerification}
                disabled={submitting || resendCooldown > 0}
                className="w-full py-3 rounded-xl bg-primary hover:bg-primary-container text-on-primary text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer min-h-[44px]"
              >
                {resendCooldown > 0
                  ? `Resend Verification Email (${resendCooldown}s)`
                  : 'Send Verification Email'}
              </button>

              <button
                type="button"
                onClick={() => switchMode('login', pendingEmail || email)}
                className="w-full py-3 rounded-xl border border-primary-container text-primary hover:bg-primary-soft text-xs font-bold transition-colors cursor-pointer min-h-[44px]"
              >
                I Verified My Email — Sign In
              </button>

              <button
                type="button"
                onClick={() => switchMode('register')}
                className="w-full py-2 text-xs font-semibold text-on-surface-variant hover:text-on-surface cursor-pointer"
              >
                Register with a different email
              </button>
            </div>
          </div>
        ) : (
          /* Form */
          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label htmlFor="auth-name" className="block text-xs font-semibold text-on-surface mb-1.5">Full Name</label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Jordan Lee"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-outline-variant focus:outline-none focus:border-primary-container text-xs text-on-surface"
                />
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-xs font-semibold text-on-surface mb-1.5">Email Address</label>
              <input
                id="auth-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full px-3.5 py-2.5 rounded-xl border border-outline-variant focus:outline-none focus:border-primary-container text-xs text-on-surface"
              />
            </div>

            {mode !== 'forgot' && (
              <div>
                <label htmlFor="auth-password" className="block text-xs font-semibold text-on-surface mb-1.5">Password</label>
                <div className="relative flex items-center">
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 6 characters"
                    className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-outline-variant focus:outline-none focus:border-primary-container text-xs text-on-surface"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-3 text-on-surface-variant hover:text-on-surface transition-colors flex items-center justify-center cursor-pointer"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    title={showPassword ? 'Hide password' : 'Show password'}
                  >
                    <span className="material-symbols-outlined text-[18px]">
                      {showPassword ? 'visibility_off' : 'visibility'}
                    </span>
                  </button>
                </div>
              </div>
            )}

            {mode === 'login' && (
              <div className="text-right">
                <button
                  type="button"
                  onClick={() => switchMode('forgot')}
                  className="text-xs text-primary-container font-bold hover:underline cursor-pointer"
                >
                  Forgot Password?
                </button>
              </div>
            )}

            {mode === 'register' && (
              <>
                <div>
                  <label htmlFor="auth-confirm-password" className="block text-xs font-semibold text-on-surface mb-1.5">Confirm Password</label>
                  <div className="relative flex items-center">
                    <input
                      id="auth-confirm-password"
                      type={showConfirmPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter your password"
                      className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-outline-variant focus:outline-none focus:border-primary-container text-xs text-on-surface"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword((prev) => !prev)}
                      className="absolute right-3 text-on-surface-variant hover:text-on-surface transition-colors flex items-center justify-center cursor-pointer"
                      aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                      title={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                    >
                      <span className="material-symbols-outlined text-[18px]">
                        {showConfirmPassword ? 'visibility_off' : 'visibility'}
                      </span>
                    </button>
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-semibold text-on-surface mb-1.5">Primary Role</span>
                  <div className="grid grid-cols-2 gap-2.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setRole('borrower')}
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        role === 'borrower'
                          ? 'border-primary-container bg-primary-soft text-primary font-bold'
                          : 'border-outline-variant text-on-surface-variant hover:border-on-surface-variant'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="material-symbols-outlined text-[18px]">shopping_bag</span>
                        <span>Borrower</span>
                      </div>
                      <span className="text-[10px] text-on-surface-variant font-normal block mt-0.5">Rent local gear</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setRole('lender')}
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        role === 'lender'
                          ? 'border-primary-container bg-primary-soft text-primary font-bold'
                          : 'border-outline-variant text-on-surface-variant hover:border-on-surface-variant'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="material-symbols-outlined text-[18px]">storefront</span>
                        <span>Lender</span>
                      </div>
                      <span className="text-[10px] text-on-surface-variant font-normal block mt-0.5">List & earn</span>
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="auth-location" className="block text-xs font-semibold text-on-surface mb-1.5">
                    Neighborhood / City (Optional)
                  </label>
                  <input
                    id="auth-location"
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="e.g. Phagwara, Punjab"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-outline-variant focus:outline-none focus:border-primary-container text-xs text-on-surface"
                  />
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full mt-2 py-3 rounded-xl bg-primary hover:bg-primary-container text-on-primary text-xs font-bold transition-colors shadow-xs disabled:opacity-50 cursor-pointer min-h-[44px]"
            >
              {submitting
                ? (mode === 'forgot' ? 'Sending...' : mode === 'login' ? 'Signing in...' : 'Creating account...')
                : mode === 'login'
                ? 'Sign In to BorrowHub'
                : mode === 'forgot'
                ? 'Send Reset Link'
                : 'Create Account'}
            </button>
          </form>
        )}

        {mode !== 'verify-required' && (
          <div className="mt-4 pt-4 border-t border-outline-variant text-center text-xs text-on-surface-variant">
            {mode === 'forgot' ? (
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="text-primary-container font-bold hover:underline cursor-pointer"
              >
                Back to Login
              </button>
            ) : mode === 'login' ? (
              <span>
                Don&apos;t have an account yet?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className="text-primary-container font-bold hover:underline cursor-pointer"
                >
                  Create one now
                </button>
              </span>
            ) : (
              <span>
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="text-primary-container font-bold hover:underline cursor-pointer"
                >
                  Sign in
                </button>
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
