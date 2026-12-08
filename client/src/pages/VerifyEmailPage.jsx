import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';

export default function VerifyEmailPage() {
  const { token } = useParams();
  const { isAuthenticated, refreshUser } = useAuth();
  const [status, setStatus] = useState('idle');
  const [message, setMessage] = useState('');

  const confirmVerification = async () => {
    setStatus('loading');
    setMessage('');
    try {
      const data = await api.verifyEmail(token);
      setStatus('success');
      setMessage(data.message);
      if (isAuthenticated) await refreshUser();
    } catch (err) {
      setStatus('error');
      setMessage(err.message || 'This verification link is invalid or expired.');
    }
  };

  return (
    <main className="max-w-md mx-auto px-4 py-16">
      <div className="bg-surface-bright border border-outline-variant rounded-2xl p-7 text-center shadow-sm">
        <div className="w-12 h-12 rounded-xl bg-primary-soft text-primary-container flex items-center justify-center mx-auto mb-3">
          <span className="material-symbols-outlined text-2xl">mark_email_read</span>
        </div>
        <h1 className="text-xl font-bold font-display text-on-surface">Email Verification</h1>
        {status === 'idle' && <p className="text-xs text-on-surface-variant mt-3">Confirm that you want to verify this BorrowHub account.</p>}
        {status === 'loading' && <p className="text-xs text-on-surface-variant mt-3">Verifying your email...</p>}
        {message && (
          <p role={status === 'success' ? 'status' : 'alert'} className={`text-xs mt-4 p-3 rounded-xl ${status === 'success' ? 'bg-primary-soft text-primary border border-primary-container/30' : 'bg-error-container text-error border border-error/25'}`}>
            {message}
          </p>
        )}
        {status !== 'success' ? (
          <button type="button" onClick={confirmVerification} disabled={status === 'loading'} className="mt-5 w-full py-3 rounded-xl bg-primary hover:bg-primary-container text-on-primary text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer">
            Confirm Email Verification
          </button>
        ) : (
          <Link to="/" className="mt-5 block w-full py-3 rounded-xl bg-primary hover:bg-primary-container text-on-primary text-xs font-bold transition-colors">Return to BorrowHub</Link>
        )}
        {status !== 'success' && <Link to="/" className="mt-4 inline-block text-xs text-primary-container font-bold hover:underline">Return to BorrowHub</Link>}
      </div>
    </main>
  );
}
