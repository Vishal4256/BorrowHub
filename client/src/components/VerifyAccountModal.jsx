import React, { useEffect, useState } from 'react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';

export default function VerifyAccountModal({ isOpen, onClose, onVerified }) {
  const { user, refreshUser } = useAuth();
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [countdown, setCountdown] = useState(0);

  useEffect(() => {
    if (!countdown) return undefined;
    const timer = setInterval(() => setCountdown((value) => Math.max(0, value - 1)), 1000);
    return () => clearInterval(timer);
  }, [countdown]);

  if (!isOpen) return null;

  const sendVerification = async () => {
    setSubmitting(true);
    setError('');
    setMessage('');
    try {
      const data = await api.resendVerification();
      if (data.alreadyVerified) {
        await refreshUser();
        setMessage('Your email address is already verified.');
      } else {
        setMessage('Verification email sent successfully. Please check your inbox or spam folder. The verification link is valid for 10 minutes.');
        setCountdown(60);
      }
    } catch (err) {
      setError(err.message || 'Unable to send verification email.');
      if (err.retryAfter) setCountdown(err.retryAfter);
    } finally {
      setSubmitting(false);
    }
  };

  const checkVerification = async () => {
    setSubmitting(true);
    setError('');
    setMessage('');
    try {
      const latestUser = await refreshUser();
      if (latestUser?.isEmailVerified === true) {
        setMessage('Email verified successfully.');
        if (onVerified) onVerified();
        onClose();
      } else {
        setError('Your email is not verified yet. Please open the link in your inbox first.');
      }
    } catch (err) {
      setError(err.message || 'Unable to check verification status.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="verify-account-title"
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-primary/60 backdrop-blur-xs"
    >
      <div className="bg-surface-bright rounded-2xl max-w-md w-full p-6 shadow-2xl border border-outline-variant">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="verify-account-title" className="text-lg font-bold font-display text-on-surface">Verify Your Account</h2>
            <p className="text-xs text-on-surface-variant mt-1">
              To keep BorrowHub safe and trustworthy, please verify your email address before listing or borrowing equipment.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close verification modal"
            className="w-8 h-8 rounded-xl hover:bg-primary-soft text-on-surface-variant hover:text-on-surface flex items-center justify-center cursor-pointer"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>
        <div className="mt-4 p-3 rounded-xl bg-primary-soft border border-primary-container/25 text-xs text-primary">
          Registered email: <strong>{user?.email || ''}</strong>
        </div>
        {message && <div role="status" className="mt-4 p-3 rounded-xl bg-primary-soft border border-primary-container/30 text-xs text-primary">{message}</div>}
        {error && <div role="alert" className="mt-4 p-3 rounded-xl bg-error-container border border-error/25 text-xs text-error">{error}</div>}
        <div className="mt-5 grid gap-2">
          <button
            type="button"
            onClick={sendVerification}
            disabled={submitting || countdown > 0}
            className="w-full py-3 rounded-xl bg-primary hover:bg-primary-container text-on-primary text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer"
          >
            {countdown > 0 ? `Resend Email (${countdown}s)` : 'Send Verification Email'}
          </button>
          {countdown > 0 && (
            <button type="button" onClick={sendVerification} disabled={submitting || countdown > 0} className="w-full py-2 text-xs font-bold text-primary-container">
              Resend Email
            </button>
          )}
          <button type="button" onClick={checkVerification} disabled={submitting} className="w-full py-3 rounded-xl border border-primary-container text-primary hover:bg-primary-soft text-xs font-bold transition-colors cursor-pointer">
            I've Verified My Account
          </button>
          <button type="button" onClick={onClose} className="w-full py-2 text-xs font-semibold text-on-surface-variant hover:text-on-surface cursor-pointer">Cancel</button>
        </div>
      </div>
    </div>
  );
}
