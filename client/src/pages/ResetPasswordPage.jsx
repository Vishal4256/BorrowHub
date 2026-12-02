import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../services/api';

export default function ResetPasswordPage() {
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
      <form onSubmit={submit} className="bg-white border border-[#dbe5dc] rounded-3xl p-7 shadow-md space-y-4">
        <h1 className="text-xl font-bold text-[#00261d]">Reset Your Password</h1>
        {status === 'success' ? (
          <>
            <p className="p-3 rounded-xl bg-[#e6f1e7] text-xs text-[#006c48]">{message}</p>
            <Link to="/" className="block w-full py-3 rounded-full bg-[#123c32] text-white text-xs font-bold text-center">Return to Login</Link>
          </>
        ) : (
          <>
            {message && <p className="p-3 rounded-xl bg-[#ffdad6] text-xs text-[#ba1a1a]">{message}</p>}
            <div>
              <label className="block text-xs font-semibold mb-1">New Password</label>
              <div className="relative">
                <input type={showPassword ? 'text' : 'password'} minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} className="w-full px-3.5 py-2.5 pr-10 rounded-xl border border-[#c0c8c4] text-xs" required />
                <button type="button" onClick={() => setShowPassword((value) => !value)} className="absolute right-3 top-2 text-[#717975] material-symbols-outlined text-[18px]">
                  {showPassword ? 'visibility_off' : 'visibility'}
                </button>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Confirm Password</label>
              <input type={showPassword ? 'text' : 'password'} minLength={6} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className="w-full px-3.5 py-2.5 rounded-xl border border-[#c0c8c4] text-xs" required />
            </div>
            <button disabled={status === 'loading'} className="w-full py-3 rounded-full bg-[#006c48] text-white text-xs font-bold disabled:opacity-50">
              {status === 'loading' ? 'Resetting...' : 'Reset Password'}
            </button>
          </>
        )}
      </form>
    </main>
  );
}
