import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../services/api';

export default function ResetPasswordPage({ onOpenAuthModal }) {
  const { token } = useParams();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [status, setStatus] = useState('idle');
  const [message, setMessage] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    setMessage('');
    if (password.length < 6) {
      setStatus('error');
      setMessage('Password must be at least 6 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setStatus('error');
      setMessage('Passwords do not match.');
      return;
    }
    setStatus('loading');
    try {
      const data = await api.resetPassword(token, password);
      setStatus('success');
      setMessage(data.message);
    } catch (err) {
      setStatus('error');
      setMessage(err.message || 'This reset link is invalid or expired.');
    }
  };

  return (
    <main className="max-w-md mx-auto px-4 py-16">
      <form onSubmit={submit} className="bg-surface-bright border border-outline-variant rounded-2xl p-7 shadow-sm space-y-4">
        <div className="flex items-center gap-3 pb-3 border-b border-outline-variant">
          <div className="w-10 h-10 rounded-xl bg-primary text-primary-container flex items-center justify-center">
            <span className="material-symbols-outlined text-[20px]">lock_reset</span>
          </div>
          <h1 className="text-xl font-bold font-display text-on-surface">Reset Your Password</h1>
        </div>
        {status === 'success' ? (
          <div className="space-y-3">
            <p role="status" className="p-3 rounded-xl bg-primary-soft border border-primary-container/30 text-xs text-primary">{message}</p>
            {onOpenAuthModal ? (
              <button
                type="button"
                onClick={() => onOpenAuthModal('login', null, 'Your password has been updated. Sign in with your new password.')}
                className="w-full py-3 rounded-xl bg-primary hover:bg-primary-container text-on-primary text-xs font-bold transition-colors cursor-pointer"
              >
                Return to Login
              </button>
            ) : (
              <Link to="/" className="block w-full py-3 rounded-xl bg-primary hover:bg-primary-container text-on-primary text-xs font-bold text-center transition-colors">Return to Login</Link>
            )}
          </div>
        ) : (
          <>
            {message && <p role="alert" className="p-3 rounded-xl bg-error-container border border-error/25 text-xs text-error">{message}</p>}
            <div>
              <label htmlFor="reset-new-password" className="block text-xs font-semibold text-on-surface mb-1">New Password</label>
              <div className="relative">
                <input id="reset-new-password" type={showPassword ? 'text' : 'password'} minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} className="w-full px-3.5 py-2.5 pr-10 rounded-xl border border-outline-variant focus:outline-none focus:border-primary-container text-xs" required />
                <button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'Hide password' : 'Show password'} className="absolute right-3 top-2.5 text-on-surface-variant hover:text-on-surface material-symbols-outlined text-[18px] cursor-pointer">
                  {showPassword ? 'visibility_off' : 'visibility'}
                </button>
              </div>
            </div>
            <div>
              <label htmlFor="reset-confirm-password" className="block text-xs font-semibold text-on-surface mb-1">Confirm Password</label>
              <input id="reset-confirm-password" type={showPassword ? 'text' : 'password'} minLength={6} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className="w-full px-3.5 py-2.5 rounded-xl border border-outline-variant focus:outline-none focus:border-primary-container text-xs" required />
            </div>
            <button type="submit" disabled={status === 'loading'} className="w-full py-3 rounded-xl bg-primary hover:bg-primary-container text-on-primary text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer">
              {status === 'loading' ? 'Resetting...' : 'Reset Password'}
            </button>
          </>
        )}
      </form>
    </main>
  );
}
