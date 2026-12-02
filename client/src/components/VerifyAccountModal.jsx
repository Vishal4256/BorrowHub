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
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-[#00261d]/60 backdrop-blur-xs">
      <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-[#dbe5dc]">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-[#00261d]">Verify Your Account</h2>
            <p className="text-xs text-[#717975] mt-1">
              To keep BorrowHub safe and trustworthy, please verify your email address before listing or borrowing equipment.
            </p>
          </div>
          <button onClick={onClose} className="material-symbols-outlined text-[#717975]">close</button>
        </div>
        <div className="mt-4 p-3 rounded-xl bg-[#f2fcf2] text-xs text-[#151e18]">
          Registered email: <strong>{user?.email || ''}</strong>
        </div>
        {message && <div className="mt-4 p-3 rounded-xl bg-[#e6f1e7] text-xs text-[#006c48]">{message}</div>}
        {error && <div className="mt-4 p-3 rounded-xl bg-[#ffdad6] text-xs text-[#ba1a1a]">{error}</div>}
        <div className="mt-5 grid gap-2">
          <button
            type="button"
            onClick={sendVerification}
            disabled={submitting || countdown > 0}
            className="w-full py-3 rounded-full bg-[#006c48] text-white text-xs font-bold disabled:opacity-50"
          >
            {countdown > 0 ? `Resend Email (${countdown}s)` : 'Send Verification Email'}
          </button>
          {countdown > 0 && (
            <button type="button" onClick={sendVerification} disabled={submitting || countdown > 0} className="w-full py-2 text-xs font-bold text-[#006c48]">
              Resend Email
            </button>
          )}
          <button type="button" onClick={checkVerification} disabled={submitting} className="w-full py-3 rounded-full border border-[#006c48] text-[#006c48] text-xs font-bold">
            I've Verified My Account
          </button>
          <button type="button" onClick={onClose} className="w-full py-2 text-xs font-semibold text-[#717975]">Cancel</button>
        </div>
      </div>
    </div>
  );
}
