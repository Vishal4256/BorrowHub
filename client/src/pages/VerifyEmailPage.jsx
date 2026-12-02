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
      <div className="bg-white border border-[#dbe5dc] rounded-3xl p-7 text-center shadow-md">
        <h1 className="text-xl font-bold text-[#00261d]">Email Verification</h1>
        {status === 'idle' && <p className="text-xs text-[#717975] mt-3">Confirm that you want to verify this BorrowHub account.</p>}
        {status === 'loading' && <p className="text-xs text-[#717975] mt-3">Verifying your email...</p>}
        {message && (
          <p className={`text-xs mt-4 p-3 rounded-xl ${status === 'success' ? 'bg-[#e6f1e7] text-[#006c48]' : 'bg-[#ffdad6] text-[#ba1a1a]'}`}>
            {message}
          </p>
        )}
        {status !== 'success' ? (
          <button onClick={confirmVerification} disabled={status === 'loading'} className="mt-5 w-full py-3 rounded-full bg-[#006c48] text-white text-xs font-bold disabled:opacity-50">
            Confirm Email Verification
          </button>
        ) : (
          <Link to="/" className="mt-5 block w-full py-3 rounded-full bg-[#123c32] text-white text-xs font-bold">Return to BorrowHub</Link>
        )}
        {status !== 'success' && <Link to="/" className="mt-4 inline-block text-xs text-[#006c48] font-bold">Return to BorrowHub</Link>}
      </div>
    </main>
  );
}
